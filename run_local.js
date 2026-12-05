// Run the same code as the n8n Code node, without n8n.
// Usage: node run_local.js orders.csv [YYYY-MM-DD] [output.csv]
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ctx = { Buffer };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, "src", "core.js"), "utf8"), ctx);
const { buildReport, decodeCsv, reportRows } = vm.runInContext("({ buildReport, decodeCsv, reportRows })", ctx);

function csvCell(v) {
  const s = String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

const [file, date, out] = process.argv.slice(2);
if (!file) { console.error("Usage: node run_local.js orders.csv [YYYY-MM-DD] [output.csv]"); process.exit(2); }
let buf;
try { buf = fs.readFileSync(file); } catch (e) { console.error("ERROR: cannot read " + file); process.exit(2); }
const now = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);   // Malaysia date (UTC+8)
const res = buildReport(decodeCsv(buf), date || now);
if (res.error) { console.error("ERROR: " + res.error); process.exit(2); }
const t = res.totals;
console.log(`Report date ${date || now}: ${t.listed} uncollected orders to follow up, ${t.finalNotices} final notices, ${t.problems} problem rows`);
console.log(`  storage fees RM ${(t.feesSen / 100).toFixed(2)}, total to collect RM ${(t.amountDueSen / 100).toFixed(2)}`);
for (const o of res.orders) console.log(`  ${o.level.padEnd(12)} ${o.order_id.padEnd(8)} ${String(o.days).padStart(3)} days  RM ${(o.amountDueSen / 100).toFixed(2)}`);
if (out) {
  const rows = reportRows(res);
  const head = Object.keys(rows[0] || { level: "", message: "" });
  fs.writeFileSync(out, [head.join(","), ...rows.map((r) => head.map((h) => csvCell(r[h])).join(","))].join("\n") + "\n");
  console.log("Saved " + out);
}
