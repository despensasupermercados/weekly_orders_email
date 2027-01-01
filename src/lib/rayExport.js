// RAY'S MONTHLY OBP USAGE EXPORT -> weekly_obp_consumption.
//
// Ray sends one workbook per brand (Azamara, Royal, Celebrity), one sheet per
// ship named by a two-letter OBP code, with Part/Supply Number, Description,
// Beginning Inventory, Inventory Additions, Ending Inventory and Usage. The
// email plans on his Usage figure (runwayDb.js, obpm), so this is how a month
// gets into the planning rate.
//
// TWO WAYS IN, ONE RULE. tools/ray-export.mjs (a session, by hand) and the
// mail-in at usage@cims.work (index.js, since 28 Dec 2026) both call this
// file. Until 28 Dec the only way in was the hand step, and it failed two
// months running: neither October's nor November's export was loaded, the
// night check was critical from 8 Dec, and on 28 Dec the email told Eclipse to
// add 11 magenta toners it did not need (RAY-LOGIC.md 6g). The xlsx library is
// passed in (`utils`, `read`), as azamaraMls.js does, so the Worker and Node
// share the code without either importing the other's way of loading it.
//
// WHICH SHEET IS WHICH SHIP. The codes are not in our data. A sheet is matched
// to the ship whose month-open count equals its Ending Inventory on the most
// rows: Ending of month M is OBP's count on the 1st of M+1, which this Worker
// keeps in weekly_obp_month_open (RAY-LOGIC.md 4.1: 44 of 44 rows, 48 of 48
// ships by code).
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
// WHICH MONTH. The file does not say, and Ray's names are loose ("Nov start
// OBP.xlsx" was October). The mail-in tries the newest month-opens on file and
// takes the one the sheets match: a November export matches the 1 Dec count.
// Two months matching equally is refused, never guessed.
//
// Only consumables are written (the same filter as the September load); the
// write is INSERT OR REPLACE, so re-sending a month replaces it, and a
// complete export replaces rows computed as a fallback (source 'computed').
// A part number a sheet lists twice is written once, both rows added (Miguel,
// 31 Dec 2026; buildLoad).
//
// A MONTH OLDER THAN THE MONTH-OPENS (30 Dec 2026). On 29 Dec Miguel asked
// Jonathan for the exports "starting with Jan to Nov 2026". Jonathan sent
// January 2026 on 30 Dec, three correct files, and the Worker refused them:
// it kept month-opens only for 1 Oct, 1 Nov and 1 Dec, so it could check
// September, October and November and nothing else (ingest_log 4673,
// "closest 2026-11 (2 of 49 sheets)"). The reply then told him to run a
// correct export again "for the full month". So when no month-open matches,
// the mail-in now tries the month-end counts cims-hon keeps for every month
// in consumption_snapshot (read only; this Worker never writes that table).
// Its count for month M is the count on the 1st of M+1: measured 30 Dec on
// live data, it equals this Worker's own month-open on 3,550 of 3,550,
// 3,817 of 3,817 and 3,817 of 3,817 rows (1 Oct, 1 Nov, 1 Dec).
//
// THERE THE MATCH IS ON CONSUMABLES ONLY, the rows that would be written. On
// Jonathan's January files every row scored gives 1,632 of 1,833 Endings
// (89%) and 6 of 49 sheets over MIN_SHARE: 184 of the 201 misses are the
// four developers on 46 ships, which the snapshot holds under the DG3 part
// number with the old part's count, and 16 are "8.5 x 11 / 99PRD75632",
// which OBP lists twice in a sheet (old paper and DG3 paper) and the
// snapshot holds once. Neither is a consumable row this file writes twice or
// reads wrong, and neither says anything about the month. So in the history
// test a row counts only when it is a consumable and its part number is in
// the sheet once. On the same files that is 397 of 397 Endings and 47 of 49
// sheets (HE is not in service; LE, Legend, was not yet and its five rows tie
// with another ship). Against every other month on file, December 2025 to
// November 2026, the same files give 26% to 32% of Endings and at most 1 of
// 49 sheets, and no month's counts repeat its neighbour's (14% to 24% the
// same). Toner and paper move every month, so this is the stricter test for
// a month in progress, not the looser one. A sheet has about eight such rows,
// so one Ending off fails that sheet; 45 of 49 sheets must still pass. The
// month-open test above is not changed.
//
// ONE MONTH PER MAIL. Two files carrying the same ship's sheet are two
// months (or one file sent twice): each month then maps half the sheets and
// neither loads. It is refused by name before any month is tried, so the
// sender is told "one month per email" and not "run it for the full month".
// The same refusal catches one brand's export saved under another brand's
// name (1 Jan 2027: a sheet for AD, a Royal ship, in the file named
// Celebrity); the reply names the two files and the ship (mailBack.js).

export const CONSUMABLE = /TONER|PAPER|CARD STOCK|GLOSS|RADIANT/i;
export const NOT_CONSUMABLE = /FEED|ROLLER|KIT/i;
export const MIN_SHARE = 0.9;   // of a sheet's rows found aboard the ship, how many Endings must equal its count
export const MIN_SEEN = 5;      // a sheet matched on fewer rows than this is not matched at all
export const MIN_MAPPED = 0.9;  // of the sheets, how many must map before anything is written
export const MONTH_OPENS_TRIED = 3; // the mail-in tries this many of the newest month-opens
export const HISTORY_TABLE = 'consumption_snapshot'; // cims-hon's month-end counts; read, never written
export const HISTORY_MONTHS = 15;   // how far back the month-end counts are tried, in months before this one

const isConsumable = (d) => CONSUMABLE.test(d) && !NOT_CONSUMABLE.test(d);

const HEADERS = { part: 'part', description: 'description', begin: 'beginning', add: 'inventory add', end: 'ending', usage: 'usage' };
const num = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));

// Rows from workbooks: { file, code, part_number, description, begin, add, end, usage }.
// A sheet whose headers do not match is named in `skipped`, never guessed at.
export function readSheets(workbooks, utils) {
  const rows = [];
  const skipped = [];
  for (const { file, wb } of workbooks) {
    for (const code of wb.SheetNames) {
      if (/^summary$/i.test(code.trim())) continue;
      const a = utils.sheet_to_json(wb.Sheets[code], { header: 1, defval: '' });
      if (!a.length) continue;
      const h = a[0].map((x) => String(x).trim().toLowerCase());
      const ix = Object.fromEntries(Object.entries(HEADERS).map(([k, p]) => [k, h.findIndex((x) => x.startsWith(p))]));
      if (Object.values(ix).some((i) => i < 0)) { skipped.push(`${file} ${code}: headers ${JSON.stringify(a[0])}`); continue; }
      for (const r of a.slice(1)) {
        const part = String(r[ix.part] ?? '').trim();
        if (!part && !String(r[ix.description] ?? '').trim()) continue;
        rows.push({
          file, code: code.trim(), part_number: part, description: String(r[ix.description] ?? '').trim(),
          begin: num(r[ix.begin]), add: num(r[ix.add]), end: num(r[ix.end]), usage: num(r[ix.usage]),
        });
      }
    }
  }
  return { rows, skipped };
}

// Map each sheet code to a ship by Ending = month-open count. A code is mapped
// only on a clear winner; two codes claiming one ship map neither.
// `consumablesOnly` is the history test (see the top of this file): a row is
// scored only when it is a consumable and its part number is in the sheet
// once. Every sheet still counts toward MIN_MAPPED; only the rows compared change.
export function mapSheets(rows, monthOpen, { consumablesOnly = false } = {}) {
  const open = new Map(monthOpen.map((r) => [`${r.ship}|${String(r.part_number).trim()}`, Number(r.on_hand)]));
  const ships = [...new Set(monthOpen.map((r) => r.ship))];
  const codes = [...new Set(rows.map((r) => `${r.file}|${r.code}`))];
  const result = new Map();
  const report = [];
  let hits = 0;
  for (const key of codes) {
    const rs = rows.filter((r) => `${r.file}|${r.code}` === key);
    let compared = rs;
    if (consumablesOnly) {
      const times = new Map();
      for (const r of rs) times.set(r.part_number, (times.get(r.part_number) || 0) + 1);
      compared = rs.filter((r) => isConsumable(r.description) && times.get(r.part_number) === 1);
    }
    const scored = ships.map((ship) => {
      let hit = 0, seen = 0;
      for (const r of compared) {
        const v = open.get(`${ship}|${r.part_number}`);
        if (v == null || r.end == null) continue;
        seen++;
        if (v === r.end) hit++;
      }
      return { ship, hit, seen };
    }).sort((a, b) => b.hit - a.hit || b.seen - a.seen);
    const [best, next] = scored;
    const ok = best && best.seen >= MIN_SEEN && best.hit / best.seen >= MIN_SHARE && (!next || next.hit < best.hit);
    result.set(key, ok ? best.ship : null);
    if (ok) hits += best.hit;
    report.push(`${key.replace('|', ' ')} -> ${ok ? best.ship : 'NOT MAPPED'} (${best ? `${best.hit}/${best.seen}` : '0/0'} ${consumablesOnly ? 'consumable endings equal the month-end count' : 'endings equal the month-open'}, ${rs.length} rows${best && !ok ? `; best guess ${best.ship}` : ''})`);
  }
  const claims = new Map();
  for (const [key, ship] of result) if (ship) claims.set(ship, [...(claims.get(ship) || []), key]);
  for (const [ship, keys] of claims) {
    if (keys.length < 2) continue;
    for (const k of keys) result.set(k, null);
    report.push(`CONFLICT: ${keys.join(', ')} all match ${ship}; none mapped`);
  }
  return { map: result, report, hits };
}

const q = (v) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

// Everything a load does, minus where the files come from: returns the SQL
// statements, or refuses with the reason. `refused` set means nothing may be
// written. Values go in as literals, numbers through Number() and text quoted,
// because a D1 statement takes at most 100 bound parameters and a month is
// several hundred rows.
// `sheets` is readSheets() already done, so the mail-in reads the workbooks
// once however many months it tries. `consumablesOnly` is the history test.
export function buildLoad({ workbooks, monthOpen, month, utils, batch = 100, consumablesOnly = false, sheets = null }) {
  if (!/^\d{4}-\d{2}$/.test(String(month))) return { refused: `month must be YYYY-MM, got ${month}` };
  if (!monthOpen.length) return { refused: 'the month-open file has no rows' };
  const { rows, skipped } = sheets || readSheets(workbooks, utils);
  if (!rows.length) return { refused: 'no rows read from the workbooks', skipped };
  const { map, report, hits } = mapSheets(rows, monthOpen, { consumablesOnly });
  const mapped = [...map.values()].filter(Boolean).length;
  if (mapped / map.size < MIN_MAPPED) {
    return {
      refused: consumablesOnly
        ? `${mapped} of ${map.size} sheets match the month-end count on file for ${month}. Nothing written.`
        : `${mapped} of ${map.size} sheets match the month-open. A complete month's Ending equals the next 1st's count; ` +
          'this file is a month in progress, the wrong month, or the wrong month-open. Nothing written.',
      report, skipped, mapped, sheets: map.size, hits,
    };
  }
  const out = [];
  const bad = [];
  for (const r of rows) {
    const ship = map.get(`${r.file}|${r.code}`);
    if (!ship || !CONSUMABLE.test(r.description) || NOT_CONSUMABLE.test(r.description)) continue;
    if (r.usage == null) { bad.push(`${ship} ${r.part_number}: no usage figure`); continue; }
    out.push([ship, r.part_number, r.description, month, r.begin, r.add, r.end, r.usage, 'ray-export']);
  }
  // A PART NUMBER LISTED TWICE IN A SHEET IS ONE ROW IN THE TABLE, AND ITS
  // USAGE IS BOTH ROWS ADDED. OBP lists "8.5 x 11 / 99PRD75632" as old paper
  // and as DG3 paper; the key is (ship, part, month). Until 1 Jan 2027 INSERT
  // OR REPLACE kept the later row, and first the log counted both (January
  // 2026: "454 rows" for 438 written). Miguel, 31 Dec 2026, asked which figure
  // is the month's usage: "Add both rows" (Brain recXGoh35Bpe1XPsJ). A ship
  // still drawing down old paper used both that month; the later row alone
  // read low. Beginning, Additions and Ending are added with it, so the row
  // still balances (begin + additions - ending = usage); the description kept
  // is the later row's, as before. On the files held on 1 Jan 2027 (January,
  // October and November 2026, 16 sheets each) the earlier row's usage is
  // zero every time, so no row on file changes. `repeated` says how many rows
  // were added into another.
  const one = new Map();
  let repeated = 0;
  for (const v of out) {
    const k = `${v[0]}|${v[1]}`;
    const held = one.get(k);
    if (!held) { one.set(k, v.slice()); continue; }
    repeated++;
    held[2] = v[2];
    for (const i of [4, 5, 6, 7]) held[i] = held[i] == null && v[i] == null ? null : (held[i] || 0) + (v[i] || 0);
  }
  const kept = [...one.values()];
  const sql = [];
  for (let i = 0; i < kept.length; i += batch) {
    sql.push('INSERT OR REPLACE INTO weekly_obp_consumption (ship, part_number, description, month, begin_qty, additions, end_qty, usage, source) VALUES\n' +
      kept.slice(i, i + batch).map((v) => `(${v.map(q).join(',')})`).join(',\n') + ';');
  }
  return { sql, rows: kept.length, repeated, ships: new Set(kept.map((v) => v[0])).size, report, skipped, bad, mapped, sheets: map.size, hits };
}

// The month a month-open closes: the count on 2026-12-01 is November's Ending.
// A month-open kept a day late (the 2nd) still closes the month before.
export function monthClosedBy(snapshotDate) {
  const [y, m] = String(snapshotDate).slice(0, 7).split('-').map(Number);
  const idx = y * 12 + (m - 1) - 1;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

// Workbooks a mail carries, read. A workbook that does not open is named, not
// fatal: the other attachments still count.
export function readWorkbooks(attachments, read) {
  const books = [];
  const unreadable = [];
  for (const a of attachments || []) {
    if (!/\.xlsx?$/i.test(a.filename || '')) continue;
    try { books.push({ file: a.filename, wb: read(a.bytes, { type: 'array' }) }); }
    catch (e) { unreadable.push(`${a.filename}: ${String((e && e.message) || e).slice(0, 80)}`); }
  }
  return { books, unreadable };
}

// THE IDENTITY TEST: a mail is Ray's usage export when one of its workbooks has
// a sheet with all six of his headers. Not the address, not the subject, not
// the file name: his names are loose, and the MLS workbook never has these
// headers (it has "Delivery date to BWS").
export function isUsageExport(books, utils) {
  return books.length > 0 && readSheets(books, utils).rows.length > 0;
}

// THE MAIL-IN. Tries the newest month-opens on file, loads the month the
// sheets match, writes it in one D1 batch (all or nothing). Returns what
// happened for the ingest log; `refused` means nothing was written.
// THE MONTH-OPENS ON FILE, BY MONTH, NOT BY ONE DATE: a ship first seen on
// the 2nd keeps its opening count under the 2nd (obpCsv.js keepMonthOpen),
// in the same month-open as the ships seen on the 1st. Each month is named
// by its first day.
export async function monthOpenDates(hon, tries = MONTH_OPENS_TRIED) {
  return (await hon.prepare(
    `SELECT DISTINCT substr(snapshot_date, 1, 7) || '-01' snapshot_date FROM weekly_obp_month_open ORDER BY 1 DESC LIMIT ?1`)
    .bind(tries).all()).results.map((r) => r.snapshot_date);
}
export async function monthOpenRows(hon, date) {
  return (await hon.prepare(
    `SELECT ship, part_number, on_hand FROM weekly_obp_month_open WHERE substr(snapshot_date, 1, 7) = substr(?1, 1, 7)`)
    .bind(date).all()).results;
}

// Two files with the same ship's sheet: two months in one mail, or one file
// sent twice. Returns the first such pair as text, or null.
export function sameShipTwice(workbooks) {
  const first = new Map();
  for (const { file, wb } of workbooks) {
    for (const name of wb.SheetNames) {
      const code = name.trim();
      if (/^summary$/i.test(code)) continue;
      if (first.has(code) && first.get(code) !== file) return `${code} in "${first.get(code)}" and in "${file}"`;
      if (!first.has(code)) first.set(code, file);
    }
  }
  return null;
}

const monthsBack = (ym, n) => {
  const [y, m] = String(ym).slice(0, 7).split('-').map(Number);
  const idx = y * 12 + (m - 1) - n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
};

// THE MONTH-END COUNTS ON FILE, for the months the month-opens did not cover.
// One read of cims-hon's table for every month tried: it has no index on
// month, so a read per month would scan it each time. Only the part numbers
// the file's consumable rows carry are asked for, as one JSON parameter (a D1
// statement takes at most 100). NEVER THIS MONTH OR LATER: a month still
// running has no month-end count, and if one were ever written early, a file
// run the same day would match it and half a month would load.
export async function historyCounts(hon, { today, months = HISTORY_MONTHS, skip = [], parts = [] }) {
  const thisMonth = String(today).slice(0, 7);
  const rows = (await hon.prepare(
    `SELECT month, ship, part_number, on_hand FROM ${HISTORY_TABLE}
      WHERE month >= ?1 AND month < ?2 AND on_hand IS NOT NULL
        AND month NOT IN (SELECT value FROM json_each(?3))
        AND part_number IN (SELECT value FROM json_each(?4))`)
    .bind(monthsBack(thisMonth, months), thisMonth, JSON.stringify(skip), JSON.stringify(parts)).all()).results;
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.month)) by.set(r.month, []);
    by.get(r.month).push(r);
  }
  return [...by.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([month, counts]) => ({ month, counts }));
}

const closest = (list) => list.slice().sort((a, b) => (b.r.mapped || 0) - (a.r.mapped || 0) || (b.r.hits || 0) - (a.r.hits || 0))[0];

export async function ingestUsageExport(hon, books, { utils, tries = MONTH_OPENS_TRIED, today = new Date().toISOString().slice(0, 10) } = {}) {
  const twice = sameShipTwice(books);
  if (twice) {
    // Three causes, and the sheets alone do not say which: two months in one
    // mail, one file attached twice, or one brand's export saved under another
    // brand's name (1 Jan 2027, ingest_log 4797: AD, a Royal ship, in the file
    // named Celebrity). mailBack.js reads the part in brackets to name the
    // files to the sender; keep its shape.
    return { refused: `two files carry the same ship sheets (${twice}): two months in one email, one file sent twice, or one brand's export saved under another brand's name. One month per email. Nothing written.` };
  }
  const sheets = readSheets(books, utils);
  const dates = await monthOpenDates(hon, tries);

  // 1. The month-opens this Worker keeps: the newest months, every row scored.
  const tried = [];
  for (const d of dates) {
    const open = await monthOpenRows(hon, d);
    const month = monthClosedBy(d);
    tried.push({ date: d, month, r: buildLoad({ workbooks: books, monthOpen: open, month, utils, sheets }) });
  }
  let ok = tried.filter((t) => !t.r.refused)
    .sort((a, b) => b.r.mapped - a.r.mapped || b.r.hits - a.r.hits);

  // 2. No month-open matches: the month-end counts on file, consumables only.
  // A failure to read them is not a reason to refuse differently: the answer
  // is then the same "matches none" as before, and the log says why.
  let history = [];
  let historyNote = '';
  if (!ok.length) {
    const parts = [...new Set(sheets.rows.filter((r) => isConsumable(r.description)).map((r) => r.part_number))];
    try {
      const months = await historyCounts(hon, { today, skip: tried.map((t) => t.month), parts });
      history = months.map(({ month, counts }) => (
        { month, history: true, r: buildLoad({ workbooks: books, monthOpen: counts, month, utils, sheets, consumablesOnly: true }) }));
    } catch (e) {
      historyNote = ` (the month-end counts could not be read: ${String((e && e.message) || e).slice(0, 80)})`;
    }
    ok = history.filter((t) => !t.r.refused)
      .sort((a, b) => b.r.mapped - a.r.mapped || b.r.hits - a.r.hits);
  }

  if (!tried.length && !history.length) {
    return { refused: `no month-open count on file (weekly_obp_month_open is empty)${historyNote}` };
  }
  if (!ok.length) {
    const best = closest([...tried, ...history]);
    return {
      refused: `matches none of the month-opens ${dates.join(', ') || '(none on file)'}` +
        (history.length ? ` nor the month-end counts on file for ${history[history.length - 1].month} to ${history[0].month}` : historyNote) +
        `; closest ${best.month} (${best.r.mapped || 0} of ${best.r.sheets || 0} sheets): ${best.r.refused}`,
      report: best.r.report, skipped: best.r.skipped,
    };
  }
  if (ok.length > 1 && ok[0].r.mapped === ok[1].r.mapped && ok[0].r.hits === ok[1].r.hits) {
    return { refused: `matches ${ok[0].month} and ${ok[1].month} equally; not guessing which month it is` };
  }
  const pick = ok[0];
  if (!pick.r.rows) return { refused: `${pick.month}: sheets matched but no consumable rows with a usage figure`, report: pick.r.report };
  await hon.batch(pick.r.sql.map((s) => hon.prepare(s)));
  return {
    month: pick.month, open: pick.date || null, history: Boolean(pick.history), rows: pick.r.rows, repeated: pick.r.repeated, ships: pick.r.ships,
    mapped: pick.r.mapped, sheets: pick.r.sheets, bad: pick.r.bad, skipped: pick.r.skipped, report: pick.r.report,
  };
}

// One line for ingest_log. "Usage export REFUSED" is what the night check reads.
export function usageExportNote(r, files) {
  const f = ` | files: ${String(files || '').slice(0, 160)}`;
  if (r.refused) return `Usage export REFUSED: ${String(r.refused).slice(0, 300)}${f}`;
  return `Usage export: ${r.month} loaded, ${r.rows} rows for ${r.ships} ships ` +
    `(${r.mapped} of ${r.sheets} sheets matched ${r.history ? `the month-end count on file for ${r.month}` : `the ${r.open} count`})` +
    (r.bad && r.bad.length ? `; ${r.bad.length} rows had no usage figure` : '') +
    (r.repeated ? `; ${r.repeated} more rows repeated a part number in their sheet, both rows added` : '') + f;
}
