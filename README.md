# Laundry uncollected orders (n8n workflow)

**For:** self-service and dobi laundry shops in Malaysia that keep their orders in a spreadsheet and have many finished orders nobody collects.

**All data here is fictional.** Customers ("Customer 01" ...), orders and amounts are made up.

![Drawing of the 5 workflow nodes and the report made from the fictional sample](screenshots/workflow-and-report.png)

*(The picture is a drawing of the workflow plus the output table, not a screenshot of the n8n editor.)*

## Problem
Washed clothes wait on the shelf for weeks. They take space, some are not paid yet, and staff forget who to remind. Shops often have a storage-fee rule but do not apply it, because counting days by hand is slow.

## What it does
An n8n workflow (`workflows/laundry-uncollected.json`) with 5 nodes:

`Every day 8:00` → `Read orders.csv` → `Find uncollected orders` (Code node) → `Make CSV` → `Save report`

It reads the order list (`order_id, customer, items, ready_date, collected_date, total_rm, paid`) and writes `uncollected-YYYY-MM-DD.csv` with every order that is ready but not collected:

| Days since ready | Level | Storage fee |
|---|---|---|
| 0-2 | not listed | - |
| 3-7 | REMINDER | none |
| 8-29 | STORAGE FEE | RM 1.00 per day after day 7 |
| 30 or more | FINAL NOTICE | RM 1.00 per day after day 7 |

Each row has the storage fee, the unpaid bill (if `paid` is `N`), the amount to collect and a reminder message to copy. The workflow does **not** send any message; staff send it themselves. The rules (3, 7, RM 1.00, 30) are at the top of `src/core.js`.

Rows with problems are written at the end as `PROBLEM` with the CSV line and reason, never a crash: date not strict `YYYY-MM-DD` (`2026-12-1`, `2026-02-30`, `2026-11-31`), ready date in the future, collected before ready, amount that is not a plain number (`1,200.00`, `Infinity`, `NaN`, empty), `paid` not Y/N, duplicate `order_id`. If the whole file is empty or misses a column, the Code node stops with a clear error.

The same code runs without n8n with `run_local.js`.

## How to run
Without n8n (Node.js 18 or newer, no packages):
```bash
node run_local.js sample_orders.csv 2026-12-06 sample_output.csv
```
Real output (2026-12-06):
```
Report date 2026-12-06: 7 uncollected orders to follow up, 1 final notices, 1 problem rows
  storage fees RM 51.00, total to collect RM 167.50
```
The 1 problem row in the sample is on purpose (date `2026-12-5`).

In n8n: run `node build_workflow.js` (only needed after changing `src/`), then in n8n choose *Import from file* and pick `workflows/laundry-uncollected.json`. Change the file paths in `Read orders.csv` and `Save report` (default `/files/laundry/...`) to the folder where your orders file is. The workflow is imported as inactive.

## Tests
```bash
node --test tests
```
Result on 2026-12-06 (Node 26): **6 tests, all passed.** Expected values were worked out by hand from `tests/orders.csv` (the working is at the top of the test file): days, level and money for the 3/7/8/29/30-day edges, totals (fees RM 46.00, to collect RM 121.00), 11 problem rows, message text, empty file, missing column, header only, bad report date, a file saved as Windows ANSI and one with a BOM. The last test reads the Code node text from the workflow JSON and runs it the way n8n does (inside an async function with `this.helpers.getBinaryDataBuffer` and `$now` replaced by test versions).

## Limits
- **Not run inside n8n.** The workflow JSON was checked by the tests (node names, links, Code node text), and the Code node was run with test stand-ins for n8n's helpers, but it was not imported into a real n8n in this build. The node versions are for n8n 1.x; an older or newer n8n may ask to update them.
- Older Excel files are read as Latin-1; letters like é work, but the € sign and curly quotes may not.
- The fee rule is one simple rule for all orders; there is no maximum fee and no different price for big items.
- Order dates must be typed in `YYYY-MM-DD`.
- Tested only with small files.
