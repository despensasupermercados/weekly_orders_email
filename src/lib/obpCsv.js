// The OBP CSV exports, read straight from the email they arrive in.
//
// Three files are written from the OBP database every night at 04:00 UTC into
// SharePoint / OnboardPrintAdmin / Inventory Reporting / Exports:
//   onboardinventory.csv     what is aboard each ship
//   intransititems.csv       every open order line and the day it lands
//   acceptedorderdetails.csv receipts, every accepted order line since 2023.
//                            Stored for cims-hon (weekly_obp_order); this
//                            Worker does not read it.
// The Power Automate flow "HON — nightly OBP" (its mails are titled "OBP
// nightly") attaches them and mails them to obp-csv@cims.work, which routes
// here. Column names are the export's own,
// checked against the live files on 16 Sep 2026:
//   inventory: ShipName,UpdateDate,PartID,PartCategory,PartNumber,PartDescr,
//              PartsSortOrder,Quantity,PartPrice,Total Price,InventoryID,
//              CustomerName,Supplier
//   intransit: ShipName,OrdersID,PONumber,VendorInvoiceNumber,OrderDate,
//              PlacedBy,VoyageNum,ShipProvPort,ShipProvDate,PartID,PartCategory,
//              PartNumber,PartDescr,Quantity,PartPrice,Total Price,CustomerName,
//              Supplier
//   orders:    ShipName,Category,Supplier,Part Number,Description,Price,
//              AcceptedQuantity,ReceivedDate,VendorInvoice,PONumber
//              (checked against the live file on 13 Oct 2026: ~18k rows,
//              ReceivedDate "6/15/2024 12:00:00 AM", Price "1.1100")
// ShipProvDate is the landing date ("9/18/2026 12:00:00 AM"), the same fact
// obp_intransit.eta carries as an Excel serial.
//
// These tables are THIS WORKER'S. The obp_* mirror belongs to cims-hon and is
// never written here; obpSource.js decides which copy the readers use.

import { CSV_INVENTORY, CSV_INTRANSIT, CSV_ORDERS, CSV_CONSUMPTION } from './obpSource.js';
import { columnsOf } from './schema.js';

export const CSV_FILES = {
  inventory: 'onboardinventory.csv',
  intransit: 'intransititems.csv',
  orders: 'acceptedorderdetails.csv',
};

// A fleet-wide inventory export is ~3,500 rows. A file a tenth of that size is
// a truncated download or the wrong file, and writing it would make most of
// the fleet read as empty. Refuse, log, keep yesterday's copy.
export const MIN_INVENTORY_ROWS = 1000;
// The in-transit file is refused when it holds under this share of the last
// export's rows, once that export was at least the floor (1838-1893 rows a
// night for 48 ships in Dec 2026).
export const INTRANSIT_COLLAPSE_SHARE = 0.1;
export const INTRANSIT_COLLAPSE_FLOOR = 100;
export const KEEP_DAYS = 14;

// THE ORDERS FILE IS CUMULATIVE. Every snapshot carries every receipt since
// 2023, ~18k rows, so yesterday's snapshot is today's minus a few lines. Three
// days covers a missed mail; fourteen would be 250k rows of near-duplicates.
// It is also mailed twice a day with identical content (09:00 and 21:00 UTC,
// 12 Oct 2026); the second copy is recognised and not rewritten.
export const ORDERS_KEEP_DAYS = 3;
export const MIN_ORDER_ROWS = 1000;

// THE COUNT AT THE START OF EACH MONTH, KEPT FOR GOOD.
//
// OBP's own "Consumption Statistic" is Beginning (day 1) + Additions - Ending
// (last day), from OBP's own counts (requirements doc, OBP enhancements, Aug
// 2024). Our nightly CSV IS that count: the snapshot dated the 1st of a month
// matched Ray's OBP "Ending Inventory" for the month before on 44 of 44 rows
// (checked 12 Oct 2026). So OBP's consumption can be rebuilt from files this
// Worker already receives - but only if the 1st-of-month snapshot survives,
// and KEEP_DAYS deletes it after two weeks.
//
// The usage figure the runway uses today comes from cims-hon's monthly table,
// which is built from the stale workbook mirror; Silhouette's Radiant White read
// as 16 a month where OBP says 5 (Ray's review, 12 Oct 2026). This table is
// the clean replacement's foundation.
//
// The FIRST snapshot of each month is kept, with its real date. Normally that
// is the 1st; if the 1st's mail never came, the next one is kept and its date
// says so, rather than a reader assuming it was the 1st.
export const CSV_MONTH_OPEN = 'weekly_obp_month_open';

// A ZERO IS A CLAIM, A NULL IS AN ABSENCE. cims-hon found on 17 Sep 2026, by
// running both apps' readers over the same file, that this parser turned an
// absent Quantity into 0, and 0 is "stocked out, critical, today" for every
// item with a measured burn. A renamed column would have mailed 48 crews a
// fleet-wide false alarm without a single log line. So: the headers the
// mappers read MUST be present or the file is refused naming the column, an
// absent value is null and stays null all the way to the reader, and a file
// whose values are mostly absent - or sum to nothing - is refused too.
export const REQUIRED_HEADERS = {
  inventory: ['ShipName', 'PartNumber', 'Quantity', 'UpdateDate'],
  intransit: ['ShipName', 'PartNumber', 'Quantity', 'ShipProvDate'],
  orders: ['ShipName', 'Part Number', 'AcceptedQuantity', 'ReceivedDate'],
};
export const MAX_BLANK_SHARE = 0.2;

export function missingHeaders(rows, kind) {
  const have = new Set(rows.length ? Object.keys(rows[0]) : []);
  return (REQUIRED_HEADERS[kind] || []).filter((h) => !have.has(h));
}

// RFC 4180-ish: quoted fields, doubled quotes, CRLF or LF, a BOM if Excel put
// one there. Returns objects keyed by the header row, headers trimmed.
export function parseCsv(text) {
  const s = String(text || '').replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++; } else q = false;
      } else cell += ch;
    } else if (ch === '"') {
      q = true;
    } else if (ch === ',') {
      row.push(cell); cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      rows.push(row); row = [];
    } else cell += ch;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  const nonEmpty = rows.filter((r) => r.some((c) => String(c).trim() !== ''));
  if (!nonEmpty.length) return [];
  const head = nonEmpty[0].map((h) => String(h).trim());
  return nonEmpty.slice(1).map((r) => {
    const o = {};
    head.forEach((h, k) => { o[h] = r[k] == null ? '' : String(r[k]).trim(); });
    return o;
  });
}

// "9/18/2026 12:00:00 AM", "01/29/24  7:07:32 PM", "2026-09-18" -> ISO date.
// Anything else is null: a date we cannot read must never become a date we
// guessed.
export function usDate(s) {
  const t = String(s || '').trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (!m) return null;
  let y = Number(m[3]);
  if (y < 100) y += 2000;
  const mo = Number(m[1]);
  const d = Number(m[2]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// Absent -> null, never 0. "1,240" -> 1240 (the export writes thousands with a
// comma; Number('1,240') is NaN). "N/A" -> null. Pinned by cims-hon's
// obp_contract test and by test/obpCsv.test.mjs so the two readers cannot drift.
export const num = (v) => {
  if (v == null || v === '') return null;
  const t = typeof v === 'string' ? v.replace(/,/g, '').trim() : v;
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

// The three file names are the identity, nothing looser: "OBP" in a subject
// plus any .csv once routed an Azamara mail into this path and lost its MLS
// table (review, 17 Sep 2026). The subject is accepted for compatibility and
// ignored.
export function isObpCsvMail(names, _subject = '') {
  const n = String(names || '').toLowerCase();
  return Object.values(CSV_FILES).some((f) => n.includes(f)) || /click[^,]*\.csv/.test(n);
}

// THE CLICKS FILE (Miguel, 15 Oct 2026: "task the system to send a daily click table, mono and color, month-to-date, to
// obp-csv@cims.work every night"). Until the first real file arrived (19 Oct 2026) its columns were unknown, so it was
// KEPT as text here. It is now READ by obpClicks.js into weekly_obp_clicks; keepClicks is what keeps a file the reader
// refuses (a changed format), so it can be read and the reader fixed. The HR console's Score Card reads mono from the
// table (mono share of PRESS clicks over a contract).
export const CLICKS_RAW = 'weekly_obp_clicks_raw';
export const CLICKS_MAX_CHARS = 1500000; // under D1's row ceiling; a longer file is kept cut and says so
export const isClicksFile = (name) => /click/i.test(String(name || '')) && /\.csv$/i.test(String(name || ''));
export const CLICKS_RAW_DDL = `CREATE TABLE IF NOT EXISTS ${CLICKS_RAW} (id INTEGER PRIMARY KEY AUTOINCREMENT, received_at TEXT NOT NULL, filename TEXT NOT NULL, chars INTEGER NOT NULL, truncated INTEGER NOT NULL DEFAULT 0, header TEXT, line_count INTEGER, text TEXT NOT NULL)`;
export async function keepClicks(hon, attachments, receivedAt) {
  const files = (attachments || []).filter((a) => isClicksFile(a.filename));
  if (!files.length) return { kept: [] };
  await hon.prepare(CLICKS_RAW_DDL).run();
  const kept = [];
  for (const a of files) {
    const t = textOf(a);
    const cut = t.length > CLICKS_MAX_CHARS;
    const body = cut ? t.slice(0, CLICKS_MAX_CHARS) : t;
    const header = (t.split(/\r?\n/, 1)[0] || '').slice(0, 1000);
    const lines = t ? t.split(/\r?\n/).filter((l) => l.trim()).length : 0;
    await hon.prepare(`INSERT INTO ${CLICKS_RAW} (received_at, filename, chars, truncated, header, line_count, text) VALUES (?,?,?,?,?,?,?)`)
      .bind(receivedAt, String(a.filename), t.length, cut ? 1 : 0, header, lines, body).run();
    kept.push({ filename: a.filename, lines, chars: t.length, truncated: cut, header });
  }
  return { kept };
}

export function mapInventory(rows, snapshotDate) {
  return rows
    .map((r) => ({
      ship: r.ShipName,
      part_number: r.PartNumber,
      description: r.PartDescr || null,
      category: r.PartCategory || null,
      on_hand: num(r.Quantity),
      update_date: usDate(r.UpdateDate),
      snapshot_date: snapshotDate,
    }))
    .filter((r) => r.ship && r.part_number);
}

// TWO ROWS FOR ONE (ship, part) IN THE EXPORT. The 28 Dec 2026 file had six
// such pairs (3825 rows, 3819 keys) and the table's primary key kept whichever
// came last in the file. Miguel, 29 Dec 2026: the row the ship last updated
// wins (UpdateDate), the last in the file on a tie, and every pair is named
// in the log so the next export shows what they are. Not summed: a second
// record is as likely a stale re-entry of the same stock as a second
// location, and a doubled count hides a stockout.
export function collapseInventory(rows) {
  const by = new Map();
  for (const r of rows) {
    const k = `${r.ship}|${r.part_number}`;
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(r);
  }
  const kept = [];
  const pairs = [];
  for (const group of by.values()) {
    if (group.length === 1) { kept.push(group[0]); continue; }
    let win = group[0];
    for (const r of group) if ((r.update_date || '') >= (win.update_date || '')) win = r;
    kept.push(win);
    const d = (r) => `${r.on_hand ?? '?'} on ${r.update_date || 'no date'}`;
    pairs.push(`${win.ship} ${win.part_number}: kept ${d(win)}, dropped ${group.filter((r) => r !== win).map(d).join(', ')}`);
  }
  return { rows: kept, pairs };
}

export function mapIntransit(rows, snapshotDate) {
  return rows
    .map((r) => ({
      ship: r.ShipName,
      part_number: r.PartNumber,
      description: r.PartDescr || null,
      qty: num(r.Quantity),
      po_number: r.PONumber || null,
      vendor_invoice: r.VendorInvoiceNumber || null,
      voyage: r.VoyageNum || null,
      port: r.ShipProvPort || null,
      eta_date: usDate(r.ShipProvDate),
      order_date: usDate(r.OrderDate),
      snapshot_date: snapshotDate,
    }))
    .filter((r) => r.ship && r.part_number);
}

export function mapOrders(rows, snapshotDate) {
  return rows
    .map((r) => ({
      ship: r.ShipName,
      category: r.Category || null,
      supplier: r.Supplier || null,
      part_number: r['Part Number'],
      description: r.Description || null,
      price: num(r.Price),
      accepted_qty: num(r.AcceptedQuantity),
      received_date: usDate(r.ReceivedDate),
      vendor_invoice: r.VendorInvoice || null,
      po_number: r.PONumber || null,
      snapshot_date: snapshotDate,
    }))
    .filter((r) => r.ship && r.part_number);
}

export const DDL = [
  // source: 'csv' for a row from the export, 'mirror-fill' for a ship the
  // export did not cover, copied from the workbook mirror so that ship keeps
  // its best-known figures instead of reading as empty. See fillFromMirror.
  `CREATE TABLE IF NOT EXISTS ${CSV_INVENTORY} (
     ship TEXT NOT NULL, part_number TEXT NOT NULL, description TEXT, category TEXT,
     on_hand REAL, update_date TEXT, snapshot_date TEXT NOT NULL, source TEXT,
     PRIMARY KEY (ship, part_number, snapshot_date))`,
  `CREATE TABLE IF NOT EXISTS ${CSV_INTRANSIT} (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     ship TEXT NOT NULL, part_number TEXT NOT NULL, description TEXT, qty REAL,
     po_number TEXT, vendor_invoice TEXT, voyage TEXT, port TEXT,
     eta_date TEXT, order_date TEXT, snapshot_date TEXT NOT NULL, source TEXT)`,
  `CREATE INDEX IF NOT EXISTS ${CSV_INTRANSIT}_snap ON ${CSV_INTRANSIT} (snapshot_date, ship)`,
  `CREATE TABLE IF NOT EXISTS ${CSV_ORDERS} (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     ship TEXT NOT NULL, category TEXT, supplier TEXT, part_number TEXT NOT NULL,
     description TEXT, price REAL, accepted_qty REAL, received_date TEXT,
     vendor_invoice TEXT, po_number TEXT, snapshot_date TEXT NOT NULL, source TEXT)`,
  `CREATE INDEX IF NOT EXISTS ${CSV_ORDERS}_snap ON ${CSV_ORDERS} (snapshot_date, ship)`,
  `CREATE TABLE IF NOT EXISTS ${CSV_CONSUMPTION} (
     ship TEXT NOT NULL, part_number TEXT NOT NULL, description TEXT, month TEXT NOT NULL,
     begin_qty REAL, additions REAL, end_qty REAL, usage REAL NOT NULL,
     source TEXT, loaded_at TEXT NOT NULL DEFAULT (datetime('now')),
     PRIMARY KEY (ship, part_number, month))`,
  `CREATE TABLE IF NOT EXISTS ${CSV_MONTH_OPEN} (
     ship TEXT NOT NULL, part_number TEXT NOT NULL, description TEXT,
     on_hand REAL, update_date TEXT, snapshot_date TEXT NOT NULL,
     kept_at TEXT NOT NULL DEFAULT (datetime('now')),
     PRIMARY KEY (ship, part_number, snapshot_date))`,
];

// Copy today's export rows into CSV_MONTH_OPEN for every SHIP that has no
// opening count for this month yet. Export rows only (source 'csv'): a
// mirror-fill row is the stale workbook's figure, not OBP's count. Returns
// the number of rows kept (0 when every ship in the file already has its
// opening count for the month).
// PER SHIP, NOT PER MONTH. Kept once per month, a 1st-of-month file cut to 24
// ships by the connector would have left the other 28 with no opening count
// for the month, for good, and the log would have said nothing (audit, 28 Dec
// 2026). A ship first seen on the 2nd keeps its row under the 2nd: readers
// take the month-open by month (substr(snapshot_date, 1, 7)), not by one date.
async function keepMonthOpen(hon, today) {
  const month = String(today).slice(0, 7);
  const r = await hon.prepare(
    `INSERT OR IGNORE INTO ${CSV_MONTH_OPEN} (ship, part_number, description, on_hand, update_date, snapshot_date)
     SELECT ship, part_number, description, on_hand, update_date, snapshot_date
       FROM ${CSV_INVENTORY} WHERE snapshot_date = ?1 AND source = 'csv'
        AND ship NOT IN (SELECT DISTINCT ship FROM ${CSV_MONTH_OPEN} WHERE substr(snapshot_date, 1, 7) = ?2)`).bind(today, month).run();
  return Number((r && r.meta && r.meta.changes) ?? (r && r.changes) ?? 0);
}

export async function ensureTables(hon) {
  for (const sql of DDL) await hon.prepare(sql).run();
}

// D1 has batch(); the SQLite stand-in in the tests may not. Either way every
// statement runs, and a missing batch() is not a reason to write nothing.
async function runAll(hon, stmts) {
  if (!stmts.length) return;
  if (typeof hon.batch === 'function') {
    for (let i = 0; i < stmts.length; i += 50) await hon.batch(stmts.slice(i, i + 50));
  } else {
    for (const s of stmts) await s.run();
  }
}

// `expected` is the row count a complete write leaves: the records, or fewer
// when INSERT OR REPLACE collapses duplicate keys (the inventory export carried
// 3825 rows for 3819 (ship, part) pairs on 28 Dec 2026).
async function replaceSnapshot(hon, table, records, snapshotDate, cols, expected = records.length) {
  await hon.prepare(`DELETE FROM ${table} WHERE snapshot_date = ?`).bind(snapshotDate).run();
  const ph = cols.map(() => '?').join(',');
  const ins = hon.prepare(`INSERT OR REPLACE INTO ${table} (${cols.join(',')}) VALUES (${ph})`);
  // A WRITE THAT DIES PARTWAY LEAVES A SHORT SNAPSHOT THAT READS AS THE
  // NEWEST: 100 of 1200 rows, and every ship not in them "has nothing aboard"
  // (audit, 28 Dec 2026; the orders table had this guard, these two did not).
  // Count it; if short, remove it so readers keep yesterday's whole one.
  let failure = null;
  try { await runAll(hon, records.map((r) => ins.bind(...cols.map((c) => r[c] ?? null)))); }
  catch (e) { failure = e; }
  const got = await hon.prepare(`SELECT COUNT(*) n FROM ${table} WHERE snapshot_date = ?`).bind(snapshotDate).first();
  if (Number(got && got.n) !== expected) {
    await hon.prepare(`DELETE FROM ${table} WHERE snapshot_date = ?`).bind(snapshotDate).run();
    throw new Error(`${table}: wrote ${Number(got && got.n)} of ${expected} rows${failure ? ` (${String(failure.message || failure)})` : ''}, snapshot ${snapshotDate} removed`);
  }
  if (failure) throw failure;
  await hon.prepare(`DELETE FROM ${table} WHERE snapshot_date < date(?, '-${KEEP_DAYS} day')`).bind(snapshotDate).run();
}

// Best effort after a failed write: today's rows for this table must not be
// read as the newest snapshot. Yesterday's whole one stays.
async function dropSnapshot(hon, table, snapshotDate) {
  try { await hon.prepare(`DELETE FROM ${table} WHERE snapshot_date = ?`).bind(snapshotDate).run(); } catch (_) { /* said in refused already */ }
}

// 18k rows one statement each is 360 round trips; several rows per INSERT cut
// that eightfold. D1 caps bound parameters at 100 per statement, so the rows
// per statement follow from the column count.
async function replaceSnapshotWide(hon, table, records, snapshotDate, cols, keepDays) {
  await hon.prepare(`DELETE FROM ${table} WHERE snapshot_date = ?`).bind(snapshotDate).run();
  const per = Math.max(1, Math.floor(100 / cols.length));
  const stmts = [];
  for (let i = 0; i < records.length; i += per) {
    const chunk = records.slice(i, i + per);
    const ph = chunk.map(() => `(${cols.map(() => '?').join(',')})`).join(',');
    stmts.push(hon.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES ${ph}`)
      .bind(...chunk.flatMap((r) => cols.map((c) => r[c] ?? null))));
  }
  // A write that dies partway leaves a short snapshot that would read as the
  // newest. Count it; if short, remove it so readers keep yesterday's whole one.
  let failure = null;
  try { await runAll(hon, stmts); }
  catch (e) { failure = e; }
  const got = await hon.prepare(`SELECT COUNT(*) n FROM ${table} WHERE snapshot_date = ?`).bind(snapshotDate).first();
  if (Number(got && got.n) !== records.length) {
    await hon.prepare(`DELETE FROM ${table} WHERE snapshot_date = ?`).bind(snapshotDate).run();
    throw new Error(`${table}: wrote ${Number(got && got.n)} of ${records.length} rows${failure ? ` (${String(failure.message || failure)})` : ''}, snapshot ${snapshotDate} removed`);
  }
  if (failure) throw failure;
  await hon.prepare(`DELETE FROM ${table} WHERE snapshot_date < date(?, '-${keepDays} day')`).bind(snapshotDate).run();
}

const ORD_COLS = ['ship', 'category', 'supplier', 'part_number', 'description', 'price', 'accepted_qty', 'received_date', 'vendor_invoice', 'po_number', 'snapshot_date', 'source'];

// Same guards as the other two files: a renamed column, a short file, or
// unreadable quantities or dates are refused by name and yesterday's copy stays.
async function ingestOrders(hon, file, today, out) {
  const raw = parseCsv(textOf(file));
  const rows = mapOrders(raw, today).map((r) => ({ ...r, source: 'csv' }));
  const miss = missingHeaders(raw, 'orders');
  const blank = rows.filter((r) => r.accepted_qty == null).length;
  const dated = rows.filter((r) => r.received_date).length;
  if (miss.length) {
    out.refused.push(`${CSV_FILES.orders}: column(s) ${miss.join(', ')} not in the header - the export format changed, not written`);
    return;
  }
  if (rows.length < MIN_ORDER_ROWS) {
    out.refused.push(`${CSV_FILES.orders} parsed to ${rows.length} rows, below ${MIN_ORDER_ROWS} - not the full export, not written`);
    return;
  }
  if (blank > rows.length * MAX_BLANK_SHARE) {
    out.refused.push(`${CSV_FILES.orders}: AcceptedQuantity unreadable on ${blank} of ${rows.length} rows - not written`);
    return;
  }
  if (dated < rows.length / 2) {
    out.refused.push(`${CSV_FILES.orders}: only ${dated} of ${rows.length} rows carry a readable ReceivedDate - the export format may have changed, not written`);
    return;
  }
  const total = rows.reduce((a, r) => a + (r.accepted_qty || 0), 0);
  const have = await hon.prepare(
    `SELECT COUNT(*) n, SUM(accepted_qty) s FROM ${CSV_ORDERS} WHERE snapshot_date = ?`).bind(today).first();
  if (have && Number(have.n) === rows.length && Number(have.s) === total) {
    out.orders = rows.length;
    out.orders_unchanged = true;
    return;
  }
  await replaceSnapshotWide(hon, CSV_ORDERS, rows, today, ORD_COLS, ORDERS_KEEP_DAYS);
  out.orders = rows.length;
  out.orders_newest_received = rows.reduce((m, r) => (r.received_date && r.received_date > m ? r.received_date : m), '');
}

const INV_COLS = ['ship', 'part_number', 'description', 'category', 'on_hand', 'update_date', 'snapshot_date', 'source'];
const TR_COLS = ['ship', 'part_number', 'description', 'qty', 'po_number', 'vendor_invoice', 'voyage', 'port', 'eta_date', 'order_date', 'snapshot_date', 'source'];

// A SHIP THE EXPORT DID NOT COVER KEEPS ITS MIRROR FIGURES. The readers pick
// the CSV table by snapshot date for the whole fleet, so a snapshot that
// carries half the ships would make the other half read as nothing aboard
// and nothing coming - a false stockout for every one of them. Every ship
// absent from the snapshot is copied in from the mirror's latest snapshot,
// marked 'mirror-fill'. On a complete export this writes nothing. On 16 Sep
// 2026 it is what made a half-file (the connector cuts at 200,000 characters)
// worth loading at all: 22 ships fresh, the rest as good as before.
// ONLY THE TABLE THAT WAS WRITTEN THIS RUN IS FILLED. A mail with the
// inventory file but a missing or refused in-transit file used to fill the
// in-transit table for EVERY ship from the stale mirror, re-stamped today, so
// the readers dropped yesterday's real CSV lines for the frozen ones (review,
// 17 Sep 2026). And a ship that IS in the export but has nothing in transit
// is not "uncovered": coverage is the inventory file's ship set when it was
// written, not the in-transit file's.
export async function fillFromMirror(hon, snapshotDate, wrote = { inventory: true, intransit: true }) {
  // The mirror's optional columns are cims-hon's to name; read them only if
  // they exist rather than fail the whole fill over a description.
  const col = (cols, name) => (cols && cols.has(name) ? `m.${name}` : 'NULL');
  const ic = await columnsOf(hon, 'obp_inventory');
  const tc = await columnsOf(hon, 'obp_intransit');
  if (!ic || !tc) return { inventory: 0, intransit: 0, reason: 'mirror tables not found' };
  const inv = !wrote.inventory ? null : await hon.prepare(
    `INSERT OR REPLACE INTO ${CSV_INVENTORY} (ship, part_number, description, category, on_hand, update_date, snapshot_date, source)
     SELECT m.ship, m.part_number, ${col(ic, 'description')}, ${col(ic, 'category')}, m.on_hand, NULL, ?1, 'mirror-fill'
       FROM obp_inventory m
      WHERE m.snapshot_date = (SELECT MAX(snapshot_date) FROM obp_inventory)
        AND m.ship NOT IN (SELECT DISTINCT ship FROM ${CSV_INVENTORY} WHERE snapshot_date = ?1)`).bind(snapshotDate).run();
  const tr = !wrote.intransit ? null : await hon.prepare(
    `INSERT INTO ${CSV_INTRANSIT} (ship, part_number, description, qty, po_number, vendor_invoice, voyage, port, eta_date, order_date, snapshot_date, source)
     SELECT m.ship, m.part_number, ${col(tc, 'description')}, m.qty, ${col(tc, 'po_number')}, ${col(tc, 'vendor_invoice')}, NULL, NULL,
            CASE WHEN m.eta GLOB '[0-9]*' THEN date('1899-12-30', '+' || CAST(m.eta AS INTEGER) || ' days') END,
            NULL, ?1, 'mirror-fill'
       FROM obp_intransit m
      WHERE m.snapshot_date = (SELECT MAX(snapshot_date) FROM obp_intransit)
        -- covered by the export in EITHER file: keyed on the inventory file
        -- alone, a ship present only in the in-transit file got the mirror's
        -- lines ADDED to its real ones (review, 18 Sep 2026)
        AND m.ship NOT IN (SELECT DISTINCT ship FROM ${CSV_INVENTORY} WHERE snapshot_date = ?1 AND source = 'csv')
        AND m.ship NOT IN (SELECT DISTINCT ship FROM ${CSV_INTRANSIT} WHERE snapshot_date = ?1 AND source = 'csv')`).bind(snapshotDate).run();
  const n = (r) => (r && r.meta && typeof r.meta.changes === 'number') ? r.meta.changes : (r && typeof r.changes === 'number' ? r.changes : null);
  return { inventory: n(inv), intransit: n(tr) };
}

export const textOf = (a) => {
  if (a.content && a.content.length) return a.content;
  if (a.bytes) return new TextDecoder('utf-8').decode(a.bytes);
  return '';
};

// attachments: [{ filename, content, bytes }] from mime.attachmentsOf.
// Returns what was written and, per file, why anything was refused. A file
// that is missing from the mail is simply not written - yesterday's copy stays.
export async function ingestObpCsv(hon, attachments, today) {
  const byName = new Map();
  for (const a of attachments || []) byName.set(String(a.filename || '').toLowerCase(), a);
  const out = { inventory: 0, intransit: 0, orders: 0, refused: [], seen: [...byName.keys()] };

  const inv = byName.get(CSV_FILES.inventory);
  const tr = byName.get(CSV_FILES.intransit);
  const ord = byName.get(CSV_FILES.orders);
  if (!inv && !tr && !ord) {
    out.refused.push(`none of ${Object.values(CSV_FILES).join(', ')} attached`);
    return out;
  }
  await ensureTables(hon);

  // EACH FILE FENCED. A throw from one file (D1 overloaded mid-write) used to
  // escape email() as a bounce to Power Automate and stop the other files in
  // the same mail from being read (audit, 28 Dec 2026). Now it is named in
  // `refused`, today's partial rows are dropped, and the next file is read.
  if (inv) try {
    const raw = parseCsv(textOf(inv));
    const filed = mapInventory(raw, today).map((r) => ({ ...r, source: 'csv' }));
    const dup = collapseInventory(filed);
    const rows = dup.rows;
    const miss = missingHeaders(raw, 'inventory');
    const blank = rows.filter((r) => r.on_hand == null).length;
    const total = rows.reduce((a, r) => a + (r.on_hand || 0), 0);
    // The rows a complete write leaves: one per (ship, part) under the PRIMARY KEY.
    const keys = new Set(rows.map((r) => `${r.ship}|${r.part_number}`)).size;
    if (miss.length) {
      out.refused.push(`${CSV_FILES.inventory}: column(s) ${miss.join(', ')} not in the header - the export format changed, not written`);
    } else if (rows.length < MIN_INVENTORY_ROWS) {
      out.refused.push(`${CSV_FILES.inventory} parsed to ${rows.length} rows, below ${MIN_INVENTORY_ROWS} - not a fleet-wide export, not written`);
    } else if (blank > rows.length * MAX_BLANK_SHARE) {
      out.refused.push(`${CSV_FILES.inventory}: Quantity unreadable on ${blank} of ${rows.length} rows - not written`);
    } else if (total === 0) {
      out.refused.push(`${CSV_FILES.inventory}: every Quantity is 0 or blank across ${rows.length} rows - not a real inventory, not written`);
    } else {
      await replaceSnapshot(hon, CSV_INVENTORY, rows, today, INV_COLS, keys);
      // Never let keeping the month's opening count cost the day's ingest.
      try {
        const kept = await keepMonthOpen(hon, today);
        if (kept) out.month_open = kept;
      } catch (e) { out.refused.push(`month-open copy threw: ${String((e && e.message) || e)}`); }
      out.inventory = filed.length;
      // Two rows for one (ship, part): the newest UpdateDate was kept
      // (collapseInventory); the file's count is logged, so say how many rows
      // that lost and which they were.
      if (dup.pairs.length) { out.inventory_duplicates = filed.length - rows.length; out.inventory_duplicate_keys = dup.pairs; }
      out.inventory_ships = new Set(rows.map((r) => r.ship)).size;
      out.inventory_newest_update = rows.reduce((m, r) => (r.update_date && r.update_date > m ? r.update_date : m), '');
    }
  } catch (e) {
    out.refused.push(`${CSV_FILES.inventory} threw: ${String((e && e.message) || e)}`);
    await dropSnapshot(hon, CSV_INVENTORY, today);
  }
  if (tr) try {
    const rawTr = parseCsv(textOf(tr));
    const rows = mapIntransit(rawTr, today).map((r) => ({ ...r, source: 'csv' }));
    const dated = rows.filter((r) => r.eta_date);
    const missTr = missingHeaders(rawTr, 'intransit');
    // A FLEET FILE THAT COLLAPSED. The in-transit export has no fixed size, so
    // it is judged against the last export: one row where there were 600
    // yesterday is a cut file, not an empty pipeline (audit, 28 Dec 2026).
    const prev = await hon.prepare(
      `SELECT COUNT(*) n FROM ${CSV_INTRANSIT} WHERE source = 'csv'
          AND snapshot_date = (SELECT MAX(snapshot_date) FROM ${CSV_INTRANSIT} WHERE snapshot_date < ?1 AND source = 'csv')`).bind(today).first();
    const prevN = Number(prev && prev.n) || 0;
    if (missTr.length) {
      out.refused.push(`${CSV_FILES.intransit}: column(s) ${missTr.join(', ')} not in the header - the export format changed, not written`);
    } else if (!rows.length) {
      out.refused.push(`${CSV_FILES.intransit} parsed to 0 rows - not written`);
    } else if (prevN >= INTRANSIT_COLLAPSE_FLOOR && rows.length < prevN * INTRANSIT_COLLAPSE_SHARE) {
      out.refused.push(`${CSV_FILES.intransit} parsed to ${rows.length} rows against ${prevN} in the last export - a cut file, not written`);
    } else if (dated.length < rows.length / 2) {
      out.refused.push(`${CSV_FILES.intransit}: only ${dated.length} of ${rows.length} rows carry a readable ShipProvDate - the export format may have changed, not written`);
    } else {
      await replaceSnapshot(hon, CSV_INTRANSIT, rows, today, TR_COLS);
      out.intransit = rows.length;
      out.intransit_undated = rows.length - dated.length;
    }
  } catch (e) {
    out.refused.push(`${CSV_FILES.intransit} threw: ${String((e && e.message) || e)}`);
    await dropSnapshot(hon, CSV_INTRANSIT, today);
  }
  // Orders last, and fenced: a bad receipts file must never cost the stock
  // figures the Monday email is built from. No mirror fill - the mirror's
  // orders are the stale workbook's, the copy this table exists to replace.
  if (ord) {
    try { await ingestOrders(hon, ord, today, out); }
    catch (e) { out.refused.push(`${CSV_FILES.orders} threw: ${String((e && e.message) || e)}`); }
  }
  if (out.inventory || out.intransit) {
    try { out.filled = await fillFromMirror(hon, today, { inventory: Boolean(out.inventory), intransit: Boolean(out.intransit) }); }
    catch (e) { out.refused.push(`mirror fill threw: ${String((e && e.message) || e)}`); }
  }
  return out;
}
