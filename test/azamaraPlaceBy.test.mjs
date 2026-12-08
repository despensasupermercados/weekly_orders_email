// node test/azamaraPlaceBy.test.mjs
//
// THE AZAMARA PLACE-BY DATE. Ray, 28 Nov 2026: "if the order needs to be
// delivered at BWS on 12/30/2026, printer specialist must have their orders on
// OBP by 11/30/2026.. this helps incase schedules are moved to earlier delivery
// without notice." Miguel, 1 Dec 2026: "1 month ahead, from delivery to BWS,
// this is correct." So an Azamara row carries the day the order must be ON OBP
// (one calendar month before the BWS date) and the BWS date stays the last
// day. Royal and Celebrity rows are untouched. Runs the REAL query in
// src/lib/runwayDb.js against SQLite, and renders the real email.

import assert from 'node:assert';
process.emitWarning = () => {};
const { DatabaseSync } = await import('node:sqlite');
const { DDL } = await import('../src/lib/obpCsv.js');
const { placeByOf, isAzamaraBws, classifyAll } = await import('../src/lib/due.js');
const { fleetRunway } = await import('../src/lib/runwayDb.js');
const { renderWeekly } = await import('../src/lib/email.js');
const { byDueDate } = await import('../src/lib/runway.js');

// 1. The arithmetic: one calendar month back, clamped to that month's last day.
assert.equal(placeByOf('2026-12-30'), '2026-11-30', "Ray's own example");
assert.equal(placeByOf('2027-01-05'), '2026-12-05');
assert.equal(placeByOf('2027-03-31'), '2027-02-28', 'clamped: February has no 31st');
assert.equal(placeByOf('2026-03-30'), '2026-02-28');
assert.equal(placeByOf('2028-03-30'), '2028-02-29', 'leap year');
assert.equal(placeByOf('2026-01-15'), '2025-12-15', 'across the year');
assert.equal(placeByOf('11/30/2026'), null, 'not an ISO date: no guess');
assert.equal(placeByOf(null), null);
assert.ok(isAzamaraBws('AZAMARA BWS') && isAzamaraBws(' azamara bws ') && !isAzamaraBws('HOTEL - BIWEEKLY HOTEL') && !isAzamaraBws(null));

// 2. Voyage rows: only Azamara rows carry a place-by.
{
  const rows = classifyAll([
    { ship: 'Journey', voyage: 'PO1', mot: 'AZAMARA BWS', due_date: '2027-01-05', loading_delivery_date: '2027-03-10', loading_port: 'Montevideo', po_state: 'none', date_changed: 0, days_to_due: 36, order_lines: 0 },
    { ship: 'Vision', voyage: 'V1', mot: 'HOTEL - BIWEEKLY HOTEL', due_date: '2026-12-07', loading_delivery_date: '2027-01-13', loading_port: 'Miami', po_state: '', date_changed: 0, days_to_due: 7, order_lines: 0 },
  ], '2026-11-30');
  const j = rows.find((r) => r.ship === 'Journey'); const v = rows.find((r) => r.ship === 'Vision');
  assert.equal(j.place_by, '2026-12-05');
  assert.equal(v.place_by, null);
}

// 3. The real query: the open order's MOT decides.
const today = '2026-11-30';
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
const item = (ship, brand, part, description, counts, { onHand = 2, par = 8 } = {}) => {
  counts.forEach(([m, oh, r]) => db.prepare('INSERT INTO consumption_snapshot VALUES (?,?,?,?,?)').run(ship, part, m, oh, r));
  db.prepare('INSERT INTO par (scope, ship, brand, part_number, description, par_qty) VALUES (?,?,?,?,?,?)').run('ship', ship, brand, part, description, par);
  db.prepare("INSERT INTO weekly_obp_inventory (ship, part_number, description, on_hand, snapshot_date, source) VALUES (?,?,?,?,?, 'csv')").run(ship, part, description, onHand, today);
};
const counts = [['2026-07', 20, 0], ['2026-08', 20, 6], ['2026-09', 20, 6], ['2026-10', 20, 6]];
item('Journey', 'Azamara', 'A3VX230', 'TN619Y YELLOW TONER', counts);
item('Vision', 'Royal', 'AF1R130', 'TN634K BLACK TONER', counts);
db.prepare("INSERT INTO schedule_order (ship, voyage, mot, loading_port, loading_delivery_date, due_date, source) VALUES ('Journey', 'PO1', 'AZAMARA BWS', 'Montevideo', '2027-03-10', '2027-01-05', 'azamara-mls')").run();
db.prepare("INSERT INTO schedule_order (ship, voyage, mot, loading_port, loading_delivery_date, due_date, source) VALUES ('Vision', 'V1', 'HOTEL - BIWEEKLY HOTEL', 'MIAMI', '2027-01-13', '2026-12-07', 'test')").run();
db.prepare("INSERT INTO weekly_obp_intransit (ship, part_number, qty, eta_date, snapshot_date, source) VALUES ('Elsewhere', 'X', 1, '2027-04-01', ?, 'csv')").run(today);
const r = await fleetRunway(hon, today);
assert.equal(r.ran, true, r.reason);
const jf = r.findings.find((f) => f.ship === 'Journey'); const vf = r.findings.find((f) => f.ship === 'Vision');
assert.ok(jf && vf, `both judged: ${r.findings.map((f) => f.ship)}`);
assert.equal(jf.order_due, '2027-01-05', 'the BWS date is still the order due date');
assert.equal(jf.order_place_by, '2026-12-05', 'Azamara: on OBP a month before it');
assert.equal(vf.order_due, '2026-12-07');
assert.equal(vf.order_place_by, null, 'Royal: no place-by date');

// 4. The email. Journey's BWS date is 36 days out, its place-by date 5 days out:
// the row is DUE THIS WEEK on the place-by, the tile says ON OBP BY, and the
// sentence carries both dates. Vision reads as before.
const text = (findings, ship, day = today) => renderWeekly([], [], day, { gaps: [], deliveries: [], schedules: [], checked: [ship], runsOut: findings, audience: 'ship', ship })
  .replace(/<[^>]+>/g, ' ').replace(/&middot;/g, '·').replace(/\s+/g, ' ');
const tj = text([jf], 'Journey');
assert.ok(/ON OBP BY SAT 5 DEC/.test(tj), `the tile is the on-OBP date: ${tj.slice(tj.indexOf('ON OBP'), tj.indexOf('ON OBP') + 80)}`);
assert.ok(!/DUE DATE SAT 5 DEC|DUE DATE TUE 5 JAN/.test(tj), 'no DUE DATE tile on an Azamara row');
assert.ok(/DUE THIS WEEK/.test(tj), 'judged on the place-by date, not the BWS date 36 days out');
assert.ok(/to the order on OBP by Sat 5 Dec \(BWS date Tue 5 Jan ?\)/.test(tj), `the sentence carries both: ${tj.slice(tj.indexOf('Add'), tj.indexOf('Add') + 160)}`);
assert.ok(/ON OBP BY \(Azamara\) is the day your order must be on OBP: one month before the BWS warehouse date/.test(tj), 'the key explains the label');
assert.ok(!/has passed/.test(tj));
const tv = text([vf], 'Vision');
assert.ok(/DUE DATE MON 7 DEC/.test(tv) && /to the order due Mon 7 Dec/.test(tv) && !/ON OBP/.test(tv), `Royal unchanged: ${tv.slice(0, 300)}`);
// Past the place-by date, before the BWS date: LATE, and the order can still go on today.
const tl = text([jf], 'Journey', '2026-12-10');
// The badge sits right after the item name; the key's own "LATE the date passed" must not satisfy this.
assert.ok(/TN619Y YELLOW TONER LATE /.test(tl) && !/TN619Y YELLOW TONER DUE THIS WEEK/.test(tl), `the badge is LATE: ${tl.slice(tl.indexOf('TN619Y'), tl.indexOf('TN619Y') + 60)}`);
assert.ok(/The on-OBP date has passed\. Put it on today\./.test(tl), tl.slice(tl.indexOf('ON OBP'), tl.indexOf('ON OBP') + 400));
// Nothing to add and the date past (Pursuit TNP75, 7 Dec 2026): no "put it on today".
const tz = text([{ ...jf, add_qty: 0 }], 'Journey', '2026-12-10');
assert.ok(/Nothing to add to the order on OBP by Sat 5 Dec \(BWS date Tue 5 Jan ?\)\. The on-OBP date has passed\. (?!Put it on today)/.test(tz), tz.slice(tz.indexOf('Nothing'), tz.indexOf('Nothing') + 200));
assert.ok(!/Put it on today/.test(tz));
assert.ok(/TN619Y YELLOW TONER DUE THIS WEEK /.test(tj), 'and before the place-by date it is DUE THIS WEEK');
// A fleet list with no Azamara row does not explain a label it does not use.
const fleetNoAz = renderWeekly([], [], today, { gaps: [], deliveries: [], schedules: [], checked: ['Vision'], runsOut: [vf] }).replace(/<[^>]+>/g, ' ');
assert.ok(!/ON OBP BY \(Azamara\)/.test(fleetNoAz));
// The list sorts on the effective deadline: Journey (5 Dec) before Vision (7 Dec).
const sorted = [vf, jf].sort(byDueDate).map((f) => f.ship);
assert.deepEqual(sorted, ['Journey', 'Vision']);

// 5. A voyage row (no order yet) on the Azamara schedule. Its window opens a
// week before the on-OBP date, not a week before the BWS date (8 Dec 2026:
// keyed on BWS, the row reached a crew three weeks after the on-OBP date).
{
  const { actionable } = await import('../src/lib/due.js');
  const row = (dayToday, daysToDue) => classifyAll([
    { ship: 'Journey', voyage: null, mot: 'AZAMARA BWS', due_date: '2027-01-05', loading_delivery_date: '2027-03-10', loading_port: 'San Antonio', po_state: 'none', date_changed: 0, days_to_due: daysToDue, order_lines: 0 },
  ], dayToday)[0];
  const render = (rows, day) => renderWeekly(actionable(rows), rows, day, { gaps: [], deliveries: [], schedules: [], checked: ['Journey'], runsOut: [], audience: 'ship', ship: 'Journey' })
    .replace(/<[^>]+>/g, ' ').replace(/&middot;/g, '·').replace(/\s+/g, ' ');
  // 20 Nov: BWS 46 days out, on-OBP date 15 days out. Not yet.
  const early = row('2026-11-20', 46);
  assert.equal(early.place_by, '2026-12-05'); assert.equal(early.days_to_place, 15);
  assert.equal(early.state, 'upcoming');
  // 30 Nov: on-OBP date 5 days out (BWS 36 days out): DUE NOW, ORDER NOW.
  const now = row('2026-11-30', 36);
  assert.equal(now.state, 'DUE NOW', 'the window is the on-OBP date');
  assert.equal(now.days_to_place, 5);
  const tn = render([now], '2026-11-30');
  assert.ok(/ON OBP BY SAT 5 DEC/.test(tn) && /Journey ORDER NOW No order yet\. Put it on OBP by Sat 5 Dec ?\. The BWS warehouse date is Tue 5 Jan/.test(tn), tn.slice(tn.indexOf('ON OBP BY S'), tn.indexOf('ON OBP BY S') + 220));
  // 10 Dec: on-OBP date passed, BWS 26 days out: still DUE NOW (can still go
  // on), badge LATE, the line says put it on today.
  const late = row('2026-12-10', 26);
  assert.equal(late.state, 'DUE NOW');
  assert.equal(late.days_to_place, -5);
  const tl2 = render([late], '2026-12-10');
  assert.ok(/Journey LATE No order yet\. The on-OBP date was Sat 5 Dec ?\. Put it on OBP today\. The BWS warehouse date is Tue 5 Jan/.test(tl2), tl2.slice(tl2.indexOf('ON OBP BY S'), tl2.indexOf('ON OBP BY S') + 240));
  // 6 Jan: the BWS date has passed: MISSED, as before.
  assert.equal(row('2027-01-06', -1).state, 'MISSED');
  // A Royal row keeps the BWS-free rule: due in 10 days is upcoming, in 7 is DUE NOW.
  const royal = (d) => classifyAll([{ ship: 'Vision', voyage: 'V1', mot: 'HOTEL - BIWEEKLY HOTEL', due_date: '2026-12-10', loading_delivery_date: '2027-01-13', loading_port: 'MIAMI', po_state: '', date_changed: 0, days_to_due: d, order_lines: 0 }], '2026-11-30')[0];
  assert.equal(royal(10).state, 'upcoming'); assert.equal(royal(7).state, 'DUE NOW'); assert.equal(royal(7).days_to_place, null);
  // Fleet order: Journey's on-OBP date (5 Dec) comes before Vision's due date (10 Dec),
  // though its BWS date (5 Jan) is later.
  const both = classifyAll([
    { ship: 'Vision', voyage: 'V1', mot: 'HOTEL - BIWEEKLY HOTEL', due_date: '2026-12-10', loading_delivery_date: '2027-01-13', loading_port: 'MIAMI', po_state: '', date_changed: 0, days_to_due: 10, order_lines: 0 },
    { ship: 'Journey', voyage: null, mot: 'AZAMARA BWS', due_date: '2027-01-05', loading_delivery_date: '2027-03-10', loading_port: 'San Antonio', po_state: 'none', date_changed: 0, days_to_due: 36, order_lines: 0 },
  ], '2026-11-30');
  assert.deepEqual(both.map((x) => x.ship), ['Journey', 'Vision']);
}

console.log('ok - azamara place-by: a month before the BWS date, on Azamara rows only; the tile, the badge, the sort and the sentence follow it; the BWS date stays the last day');
