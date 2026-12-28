// node test/audit28decDb.test.mjs
//
// THE 28 DEC 2026 LOGIC AUDIT, the database half: the REAL queries and writes
// against SQLite, with a D1-shaped stand-in. Each block pins one fault proved
// by running the code; revert its fix and the block fails.

import assert from 'node:assert';
process.emitWarning = () => {};
const { DatabaseSync } = await import('node:sqlite');
const { DDL, ingestObpCsv, CSV_FILES, MIN_INVENTORY_ROWS, CSV_MONTH_OPEN, INTRANSIT_COLLAPSE_FLOOR } = await import('../src/lib/obpCsv.js');
const { CSV_INVENTORY, CSV_INTRANSIT, obpSource } = await import('../src/lib/obpSource.js');
const { fleetRunway } = await import('../src/lib/runwayDb.js');
const { unscheduledGaps } = await import('../src/lib/fallback.js');
const { saveAzamara, ROWS_PER_INSERT } = await import('../src/lib/azamaraMls.js');
const { monthOpenDates, monthOpenRows } = await import('../src/lib/rayExport.js');

// D1's shape over SQLite. batch() runs its statements in one transaction and
// rolls back on a throw, as D1 does.
function d1(db) {
  const make = (sql, binds) => ({
    sql, binds,
    bind(...a) { return make(sql, a); },
    async all() { return { results: db.prepare(sql).all(...binds) }; },
    async first() { return db.prepare(sql).get(...binds) ?? null; },
    async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: r.changes } }; },
  });
  return {
    prepare(sql) { return make(sql, []); },
    async batch(stmts) {
      db.exec('BEGIN');
      try { for (const s of stmts) await s.run(); db.exec('COMMIT'); }
      catch (e) { db.exec('ROLLBACK'); throw e; }
      return [];
    },
  };
}
function fresh() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE consumption_snapshot (ship TEXT, part_number TEXT, month TEXT, on_hand REAL, receipts REAL);
    CREATE TABLE par (scope TEXT, ship TEXT, brand TEXT, part_number TEXT, description TEXT, category TEXT, model TEXT, par_qty REAL, sku TEXT, source TEXT);
    CREATE TABLE schedule_order (id INTEGER PRIMARY KEY AUTOINCREMENT, ship TEXT, voyage TEXT, mot TEXT, cadence TEXT, loading_port TEXT, loading_delivery_date TEXT,
      total_lead_days INTEGER, due_date TEXT, must_be_in_ct_by TEXT, status TEXT, source TEXT, po_number TEXT, po_state TEXT, date_changed INTEGER);
    CREATE TABLE obp_inventory (ship TEXT, part_number TEXT, on_hand REAL, snapshot_date TEXT);
    CREATE TABLE obp_intransit (ship TEXT, part_number TEXT, eta TEXT, qty REAL, snapshot_date TEXT);
  `);
  for (const sql of DDL) db.exec(sql);
  return { db, hon: d1(db) };
}
const INV_HEAD = 'ShipName,UpdateDate,PartID,PartCategory,PartNumber,PartDescr,PartsSortOrder,Quantity,PartPrice,Total Price,InventoryID,CustomerName,Supplier';
const invLine = (ship, part, qty, invId = 371) => `${ship},09/15/26 7:07:32 PM,39,Parts,${part},DESC,38,${qty},4.81,19.24,${invId},Royal Caribbean,Konica`;
const TR_HEAD = 'ShipName,OrdersID,PONumber,VendorInvoiceNumber,OrderDate,PlacedBy,VoyageNum,ShipProvPort,ShipProvDate,PartID,PartCategory,PartNumber,PartDescr,Quantity,PartPrice,Total Price,CustomerName,Supplier';
const trLine = (ship, part) => `${ship},6085,PO1,526,08/24/26 7:36:11 AM,K,V1,PORT,12/20/2026 12:00:00 AM,2,Parts,${part},D,6,76,383,RC,`;

// ---- runwayDb.js: the walk reaches the end of the open order's cycle ----
{
  const today = '2026-12-28';
  const { db, hon } = fresh();
  // Journey TN619C: 22 aboard, 5 a month, so empty about 9 May. The order due
  // 5 Jan lands 10 Mar (San Antonio); the next landing is 11 Jun. The empty day
  // is inside that cycle and 132 days out, past a 120-day horizon.
  for (const [m, r] of [['2026-07', 0], ['2026-08', 5], ['2026-09', 5], ['2026-10', 5], ['2026-11', 5]]) db.prepare('INSERT INTO consumption_snapshot VALUES (?,?,?,?,?)').run('Journey', 'A3VX430', m, 50, r);
  db.prepare('INSERT INTO par (scope, ship, brand, part_number, description, par_qty) VALUES (?,?,?,?,?,?)').run('ship', 'Journey', 'Azamara', 'A3VX430', 'TN619C CYAN TONER', 8);
  db.prepare("INSERT INTO weekly_obp_inventory (ship, part_number, description, on_hand, snapshot_date, source) VALUES ('Journey', 'A3VX430', 'TN619C CYAN TONER', 22, ?, 'csv')").run(today);
  const sched = (port, lands, due) => db.prepare("INSERT INTO schedule_order (ship, voyage, mot, loading_port, loading_delivery_date, due_date, source, po_state) VALUES ('Journey', NULL, 'AZAMARA BWS', ?, ?, ?, 'test', 'none')").run(port, lands, due);
  sched('San Antonio', '2027-03-10', '2027-01-05');
  sched('Miami', '2027-06-11', '2027-05-10');
  db.prepare("INSERT INTO weekly_obp_intransit (ship, part_number, qty, eta_date, snapshot_date, source) VALUES ('Elsewhere', 'X', 1, '2027-04-01', ?, 'csv')").run(today);
  const r = await fleetRunway(hon, today);
  assert.equal(r.ran, true, r.reason);
  const f = r.findings.find((x) => x.ship === 'Journey');
  assert.ok(f, `the cyan is a finding on 28 Dec: ${JSON.stringify(r.findings)}`);
  assert.equal(f.stockout, '2027-05-09');
  assert.equal(f.order_due, '2027-01-05', 'carried by the order still open');
  assert.ok(f.add_qty > 0, `with a quantity: ${f.add_basis}`);
  console.log('ok - runwayDb: a dry day 132 days out, inside the open order\'s cycle, is found (the horizon follows the cycle)');
}

// ---- runwayDb.js: a negative last month is no figure; the average is planned on ----
{
  const today = '2026-12-28';
  const { db, hon } = fresh();
  for (const [m, r] of [['2026-07', 0], ['2026-08', 6], ['2026-09', 6], ['2026-10', 6], ['2026-11', 6]]) db.prepare('INSERT INTO consumption_snapshot VALUES (?,?,?,?,?)').run('Vision', 'AF1R130', m, 50, r);
  // Ray's export for November says -3 (a miscount written as usage).
  db.prepare("INSERT INTO weekly_obp_consumption (ship, part_number, description, month, usage, source) VALUES ('Vision', 'AF1R130', 'TN634K BLACK TONER', '2026-11', -3, 'ray-export')").run();
  db.prepare('INSERT INTO par (scope, ship, brand, part_number, description, par_qty) VALUES (?,?,?,?,?,?)').run('ship', 'Vision', 'Royal', 'AF1R130', 'TN634K BLACK TONER', 8);
  db.prepare("INSERT INTO weekly_obp_inventory (ship, part_number, description, on_hand, snapshot_date, source) VALUES ('Vision', 'AF1R130', 'TN634K BLACK TONER', 2, ?, 'csv')").run(today);
  db.prepare("INSERT INTO schedule_order (ship, voyage, mot, loading_port, loading_delivery_date, due_date, source) VALUES ('Vision', 'V1', 'HOTEL - BIWEEKLY HOTEL', 'MIAMI', '2027-01-13', '2026-12-30', 'test')").run();
  db.prepare("INSERT INTO schedule_order (ship, voyage, mot, loading_port, loading_delivery_date, due_date, source) VALUES ('Vision', 'V2', 'HOTEL - BIWEEKLY HOTEL', 'MIAMI', '2027-02-10', '2027-01-27', 'test')").run();
  db.prepare("INSERT INTO weekly_obp_intransit (ship, part_number, qty, eta_date, snapshot_date, source) VALUES ('Elsewhere', 'X', 1, '2027-04-01', ?, 'csv')").run(today);
  const r = await fleetRunway(hon, today);
  assert.equal(r.ran, true, r.reason);
  const f = r.findings.find((x) => x.ship === 'Vision');
  assert.ok(f, `the item is judged, not dropped for a rate of -3: ${JSON.stringify(r.findings)} ${JSON.stringify(r.unread)}`);
  assert.ok(f.rate > 0 && Math.abs(f.rate - 6) < 0.01, `planned on the average, 6: ${f.rate} (last ${f.rate_last})`);
  console.log('ok - runwayDb: a negative last month falls back to the average instead of hiding the item');
}

// ---- fallback.js: one NULL ship in schedule_order does not blank the gap check ----
{
  const TODAY = '2026-12-28';
  const { db, hon } = fresh();
  db.prepare("INSERT INTO schedule_order (ship, voyage, mot, loading_delivery_date, due_date, source) VALUES ('Allure', 'V1', 'HOTEL - BIWEEKLY HOTEL', '2027-01-20', '2027-01-10', 'test')").run();
  db.prepare("INSERT INTO schedule_order (ship, voyage, mot, loading_delivery_date, due_date, source) VALUES (NULL, 'V9', 'HOTEL - BIWEEKLY HOTEL', '2027-01-26', '2027-01-12', 'test')").run();
  for (const eta of ['2027-01-05', '2027-02-02', '2027-02-25', '2027-04-30']) db.prepare("INSERT INTO weekly_obp_intransit (ship, part_number, qty, eta_date, snapshot_date, source) VALUES ('Navigator', 'A3VX330', 6, ?, ?, 'csv')").run(eta, TODAY);
  const r = await unscheduledGaps(hon, TODAY);
  assert.equal(r.ran, true, r.reason);
  assert.ok(!r.allScheduled, 'Navigator has no schedule and is examined');
  assert.ok(r.findings.some((f) => f.ship === 'Navigator'), `its 64-day gap is reported: ${JSON.stringify(r)}`);
  console.log('ok - fallback: a NULL ship in the schedule table no longer reads as "every ship scheduled"');
}

// ---- obpCsv.js: a write that dies partway leaves no short snapshot, and the other files are still read ----
{
  const { db, hon } = fresh();
  const file = [INV_HEAD]; for (let i = 0; i < 1200; i++) file.push(invLine(`Ship${i % 48}`, `P${i}`, 2));
  const tr = [TR_HEAD]; for (let i = 0; i < 600; i++) tr.push(trLine(`Ship${i % 48}`, `P${i}`));
  await ingestObpCsv(hon, [{ filename: CSV_FILES.inventory, content: file.join('\r\n') }, { filename: CSV_FILES.intransit, content: tr.join('\r\n') }], '2026-12-01');
  let n = 0;
  const flaky = { prepare: hon.prepare, async batch(st) { if (++n === 3) throw new Error('D1 DB is overloaded'); return hon.batch(st); } };
  const r = await ingestObpCsv(flaky, [{ filename: CSV_FILES.inventory, content: file.join('\r\n') }, { filename: CSV_FILES.intransit, content: tr.join('\r\n') }], '2026-12-02');
  assert.ok(r.refused.some((x) => /onboardinventory\.csv threw: .*overloaded/.test(x)), `the throw is named, not raised: ${JSON.stringify(r.refused)}`);
  assert.equal(r.inventory, 0);
  assert.equal(r.intransit, 600, 'the in-transit file in the same mail is still read');
  const snaps = db.prepare(`SELECT snapshot_date d, COUNT(*) n FROM ${CSV_INVENTORY} GROUP BY 1 ORDER BY 1`).all();
  assert.deepEqual(snaps, [{ d: '2026-12-01', n: 1200 }], `no short snapshot for the 2nd: ${JSON.stringify(snaps)}`);
  const src = await obpSource(hon);
  assert.equal(src.inventory.latest, '2026-12-01', 'readers keep yesterday\'s whole count');
  // A write that comes back SHORT without a throw (a batch quietly not applied) is caught by the count.
  let m = 0;
  const quiet = { prepare: hon.prepare, async batch(st) { if (++m >= 3 && st.some((s) => /INSERT OR REPLACE INTO weekly_obp_inventory/.test(s.sql))) return []; return hon.batch(st); } };
  const q = await ingestObpCsv(quiet, [{ filename: CSV_FILES.inventory, content: file.join('\r\n') }], '2026-12-03');
  assert.ok(q.refused.some((x) => /weekly_obp_inventory: wrote 100 of 1200 rows, snapshot 2026-12-03 removed/.test(x)), `a short write is named: ${JSON.stringify(q.refused)}`);
  assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${CSV_INVENTORY} WHERE snapshot_date = '2026-12-03'`).get().n, 0, 'and removed');
  console.log('ok - obp csv: a failed inventory write is refused by name, dropped, and does not stop the next file');
}

// ---- obpCsv.js: duplicate (ship, part) rows are counted, not refused ----
{
  const { db, hon } = fresh();
  const f = [INV_HEAD]; for (let i = 0; i < MIN_INVENTORY_ROWS; i++) f.push(invLine(`Ship${i % 48}`, `P${i}`, 2));
  f.push(invLine('Allure', 'TN619M', 10, 500)); f.push(invLine('Allure', 'TN619M', 7, 501));
  const r = await ingestObpCsv(hon, [{ filename: CSV_FILES.inventory, content: f.join('\r\n') }], '2026-12-02');
  assert.deepEqual(r.refused, [], `two records for one part do not fail the count check: ${JSON.stringify(r.refused)}`);
  assert.equal(r.inventory, MIN_INVENTORY_ROWS + 2);
  assert.equal(r.inventory_duplicates, 1, 'and the collapse is counted for the log');
  assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${CSV_INVENTORY} WHERE snapshot_date = '2026-12-02'`).get().n, MIN_INVENTORY_ROWS + 1);
  console.log('ok - obp csv: duplicate inventory keys are written once and said so, not refused');
}

// ---- obpCsv.js: the month's opening count is kept per ship ----
{
  const { db, hon } = fresh();
  db.prepare('INSERT INTO obp_inventory VALUES (?,?,?,?)').run('Voyager', 'P1', 8, '2026-11-30');
  const half = [INV_HEAD]; for (let i = 0; i < MIN_INVENTORY_ROWS; i++) half.push(invLine(`Ship${i % 24}`, `P${i}`, 2));
  const a = await ingestObpCsv(hon, [{ filename: CSV_FILES.inventory, content: half.join('\r\n') }], '2026-12-01');
  assert.equal(a.month_open, MIN_INVENTORY_ROWS, 'the 1st: 24 ships kept');
  const full = [INV_HEAD]; for (let i = 0; i < MIN_INVENTORY_ROWS; i++) full.push(invLine(`Ship${i % 48}`, `P${i}`, 2)); full.push(invLine('Voyager', 'P1', 9));
  const b = await ingestObpCsv(hon, [{ filename: CSV_FILES.inventory, content: full.join('\r\n') }], '2026-12-02');
  assert.ok(b.month_open > 0, `the 2nd: the ships the cut file missed are kept now: ${b.month_open}`);
  assert.equal(db.prepare(`SELECT COUNT(DISTINCT ship) n FROM ${CSV_MONTH_OPEN} WHERE substr(snapshot_date, 1, 7) = '2026-12'`).get().n, 49, 'December covers all 49 ships');
  assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${CSV_MONTH_OPEN} WHERE ship = 'Ship0' AND substr(snapshot_date, 1, 7) = '2026-12' AND snapshot_date = '2026-12-01'`).get().n,
    db.prepare(`SELECT COUNT(*) n FROM ${CSV_MONTH_OPEN} WHERE ship = 'Ship0' AND substr(snapshot_date, 1, 7) = '2026-12'`).get().n, 'a ship kept on the 1st is not kept again on the 2nd');
  const c = await ingestObpCsv(hon, [{ filename: CSV_FILES.inventory, content: full.join('\r\n') }], '2026-12-03');
  assert.equal(c.month_open, undefined, 'the 3rd keeps nothing: every ship has its count');
  // The readers take the month together: the ships from the 1st and the 2nd in one month-open.
  assert.deepEqual(await monthOpenDates(hon, 3), ['2026-12-01']);
  const open = await monthOpenRows(hon, '2026-12-01');
  assert.equal(new Set(open.map((r) => r.ship)).size, 49, 'Voyager, kept on the 2nd, is in December\'s month-open');
  console.log('ok - obp csv: a cut 1st-of-month file costs no ship its opening count; readers take the month whole');
}

// ---- obpCsv.js: an in-transit file that collapsed is refused ----
{
  const { db, hon } = fresh();
  const big = [TR_HEAD]; for (let i = 0; i < 600; i++) big.push(trLine(`Ship${i % 48}`, `P${i}`));
  await ingestObpCsv(hon, [{ filename: CSV_FILES.intransit, content: big.join('\r\n') }], '2026-12-02');
  const r = await ingestObpCsv(hon, [{ filename: CSV_FILES.intransit, content: [TR_HEAD, trLine('Adventure', 'P1')].join('\r\n') }], '2026-12-03');
  assert.ok(r.refused.some((x) => /intransititems\.csv parsed to 1 rows against 600 in the last export - a cut file/.test(x)), JSON.stringify(r.refused));
  assert.equal(r.intransit, 0);
  assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${CSV_INTRANSIT} WHERE snapshot_date = '2026-12-03'`).get().n, 0, 'yesterday\'s 600 stay the newest');
  // A real change in volume is not a collapse: 400 after 600 is written.
  const mid = [TR_HEAD]; for (let i = 0; i < 400; i++) mid.push(trLine(`Ship${i % 48}`, `P${i}`));
  const ok = await ingestObpCsv(hon, [{ filename: CSV_FILES.intransit, content: mid.join('\r\n') }], '2026-12-04');
  assert.equal(ok.intransit, 400, JSON.stringify(ok.refused));
  assert.ok(INTRANSIT_COLLAPSE_FLOOR <= 600);
  console.log('ok - obp csv: one in-transit row after 600 is a cut file and is refused; a smaller real file is written');
}

// ---- azamaraMls.js: the MLS swap is one transaction ----
{
  const { db, hon } = fresh();
  const row = (ship, due, lands, po) => ({ ship, po_number: po || null, po_state: po ? 'raised' : 'none', due_date: due, loading_delivery_date: lands, loading_port: 'Miami', dest_country: 'USA', month_label: 'Jan', date_changed: 0 });
  const old = Array.from({ length: 30 }, (_, i) => row('Journey', `2027-0${1 + (i % 9)}-1${i % 10}`, `2027-0${1 + (i % 9)}-2${i % 10}`, `OLD${i}`));
  await saveAzamara(hon, old, 'azamara-mls');
  const count = (src) => db.prepare('SELECT COUNT(*) n FROM schedule_order WHERE source = ?').get(src).n;
  assert.equal(count('azamara-mls'), 30);
  assert.equal(count('azamara-mls:prev'), 0, 'nothing parked after a clean swap');
  // Ray's resend of 155 rows, and D1 dies on the second insert statement.
  const fresh155 = Array.from({ length: 155 }, (_, i) => row(['Journey', 'Onward', 'Pursuit', 'Quest'][i % 4], `2027-0${1 + (i % 9)}-0${1 + (i % 9)}`, `2027-0${1 + (i % 9)}-1${1 + (i % 8)}`, `NEW${i}`));
  let k = 0;
  const dying = { prepare: hon.prepare, async batch(stmts) {
    db.exec('BEGIN');
    try { for (const s of stmts) { if (/INSERT INTO schedule_order/.test(s.sql) && ++k === 2) throw new Error('D1 DB is overloaded'); await s.run(); } db.exec('COMMIT'); }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  } };
  await assert.rejects(saveAzamara(dying, fresh155, 'azamara-mls'), /overloaded/);
  assert.equal(count('azamara-mls'), 30, 'the old set is still live');
  assert.equal(count('azamara-mls:prev'), 0, 'nothing is parked');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM schedule_order WHERE po_number LIKE 'NEW%'").get().n, 0, 'no partial new set');
  // Nothing of the swap runs outside the batch: a batch that refuses outright changes nothing.
  const refusing = { prepare: hon.prepare, async batch() { throw new Error('refused'); } };
  await assert.rejects(saveAzamara(refusing, fresh155, 'azamara-mls'), /refused/);
  assert.equal(count('azamara-mls'), 30);
  assert.equal(count('azamara-mls:prev'), 0, 'the park step is inside the transaction too');
  // And the swap that lands: 155 live, none parked, no OLD rows - with no
  // statement on schedule_order run outside the batch (park and clear included).
  let inBatch = false; const outside = [];
  const wrap = (s) => ({ ...s, bind(...a) { return wrap(s.bind(...a)); }, async run() { if (!inBatch && /schedule_order/.test(s.sql)) outside.push(s.sql); return s.run(); } });
  const tracked = { prepare(sql) { return wrap(hon.prepare(sql)); }, async batch(stmts) { inBatch = true; try { return await hon.batch(stmts); } finally { inBatch = false; } } };
  const w = await saveAzamara(tracked, fresh155, 'azamara-mls');
  assert.deepEqual(outside, [], `every schedule_order statement is inside the one batch: ${JSON.stringify(outside)}`);
  assert.equal(w.written, 155);
  assert.equal(count('azamara-mls'), 155);
  assert.equal(count('azamara-mls:prev'), 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM schedule_order WHERE po_number LIKE 'OLD%'").get().n, 0);
  assert.ok(ROWS_PER_INSERT * 12 <= 100, 'under D1\'s 100 bound values a statement');
  console.log('ok - azamara: park, insert and clear are one transaction; a failure anywhere leaves the old set live and whole');
}

console.log('ok - audit 28 Dec 2026 (db): every proven fault stays fixed');
