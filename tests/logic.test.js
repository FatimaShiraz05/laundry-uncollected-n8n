// Run: node --test tests
// Expected answers worked out by hand from tests/orders.csv, report date 2026-12-06,
// rules: listed from 3 days, free 7 days, then RM 1.00 a day, FINAL NOTICE from 30 days:
//  L01 2 days -> not listed; L08 0 days -> not listed; L07 collected -> not listed
//  L02 3 days  REMINDER     fee 0.00  unpaid 20.00 -> due 20.00
//  L03 7 days  REMINDER     fee 0.00  paid         -> due  0.00
//  L04 8 days  STORAGE FEE  fee 1.00  unpaid 30.00 -> due 31.00
//  L05 29 days STORAGE FEE  fee 22.00 paid ("y")   -> due 22.00
//  L06 30 days FINAL NOTICE fee 23.00 unpaid 25.00 -> due 48.00
//  Order: L06, L05, L04, L03, L02. Fees 1 + 22 + 23 = 46.00. Total due 121.00.
//  Problems: lines 10-20 = 11 rows.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const FIX = fs.readFileSync(path.join(__dirname, "orders.csv"));

function loadCore() {
  const ctx = { Buffer };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "src", "core.js"), "utf8"), ctx);
  return vm.runInContext("({ buildReport, decodeCsv, reportRows, SETTINGS })", ctx);
}
const C = loadCore();
const plain = (x) => JSON.parse(JSON.stringify(x));
const res = C.buildReport(C.decodeCsv(FIX), "2026-12-06");

test("listed orders, levels and money", () => {
  assert.deepEqual(plain(res.orders.map((o) => [o.order_id, o.days, o.level, o.feeSen, o.unpaidSen, o.amountDueSen])), [
    ["L06", 30, "FINAL NOTICE", 2300, 2500, 4800],
    ["L05", 29, "STORAGE FEE", 2200, 0, 2200],
    ["L04", 8, "STORAGE FEE", 100, 3000, 3100],
    ["L03", 7, "REMINDER", 0, 0, 0],
    ["L02", 3, "REMINDER", 0, 2000, 2000],
  ]);
  assert.deepEqual(plain(res.totals), { listed: 5, finalNotices: 1, feesSen: 4600, amountDueSen: 12100, problems: 11 });
});

test("problem rows", () => {
  assert.deepEqual(plain(res.problems.map((p) => p.line)), [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
  const text = res.problems.map((p) => p.reason).join(" / ");
  for (const part of ["bad ready_date '2026-12-1'", "bad ready_date '2026-02-30'", "after the report date", "before ready_date",
    "'1,200.00'", "'Infinity'", "'NaN'", "total_rm ''", "'maybe' must be Y or N", "duplicate order_id", "bad collected_date '2026-11-31'"]) {
    assert.ok(text.includes(part), part);
  }
});

test("messages and output rows", () => {
  const rows = C.reportRows(res);
  assert.equal(rows.length, 16);
  assert.equal(rows[0].message.includes("final notice"), true);
  assert.equal(rows[0].amount_due_rm, "48.00");
  assert.equal(rows[0].items, "Towels, 6 pcs");
  assert.match(rows[3].message, /^Hi Cust C, your laundry \(order L03\) has been ready since 2026-11-29\./);
  assert.equal(rows[3].message.includes("Amount to pay"), false);   // paid and no fee
  assert.equal(rows[15].level, "PROBLEM");
});

test("bad input gives a clear error, never a crash", () => {
  assert.match(C.buildReport("", "2026-12-06").error, /empty/);
  assert.match(C.buildReport("order_id,customer\nA,B\n", "2026-12-06").error, /missing column\(s\): items/);
  assert.match(C.buildReport("order_id,customer,items,ready_date,collected_date,total_rm,paid\n", "2026-12-06").error, /no rows/);
  assert.match(C.buildReport(C.decodeCsv(FIX), "2026-12-6").error, /YYYY-MM-DD/);
});

test("ANSI and BOM files, messy header", () => {
  const line = "X1,José Test,Shirts,2026-11-26,,10.00,N\r\n";
  const head = " Order_ID ,CUSTOMER,items,ready_date,collected_date,total_rm,paid\r\n";
  const ansi = Buffer.from(head + line, "latin1");
  const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(head + line, "utf8")]);
  for (const buf of [ansi, bom]) {
    const r = C.buildReport(C.decodeCsv(buf), "2026-12-06");
    assert.equal(r.problems.length, 0);
    assert.equal(r.orders[0].customer, "José Test");
    assert.equal(r.orders[0].amountDueSen, 1300);   // 10 days: fee 3.00 + bill 10.00
  }
});

test("the n8n workflow file contains this code and runs like the Code node", async () => {
  const wf = JSON.parse(fs.readFileSync(path.join(ROOT, "workflows", "laundry-uncollected.json"), "utf8"));
  const names = wf.nodes.map((n) => n.name);
  assert.deepEqual(names, ["Every day 8:00", "Read orders.csv", "Find uncollected orders", "Make CSV", "Save report"]);
  for (let i = 0; i < names.length - 1; i++) assert.equal(wf.connections[names[i]].main[0][0].node, names[i + 1]);
  const code = wf.nodes[2].parameters.jsCode;
  // Git on Windows may check files out with CRLF line endings, so compare with LF only.
  const lf = (s) => s.replace(/\r\n/g, "\n");
  assert.equal(lf(code), lf(fs.readFileSync(path.join(ROOT, "src", "core.js"), "utf8") + "\n" + fs.readFileSync(path.join(ROOT, "src", "n8n_entry.js"), "utf8")));
  // Run the node's code the way n8n does: inside an async function, with this.helpers and $now.
  const ctx = { Buffer, $now: { setZone: () => ({ toISODate: () => "2026-12-06" }) } };
  vm.createContext(ctx);
  const fn = vm.runInContext("(async function () {\n" + code + "\n})", ctx);
  const items = await fn.call({ helpers: { getBinaryDataBuffer: async (i, p) => { assert.equal(p, "data"); return FIX; } } });
  assert.equal(items.length, 16);
  assert.equal(items[0].json.order_id, "L06");
  // a day with nothing to do still gives one row, so the CSV is not empty
  const ctx2 = { Buffer, $now: { setZone: () => ({ toISODate: () => "2026-11-02" }) } };
  vm.createContext(ctx2);
  const fn2 = vm.runInContext("(async function () {\n" + code + "\n})", ctx2);
  const one = "order_id,customer,items,ready_date,collected_date,total_rm,paid\nZ1,Cust Z,Shirts,2026-11-01,,5.00,Y\n";
  const items2 = await fn2.call({ helpers: { getBinaryDataBuffer: async () => Buffer.from(one) } });
  assert.equal(items2.length, 1);
  assert.equal(items2[0].json.level, "NONE");
  // a broken file stops the node with a clear error
  await assert.rejects(fn2.call({ helpers: { getBinaryDataBuffer: async () => Buffer.from("") } }), /Laundry report: the orders file is empty/);
});
