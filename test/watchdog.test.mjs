// node test/watchdog.test.mjs
// The night agent's contract, tested against a fake D1. The point of these is
// that a check which silently stops finding things is indistinguishable from a
// healthy system, so each one is pinned.

import { runWatchdog, ELIGIBLE_MOT_SQL, AZAMARA_MAX_SILENCE_DAYS } from '../src/lib/watchdog.js';
import assert from 'node:assert';

// Minimal D1 stand-in: matches on a distinctive fragment of each query.
function fakeDb(responses, log = []) {
  const pick = (sql) => {
    for (const [frag, val] of responses) if (sql.includes(frag)) return val;
    return null;
  };
  return {
    prepare(sql) {
      return {
        bind() { return this; },
        async first() { const v = pick(sql); return Array.isArray(v) ? v[0] : v; },
        async all() { const v = pick(sql); return { results: Array.isArray(v) ? v : (v ? [v] : []) }; },
        // The whole statement, not a 60-character prefix: the scoping bugs this
        // file pins live in the WHERE clause and the subquery, not the first line.
        async run() { log.push(sql.replace(/\s+/g, ' ').trim()); return {}; },
      };
    },
  };
}

const TODAY = '2026-09-10';

// A consumption series that is boring on purpose: the anomaly check must find
// nothing in it, so any finding in the "clean" case below is a real regression.
const flatConsumption = ['09-01','09-02','09-03','09-04','09-05','09-06','09-07']
  .map((d) => ({ ship: 'Summit', item: 'TONER TN-514K BLACK', date: `2026-${d}`, value: 12 }));

const base = [
  ['MAX(snapshot_date) inv', { inv: '2026-09-10', it: '2026-09-10' }],
  ['SUM(CASE WHEN eta GLOB', { n: 2204, bad: 0 }],
  ['WHERE NOT (', []],
  ["'azamara-mls:prev'", { n: 0 }],
  ['HAVING COUNT(*) > 1', []],
  ['MAX(loading_delivery_date) last_load', [{ ship: 'Summit', last_load: '2027-03-28', rows_: 29 }]],
  ['COUNT(DISTINCT ship) n FROM par', { n: 48 }],
  ["note LIKE 'weekly run%'", { ts: '2026-09-08 12:00:00' }],
  ["sender = 'cron' AND note LIKE '%send%'", { ts: '2026-09-08 12:00:00' }],
  ['%FAILED%', []],
  ['Azamara MLS REFUSED%', []],
  // The mail route. In the clean fixture an MLS arrived recently and mail is
  // reaching the Worker, so check 9 stays quiet.
  ["note LIKE 'Azamara MLS%' AND note NOT LIKE '% REFUSED:%'", { ts: '2026-09-01 08:00:00' }],
  ["sender NOT IN ('cron', 'watchdog')", { n: 6, ts: '2026-09-01 08:00:00' }],
  // The ship-name join. Both sides spell Summit the same way, so nothing is
  // unmatched and the check stays quiet.
  ['DISTINCT ship FROM schedule_order', [{ ship: 'Summit' }]],
  ['DISTINCT ship FROM obp_intransit', [{ ship: 'Summit' }]],
  ['WITH eligible AS', []],
  // Column probes. A probe that comes back empty means the check CANNOT RUN,
  // which is reported - never treated as a clean result.
  ['PRAGMA table_info(obp_intransit)',
    ['ship', 'eta', 'snapshot_date', 'item_description', 'qty'].map((name) => ({ name }))],
  ['PRAGMA table_info(consumption_snapshot)',
    ['ship', 'item', 'snapshot_date', 'on_hand'].map((name) => ({ name }))],
  ['FROM consumption_snapshot', flatConsumption.map((r) => ({ ...r }))],
];
const withRow = (frag, val) => base.map(([f, v]) => (f === frag ? [f, val] : [f, v]));

// ---- Schedule coverage: the two silences that compounded (13 Oct 2026) ----
// Both were LATENT when found - no ship was in either state - which is exactly
// why they are pinned: a guard with no live trigger is the kind that rots
// unnoticed until the upload that needs it.

// A ship whose every eligible row has a NULL loading date produced NO finding.
// MAX(loading_delivery_date) is NULL, Date.parse(null) is NaN, and NaN fails
// both `< 0` and `< 30`, so it fell through schedule_expired AND
// schedule_expiring - while still counting as covered. Two silences that
// compound into "that ship is fine".
{
  const r = await runWatchdog({ HON: fakeDb(withRow('MAX(loading_delivery_date) last_load', [
    { ship: 'Summit', last_load: '2027-03-28', rows_: 29 },
    { ship: 'Riviera', last_load: null, rows_: 17 },
  ])) }, TODAY, { repair: false });
  const undated = r.findings.filter((f) => f.check === 'schedule_undated');
  assert.equal(undated.length, 1, 'a ship with no usable loading date must be reported');
  assert.match(undated[0].detail, /Riviera/);
  assert.match(undated[0].detail, /17 eligible schedule rows/);
  assert.equal(undated[0].severity, 'critical');
  assert.equal(r.findings.filter((f) => f.check === 'schedule_expired'
    && f.detail.includes('Riviera')).length, 0, 'undated is not expired');
  assert.equal(r.findings.filter((f) => f.check === 'schedule_expiring'
    && f.detail.includes('Riviera')).length, 0, 'undated is not expiring');
  assert.equal(r.findings.filter((f) => f.check === 'schedule_undated'
    && f.detail.includes('Summit')).length, 0, "Summit's real date is untouched");
}

// '' and a non-ISO date are the same fault as NULL: the column is TEXT and a
// bad upload puts '', 'TBC' or a d/m/y string in it. Date.parse gives NaN for
// all of them, which is the silent path this guard closes.
for (const bad of ['', 'TBC', '28/03/2027']) {
  const r = await runWatchdog({ HON: fakeDb(withRow('MAX(loading_delivery_date) last_load',
    [{ ship: 'Riviera', last_load: bad, rows_: 4 }])) }, TODAY, { repair: false });
  assert.equal(r.findings.filter((f) => f.check === 'schedule_undated').length, 1,
    `last_load ${JSON.stringify(bad)} must be reported, not silently skipped`);
}

// coverage compared a COUNT of schedule_order ships against a COUNT of par
// ships. Equal counts read as full coverage even when they were not the same
// ships, and once covered >= fleet.n the check could not fire at all. It now
// names the ships actually missing, which a count cannot be inflated past.
{
  const resp = [...base.map(([f, v]) => (
    f === 'MAX(loading_delivery_date) last_load'
      ? [f, [{ ship: 'Summit', last_load: '2027-03-28', rows_: 29 },
             { ship: 'Ghost', last_load: '2027-03-28', rows_: 3 }]]
      : f === 'COUNT(DISTINCT ship) n FROM par' ? [f, { n: 2 }] : [f, v])),
    ['SELECT DISTINCT ship FROM par', [{ ship: 'Summit' }, { ship: 'Solstice' }]]];
  const r = await runWatchdog({ HON: fakeDb(resp) }, TODAY, { repair: false });
  const cov = r.findings.filter((f) => f.check === 'coverage');
  assert.equal(cov.length, 1, 'counts tie at 2 and 2, but Solstice has no schedule');
  assert.match(cov[0].detail, /Solstice cannot be checked at all/);
  assert.ok(!cov[0].detail.includes('Ghost'), 'a ship absent from par is not an uncovered ship');
}

// If the par list is unavailable the check must behave exactly as before, so a
// hiccup on one query cannot turn coverage silent.
{
  const r = await runWatchdog({ HON: fakeDb(base) }, TODAY, { repair: false });
  const cov = r.findings.filter((f) => f.check === 'coverage');
  assert.equal(cov.length, 1);
  assert.match(cov[0].detail, /the rest cannot be checked at all/);
}


// A stale feed is the failure that makes every other number a lie.
const stale = await runWatchdog(
  { HON: fakeDb(withRow('MAX(snapshot_date) inv', { inv: '2026-09-04', it: '2026-09-04' })) },
  TODAY, { repair: false });
assert.equal(stale.counts.critical, 2, 'a 6-day-old feed must be critical on both tables');

// Export format drift: eta stops being an Excel serial and every date match dies.
const drift = await runWatchdog(
  { HON: fakeDb(withRow('SUM(CASE WHEN eta GLOB', { n: 2204, bad: 2204 })) },
  TODAY, { repair: false });
assert.ok(drift.findings.some((f) => f.check === 'eta_format'), 'eta format drift must be caught');

// Out-of-scope rows WE wrote are repaired. Rows another app wrote are reported
// and LEFT ALONE - a watchdog that quietly deletes a neighbour's data is worse
// than the problem it solves. The live database had exactly this case: 10
// Symphony rows written by cims-hon's own ingest, source 'email'.
const log = [];
const scoped = await runWatchdog(
  { HON: fakeDb(withRow('WHERE NOT (', [
    { mot: 'WINE', source: 'ordering-schedule', n: 40 },
    { mot: 'MEDICAL', source: 'email', n: 12 },
  ]), log) },
  TODAY, { repair: true });
assert.ok(scoped.repairs.some((r) => r.includes('40 out-of-scope')), 'must repair only our own 40 rows');
assert.ok(log.some((s) => s.startsWith('DELETE FROM schedule_order')), 'must actually delete');
assert.ok(scoped.findings.some((f) => f.check === 'scope' && f.detail.includes('NOT touched')),
  "another app's 12 rows must be reported, never deleted");

// THE BUG THAT WOULD HAVE DESTROYED DATA. Symphony's schedule carries
// "HOTEL BIWEEKLY - HOTEL". The old normaliser turned the hyphen into a space,
// left a DOUBLE space, failed the LIKE, and classified all 10 of Symphony's
// real voyages as out-of-scope - which the repair step would then have deleted.
const squash = (m) => m.toUpperCase().replace(/-/g, '').replace(/ /g, '');
for (const mot of ['HOTEL BIWEEKLY HOTEL', 'HOTEL BIWEEKLY - HOTEL', 'HOTEL BIWEEKLY - HOTEL ',
                   'HOTEL MONTHLY', 'HOTEL MONTHLY LOCAL']) {
  assert.ok(squash(mot).startsWith('HOTELBIWEEKLYHOTEL') || squash(mot).startsWith('HOTELMONTHLY'),
    `"${mot}" must be recognised as ours`);
}
for (const mot of ['HOTEL BIWEEKLY FOOD', 'HOTEL WEEKLY HOTEL', 'WINE', 'PHOTO MONTHLY']) {
  assert.ok(!squash(mot).startsWith('HOTELBIWEEKLYHOTEL') && !squash(mot).startsWith('HOTELMONTHLY'),
    `"${mot}" must NOT be treated as ours`);
}
assert.ok(ELIGIBLE_MOT_SQL.includes("REPLACE(REPLACE(mot,'-',''),' ','')"),
  'the SQL must squash hyphens AND spaces, not swap hyphens for spaces');

// A ship whose schedule has run out is invisible to the weekly check - the
// worst state, because it looks identical to a ship with nothing due.
const expired = await runWatchdog(
  { HON: fakeDb(withRow('MAX(loading_delivery_date) last_load',
    [{ ship: 'Odyssey', last_load: '2026-08-01', rows_: 11 }])) },
  TODAY, { repair: false });
assert.ok(expired.findings.some((f) => f.check === 'schedule_expired'), 'expired schedule must be critical');

// THE OTHER BUG THAT WOULD HAVE DESTROYED DATA. The de-dupe repair's DELETE
// had no scope: its subquery grouped over the WHOLE table, so a duplicate among
// OUR rows de-duplicated every other MOT and every other app's rows too.
const dlog = [];
await runWatchdog(
  { HON: fakeDb(withRow('HAVING COUNT(*) > 1',
    [{ ship: 'Journey', voyage: null, mot: 'AZAMARA BWS', due_date: '2026-10-02', n: 2 }]), dlog) },
  TODAY, { repair: true });
const del = dlog.find((q) => q.startsWith('DELETE FROM schedule_order') && q.includes('id NOT IN'));
assert.ok(del, 'the de-dupe repair must still run');
const fullDelete = dlog.filter((q) => q.startsWith('DELETE FROM schedule_order'));
for (const q of fullDelete) {
  assert.ok(!/DELETE FROM schedule_order WHERE id NOT IN/.test(q),
    'the de-dupe DELETE must never be unscoped - it would reach other apps rows');
}

// Ships whose name does not match between the schedule and OBP read as MISSING
// EVERYTHING, confidently and forever, because the whole ordered test is that
// join. Silence there is the most expensive kind.
const join = await runWatchdog(
  { HON: fakeDb(withRow('DISTINCT ship FROM obp_intransit', [{ ship: 'Allure of the Seas' }])
      .map(([f, v]) => (f === 'DISTINCT ship FROM schedule_order' ? [f, [{ ship: 'Odyssey' }]] : [f, v]))) },
  TODAY, { repair: false });
assert.ok(join.findings.some((f) => f.check === 'ship_join'),
  'a schedule ship with no OBP name match must be reported');

// A weekly cron that stops firing looks exactly like a quiet week. It must not.
const silent = await runWatchdog(
  { HON: fakeDb(withRow("note LIKE 'weekly run%'", { ts: null })) }, TODAY, { repair: false });
assert.ok(silent.findings.some((f) => f.check === 'weekly_silent'),
  'a weekly email that has never run must be reported');

// A check that cannot read its columns must say CANNOT RUN, never come back
// empty and be read as healthy.
const blind = await runWatchdog(
  { HON: fakeDb(withRow('PRAGMA table_info(consumption_snapshot)', [])) }, TODAY, { repair: false });
assert.ok(blind.findings.some((f) => f.check === 'anomaly_blocked'),
  'a missing table must be reported as blocked, not as clean');

// THE ROUTE THAT NEVER EXISTED. On 10 Sep 2026 Ray's MLS bounced with
// 550 5.1.1 "Address does not exist": azamara@cims.work had no Email Routing
// rule, so no mail ever reached this Worker. Every check was clean and /health
// showed 14 azamara-mls rows, because those had been loaded by another path.
// A feed that has NEVER delivered must not read as a feed with nothing to say.
const noRoute = await runWatchdog(
  { HON: fakeDb(withRow("sender NOT IN ('cron', 'watchdog')", { n: 0, ts: null })
      .map(([f, v]) => (f === "note LIKE 'Azamara MLS%' AND note NOT LIKE '% REFUSED:%'" ? [f, { ts: null }] : [f, v]))) },
  TODAY, { repair: false });
const route = noRoute.findings.find((f) => f.check === 'mail_route');
assert.ok(route, 'a Worker that has never received mail must say so');
assert.equal(route.severity, 'critical');
assert.ok(/azamara@cims\.work/.test(route.detail),
  'the finding must name the address whose route is missing, not just "no mail"');

// A DIFFERENT FAULT WITH THE SAME SYMPTOM. Mail is arriving and none of it
// parses as an MLS: the route is fine and the identity test or the format is
// not. Telling Miguel to go fix a Cloudflare rule here would waste the day.
const noMls = await runWatchdog(
  { HON: fakeDb(withRow("note LIKE 'Azamara MLS%' AND note NOT LIKE '% REFUSED:%'", { ts: null })) }, TODAY, { repair: false });
const parse = noMls.findings.find((f) => f.check === 'mail_route');
assert.ok(parse, 'mail that never parses as an MLS must be reported');
assert.ok(!/Email Routing/.test(parse.detail),
  'this case must NOT blame the route - mail is arriving');
assert.ok(/ingest_log/.test(parse.detail), 'it must point at the rejected-mail log');

// Ray publishes monthly. Silence past that window is the feed stopping.
const staleMls = await runWatchdog(
  { HON: fakeDb(withRow("note LIKE 'Azamara MLS%' AND note NOT LIKE '% REFUSED:%'", { ts: '2026-06-01 08:00:00' })) },
  TODAY, { repair: false });
assert.ok(staleMls.findings.some((f) => f.check === 'mail_route' && f.detail.includes('101 days ago')),
  'an MLS that stopped arriving must be reported with its age');

// ...and a publication inside the window is silence, not a finding. A check
// that fires on a healthy month is filtered within two.
const freshMls = await runWatchdog(
  { HON: fakeDb(withRow("note LIKE 'Azamara MLS%' AND note NOT LIKE '% REFUSED:%'",
    { ts: '2026-08-20 08:00:00' })) }, TODAY, { repair: false });
assert.ok(!freshMls.findings.some((f) => f.check === 'mail_route'),
  `${AZAMARA_MAX_SILENCE_DAYS} days is the window, and 21 is inside it`);

// Clean is clean: only the coverage warning, no criticals, nothing repaired.
const clean = await runWatchdog({ HON: fakeDb(base) }, TODAY, { repair: false });
assert.equal(clean.findings.length, 1,
  `only the 1-of-48 coverage warning is expected here, got: ${clean.findings.map((f) => f.check).join(', ')}`);
assert.equal(clean.counts.critical, 0);
assert.equal(clean.repairs.length, 0);

console.log('ok - watchdog catches stale feed, format drift, scope leaks and expired schedules,');
console.log('     repairs only its own rows, and recognises the hyphenated MOT variant');

// ---- The feed checks judge the copy the readers USE ----
// 13 Oct 2026: "OBP feed not moving - STILL STANDING 26 DAYS" was about the
// workbook mirror, while every reader ran on the fresh CSV copy. And once the
// workbook mail is retired the mirror stops entirely: judged alone, check 1
// would then page critical every night forever.
{
  const T = '2026-10-13';
  const days = (from, n) => Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.parse(from) - i * 86400000); return d.toISOString().slice(0, 10);
  });
  const series = (dates, sumOf) => dates.map((d, i) => ({ d, n: 3550, s: sumOf(i) }));
  // Mirror: 8 Oct content re-stamped through the 12th (the live shape).
  const mirror = series(days('2026-10-12', 8), (i) => (i <= 4 ? 14269 : 13595));
  const csvMoving = series(days('2026-10-12', 7), (i) => 15087 - i * 200);
  const csvFrozen = series(days('2026-10-12', 7), () => 15087);
  const COLS = ['ship', 'part_number', 'on_hand', 'qty', 'snapshot_date'].map((name) => ({ name }));
  const scenario = ({ mirrorLatest, mirrorRows, csvRows }) => fakeDb([
    // most specific first: frozenFor reads LIMIT 7, obpSource's effectiveDate LIMIT 60
    ['FROM weekly_obp_inventory GROUP BY snapshot_date ORDER BY snapshot_date DESC LIMIT 7', csvRows],
    ['FROM weekly_obp_intransit GROUP BY snapshot_date ORDER BY snapshot_date DESC LIMIT 7', csvRows],
    ['FROM obp_inventory GROUP BY snapshot_date', mirrorRows],
    ['FROM obp_intransit GROUP BY snapshot_date', mirrorRows],
    ['PRAGMA table_info(weekly_obp_inventory)', COLS],
    ['PRAGMA table_info(weekly_obp_intransit)', COLS],
    ['MAX(snapshot_date) d FROM weekly_obp_inventory', { d: '2026-10-12' }],
    ['MAX(snapshot_date) d FROM weekly_obp_intransit', { d: '2026-10-12' }],
    ['MAX(snapshot_date) d FROM obp_inventory', { d: mirrorLatest }],
    ['MAX(snapshot_date) d FROM obp_intransit', { d: mirrorLatest }],
    ...withRow('MAX(snapshot_date) inv', { inv: mirrorLatest, it: mirrorLatest }),
  ]);
  const feedChecks = (w) => w.findings.filter((f) => ['feed', 'feed_frozen', 'mirror_stale'].includes(f.check));

  // 1. Today's live shape: workbook frozen, CSV moving -> one worth-knowing line, no page.
  const live = feedChecks(await runWatchdog({ HON: scenario({ mirrorLatest: '2026-10-12', mirrorRows: mirror, csvRows: csvMoving }) }, T, { repair: false }));
  assert.deepEqual(live.map((f) => `${f.severity}:${f.check}`), ['warn:mirror_stale'], JSON.stringify(live));
  assert.match(live[0].detail, /last changed 2026-10-08/);
  assert.match(live[0].detail, /reads the CSV copy \(2026-10-12\)/);

  // 2. OBP's own export stops moving: THAT pages, on the table the readers use.
  const stuck = feedChecks(await runWatchdog({ HON: scenario({ mirrorLatest: '2026-10-12', mirrorRows: mirror, csvRows: csvFrozen }) }, T, { repair: false }));
  const fz = stuck.filter((f) => f.check === 'feed_frozen');
  assert.equal(fz.length, 2, JSON.stringify(stuck));
  assert.ok(fz.every((f) => f.severity === 'critical' && /^weekly_obp_/.test(f.detail)), JSON.stringify(fz));

  // 3. The workbook mail retired: mirror two weeks silent, CSV fresh -> nothing at all.
  const retired = feedChecks(await runWatchdog({ HON: scenario({ mirrorLatest: '2026-09-30', mirrorRows: mirror.map((r) => ({ ...r, d: '2026-09-30' })).slice(0, 1), csvRows: csvMoving }) }, T, { repair: false }));
  assert.deepEqual(retired, [], `a retired workbook is silence, not a page: ${JSON.stringify(retired)}`);
  console.log('ok - watchdog: feed age and movement are judged on the copy the readers use; a stale workbook is worth knowing, a retired one is silent');
}

// ---- Memory: a finding is mailed the night it appears, then goes quiet ----
// Miguel emptied WATCHDOG_TO on 10 Sep 2026 because a stateless check would
// repeat a standing condition nightly until it was filtered. The feed freeze of
// 10-16 Sep was then detected every night and told nobody. Memory is the fix:
// new once, quiet after, a weekly reminder while a critical stands.
{
  process.emitWarning = () => {};
  const { DatabaseSync } = await import('node:sqlite');
  const { rememberFindings, markMailed, findingKey } = await import('../src/lib/watchdog.js');
  const db = new DatabaseSync(':memory:');
  const hon = {
    prepare(sql) {
      const binds = [];
      const stmt = {
        bind(...a) { binds.push(...a); return stmt; },
        async all() { return { results: db.prepare(sql).all(...binds) }; },
        async first() { return db.prepare(sql).get(...binds) ?? null; },
        async run() { return db.prepare(sql).run(...binds); },
      };
      return stmt;
    },
  };
  const frozen = (n) => ({ severity: 'critical', check: 'feed_frozen', detail: `obp_inventory content identical for ${n} consecutive snapshots (3482 rows, total 13990)` });
  const cover = { severity: 'warn', check: 'coverage', detail: '36 of 48 ships have an ordering schedule loaded' };
  assert.equal(findingKey(frozen(5)), findingKey(frozen(6)), 'a count that ticks up is the same finding, not a new one');

  const n1 = await rememberFindings(hon, { findings: [frozen(5), cover] }, '2026-09-11');
  assert.equal(n1.fresh.length, 2, 'night one: everything is new');
  await markMailed(hon, n1.fresh, '2026-09-11'); // the digest went out
  const n2 = await rememberFindings(hon, { findings: [frozen(6), cover] }, '2026-09-12');
  assert.equal(n2.fresh.length, 0, 'night two: nothing new, nothing to mail');
  assert.equal(n2.standing.length, 2);
  assert.equal(n2.reminders.length, 0);
  const n8 = await rememberFindings(hon, { findings: [frozen(12), cover] }, '2026-09-18');
  assert.equal(n8.fresh.length, 0);
  assert.equal(n8.reminders.length, 1, 'a critical still standing after seven days is mentioned again');
  assert.equal(n8.reminders[0].check, 'feed_frozen', 'the warn is not');
  await markMailed(hon, n8.reminders, '2026-09-18');
  const n9 = await rememberFindings(hon, { findings: [frozen(13), cover, { severity: 'critical', check: 'delivery', detail: 'Apex: 1 order due -> ax@x: bounced' }] }, '2026-09-19');
  assert.equal(n9.fresh.length, 1, 'a genuinely new finding is new');
  assert.equal(n9.fresh[0].check, 'delivery');
  console.log('ok - watchdog memory: new once, quiet after, a weekly reminder only while a critical stands');
}

// REVIEW OF 17 Sep 2026: a finding that grows from warn to critical is news,
// and a reminder counts from the last time it was mailed, so one missed night
// cannot skip a week.
{
  const { DatabaseSync } = await import('node:sqlite');
  const { rememberFindings, markMailed } = await import('../src/lib/watchdog.js');
  const db = new DatabaseSync(':memory:');
  const hon = {
    prepare(sql) {
      const binds = [];
      const stmt = {
        bind(...a) { binds.push(...a); return stmt; },
        async all() { return { results: db.prepare(sql).all(...binds) }; },
        async first() { return db.prepare(sql).get(...binds) ?? null; },
        async run() { return db.prepare(sql).run(...binds); },
      };
      return stmt;
    },
  };
  const feed = (sev, days) => ({ severity: sev, check: 'feed', detail: `obp_inventory last snapshot 2026-09-19, ${days} days old` });
  const d1 = await rememberFindings(hon, { findings: [feed('warn', 2)] }, '2026-09-21');
  assert.equal(d1.fresh.length, 1);
  await markMailed(hon, d1.fresh, '2026-09-21');
  const d2 = await rememberFindings(hon, { findings: [feed('warn', 3)] }, '2026-09-22');
  assert.equal(d2.fresh.length, 0, 'same warning, same finding');
  const d3 = await rememberFindings(hon, { findings: [feed('critical', 4)] }, '2026-09-23');
  assert.equal(d3.fresh.length, 1, 'warn -> critical is mailed as new');
  assert.ok(d3.fresh[0].escalated, 'and marked as an escalation');
  await markMailed(hon, d3.fresh, '2026-09-23');
  const d4 = await rememberFindings(hon, { findings: [feed('critical', 5)] }, '2026-09-24');
  assert.equal(d4.fresh.length, 0);
  assert.equal(d4.reminders.length, 0);
  // Night 7 after the escalation mail (09-30) is missed entirely; night 8 must still remind.
  const d8 = await rememberFindings(hon, { findings: [feed('critical', 12)] }, '2026-10-01');
  assert.equal(d8.reminders.length, 1, 'eight days after the last mail: reminded, not skipped to day 14');
  await markMailed(hon, d8.reminders, '2026-10-01');
  const d9 = await rememberFindings(hon, { findings: [feed('critical', 13)] }, '2026-10-02');
  assert.equal(d9.reminders.length, 0, 'and not again the next night');
  // FLAPPING (review, 18 Sep): warn -> critical was mailed at critical; a dip
  // to warn and back to critical is not news again.
  await rememberFindings(hon, { findings: [feed('warn', 14)] }, '2026-10-03');
  const flap = await rememberFindings(hon, { findings: [feed('critical', 15)] }, '2026-10-04');
  assert.equal(flap.fresh.length, 0, 'already mailed at critical: not an escalation');
  // A FAILED SEND (review, 18 Sep): nothing stamped, so the finding is offered again.
  const nu = { severity: 'critical', check: 'delivery', detail: 'Apex: bounced' };
  const e1 = await rememberFindings(hon, { findings: [nu] }, '2026-10-05');
  assert.equal(e1.fresh.length, 1);
  // (the caller's send fails: markMailed is never called)
  const e2 = await rememberFindings(hon, { findings: [nu] }, '2026-10-06');
  assert.equal(e2.fresh.length, 1, 'never mailed = still new the next night');
  await markMailed(hon, e2.fresh, '2026-10-06');
  const e3 = await rememberFindings(hon, { findings: [nu] }, '2026-10-07');
  assert.equal(e3.fresh.length, 0, 'mailed once: quiet');
  console.log('ok - watchdog memory: an escalation is news once; reminders count from the last mail; a failed send is offered again');
}

// ---- Delivery: Monday's emails are checked against cims-mail's log ----
{
  const mailRows = [
    { to_json: '["ax_printer@celebrity.com"]', subject: 'Apex: 1 order due', status: 'sent', delivery_status: 'bounced', delivery_detail: '550 no such user', created_at: '2026-09-07 12:00:10' },
    { to_json: '["qs_pm@azamaraships.com"]', subject: 'Quest: 3 running out', status: 'sent', delivery_status: 'delayed', delivery_detail: null, created_at: '2026-09-07 12:00:11' },
    { to_json: '["an_printerspecialist@rccl.com"]', subject: 'Anthem: 1 order due', status: 'sent', delivery_status: 'delivered', delivery_detail: null, created_at: '2026-09-07 12:00:12' },
  ];
  const MAIL = fakeDb([['FROM mail_log', mailRows]]);
  const r = await runWatchdog({ HON: fakeDb(base), MAIL }, TODAY, { repair: false });
  const del = r.findings.filter((f) => f.check === 'delivery');
  assert.equal(del.length, 2, `one bounce and one delay: ${JSON.stringify(del)}`);
  assert.ok(del.some((f) => f.severity === 'critical' && /Apex/.test(f.detail) && /bounced/.test(f.detail)), 'a bounce is critical and names the ship');
  assert.ok(del.some((f) => f.severity === 'warn' && /Quest/.test(f.detail)), 'a delay is a warning');
  assert.ok(!del.some((f) => /Anthem/.test(f.detail)), 'a delivered email is not mentioned');
  assert.equal(r.counts.delivery, '3 weekly emails checked');
  const none = await runWatchdog({ HON: fakeDb(base) }, TODAY, { repair: false });
  assert.equal(none.counts.delivery, 'no MAIL binding', 'without the binding the check says it cannot run');
  console.log('ok - watchdog delivery: a bounced Monday email is critical, a delay is a warning, delivered is silent');
}


// REVIEW OF 18 Sep 2026: a chase row given back to the queue because the
// schedule judgement did not run is retried every 15 minutes; after two hours
// of that the night check must say so.
{
  const stuckRows = [{ id: 9, ship: '*', kind: 'chase', done_at: null, requested_at: '2026-09-09 13:00:00', result: 'waiting: schedule status check did not run (D1_ERROR)' }];
  const r = await runWatchdog({ HON: fakeDb([...base, ["result LIKE 'waiting:%'", stuckRows]]) }, TODAY, { repair: false });
  const q = r.findings.filter((f) => f.check === 'queue_stuck');
  assert.equal(q.length, 1, JSON.stringify(q));
  assert.ok(q[0].severity === 'critical' && /#9/.test(q[0].detail) && /retried every 15 minutes/.test(q[0].detail), q[0].detail);
  console.log('ok - watchdog: a chase row waiting on a failed judgement for hours is a critical');
}

// REVIEW OF 6 Oct 2026: A FINDING THAT CLEARED AND CAME BACK IS NEWS, NOT
// "STILL STANDING". Production: feed_frozen stood 17-30 Sep, the mirror
// refreshed on 30 Sep, the finding was ABSENT 1-5 Oct, and when it returned on
// 6 Oct the digest said "STILL STANDING 19 DAYS" - a week-reminder for a
// condition that had cleared for five nights. The row never forgot, because a
// row only ages out after 30 unseen days. A return must be mailed as fresh,
// tagged as a return, with its clock restarted; a night the check did not run
// at all must NOT count as the finding having cleared.
{
  const { DatabaseSync } = await import('node:sqlite');
  const { rememberFindings, markMailed, INGEST_SOURCE, SEEN_TABLE } = await import('../src/lib/watchdog.js');
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE ingest_log (ts TEXT, source TEXT, sender TEXT, note TEXT)');
  const hon = {
    prepare(sql) {
      const binds = [];
      const stmt = {
        bind(...a) { binds.push(...a); return stmt; },
        async all() { return { results: db.prepare(sql).all(...binds) }; },
        async first() { return db.prepare(sql).get(...binds) ?? null; },
        async run() { return db.prepare(sql).run(...binds); },
      };
      return stmt;
    },
  };
  // index.js writes the "night check: ..." line BEFORE it calls rememberFindings.
  const ran = (day) => db.prepare('INSERT INTO ingest_log VALUES (?,?,?,?)').run(`${day} 06:00:30`, INGEST_SOURCE, 'watchdog', 'night check: 2 critical, 9 warn, 0 repaired | ADMIN_KEY set');
  const frozen = { severity: 'critical', check: 'feed_frozen', detail: 'obp_inventory content identical for 5 consecutive snapshots (3482 rows, total 13990)' };
  const cover = { severity: 'warn', check: 'coverage', detail: '47 of 48 ships have an ordering schedule loaded' };

  ran('2026-09-17');
  const a = await rememberFindings(hon, { findings: [frozen, cover] }, '2026-09-17');
  assert.equal(a.fresh.length, 2);
  await markMailed(hon, a.fresh, '2026-09-17');
  for (const d of ['2026-09-18', '2026-09-19', '2026-09-20', '2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24', '2026-09-25']) {
    ran(d); await rememberFindings(hon, { findings: [frozen, cover] }, d);
  }
  ran('2026-09-26');
  const r = await rememberFindings(hon, { findings: [frozen, cover] }, '2026-09-26');
  assert.equal(r.reminders.length, 1, 'nine days standing: the weekly reminder fires');
  await markMailed(hon, r.reminders, '2026-09-26');
  // The mirror refreshes: five nights with the finding ABSENT, the check running.
  for (const d of ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05']) {
    ran(d); await rememberFindings(hon, { findings: [cover] }, d);
  }
  ran('2026-10-06');
  const back = await rememberFindings(hon, { findings: [frozen, cover] }, '2026-10-06');
  assert.equal(back.reminders.length, 0, 'a condition that cleared for five nights is NOT "still standing"');
  assert.equal(back.fresh.length, 1, `the return is mailed as news: ${JSON.stringify(back)}`);
  assert.equal(back.fresh[0].check, 'feed_frozen');
  assert.ok(back.fresh[0].returned, 'and tagged as a return, not as a first sighting');
  const row = db.prepare(`SELECT first_seen, last_mailed FROM ${SEEN_TABLE} WHERE check_ = 'feed_frozen'`).get();
  assert.equal(row.first_seen, '2026-10-06', 'its clock restarts at the return');
  assert.equal(row.last_mailed, null, 'and it is owed a mail again');
  await markMailed(hon, back.fresh, '2026-10-06');
  // A NIGHT THE CHECK DID NOT RUN is not a night the finding was absent.
  // (no ran('2026-10-07'))
  ran('2026-10-08');
  const gap = await rememberFindings(hon, { findings: [frozen, cover] }, '2026-10-08');
  assert.equal(gap.fresh.length, 0, 'a missed night must not read as "cleared and back"');
  assert.equal(gap.standing.length, 2);
  // And the digest says BACK, not NEW and not STILL STANDING, for the return.
  const { renderWatchdog } = await import('../src/lib/watchdogEmail.js');
  const html = renderWatchdog({ today: '2026-10-06', findings: [frozen, cover], repairs: [], counts: { critical: 1, warn: 1, ships_covered: 47, fleet: 48 }, fresh: back.fresh, reminders: back.reminders });
  const frozenLine = html.split('\n').find((l) => /OBP feed not moving/.test(l)) || '';
  assert.match(frozenLine, /BACK/, `the returned finding is tagged BACK: ${frozenLine.slice(0, 200)}`);
  assert.match(frozenLine, /last seen 2026-09-26/, 'and says when it was last seen (the fixture last saw it on the 26th)');
  assert.ok(!/STILL STANDING/.test(html), 'no week-reminder for a condition that cleared');
  assert.ok(!/>NEW</.test(frozenLine), 'and not NEW: Miguel has seen this one before');
  console.log('ok - watchdog memory: a finding that clears and returns is news tagged BACK; a missed night is not a clearance');
}

// ---- Check 4: WHICH HALF OF THE AZAMARA SWAP DIED DECIDES THE REPAIR ------
// saveAzamara parks the old MLS rows as 'azamara-mls:prev', inserts the new
// set, then deletes the parked set. If the INSERT failed, the parked rows are
// the only copy of Ray's schedule for four ships, and the old repair deleted
// them the next night. Restore them instead; delete only beside a live set.
{
  const only = [];
  const lonely = await runWatchdog(
    { HON: fakeDb([...withRow("'azamara-mls:prev'", { n: 40 }), ['COUNT(*) live', { live: 0 }]], only) },
    TODAY, { repair: true });
  assert.ok(lonely.repairs.some((r) => /restored 40 parked azamara-mls:prev rows/.test(r)), `parked rows with no live set are restored: ${JSON.stringify(lonely.repairs)}`);
  assert.ok(only.some((s) => s.startsWith("UPDATE schedule_order SET source = 'azamara-mls' WHERE source = 'azamara-mls:prev'")), 'by an UPDATE back to the live source');
  assert.ok(!only.some((s) => s.startsWith("DELETE FROM schedule_order WHERE source = 'azamara-mls:prev'")), 'and never deleted');

  const said = await runWatchdog(
    { HON: fakeDb([...withRow("'azamara-mls:prev'", { n: 40 }), ['COUNT(*) live', { live: 0 }]]) },
    TODAY, { repair: false });
  const f = said.findings.find((x) => x.check === 'orphan_rows');
  assert.ok(f && f.severity === 'critical' && /NO live azamara-mls rows/.test(f.detail), `with repair off it is a critical, not a warn: ${JSON.stringify(f)}`);

  const dup = [];
  const beside = await runWatchdog(
    { HON: fakeDb([...withRow("'azamara-mls:prev'", { n: 40 }), ['COUNT(*) live', { live: 48 }]], dup) },
    TODAY, { repair: true });
  assert.ok(beside.repairs.some((r) => /cleared 40 orphaned azamara-mls:prev rows/.test(r)), 'parked rows beside a live set are the duplicate, and go');
  assert.ok(dup.some((s) => s.startsWith("DELETE FROM schedule_order WHERE source = 'azamara-mls:prev'")));
  assert.ok(!dup.some((s) => s.startsWith('UPDATE schedule_order SET source')));
}
console.log('ok - watchdog: a failed MLS swap that wrote nothing has its parked rows restored, never deleted; a duplicate parked set still goes');

// ---- Check 10: THE SHIP-NAME JOIN IS CHECKED ON THE COPY THE READERS USE ---
// due.js joins on obpSource's fresher copy. With the CSV copy in use and the
// mirror gone quiet (13 Oct 2026), a check that read only obp_intransit would
// compare the schedule against a list nothing else reads.
{
  const csvCols = ['ship', 'eta_date', 'snapshot_date', 'qty', 'item_description'].map((name) => ({ name }));
  const onCsv = [
    ...base,
    ['PRAGMA table_info(weekly_obp_intransit)', csvCols],
    ['MAX(snapshot_date) d FROM weekly_obp_intransit', { d: TODAY }],
    ['DISTINCT ship FROM weekly_obp_intransit', [{ ship: 'Odyssey' }]],
  ];
  const r = await runWatchdog({ HON: fakeDb(onCsv) }, TODAY, { repair: false });
  assert.equal(r.counts.obp_source && r.counts.obp_source.intransit, 'csv', `the readers are on the CSV copy: ${JSON.stringify(r.counts.obp_source)}`);
  const join = r.findings.find((f) => f.check === 'ship_join');
  assert.ok(join, 'Summit is scheduled but absent from the CSV in-transit copy: the join is checked where it runs');
  assert.match(join.detail, /weekly_obp_intransit/);
  assert.match(join.detail, /Summit/);
}
console.log('ok - watchdog: the ship-name join is checked against the in-transit copy the readers actually use');

// ---- 16. Ray's monthly usage export ----
// The 16 Nov 2026 email planned on our own October because Ray's October
// export never came, and nothing said so. From the 8th the night check names
// the missing month; from the 15th it is critical (repeated weekly).
{
  const { RAY_EXPORT_DUE_DAY, RAY_EXPORT_CRITICAL_DAY } = await import('../src/lib/watchdog.js');
  const usage = (row) => [
    ['PRAGMA table_info(weekly_obp_consumption)', ['ship', 'part_number', 'month', 'usage', 'source'].map((name) => ({ name }))],
    ['FROM weekly_obp_consumption WHERE month', row],
    ...base,
  ];
  const run = async (row, day) => (await runWatchdog({ HON: fakeDb(usage(row)) }, day, { repair: false }))
    .findings.filter((f) => f.check.startsWith('usage_export'));
  const nov16 = await run({ obp: 0, ours: 523 }, '2026-11-16');
  assert.equal(nov16.length, 1, 'October missing on 16 Nov is named');
  assert.equal(nov16[0].severity, 'critical', 'a week past due it repeats weekly');
  assert.match(nov16[0].detail, /^Ray's October usage export from OBP is not loaded\. The Monday email plans on our own October figures, from the counts/);
  assert.match(nov16[0].detail, /tools\/ray-export\.mjs$/);
  const nov9 = await run({ obp: 0, ours: 523 }, '2026-11-09');
  assert.equal(nov9[0].severity, 'warn', 'in its second week it is a warning');
  assert.match(nov9[0].detail, /from the counts, not OBP's own figure\. Ask Ray/);
  assert.equal((await run({ obp: 0, ours: 0 }, '2026-11-09'))[0].detail.includes("cims-hon's month-end counts"), true, 'no fallback loaded either: says what is planned on');
  assert.equal((await run({ obp: 443, ours: 0 }, '2026-11-16')).length, 0, 'loaded: silent');
  assert.equal((await run({ obp: 0, ours: 523 }, '2026-11-07')).length, 0, 'first week: not yet due');
  const jan = await run({ obp: 0, ours: 0 }, '2027-01-20');
  assert.match(jan[0].detail, /^Ray's December usage export/, 'January asks for December');
  assert.ok(RAY_EXPORT_DUE_DAY === 8 && RAY_EXPORT_CRITICAL_DAY === 15);
  console.log('ok - watchdog: a missing monthly usage export from Ray is named from the 8th and repeated weekly from the 15th');
}
