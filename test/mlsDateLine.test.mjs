// THE EMAIL SAYS HOW OLD ITS COPY OF RAY'S AZAMARA MLS IS.
//
// 14 Dec 2026: Ray's live MLS had Pursuit's Busan BWS on 9 Dec; our copy,
// emailed 28 Nov, said 18 Dec. The email told Pursuit to "Put it on today"
// five days after the real cut-off, and nothing on the page said the dates
// came from a copy 16 days old (RAY-LOGIC 6f). Miguel, 15 Dec: add the line.
import assert from 'node:assert';

const { renderWeekly, mlsCopyText } = await import('../src/lib/email.js');
const { lastAzamaraMls, INGEST_SOURCE } = await import('../src/lib/watchdog.js');

const TODAY = '2026-12-14';
const RECEIVED = '2026-11-28 22:22:44'; // the real ingest_log ts of the 28 Nov copy

// 1. The text: weekday, day, month, and the age in days.
assert.equal(mlsCopyText(RECEIVED, TODAY), 'Sat 28 Nov (16 days ago)');
assert.equal(mlsCopyText('2026-12-13 09:00:00', TODAY), 'Sun 13 Dec (1 day ago)');
assert.equal(mlsCopyText('2026-12-14 06:00:00', TODAY), 'Mon 14 Dec (today)');
assert.equal(mlsCopyText(null, TODAY), null);

// 2. The fleet email (ops, Jonathan, Ray): in the header strap, where it is
// read, and in the footer.
const fleet = renderWeekly([], [], TODAY, { mls: { received: RECEIVED } });
const strap = fleet.match(/Mon 14 Dec[^<]*/)?.[0] || '';
assert.ok(/Azamara MLS received Sat 28 Nov \(16 days ago\)/.test(strap), `the strap names the copy: ${strap}`);
assert.ok(fleet.includes("Azamara ships use the BWS date on Ray's MLS, as last sent to us on <strong>Sat 28 Nov (16 days ago)</strong>."),
  'the footer names the copy');

// 3. A ship's email: no fleet strap, but the footer still says it.
const ship = renderWeekly([], [], TODAY, { audience: 'ship', ship: 'Pursuit', mls: { received: RECEIVED } });
assert.ok(!/Azamara MLS received/.test(ship), 'a crew does not get the ops strap');
assert.ok(ship.includes('as last sent to us on <strong>Sat 28 Nov (16 days ago)</strong>'), 'the crew footer names the copy');

// 4. Looked and found none: said, not hidden.
const none = renderWeekly([], [], TODAY, { mls: { received: null } });
assert.ok(/no Azamara MLS on file/.test(none), 'no copy on file is said in the strap');
assert.ok(none.includes("Azamara ships use the BWS date on Ray's MLS. We count"), 'and the footer makes no date up');

// 5. Not looked (tests, replay): nothing claimed either way.
const quiet = renderWeekly([], [], TODAY, {});
assert.ok(!/Azamara MLS received|no Azamara MLS on file/.test(quiet), 'a caller that did not look claims nothing');

// 6. One query for the night check and the email: scoped to this Worker's
// rows (ingest_log is shared with cims-hon) and blind to refused files.
let seen = '';
const hon = { prepare: (sql) => { seen = sql; return { first: async () => ({ ts: RECEIVED }) }; } };
assert.equal(await lastAzamaraMls(hon), RECEIVED);
assert.ok(seen.includes(`source = '${INGEST_SOURCE}'`), 'scoped to this Worker');
assert.ok(/note LIKE 'Azamara MLS%'/.test(seen) && /NOT LIKE '% REFUSED:%'/.test(seen), 'a refused file is not a copy');
const empty = { prepare: () => ({ first: async () => ({}) }) };
assert.equal(await lastAzamaraMls(empty), null, 'no row is null, not undefined');

console.log('ok - the email names the Azamara MLS copy it used and its age (strap for ops, footer for all)');
