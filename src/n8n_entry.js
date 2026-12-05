// n8n Code node entry (mode: Run Once for All Items). The node before it reads orders.csv as binary property "data".
const buf = await this.helpers.getBinaryDataBuffer(0, "data");
const today = $now.setZone("Asia/Kuala_Lumpur").toISODate();
const res = buildReport(decodeCsv(buf), today);
if (res.error) throw new Error("Laundry report: " + res.error);
const rows = reportRows(res);
if (!rows.length) return [{ json: { level: "NONE", message: `No uncollected orders to follow up on ${today}.` } }];
return rows.map((r) => ({ json: r }));
