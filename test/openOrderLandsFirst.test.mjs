// node test/openOrderLandsFirst.test.mjs
//
// AN OPEN ORDER DUE LATER BUT LANDING SOONER CARRIES THE ITEM THAT RUNS OUT
// FIRST. Journey, 7 Dec 2026 (Ray's MLS of 28 Nov): the order due 5 Jan lands
// 10 Mar (San Antonio), the order due 7 Jan lands 14 Jan (Miami), Montevideo
// (due 23 Nov, closed) lands 15 Feb. The runway joined only the order due
// first, so 11x17 paper, empty 3 Jan, read "Add to the order due 5 Jan ...
// none for 43 days" and the Miami order, eleven days after the shelf ran
// empty, was never named. Each item now tries the open orders that land
// before the one due first, in landing order, and takes the first whose cycle
// holds its empty date. Royal and Celebrity schedules, where due dates and
// loadings run together, are unchanged. Runs the REAL query against SQLite.

import assert from 'node:assert';
process.emitWarning = () => {};
const { DatabaseSync } = await import('node:sqlite');
const { DDL } = await import('../src/lib/obpCsv.js');
const { fleetRunway } = await import('../src/lib/runwayDb.js');

const today = '2026-12-07';
const db = new DatabaseSync(':memory:');
db.exec(`
  CREATE TABLE consumption_snapshot (ship TEXT, part_number TEXT, month TEXT, on_hand REAL, receipts REAL);
  CREATE TABLE par (scope TEXT, ship TEXT, brand TEXT, part_number TEXT, description TEXT, category TEXT, model TEXT, par_qty REAL, sku TEXT, source TEXT);
  CREATE TABLE schedule_order (id INTEGER PRIMARY KEY AUTOINCREMENT, ship TEXT, voyage TEXT, mot TEXT, loading_port TEXT, loading_delivery_date TEXT, due_date TEXT, source TEXT, po_number TEXT, po_state TEXT, date_changed INTEGER);
  CREATE TABLE obp_inventory (ship TEXT, part_number TEXT, on_hand REAL, snapshot_date TEXT);
  CREATE TABLE obp_intransit (ship TEXT, part_number TEXT, eta TEXT, qty REAL, snapshot_date TEXT);
`);
for (const sql of DDL) db.exec(sql);
const hon = { prepare(sql) { let args = []; const st = {
  bind(...a) { args = a; return st; },
  async all() { return { results: db.prepare(sql).all(...args) }; },
  async first() { return db.prepare(sql).get(...args) ?? null; },
  async run() { const r = db.prepare(sql).run(...args); return { meta: { changes: r.changes } }; } }; return st; } };

// An item using `perMonth` a month, steady: the counts stay flat and the
// receipts equal the use.
const item = (ship, brand, part, description, perMonth, onHand) => {
  for (const [m, r] of [['2026-07', 0], ['2026-08', perMonth], ['2026-09', perMonth], ['2026-10', perMonth], ['2026-11', perMonth]]) {
    db.prepare('INSERT INTO consumption_snapshot VALUES (?,?,?,?,?)').run(ship, part, m, 50, r);
  }
  db.prepare('INSERT INTO par (scope, ship, brand, part_number, description, par_qty) VALUES (?,?,?,?,?,?)').run('ship', ship, brand, part, description, 8);
  db.prepare("INSERT INTO weekly_obp_inventory (ship, part_number, description, on_hand, snapshot_date, source) VALUES (?,?,?,?,?, 'csv')").run(ship, part, description, onHand, today);
};
const sched = (ship, mot, port, lands, due, po) => db.prepare(
  "INSERT INTO schedule_order (ship, voyage, mot, loading_port, loading_delivery_date, due_date, source, po_state) VALUES (?, ?, ?, ?, ?, ?, 'test', ?)")
  .run(ship, po || null, mot, port, lands, due, po ? 'confirmed' : 'none');

// Journey's MLS rows as loaded on 28 Nov.
sched('Journey', 'AZAMARA BWS', 'Montevideo', '2027-02-15', '2026-11-23', 'JRHOPO09413'); // closed
sched('Journey', 'AZAMARA BWS', 'San Antonio', '2027-03-10', '2027-01-05');            // due first
sched('Journey', 'AZAMARA BWS', 'Miami', '2027-01-14', '2027-01-07');                  // lands first
sched('Journey', 'AZAMARA BWS', 'Miami', '2027-03-29', '2027-03-19');
item('Journey', 'Azamara', 'P1117', '20 LBS 11 x 17 DG3 PAPER', 19, 17); // empty about 3 Jan
item('Journey', 'Azamara', 'A3VX330', 'TN619M MAGENTA TONER', 6, 9);     // empty about 21 Jan
item('Journey', 'Azamara', 'P8514', '8.5 x 14 #80 GLOSS TEXT', 9, 31);  // empty about 21 Mar
item('Journey', 'Azamara', 'A3VX430', 'TN619C CYAN TONER', 9, 23);      // empty about 22 Feb
// A Royal ship, due dates and loadings in step: nothing changes.
sched('Vision', 'HOTEL - BIWEEKLY HOTEL', 'MIAMI', '2027-01-13', '2026-12-07');
sched('Vision', 'HOTEL - BIWEEKLY HOTEL', 'MIAMI', '2027-02-10', '2027-01-04');
item('Vision', 'Royal', 'AF1R130', 'TN634K BLACK TONER', 5, 1);
db.prepare("INSERT INTO weekly_obp_intransit (ship, part_number, qty, eta_date, snapshot_date, source) VALUES ('Elsewhere', 'X', 1, '2027-04-01', ?, 'csv')").run(today);

const r = await fleetRunway(hon, today);
assert.equal(r.ran, true, r.reason);
const by = (ship, needle) => r.findings.find((f) => f.ship === ship && f.description.includes(needle));

// 11x17, empty 3 Jan: the Miami order (due 7 Jan, lands 14 Jan) carries it.
const p = by('Journey', '11 x 17');
assert.ok(p, `11x17 judged: ${r.findings.map((f) => f.description)}`);
assert.equal(p.stockout < '2027-01-14', true, p.stockout);
assert.equal(p.order_due, '2027-01-07', 'the order that lands first, not the one due first');
assert.equal(p.order_lands, '2027-01-14');
assert.equal(p.order_place_by, '2026-12-07', 'its on-OBP date, a month before 7 Jan');
// Magenta, empty about 21 Jan: inside Miami's cycle (14 Jan to 15 Feb).
const m = by('Journey', 'MAGENTA');
assert.ok(m && m.order_due === '2027-01-07' && m.order_lands === '2027-01-14', JSON.stringify(m && [m.stockout, m.order_due]));
// Cyan, empty about 22 Feb: past Miami's cycle (15 Feb), Montevideo is closed,
// so the order due first (San Antonio, 10 Mar) carries it, as before.
const c = by('Journey', 'CYAN');
assert.ok(c && c.order_due === '2027-01-05' && c.order_lands === '2027-03-10', JSON.stringify(c && [c.stockout, c.order_due]));
// Gloss, empty about 21 Mar: inside San Antonio's cycle (10 to 29 Mar). As before.
const g = by('Journey', 'GLOSS');
assert.ok(g && g.order_due === '2027-01-05' && g.order_lands === '2027-03-10', JSON.stringify(g && [g.stockout, g.order_due]));
assert.equal(g.order_place_by, '2026-12-05');
// The Royal ship reads exactly as before.
const v = by('Vision', 'TN634K');
assert.ok(v && v.order_due === '2026-12-07' && v.order_lands === '2027-01-13' && v.order_place_by == null, JSON.stringify(v && [v.order_due, v.order_lands]));

// What is already on the Miami order counts against what to add: 3 cases of
// 11x17 in transit for 14 Jan take 3 off the quantity, and the order stays Miami.
const before = p.add_qty;
db.prepare("INSERT INTO weekly_obp_intransit (ship, part_number, qty, eta_date, snapshot_date, source) VALUES ('Journey', 'P1117', 3, '2027-01-14', ?, 'csv')").run(today);
const p2 = (await fleetRunway(hon, today)).findings.find((f) => f.ship === 'Journey' && f.description.includes('11 x 17'));
assert.equal(p2.order_lands, '2027-01-14');
assert.equal(p2.add_qty, before - 3, `already on the order: ${before} -> ${p2.add_qty}`);

console.log('ok - open order: an Azamara order due later but landing sooner carries the item that runs out first; the order due first keeps the rest; Royal unchanged');
