// node test/checkEight.test.mjs
// Night check 8, on the ingest_log rows behind the digest of 2 Jan 2027.
import assert from 'node:assert';
import { DatabaseSync } from 'node:sqlite';
import { runWatchdog, cabinetKeyFault, refusedMonths, findingKey } from '../src/lib/watchdog.js';

const UN = 'CABINET_UPLOAD_KEY is not set on this Worker';
const cab = (...names) => `Cabinet NOT FILED: ${names.map((n) => `${n}: ${UN}`).join('; ')}`;
const brands = (m) => [`Azamara ${m}.xlsx`, `Royal ${m}.xlsx`, `Celebrity ${m}.xlsx`];
const REF = (files) => `Usage export REFUSED: two files carry the same ship sheets (AD in "${files[1]}" and in "${files[2]}"). Nothing written. | files: image.png, ${files.join(', ')}`;
const LIVE = [
  ['2026-12-30 14:44:34', cab('November 2026 CIMS Report (1).xlsx')],
  ['2026-12-30 15:06:51', `Usage export REFUSED: matches none of the month-opens 2026-12-01; closest 2026-11 (2 of 49 sheets). Nothing written. | files: image.png, ${brands('January 2026').join(', ')}`],
  ['2026-12-30 15:06:51', cab('image.png', ...brands('January 2026'))],
  ['2026-12-31 11:32:18', cab('image.png', ...brands('October 2026'))],
  ['2026-12-31 11:37:16', cab('image.png', ...brands('November 2026'))],
  ['2027-01-01 09:11:56', REF(brands('January 2026'))],
  ['2027-01-01 09:11:56', cab('image.png', ...brands('January 2026'))],
  ['2027-01-01 17:34:46', cab('image.png', ...brands('February 2026'))],
];

function env(rows, loads = [], key) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE ingest_log (id INTEGER PRIMARY KEY, ts TEXT, source TEXT, sender TEXT, note TEXT);
    CREATE TABLE weekly_obp_consumption (ship TEXT, part_number TEXT, month TEXT, usage REAL, source TEXT, loaded_at TEXT)`);
  for (const [ts, note] of rows) db.prepare("INSERT INTO ingest_log (ts, source, sender, note) VALUES (?, 'weekly-orders-email', 'x@dg3.com', ?)").run(ts, note);
  for (const [month, ships, at, source = 'ray-export'] of loads) for (let i = 0; i < ships; i++) {
    db.prepare("INSERT INTO weekly_obp_consumption VALUES (?, 'P', ?, 1, ?, ?)").run(`S${i}`, month, source, at);
  }
  const quiet = { first: null, all: { results: [] }, run: {} };
  // Tables this test does not build answer empty, as the other checks allow.
  const HON = { prepare(sql) { let b = []; const go = (k) => {
    let st; try { st = db.prepare(sql); } catch (_) { return quiet[k]; }
    if (k === 'first') return st.get(...b) || null;
    if (k === 'all') return { results: st.all(...b) };
    return st.run(...b); };
    const o = { bind(...x) { b = x; return o; }, async first() { return go('first'); }, async all() { return go('all'); }, async run() { return go('run'); } };
    return o; } };
  return { HON, ...(key ? { CABINET_UPLOAD_KEY: key } : {}) };
}
const eight = async (e, day = '2027-01-02') => (await runWatchdog(e, day, { repair: false })).findings
  .filter((f) => ['ingest_refused', 'cabinet_key'].includes(f.check));
const JAN = ['2026-01', 47, '2027-01-01 16:49:58'];

// 1. The live rows: one line, not five, and it says what to do.
let f = await eight(env(LIVE, [JAN]));
assert.equal(f.length, 1, JSON.stringify(f, null, 1));
assert.equal(f[0].check, 'cabinet_key'); assert.equal(f[0].severity, 'critical');
assert.match(f[0].detail, /6 mail\(s\)/); assert.match(f[0].detail, /Variables and Secrets/);
// 1b. Another mail the next day is the same finding, not a NEW one.
const g = await eight(env([...LIVE, ['2027-01-02 10:00:00', cab('Royal March 2026.xlsx')]], [JAN]), '2027-01-03');
assert.equal(findingKey(f[0]), findingKey(g[0]));

// 2. A refused month is reported until it is loaded whole, after the refusal, from OBP's export.
const only = [LIVE[5]];
assert.equal((await eight(env(only))).length, 1, 'not loaded');
assert.equal((await eight(env(only, [JAN]))).length, 0, 'loaded since');
assert.equal((await eight(env(only, [['2026-01', 44, '2027-01-01 16:49:58']]))).length, 1, 'a brand may be missing');
assert.equal((await eight(env(only, [['2026-01', 47, '2026-12-31 00:00:00']]))).length, 1, 'loaded before the refusal');
assert.equal((await eight(env(only, [['2026-01', 47, '2027-01-01 16:49:58', 'computed']]))).length, 1, 'our own figures are not the export');
assert.equal((await eight(env(only, [['2026-02', 47, '2027-01-01 17:34:45']]))).length, 1, 'another month');

// 3. A mail that cannot be placed in a month stays reported.
assert.deepEqual(refusedMonths(REF(brands('January 2026'))), ['2026-01']);
assert.equal(refusedMonths(REF(['Azamara January 2026.xlsx', 'Royal.xlsx', 'Celebrity January 2026.xlsx'])), null);
assert.equal(refusedMonths('Azamara MLS REFUSED: parsed 0 rows'), null);
const two = REF(['Azamara January 2026.xlsx', 'Royal January 2026.xlsx', 'Royal March 2026.xlsx']);
assert.equal((await eight(env([['2027-01-01 09:00:00', two]], [JAN]))).length, 1, 'March is still missing');

// 4. Cabinet lines no longer push an older MLS refusal out of the digest.
f = await eight(env([['2026-12-28 09:00:00', 'Azamara MLS REFUSED: parsed 0 rows'], ...LIVE], [JAN]));
assert.ok(f.some((x) => /Azamara MLS REFUSED/.test(x.detail)));

// 5. Key set: no longer critical. Key wrong: critical. Any other cabinet failure: its own line.
f = await eight(env(LIVE, [JAN], 'up_x'));
assert.deepEqual(f.map((x) => [x.check, x.severity]), [['cabinet_key', 'warn']]);
f = await eight(env([['2027-01-01 10:00:00', 'Cabinet NOT FILED: a.xlsx: HTTP 403: refused: not an upload key']], [], 'up_x'));
assert.equal(f.length, 1); assert.equal(f[0].severity, 'critical'); assert.match(f[0].detail, /refuses the key/);
assert.equal(cabinetKeyFault('Cabinet NOT FILED: a.xlsx: HTTP 500: down'), null);
f = await eight(env([['2027-01-01 10:00:00', 'Cabinet NOT FILED: a.xlsx: HTTP 500: down']], [], 'up_x'));
assert.deepEqual(f.map((x) => [x.check, x.severity]), [['ingest_refused', 'critical']]);

console.log('ok - night check 8: one cause is one line; a refused month loaded since is dropped; anything in doubt still reports');
