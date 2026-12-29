// node test/rulings29dec.test.mjs
//
// MIGUEL'S RULINGS OF 29 DEC 2026, after the audit (DECISIONS.md "Rulings of
// 29 Dec 2026"). The REAL query in src/lib/runwayDb.js against SQLite, the
// real CSV ingest, and the pure spike check.
//  1. OBP's figure wins for ANY month it is on file, in the average as for
//     last month, and the line names whose months the average is made of.
//  2. The spike check judges the paired months the average is made of, and a
//     pair is one observation: left out whole or kept whole.
//  4. Two inventory rows for one (ship, part): the newest UpdateDate wins and
//     the log names the pair.

import assert from 'node:assert';
process.emitWarning = () => {};
const { DatabaseSync } = await import('node:sqlite');
const { DDL, ingestObpCsv, CSV_FILES, MIN_INVENTORY_ROWS, collapseInventory } = await import('../src/lib/obpCsv.js');
const { CSV_INVENTORY } = await import('../src/lib/obpSource.js');
const { fleetRunway } = await import('../src/lib/runwayDb.js');
const { renderWeekly } = await import('../src/lib/email.js');
const { parseDetail, skipFromSeries, rateWithout, skippedMonth } = await import('../src/lib/spike.js');

function fresh(today) {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE consumption_snapshot (ship TEXT, part_number TEXT, month TEXT, on_hand REAL, receipts REAL);
    CREATE TABLE par (scope TEXT, ship TEXT, brand TEXT, part_number TEXT, description TEXT, category TEXT, model TEXT, par_qty REAL, sku TEXT, source TEXT);
    CREATE TABLE schedule_order (id INTEGER PRIMARY KEY AUTOINCREMENT, ship TEXT, voyage TEXT, mot TEXT, loading_port TEXT, loading_delivery_date TEXT, due_date TEXT, source TEXT, po_number TEXT, po_state TEXT, date_changed INTEGER);
    CREATE TABLE obp_inventory (ship TEXT, part_number TEXT, on_hand REAL, snapshot_date TEXT);
    CREATE TABLE obp_intransit (ship TEXT, part_number TEXT, eta TEXT, qty REAL, snapshot_date TEXT);
  `);
  for (const sql of DDL) db.exec(sql);
  const make = (sql, binds) => ({
    bind(...a) { return make(sql, a); },
    async all() { return { results: db.prepare(sql).all(...binds) }; },
    async first() { return db.prepare(sql).get(...binds) ?? null; },
    async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: r.changes } }; },
  });
  const hon = {
    prepare(sql) { return make(sql, []); },
    async batch(stmts) { db.exec('BEGIN'); try { for (const s of stmts) await s.run(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } return []; },
  };
  // counts: [[month, on_hand, receipts], ...]: toner on a Celebrity ship, an order open.
  const item = (ship, part, description, counts, { onHand = 11, brand = 'Celebrity', par = 8 } = {}) => {
    for (const [m, oh, r] of counts) db.prepare('INSERT INTO consumption_snapshot VALUES (?,?,?,?,?)').run(ship, part, m, oh, r);
    db.prepare('INSERT INTO par (scope, ship, brand, part_number, description, par_qty) VALUES (?,?,?,?,?,?)').run('ship', ship, brand, part, description, par);
    db.prepare("INSERT INTO weekly_obp_inventory (ship, part_number, description, on_hand, snapshot_date, source) VALUES (?,?,?,?,?, 'csv')").run(ship, part, description, onHand, today);
    db.prepare("INSERT INTO schedule_order (ship, voyage, mot, loading_port, loading_delivery_date, due_date, source) VALUES (?, 'V1', 'HOTEL - MONTHLY', 'Barcelona', ?, ?, 'test')")
      .run(ship, today.slice(0, 4) === '2026' ? '2027-03-07' : '2027-03-07', today < '2026-12-01' ? '2026-11-12' : '2026-12-30');
  };
  const obpRow = (ship, part, description, month, usage, source = 'ray-export') => db.prepare(
    "INSERT INTO weekly_obp_consumption (ship, part_number, description, month, usage, source) VALUES (?,?,?,?,?,?)").run(ship, part, description, month, usage, source);
  db.prepare("INSERT INTO weekly_obp_intransit (ship, part_number, qty, eta_date, snapshot_date, source) VALUES ('Elsewhere', 'X', 1, '2027-04-01', ?, 'csv')").run(today);
  const text = (f, ship) => renderWeekly([], [], today, { gaps: [], deliveries: [], schedules: [], checked: [ship], runsOut: [f], audience: 'ship', ship })
    .replace(/<[^>]+>/g, ' ').replace(/&middot;/g, '·').replace(/\s+/g, ' ');
  return { db, hon, item, obpRow, text };
}
const near = (a, b) => Math.abs(a - b) < 1e-9;

// ---- 1. OBP's figure in the average ----
{
  const today = '2026-12-28'; // the three: Sep, Oct, Nov
  const { hon, item, obpRow, text } = fresh(today);
  const steady = [['2026-08', 20, 0], ['2026-09', 20, 8], ['2026-10', 20, 8], ['2026-11', 20, 11]]; // used 8, 8, 11
  const T = 'TN619C CYAN TONER';
  item('A', 'A3VX430', T, steady); obpRow('A', 'A3VX430', T, '2026-09', 20);                         // one month of three is Ray's
  item('B', 'A3VX430', T, steady); for (const [m, u] of [['2026-09', 20], ['2026-10', 8], ['2026-11', 11]]) obpRow('B', 'A3VX430', T, m, u);
  item('C', 'A3VX430', T, steady); obpRow('C', 'A3VX430', T, '2026-09', -3);                         // a negative figure on file is no figure
  item('D', 'A3VX430', T, [['2026-08', 30, 0], ['2026-09', 30, 10], ['2026-10', 30, 2], ['2026-11', 30, 23]]); // Eclipse's shape
  obpRow('D', 'A3VX430', T, '2026-10', 14); obpRow('D', 'A3VX430', T, '2026-11', 11);
  item('E', 'A3VX430', T, steady); obpRow('E', 'A3VX430', T, '2026-09', 20, 'computed');             // our own computed row: used, not tagged
  const r = await fleetRunway(hon, today);
  assert.equal(r.ran, true, r.reason);
  const by = Object.fromEntries(r.findings.map((f) => [f.ship, f]));
  assert.ok(by.A && by.B && by.C && by.D && by.E, `all judged: ${Object.keys(by)}`);
  assert.ok(near(by.A.rate_avg, (20 + 8 + 11) / 3), `A: September is OBP's 20, not the count's 8: ${by.A.rate_avg}`);
  assert.deepEqual(by.A.rate_avg_obp, ['Sep']);
  assert.equal(by.A.rate_source, 'calc', 'last month is still our count');
  assert.ok(text(by.A, 'A').includes('11 last month · 13 average of 3 months (Sep OBP) · we plan on the average'), text(by.A, 'A').slice(0, 400));
  assert.ok(near(by.B.rate_avg, 13) && by.B.rate_source === 'obp');
  assert.deepEqual(by.B.rate_avg_obp, ['Sep', 'Oct', 'Nov']);
  assert.ok(text(by.B, 'B').includes('11 last month (OBP) · 13 average of 3 months (OBP) · we plan on the average'), `all three Ray's: one tag: ${text(by.B, 'B').slice(0, 400)}`);
  assert.ok(near(by.C.rate_avg, 9), `C: a negative figure on file leaves the count: ${by.C.rate_avg}`);
  assert.deepEqual(by.C.rate_avg_obp, []);
  assert.ok(!text(by.C, 'C').includes('OBP)'), 'no source tag (the order line\'s "on OBP" is not one)');
  assert.ok(near(by.D.rate_avg, (10 + 14 + 11) / 3), `D: the counts' 2 and 23 give way to OBP's 14 and 11: ${by.D.rate_avg}`);
  assert.equal(by.D.rate_last, 11);
  assert.deepEqual(by.D.rate_avg_obp, ['Oct', 'Nov']);
  assert.ok(near(by.E.rate_avg, 13) && by.E.rate_avg_obp.length === 0, 'our computed row is the month\'s figure but never "(OBP)"');
  assert.ok(!text(by.E, 'E').includes('OBP)'));
  for (const f of Object.values(by)) assert.ok(f.rate_avg_months <= 3, `never more than three months: ${f.ship} ${f.rate_avg_months}`);
  console.log('ok - rulings 29 Dec (1): OBP\'s figure takes its month in the average, the line names whose months, a negative figure is no figure');
}

// ---- 1b. A pair with a figure on file on one side: the other side is what is left of the pair ----
{
  const today = '2026-11-09'; // the three: Aug, Sep, Oct
  const { hon, item, obpRow, text } = fresh(today);
  const inf = [['2026-07', 16, 9], ['2026-08', 12, 4], ['2026-09', 12, 16], ['2026-10', 13, 0]]; // Aug 8, Sep 16, Oct -1
  const T = 'TN619Y YELLOW TONER';
  item('I', 'A3VX230', T, inf); obpRow('I', 'A3VX230', T, '2026-10', 7);   // Ray's October: September is 15 - 7
  item('J', 'A3VX230', T, inf); obpRow('J', 'A3VX230', T, '2026-09', 8);   // Ray's September: October is 15 - 8
  item('K', 'A3VX230', T, inf); obpRow('K', 'A3VX230', T, '2026-10', 20);  // more than the pair holds: September unmeasured
  const r = await fleetRunway(hon, today);
  const by = Object.fromEntries(r.findings.map((f) => [f.ship, f]));
  assert.ok(by.I && by.J && by.K);
  assert.equal(by.I.rate_last, 7); assert.equal(by.I.rate_last_months, 1); assert.equal(by.I.rate_source, 'obp');
  assert.ok(near(by.I.rate_avg, (8 + 8 + 7) / 3), `I: Sep is the rest of the pair, 8, not 16 and not 7.5: ${by.I.rate_avg}`);
  assert.equal(by.I.rate_avg_months, 3);
  assert.ok(!text(by.I, 'I').includes('read together'), 'no halved pair to name');
  assert.ok(text(by.I, 'I').includes('7 last month (OBP) · 7.7 average of 3 months (Oct OBP) · we plan on the average'), text(by.I, 'I').slice(0, 400));
  assert.equal(by.J.rate_last, 7, 'J: October is the rest of the pair, 15 - 8'); assert.equal(by.J.rate_last_months, 1); assert.equal(by.J.rate_source, 'calc');
  assert.ok(near(by.J.rate_avg, (8 + 8 + 7) / 3), by.J.rate_avg);
  assert.deepEqual(by.J.rate_avg_obp, ['Sep']);
  assert.equal(by.K.rate_last, 20); assert.ok(near(by.K.rate_avg, (8 + 20) / 2), `K: a remainder below zero is dropped: ${by.K.rate_avg}`);
  assert.equal(by.K.rate_avg_months, 2);
  console.log('ok - rulings 29 Dec (1b): with a figure on file on one side, the pair is not halved; the other month is the rest of the pair');
}

// ---- 2. The spike check reads the paired months ----
{
  const today = '2026-12-28'; // three: Sep, Oct, Nov; six: Jun..Nov
  const { hon, item, obpRow, text } = fresh(today);
  const T = 'TN619M MAGENTA TONER';
  // P: September 36 then October -20 (a receipt booked late): read together 8 and 8.
  item('P', 'A3VX330', T, [['2026-05', 50, 0], ['2026-06', 50, 5], ['2026-07', 50, 5], ['2026-08', 50, 5], ['2026-09', 50, 36], ['2026-10', 70, 0], ['2026-11', 70, 5]]);
  // Q: August 80 then September -10: 35 and 35, twice anything else: the PAIR
  // is left out, though August sits outside the three (September is inside).
  item('Q', 'A3VX330', T, [['2026-05', 50, 0], ['2026-06', 50, 5], ['2026-07', 50, 5], ['2026-08', 50, 80], ['2026-09', 60, 0], ['2026-10', 60, 5], ['2026-11', 60, 7]]);
  // R: a plain mistyped September (30 for one box), as since 17 Nov.
  item('R', 'A3VX330', T, [['2026-05', 50, 0], ['2026-06', 50, 5], ['2026-07', 50, 5], ['2026-08', 50, 5], ['2026-09', 50, 30], ['2026-10', 50, 5], ['2026-11', 50, 5]]);
  // S: R's counts, plus Ray's figure for May (seven months back, outside the
  // six): it must not enter the series, or its 1000 would be the "spike" and
  // September's 30 would stand.
  item('S', 'A3VX330', T, [['2026-05', 50, 0], ['2026-06', 50, 5], ['2026-07', 50, 5], ['2026-08', 50, 5], ['2026-09', 50, 30], ['2026-10', 50, 5], ['2026-11', 50, 5]]);
  obpRow('S', 'A3VX330', T, '2026-05', 1000);
  const r = await fleetRunway(hon, today);
  const by = Object.fromEntries(r.findings.map((f) => [f.ship, f]));
  assert.ok(by.P && by.Q && by.R && by.S);
  assert.equal(by.S.rate_avg_skipped, 'Sep', 'a figure on file seven months back is outside the six the spike check reads');
  assert.equal(by.S.rate_avg, 5);
  assert.equal(by.P.rate_avg_skipped, null, 'P: 8 and 8 are nobody\'s spike; the raw 36 was');
  assert.ok(near(by.P.rate_avg, (8 + 8 + 5) / 3), `P: both halves stay: ${by.P.rate_avg}`);
  assert.equal(by.P.rate_avg_months, 3);
  assert.equal(by.Q.rate_avg_skipped, 'Aug and Sep', `Q: the pair goes as one: ${by.Q.rate_avg_skipped}`);
  assert.equal(by.Q.rate_avg, 6, 'October 5 and November 7'); assert.equal(by.Q.rate_avg_months, 2);
  assert.equal(by.Q.rate, 7);
  assert.ok(text(by.Q, 'Q').includes('7 last month · 6 average of 2 months, Aug and Sep left out (looks mistyped) · we plan on last month'), text(by.Q, 'Q').slice(text(by.Q, 'Q').indexOf('TN619M'), text(by.Q, 'Q').indexOf('TN619M') + 300));
  assert.equal(by.R.rate_avg_skipped, 'Sep'); assert.equal(by.R.rate_avg, 5); assert.equal(by.R.rate_avg_months, 2);
  for (const f of Object.values(by)) assert.ok(f.rate_avg_months <= 3, `six months read, three averaged: ${f.ship} ${f.rate_avg_months}`);
  console.log('ok - rulings 29 Dec (2): the spike check judges the paired figures; a halved pair is left out whole or kept whole');
}

// ---- 2b. The pure pieces ----
{
  const d = parseDetail('2026-10=5::2026-09,2026-09=5::2026-09,2026-08=14:obp:,2026-07=7.5');
  assert.deepEqual(d.map((x) => [x.month, x.u, x.src, x.pair]), [['2026-07', 7.5, 'calc', ''], ['2026-08', 14, 'obp', ''], ['2026-09', 5, 'calc', '2026-09'], ['2026-10', 5, 'calc', '2026-09']]);
  const six = (us, pairs = {}) => us.map((u, k) => ({ month: `2026-${String(6 + k).padStart(2, '0')}`, u, src: 'calc', pair: pairs[k] || '' }));
  // Halves of 35 in Sep and Oct, everything else 5, run month Dec: the pair.
  assert.deepEqual(skipFromSeries(six([5, 5, 5, 35, 35, 5], { 3: '2026-09', 4: '2026-09' }), '2026-12').months, ['2026-09', '2026-10']);
  // The same pair with its tail in last month (Oct/Nov, run month Dec): never skipped.
  assert.equal(skipFromSeries(six([5, 5, 5, 5, 35, 35], { 4: '2026-10', 5: '2026-10' }), '2026-12'), null);
  // A pair outside the three (Jun/Jul for a December run): not the average's business.
  assert.equal(skipFromSeries(six([35, 35, 5, 5, 5, 5], { 0: '2026-06', 1: '2026-06' }), '2026-12'), null);
  // A pair straddling the edge (Aug/Sep): one month inside the three is enough.
  assert.deepEqual(skipFromSeries(six([5, 5, 35, 35, 5, 5], { 2: '2026-08', 3: '2026-08' }), '2026-12').months, ['2026-08', '2026-09']);
  // rateWithout drops every listed month and reports whose months remain.
  assert.deepEqual(rateWithout(5, '2026-09=35::2026-09,2026-10=35::2026-09,2026-11=5:obp:', ['2026-09', '2026-10']), { avg: 5, months: 1, rate: 5, obp: ['2026-11'], skipped: ['2026-09', '2026-10'] });
  // HON's shape still answers as HON does.
  const pursuit = [['2026-04', 200], ['2026-05', 185], ['2026-06', 171], ['2026-07', 156], ['2026-08', 126], ['2026-09', 111], ['2026-10', 96]].map(([month, on_hand]) => ({ month, on_hand, receipts: 0 }));
  assert.equal(skippedMonth(pursuit, '2026-11'), '2026-08');
  console.log('ok - rulings 29 Dec (2b): parseDetail, skipFromSeries and rateWithout agree on pairs, the three, and last month');
}

// ---- 4. Two inventory rows for one (ship, part) ----
{
  const INV_HEAD = 'ShipName,UpdateDate,PartID,PartCategory,PartNumber,PartDescr,PartsSortOrder,Quantity,PartPrice,Total Price,InventoryID,CustomerName,Supplier';
  const line = (ship, part, qty, upd, id = 371) => `${ship},${upd},39,Parts,${part},DESC,38,${qty},4.81,19.24,${id},Royal Caribbean,Konica`;
  const { db, hon } = fresh('2026-12-29');
  const f = [INV_HEAD];
  for (let i = 0; i < MIN_INVENTORY_ROWS; i++) f.push(line(`Ship${i % 48}`, `P${i}`, 2, '12/28/26 7:07:32 PM'));
  f.push(line('Allure', 'TN619M', 10, '12/27/26 9:00:00 AM', 500));   // the newer record, first in the file
  f.push(line('Allure', 'TN619M', 7, '11/02/26 9:00:00 AM', 501));    // a stale record, last in the file
  f.push(line('Oasis', 'P1', 3, '12/28/26 7:07:32 PM', 600));
  f.push(line('Oasis', 'P1', 4, '12/28/26 7:07:32 PM', 601));         // a tie: the last in the file, as before
  const r = await ingestObpCsv(hon, [{ filename: CSV_FILES.inventory, content: f.join('\r\n') }], '2026-12-29');
  assert.deepEqual(r.refused, []);
  assert.equal(r.inventory, MIN_INVENTORY_ROWS + 4, 'the file\'s rows');
  assert.equal(r.inventory_duplicates, 2);
  assert.deepEqual(r.inventory_duplicate_keys, [
    'Allure TN619M: kept 10 on 2026-12-27, dropped 7 on 2026-11-02',
    'Oasis P1: kept 4 on 2026-12-28, dropped 3 on 2026-12-28',
  ]);
  assert.equal(db.prepare(`SELECT on_hand FROM ${CSV_INVENTORY} WHERE ship = 'Allure' AND part_number = 'TN619M'`).get().on_hand, 10, 'the record the ship last updated, not the last in the file');
  assert.equal(db.prepare(`SELECT on_hand FROM ${CSV_INVENTORY} WHERE ship = 'Oasis' AND part_number = 'P1'`).get().on_hand, 4);
  assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${CSV_INVENTORY}`).get().n, MIN_INVENTORY_ROWS + 2);
  const c = collapseInventory([{ ship: 'S', part_number: 'X', on_hand: 1, update_date: null }, { ship: 'S', part_number: 'X', on_hand: 2, update_date: '2026-01-01' }]);
  assert.equal(c.rows[0].on_hand, 2, 'a dated record beats an undated one');
  console.log('ok - rulings 29 Dec (4): of two inventory rows for one part the newest UpdateDate is kept, ties go to the last in the file, and the log names each pair');
}

console.log('ok - rulings of 29 Dec 2026: all three stay as ruled');
