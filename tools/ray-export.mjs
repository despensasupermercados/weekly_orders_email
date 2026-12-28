// node tools/ray-export.mjs <folder> <YYYY-MM> <month-open.json> [out.sql]
//
// RAY'S MONTHLY OBP EXPORT -> weekly_obp_consumption.
//
// Ray sends one workbook per brand (Azamara, Royal, Celebrity), one sheet per
// ship named by a two-letter OBP code, with Part/Supply Number, Description,
// Beginning Inventory, Inventory Additions, Ending Inventory and Usage. The
// email plans on his Usage figure (runwayDb.js, obpm), so this is how a month
// gets into the planning rate. September 2026 was loaded by a one-off script
// that lived only in a session scratchpad; this is that script made permanent
// (Miguel, 24 Sep: everything a session depends on lives in the repo).
//
// WHICH SHEET IS WHICH SHIP. The codes are not in our data. A sheet is matched
// to the ship whose month-open count equals its Ending Inventory on the most
// rows: Ending of month M is OBP's count on the 1st of M+1, which this Worker
// keeps in weekly_obp_month_open (RAY-LOGIC.md 4.1: 44 of 44 rows, 48 of 48
// ships by code). The month-open file is that table for the 1st AFTER the
// month being loaded - for October, snapshot_date '2026-11-01':
//   SELECT ship, part_number, on_hand FROM weekly_obp_month_open
//    WHERE snapshot_date = '2026-11-01'
// saved as JSON (the D1 tool's output as it comes, or a bare array).
//
// A MONTH IN PROGRESS IS REFUSED, NOT LOADED. On 14 Oct Ray sent October 1-14
// under the name "Nov start OBP.xlsx". Loaded, half a month of usage would have
// become the planning rate on 1 Nov. Its Ending is a mid-month count, so it
// does not equal the month-open and no sheet maps; when too few sheets map the
// whole file is refused and nothing is written. This is the guard that matters.
// Measured 19 Oct on Ray's real files against the 1 Oct month-open: the
// complete September export mapped 48 of 49 sheets, the worst at 42 of 43
// rows (98%); the 1-14 Oct file mapped none, the best at 88 of 109 (81%).
// MIN_SHARE sits between the two. HE (Hero, not in service) has 2 rows and
// never maps; that is expected, not a fault.
//
// Only consumables are written (the same filter as the September load); the
// output is INSERT OR REPLACE, so re-running a month replaces it, and a
// complete export replaces rows computed as a fallback (source 'computed').
//
// THE RULES LIVE IN src/lib/rayExport.js since 28 Dec 2026, shared with the
// mail-in at usage@cims.work. This file is the by-hand way in: files on disk,
// a month-open saved as JSON, SQL printed for the D1 tool.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import * as lib from '../src/lib/rayExport.js';

const XLSX = createRequire(import.meta.url)('xlsx');

export const { CONSUMABLE, NOT_CONSUMABLE, MIN_SHARE, MIN_SEEN, MIN_MAPPED, mapSheets } = lib;
export const readSheets = (workbooks) => lib.readSheets(workbooks, XLSX.utils);
export const buildLoad = (opts) => lib.buildLoad({ ...opts, utils: XLSX.utils });

function loadJsonRows(file) {
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  const x = Array.isArray(j) && j[0] && j[0].results ? j[0].results : j.results || j;
  if (!Array.isArray(x)) throw new Error(`${file}: expected an array of rows or a D1 result`);
  return x;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [dir, month, openFile, outFile] = process.argv.slice(2);
  if (!dir || !month || !openFile) {
    console.error('usage: node tools/ray-export.mjs <folder of .xlsx> <YYYY-MM> <month-open.json> [out.sql]');
    process.exit(2);
  }
  const workbooks = fs.readdirSync(dir).filter((f) => /\.xlsx$/i.test(f)).sort()
    .map((f) => ({ file: f, wb: XLSX.readFile(path.join(dir, f)) }));
  const r = buildLoad({ workbooks, monthOpen: loadJsonRows(openFile), month });
  for (const line of r.report || []) console.error(line);
  for (const s of r.skipped || []) console.error(`SKIPPED ${s}`);
  if (r.refused) { console.error(`REFUSED: ${r.refused}`); process.exit(1); }
  for (const b of r.bad) console.error(`NOT LOADED ${b}`);
  const text = r.sql.join('\n\n') + '\n';
  if (outFile) fs.writeFileSync(outFile, text); else process.stdout.write(text);
  console.error(`${r.rows} consumable rows for ${r.ships} ships, month ${month}, in ${r.sql.length} statement(s)`);
}
