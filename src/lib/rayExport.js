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

export const CONSUMABLE = /TONER|PAPER|CARD STOCK|GLOSS|RADIANT/i;
export const NOT_CONSUMABLE = /FEED|ROLLER|KIT/i;
export const MIN_SHARE = 0.9;   // of a sheet's rows found aboard the ship, how many Endings must equal its count
export const MIN_SEEN = 5;      // a sheet matched on fewer rows than this is not matched at all
export const MIN_MAPPED = 0.9;  // of the sheets, how many must map before anything is written
export const MONTH_OPENS_TRIED = 3; // the mail-in tries this many of the newest month-opens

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
export function mapSheets(rows, monthOpen) {
  const open = new Map(monthOpen.map((r) => [`${r.ship}|${String(r.part_number).trim()}`, Number(r.on_hand)]));
  const ships = [...new Set(monthOpen.map((r) => r.ship))];
  const codes = [...new Set(rows.map((r) => `${r.file}|${r.code}`))];
  const result = new Map();
  const report = [];
  let hits = 0;
  for (const key of codes) {
    const rs = rows.filter((r) => `${r.file}|${r.code}` === key);
    const scored = ships.map((ship) => {
      let hit = 0, seen = 0;
      for (const r of rs) {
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
    report.push(`${key.replace('|', ' ')} -> ${ok ? best.ship : 'NOT MAPPED'} (${best ? `${best.hit}/${best.seen}` : '0/0'} endings equal the month-open, ${rs.length} rows${best && !ok ? `; best guess ${best.ship}` : ''})`);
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
export function buildLoad({ workbooks, monthOpen, month, utils, batch = 100 }) {
  if (!/^\d{4}-\d{2}$/.test(String(month))) return { refused: `month must be YYYY-MM, got ${month}` };
  if (!monthOpen.length) return { refused: 'the month-open file has no rows' };
  const { rows, skipped } = readSheets(workbooks, utils);
  if (!rows.length) return { refused: 'no rows read from the workbooks', skipped };
  const { map, report, hits } = mapSheets(rows, monthOpen);
  const mapped = [...map.values()].filter(Boolean).length;
  if (mapped / map.size < MIN_MAPPED) {
    return {
      refused: `${mapped} of ${map.size} sheets match the month-open. A complete month's Ending equals the next 1st's count; ` +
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
  const sql = [];
  for (let i = 0; i < out.length; i += batch) {
    sql.push('INSERT OR REPLACE INTO weekly_obp_consumption (ship, part_number, description, month, begin_qty, additions, end_qty, usage, source) VALUES\n' +
      out.slice(i, i + batch).map((v) => `(${v.map(q).join(',')})`).join(',\n') + ';');
  }
  return { sql, rows: out.length, ships: new Set(out.map((v) => v[0])).size, report, skipped, bad, mapped, sheets: map.size, hits };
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

export async function ingestUsageExport(hon, books, { utils, tries = MONTH_OPENS_TRIED } = {}) {
  const dates = await monthOpenDates(hon, tries);
  if (!dates.length) return { refused: 'no month-open count on file (weekly_obp_month_open is empty)' };

  const tried = [];
  for (const d of dates) {
    const open = await monthOpenRows(hon, d);
    const month = monthClosedBy(d);
    tried.push({ date: d, month, r: buildLoad({ workbooks: books, monthOpen: open, month, utils }) });
  }
  const ok = tried.filter((t) => !t.r.refused)
    .sort((a, b) => b.r.mapped - a.r.mapped || b.r.hits - a.r.hits);
  if (!ok.length) {
    const best = tried.slice().sort((a, b) => (b.r.mapped || 0) - (a.r.mapped || 0))[0];
    return {
      refused: `matches none of the month-opens ${dates.join(', ')}; closest ${best.month} ` +
        `(${best.r.mapped || 0} of ${best.r.sheets || 0} sheets): ${best.r.refused}`,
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
    month: pick.month, open: pick.date, rows: pick.r.rows, ships: pick.r.ships,
    mapped: pick.r.mapped, sheets: pick.r.sheets, bad: pick.r.bad, skipped: pick.r.skipped, report: pick.r.report,
  };
}

// One line for ingest_log. "Usage export REFUSED" is what the night check reads.
export function usageExportNote(r, files) {
  const f = ` | files: ${String(files || '').slice(0, 160)}`;
  if (r.refused) return `Usage export REFUSED: ${String(r.refused).slice(0, 300)}${f}`;
  return `Usage export: ${r.month} loaded, ${r.rows} rows for ${r.ships} ships ` +
    `(${r.mapped} of ${r.sheets} sheets matched the ${r.open} count)` +
    (r.bad && r.bad.length ? `; ${r.bad.length} rows had no usage figure` : '') + f;
}
