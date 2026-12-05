// Builds workflows/laundry-uncollected.json from src/core.js + src/n8n_entry.js.
// Run: node build_workflow.js
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const src = (f) => fs.readFileSync(path.join(__dirname, "src", f), "utf8");
const jsCode = src("core.js") + "\n" + src("n8n_entry.js");
const INPUT = "/files/laundry/orders.csv";      // change to where your orders file is
const OUTPUT = "/files/laundry/uncollected-{{ $now.setZone('Asia/Kuala_Lumpur').toISODate() }}.csv";

const workflow = {
  name: "Laundry - uncollected orders (daily)",
  nodes: [
    { id: "a1", name: "Every day 8:00", type: "n8n-nodes-base.scheduleTrigger", typeVersion: 1.2, position: [0, 0],
      parameters: { rule: { interval: [{ field: "cronExpression", expression: "0 8 * * *" }] } } },
    { id: "a2", name: "Read orders.csv", type: "n8n-nodes-base.readWriteFile", typeVersion: 1, position: [220, 0],
      parameters: { operation: "read", fileSelector: INPUT, options: {} } },
    { id: "a3", name: "Find uncollected orders", type: "n8n-nodes-base.code", typeVersion: 2, position: [440, 0],
      parameters: { mode: "runOnceForAllItems", language: "javaScript", jsCode } },
    { id: "a4", name: "Make CSV", type: "n8n-nodes-base.convertToFile", typeVersion: 1.1, position: [660, 0],
      parameters: { operation: "csv", binaryPropertyName: "data", options: {} } },
    { id: "a5", name: "Save report", type: "n8n-nodes-base.readWriteFile", typeVersion: 1, position: [880, 0],
      parameters: { operation: "write", fileName: "=" + OUTPUT, dataPropertyName: "data", options: {} } },
  ],
  connections: {
    "Every day 8:00": { main: [[{ node: "Read orders.csv", type: "main", index: 0 }]] },
    "Read orders.csv": { main: [[{ node: "Find uncollected orders", type: "main", index: 0 }]] },
    "Find uncollected orders": { main: [[{ node: "Make CSV", type: "main", index: 0 }]] },
    "Make CSV": { main: [[{ node: "Save report", type: "main", index: 0 }]] },
  },
  settings: { executionOrder: "v1", timezone: "Asia/Kuala_Lumpur" },
  active: false,
};

fs.mkdirSync(path.join(__dirname, "workflows"), { recursive: true });
fs.writeFileSync(path.join(__dirname, "workflows", "laundry-uncollected.json"), JSON.stringify(workflow, null, 2) + "\n");
console.log("Saved workflows/laundry-uncollected.json (" + workflow.nodes.length + " nodes)");
