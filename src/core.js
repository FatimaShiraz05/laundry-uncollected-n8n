// Laundry uncollected orders - core logic.
// This text is copied into the n8n Code node by build_workflow.js, and also used by run_local.js and the tests.
// Plain JavaScript, no packages. Money is counted in whole sen.

const SETTINGS = {
  REMIND_FROM_DAYS: 3,     // list an order when it has waited this many days
  FREE_DAYS: 7,            // no storage fee for the first 7 days after ready_date
  FEE_PER_DAY_SEN: 100,    // RM 1.00 per day after that
  FINAL_DAYS: 30,          // FINAL NOTICE from this day
};
const COLUMNS = ["order_id", "customer", "items", "ready_date", "collected_date", "total_rm", "paid"];

// Bytes -> text. CSV UTF-8 (with or without BOM); otherwise older Excel "CSV (Comma delimited)" (Windows ANSI, read as Latin-1).
function decodeCsv(buf) {
  let text = buf.toString("utf8");
  if (text.includes("�")) text = buf.toString("latin1");
  return text.replace(/^﻿/, "");
}

function parseCsv(text) {
  const rows = [];
  let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur); rows.push(row); row = []; cur = "";
    } else cur += c;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ""));
}

// Strict YYYY-MM-DD -> day number, or null.
function dayNumber(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]), d = new Date(t);
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
  return t / 86400000;
}

function toSen(s) {
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [a, b = ""] = s.split(".");
  return parseInt(a, 10) * 100 + parseInt((b + "00").slice(0, 2), 10);
}

function rm(sen) { return (sen / 100).toFixed(2); }

function message(o) {
  const owe = o.amountDueSen > 0 ? ` Amount to pay at collection: RM ${rm(o.amountDueSen)}.` : "";
  if (o.level === "FINAL NOTICE")
    return `Hi ${o.customer}, your laundry (order ${o.order_id}) has waited ${o.days} days since ${o.ready_date}. This is a final notice: please collect it as soon as possible.${owe}`;
  if (o.level === "STORAGE FEE")
    return `Hi ${o.customer}, your laundry (order ${o.order_id}) has been ready since ${o.ready_date}. A storage fee of RM ${rm(o.feeSen)} applies so far.${owe}`;
  return `Hi ${o.customer}, your laundry (order ${o.order_id}) has been ready since ${o.ready_date}. Please collect it within ${SETTINGS.FREE_DAYS} days of that date to avoid a storage fee.${owe}`;
}

// Returns {error} or {orders, problems, totals}. todayStr is YYYY-MM-DD.
function buildReport(text, todayStr) {
  const today = dayNumber(todayStr);
  if (today === null) return { error: `report date '${todayStr}' must be YYYY-MM-DD` };
  const rows = parseCsv(text);
  if (!rows.length) return { error: "the orders file is empty" };
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const missing = COLUMNS.filter((c) => !head.includes(c));
  if (missing.length) return { error: "missing column(s): " + missing.join(", ") };
  if (rows.length < 2) return { error: "the orders file has a header but no rows" };

  const orders = [], problems = [], seen = new Set();
  rows.slice(1).forEach((r, i) => {
    const line = i + 2, o = {};
    COLUMNS.forEach((c) => { o[c] = (r[head.indexOf(c)] || "").trim(); });
    const id = o.order_id.toUpperCase();
    const ready = dayNumber(o.ready_date), collected = o.collected_date === "" ? null : dayNumber(o.collected_date);
    const total = toSen(o.total_rm), paid = o.paid.toUpperCase();
    let why = null;
    if (!id) why = "order_id is empty";
    else if (seen.has(id)) why = "duplicate order_id (first row kept)";
    else if (ready === null) why = `bad ready_date '${o.ready_date}' (use YYYY-MM-DD)`;
    else if (ready > today) why = "ready_date is after the report date";
    else if (o.collected_date !== "" && collected === null) why = `bad collected_date '${o.collected_date}' (use YYYY-MM-DD or leave empty)`;
    else if (collected !== null && collected < ready) why = "collected_date is before ready_date";
    else if (total === null) why = `total_rm '${o.total_rm}' is not a plain amount like 15.00`;
    else if (paid !== "Y" && paid !== "N") why = `paid '${o.paid}' must be Y or N`;
    if (id) seen.add(id);
    if (why) { problems.push({ line, order_id: o.order_id, reason: why }); return; }
    if (collected !== null) return;
    const days = today - ready;
    if (days < SETTINGS.REMIND_FROM_DAYS) return;
    const feeSen = Math.max(0, days - SETTINGS.FREE_DAYS) * SETTINGS.FEE_PER_DAY_SEN;
    const unpaidSen = paid === "N" ? total : 0;
    const x = { ...o, days, feeSen, unpaidSen, amountDueSen: feeSen + unpaidSen,
      level: days >= SETTINGS.FINAL_DAYS ? "FINAL NOTICE" : (days > SETTINGS.FREE_DAYS ? "STORAGE FEE" : "REMINDER") };
    x.message = message(x);
    orders.push(x);
  });
  orders.sort((a, b) => b.days - a.days || (a.order_id < b.order_id ? -1 : 1));
  const totals = {
    listed: orders.length,
    finalNotices: orders.filter((o) => o.level === "FINAL NOTICE").length,
    feesSen: orders.reduce((s, o) => s + o.feeSen, 0),
    amountDueSen: orders.reduce((s, o) => s + o.amountDueSen, 0),
    problems: problems.length,
  };
  return { orders, problems, totals };
}

// Flat rows for the output CSV: one per listed order, then one per problem row.
function reportRows(res) {
  const out = res.orders.map((o) => ({
    level: o.level, order_id: o.order_id, customer: o.customer, items: o.items, ready_date: o.ready_date,
    days_waiting: o.days, storage_fee_rm: rm(o.feeSen), unpaid_bill_rm: rm(o.unpaidSen), amount_due_rm: rm(o.amountDueSen),
    message: o.message,
  }));
  res.problems.forEach((p) => out.push({
    level: "PROBLEM", order_id: p.order_id, customer: "", items: "", ready_date: "", days_waiting: "",
    storage_fee_rm: "", unpaid_bill_rm: "", amount_due_rm: "", message: `CSV line ${p.line}: ${p.reason}`,
  }));
  return out;
}
