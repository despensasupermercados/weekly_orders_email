// node test/anomaly.test.mjs
// The Pursuit case: one keystroke, eight days undetected, a near-miss air
// freight to Japan. The number was not extreme, it was extreme FOR THAT SHIP,
// so every assertion here is about comparing a ship against its own history.

import { judgeSeries, findAnomalies, median, mad } from '../src/lib/anomaly.js';
import assert from 'node:assert';

const day = (n) => `2026-09-${String(n).padStart(2, '0')}`;
const series = (...vals) => vals.map((value, i) => ({ date: day(i + 1), value }));

assert.equal(median([3, 1, 2]), 2);
assert.equal(median([4, 1, 2, 3]), 2.5);
assert.equal(mad([10, 10, 10, 10]), 0, 'a flat series has zero spread');

// A slipped digit: 12 becomes 120. This is the shape the Pursuit error had.
const slip = judgeSeries(series(12, 11, 12, 13, 12, 11, 120));
assert.equal(slip.verdict, 'digit_slip');
assert.equal(slip.latest.value, 120);
assert.equal(slip.base, 12, 'the suspect reading must not vote on its own baseline');

// Ordinary movement is silence. An anomaly mail that cries wolf is filtered
// inside a month and then the real one is invisible too.
assert.equal(judgeSeries(series(12, 11, 12, 13, 12, 11, 14)).verdict, 'normal');
assert.equal(judgeSeries(series(100, 104, 96, 101, 99, 103, 108)).verdict, 'normal');

// A count cannot be negative. That is arithmetic, not statistics.
const neg = judgeSeries(series(5, 6, 5, 6, 5, 6, -3));
assert.equal(neg.verdict, 'impossible');

// TOO LITTLE HISTORY IS NOT A CLEAN RESULT. Judging a ship on two readings is
// how a check produces a confident wrong answer.
const thin = judgeSeries(series(4, 400));
assert.equal(thin.verdict, 'no_baseline');
assert.equal(thin.points, 2);

// A MEAN AND A STANDARD DEVIATION WOULD MISS THIS. Two bad readings drag a mean
// far enough that neither looks unusual. The median does not move.
const twoBad = judgeSeries(series(10, 10, 10, 10, 10, 900, 900));
assert.notEqual(twoBad.verdict, 'normal', 'a repeated bad reading must still be caught');

// HOW LONG IT HAS BEEN WRONG is the number that mattered on Pursuit. Not that
// the figure was bad, but that it stood for eight days and nothing said so.
const standing = judgeSeries([
  ...series(10, 10, 10, 10, 10, 10),
  { date: '2026-09-07', value: 900 },
  { date: '2026-09-08', value: 900 },
  { date: '2026-09-09', value: 900 },
]);
assert.equal(standing.since.snapshots, 3);
assert.equal(standing.since.first_seen, '2026-09-07');
assert.ok(String(standing.detail).includes('900'));

// Fleet roll-up: each (ship, item) is judged alone, and a series too short to
// judge is counted, never reported as healthy.
const rows = [
  ...series(12, 11, 12, 13, 12, 11, 120).map((p) => ({ ship: 'Pursuit', item: 'TONER CYAN', ...p })),
  ...series(8, 8, 9, 8, 9, 8, 9).map((p) => ({ ship: 'Quest', item: 'TONER CYAN', ...p })),
  ...series(3, 4).map((p) => ({ ship: 'Onward', item: 'TONER CYAN', ...p })),
];
const roll = findAnomalies(rows);
assert.equal(roll.findings.length, 1, 'only Pursuit is anomalous');
assert.equal(roll.findings[0].ship, 'Pursuit');
assert.equal(roll.judged, 2);
assert.equal(roll.no_baseline, 1, 'Onward is unjudged, and that is reported as unjudged');

console.log('ok - anomalies: a slipped digit is caught against the ship\'s own median,');
console.log('     ordinary movement stays silent, and thin history is never called clean');

// ---------------------------------------------------------------------------
// MEASURED AGAINST THE LIVE FLEET, 21 Sep 2026. The night check was raising 71
// anomalies; 64 were `digit_slip` and 61 of those were an item reaching ZERO,
// 58 of them having moved by fewer than five units. Miguel: "I hate that
// email." The two rules below took the same 1,200 live series from 71 to 5.
{
  // ZERO IS A STOCKOUT, NOT A TYPO. ratio = 0/base = 0, and 0 is always
  // <= 1/8, so every shelf that ran to nothing was called a mistyped digit.
  const toZero = judgeSeries(series(1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0));
  assert.equal(toZero.verdict, 'normal', 'an item running down to zero is not a typo');

  const toZeroBigger = judgeSeries(series(4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 0));
  assert.equal(toZeroBigger.verdict, 'normal', 'nor is a four-unit shelf reaching zero');

  // THE FLOOR NOW APPLIES HERE TOO. A one-unit move cannot be a slipped digit.
  assert.equal(judgeSeries(series(1, 1, 1, 1, 1, 1, 1, 9)).verdict, 'digit_slip',
    'a real proportional jump with units behind it still fires');
}

{
  // A HISTORY OF ZEROS IS NOT A BASELINE. Legend, six months out of service,
  // raised four of these a night from the day it came back.
  const returning = judgeSeries(series(0, 0, 0, 0, 0, 0, 20, 19, 12, 38, 35));
  assert.equal(returning.verdict, 'no_baseline',
    'a ship returning to service has no usable baseline, and we say so');

  // An item that has genuinely always been empty is untouched: max is 0, so
  // the zero-baseline rule does not fire and a real first delivery still shows.
  const firstEver = judgeSeries(series(0, 0, 0, 0, 0, 0, 0, 0, 0, 30));
  assert.notEqual(firstEver.verdict, 'normal', 'a first delivery onto an empty shelf is still news');
}

{
  // THE FOUNDING CASE MUST SURVIVE ALL OF IT. One keystroke, 12 -> 120.
  const pursuit = judgeSeries(series(12, 11, 12, 13, 12, 11, 12, 120));
  assert.equal(pursuit.verdict, 'digit_slip', 'the Pursuit keystroke is still caught');
  // And the same error downward.
  const down = judgeSeries(series(120, 119, 121, 118, 122, 120, 119, 12));
  assert.equal(down.verdict, 'digit_slip', 'a digit slipped the other way is still caught');
}

console.log('ok - anomaly: a shelf reaching zero is a stockout not a typo, a ship out of service has no baseline, and the Pursuit keystroke still fires');

// ---- A DELIVERY IS NOT A TYPING ERROR (1 Jan 2027) ----------------------------
// Wonder, 1st transfer roller A50U501201, the live month-end counts and
// receipts from consumption_snapshot, Nov 2025 to Nov 2026. The night check
// of 31 Dec reported "20 against a trailing median of 4, 8 robust sigmas out";
// Miguel asked Jonathan to check the count; the table's own receipts column
// says 12 came in November on top of the 8 held in October.
{
  const mo = (i) => { const m = 10 + i; return `${m > 11 ? 2026 : 2025}-${String((m % 12) + 1).padStart(2, '0')}`; };
  const wonder = [[4, 0], [4, 0], [4, 0], [4, 0], [4, 0], [0, 0], [4, 4], [8, 4], [8, 0], [8, 0], [4, 0], [8, 4], [20, 12]]
    .map(([value, receipts], i) => ({ date: mo(i), value, receipts }));
  assert.equal(wonder[0].date, '2025-11'); assert.equal(wonder[12].date, '2026-11');
  const bare = judgeSeries(wonder.map(({ date, value }) => ({ date, value })));
  assert.equal(bare.verdict, 'outlier', 'with no receipts known it reports, as on 31 Dec');
  assert.match(bare.detail, /^20 against a trailing median of 4, 8 robust sigmas out$/);
  const v = judgeSeries(wonder);
  assert.equal(v.verdict, 'delivered');
  assert.equal(v.received, 12); assert.equal(v.before.value, 8); assert.equal(v.before.date, '2026-10');
  // The delivery still on the shelf a month later, nothing more received, one used.
  assert.equal(judgeSeries([...wonder, { date: '2026-12', value: 20, receipts: 0 }]).verdict, 'delivered', 'the same delivery next month');
  assert.equal(judgeSeries([...wonder, { date: '2026-12', value: 19, receipts: 0 }]).verdict, 'delivered', 'and after one was used');
  // It is a finding again the moment the receipts stop covering the stock.
  assert.equal(judgeSeries([...wonder, { date: '2026-12', value: 40, receipts: 0 }]).verdict, 'digit_slip', '20 more appear with nothing received');

  // A slipped digit is not excused by a receipt that does not cover it.
  const flat = (last, receipts) => [12, 11, 12, 13, 12, 11].map((value, i) => ({ date: mo(i), value, receipts: 0 })).concat([{ date: mo(6), value: last, receipts }]);
  assert.equal(judgeSeries(flat(120, 0)).verdict, 'digit_slip', 'nothing received: a typing error, as before');
  assert.equal(judgeSeries(flat(120, 12)).verdict, 'digit_slip', '12 received does not explain a rise of 109');
  assert.equal(judgeSeries(flat(120, 109)).verdict, 'delivered', '109 received does');
  // Unknown is not zero: one reading of the episode without a receipts figure excuses nothing.
  const gap = [...wonder, { date: '2026-12', value: 20 }];
  assert.equal(judgeSeries(gap).verdict, 'outlier');
  // A fall is never explained by a receipt (Pursuit A3VX330: 9 in Oct, 1 in Nov).
  const fall = [14, 28, 30, 23, 33, 28, 19, 14, 9, 14, 13, 9].map((value, i) => ({ date: mo(i), value, receipts: 5 })).concat([{ date: mo(12), value: 1, receipts: 50 }]);
  assert.equal(judgeSeries(fall).verdict, 'digit_slip');

  // Fleet level: explained counts leave the findings and are listed apart.
  const rows = [...wonder.map((p) => ({ ship: 'Wonder', item: 'A50U501201 / 99PRD67071', ...p })),
    ...flat(120, 0).map((p) => ({ ship: 'Pursuit', item: 'A3VX330', ...p }))];
  const f = findAnomalies(rows);
  assert.deepEqual(f.findings.map((x) => x.ship), ['Pursuit']);
  assert.deepEqual(f.delivered.map((x) => [x.ship, x.value, x.received]), [['Wonder', 20, 12]]);
  assert.match(f.delivered[0].detail, /^A50U501201 \/ 99PRD67071: 20 against a trailing median of 4: 12 received since 2026-10, when it held 8$/);
  console.log('ok - anomaly: a high count the receipts cover is a delivery, not a finding; a slipped digit, a fall and an unknown receipt still report');
}

// ---- AN ITEM DISCONTINUED BY DECISION IS NOT A COUNT TO CHECK (1 Jan 2027) ----
// Journey, "8.5x14 20# Report", the live month-end counts Nov 2025 to Nov 2026.
// Miguel discontinued the paper on Azamara; the ships run it down. The night
// check of 31 Dec called the last box a mistyped digit.
{
  const { DISCONTINUED } = await import('../src/lib/anomaly.js');
  const mo = (i) => { const m = 10 + i; return `${m > 11 ? 2026 : 2025}-${String((m % 12) + 1).padStart(2, '0')}`; };
  const journey = [7, 8, 8, 10, 10, 8, 6, 8, 8, 8, 6, 4, 1].map((value, i) => ({ date: mo(i), value, receipts: 0 }));
  assert.equal(judgeSeries(journey).verdict, 'digit_slip', 'judged as a series it still reads as a typing error');
  const rows = (item) => journey.map((p) => ({ ship: 'Journey', item, ...p }));
  const f = findAnomalies(rows('8.5x14 20# Report'));
  assert.equal(f.findings.length, 0, 'the discontinued paper is not a finding');
  assert.equal(f.discontinued, 1); assert.equal(f.judged, 0);
  assert.equal(findAnomalies(rows(' 8.5X14 20# REPORT ')).findings.length, 0, 'however OBP cases or pads it');
  // Only that item: the same run-down on any other item still reports.
  assert.equal(findAnomalies(rows('8.5 x 14 #80')).findings.length, 1);
  assert.ok(DISCONTINUED.every((d) => d.item && d.record), 'every entry names the record that says so');
  console.log('ok - anomaly: an item discontinued by decision is not judged; the same run-down on any other item still reports');
}
