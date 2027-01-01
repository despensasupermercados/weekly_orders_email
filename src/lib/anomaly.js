// Inventory anomaly detection.
//
// THE CASE THIS EXISTS FOR. On Pursuit a single keystroke put a wrong figure
// into the count. Nothing in the system disagreed with it, so it stood for
// eight days and very nearly bought an air freight to Japan. No threshold
// anyone could set fleet-wide would have caught it: the number was not
// extreme, it was extreme FOR THAT SHIP. So every comparison here is against
// the ship's own trailing history and nothing else.
//
// ROBUSTNESS MATTERS MORE THAN SENSITIVITY. A mean and a standard deviation
// are both dragged by the very outlier they are meant to find, and a second
// bad reading hides the first. Median and median-absolute-deviation are not.
// The thresholds below are deliberately loose - this under-reports on purpose.
// An anomaly mail that cries wolf is filtered inside a month and then the real
// one is invisible too, which is how the night digest was designed as well.

import { require_, firstPresent } from './schema.js';

// 1.4826 * MAD estimates the standard deviation of a normal distribution. It is
// the standard robust-scale constant, not a tuned number.
const MAD_TO_SIGMA = 1.4826;

export const DEFAULTS = {
  min_history: 5,   // fewer points than this and there is no baseline worth the name
  sigma: 6,         // how many robust sigmas is "not this ship"
  digit_ratio: 8,   // a slipped digit multiplies by ~10; 8 catches it without catching a genuine restock
  floor: 2,         // absolute units below which nothing is worth waking anyone for
};

export const median = (xs) => {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function mad(xs) {
  const m = median(xs);
  if (m === null) return null;
  return median(xs.map((x) => Math.abs(x - m)));
}

const round = (n) => (Number.isFinite(n) ? Math.round(n * 10) / 10 : null);

// How many consecutive most-recent snapshots carry this same value.
function runLength(pts, value) {
  let n = 0;
  for (let i = pts.length - 1; i >= 0 && pts[i].value === value; i--) n++;
  return { snapshots: n, first_seen: pts[pts.length - n].date };
}

// series: [{ date, value }] for ONE (ship, item), any order.
// Judges only the most recent point, and against the points BEFORE it, so the
// suspect reading never gets a vote on its own baseline.
export function judgeSeries(series, opts = DEFAULTS) {
  const o = { ...DEFAULTS, ...opts };
  const pts = series
    .filter((p) => p && p.date && Number.isFinite(Number(p.value)))
    .map((p) => ({ date: String(p.date), value: Number(p.value),
      // What the feed says arrived in that period, when it says. Absent or
      // not a number is "not known", never zero.
      ...(p.receipts != null && Number.isFinite(Number(p.receipts)) ? { receipts: Number(p.receipts) } : {}) }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  // A count cannot be negative. This is not statistics, it is arithmetic, and
  // it needs no history at all to be certain about - so it is asked before
  // the history gates below, which until 28 Dec 2026 answered "no baseline"
  // for a -2 with two points behind it (audit).
  const latest = pts[pts.length - 1];
  if (latest && latest.value < 0) {
    return {
      verdict: 'impossible',
      latest, base: median(pts.slice(0, -1).map((p) => p.value)),
      detail: `negative value ${latest.value}`,
      since: runLength(pts, latest.value),
    };
  }

  if (pts.length < o.min_history + 1) {
    return { verdict: 'no_baseline', points: pts.length, needed: o.min_history + 1 };
  }

  const history = pts.slice(0, -1).map((p) => p.value);
  const base = median(history);

  // A HISTORY OF ZEROS IS NOT A BASELINE.
  //
  // Legend spent six months out of service, so its trailing history reads
  // [0,0,0,0,0,0,20,19,12,38] and its median is 0. MAD is 0 too, `scale` falls
  // back to `floor` (2), and every real figure on a hull that normally carries
  // twenty-odd units becomes a seventeen-sigma event. Legend raised four such
  // warnings a night from the moment it came back into service on 18 Sep, and
  // they would have kept coming for six months, until the zeros aged out of
  // the window.
  //
  // The zeros are not this ship's normal stock level; they are a period when
  // there was no ship to stock. We cannot say what is normal for an item from
  // a baseline like that, so say exactly that instead of inventing a verdict.
  // An item that has genuinely always been zero still has max 0 and is left
  // alone by the `> o.floor` test, so a real first delivery is not silenced.
  if (base === 0 && Math.max(...history) > o.floor) {
    return { verdict: 'no_baseline', points: pts.length, needed: o.min_history + 1, reason: 'history is mostly zeros - out of service or not yet stocked' };
  }
  const scale = Math.max((mad(history) || 0) * MAD_TO_SIGMA, o.floor);
  const sigmas = Math.abs(latest.value - base) / scale;
  const ratio = base > 0 ? latest.value / base : null;

  // ZERO IS A STOCKOUT, NOT A TYPO — AND `floor` WAS NEVER WIRED IN HERE.
  //
  // Measured 21 Sep 2026 against the live fleet: of 71 anomalies raised, 64
  // were `digit_slip`, and 61 of those were an item reaching ZERO. 58 had moved
  // by fewer than five units — [1,1,1,1,1,1,1,1,1,1,1,1,1,0] on Onward,
  // [4,4,4,4,4,4,4,4,4,4,4,4,4,0] on Onward again, over and over.
  //
  // The arithmetic did it: ratio = latest / base, so a latest of 0 gives a
  // ratio of 0, and 0 is ALWAYS <= 1/8. Every item that ran down to nothing was
  // therefore reported as "the shape of a mistyped digit", every night, for
  // days. `floor` — "absolute units below which nothing is worth waking anyone
  // for" — was only ever applied as the minimum SCALE in the sigma path below,
  // so a one-unit move sailed straight past it here.
  //
  // A shelf that reaches zero is a ship using its last unit. It is not a
  // keystroke, and it is NOT lost by ignoring it here: runwayDb reports the
  // same item as running out, to the ship, which is the check that owns it and
  // the crew who can act. Reporting it twice, under the wrong name, is what
  // taught everyone to skim the digest — the exact failure the header of this
  // file warns about.
  const move = Math.abs(latest.value - base);
  const digitSlip = ratio !== null
    && (ratio >= o.digit_ratio || ratio <= 1 / o.digit_ratio)
    && latest.value > 0
    && move >= o.floor;
  if (!digitSlip && sigmas < o.sigma) {
    return { verdict: 'normal', latest, base, sigmas: round(sigmas) };
  }

  // A DELIVERY IS NOT A TYPING ERROR.
  //
  // On 31 Dec 2026 the night check reported "Wonder: A50U501201 / 99PRD67071:
  // 20 against a trailing median of 4, 8 robust sigmas out". Miguel sent it
  // to Jonathan as a count to check, and Jonathan answered with a guess about
  // the dry dock. The same table already had the answer in the next column:
  // Wonder held 8 at the end of October and RECEIVED 12 in November (OBP
  // order PO380396RCL, 12 accepted 20 Nov). 8 + 12 = 20. The count was right
  // and a person was sent to ask a ship about it (Brain recZfDnmkCrqfODd3:
  // nothing goes out until our own data has been read).
  //
  // So a count that stands HIGH is judged against what the feed says came in.
  // Walk back over the readings that are themselves high (the episode: a
  // delivery still on the shelf next month is the same delivery). If the
  // receipts over the episode cover the rise from the reading before it, the
  // stock is explained and this is not a finding. A slipped digit is not
  // covered: 4 typed as 40 with nothing received still reports, and so does
  // 4 typed as 44 with 4 received. Only rises are excused; a count that
  // falls is never explained by a receipt. When the feed carries no receipts
  // for any reading of the episode, nothing is excused: unknown is not zero.
  if (latest.value > base) {
    const isHigh = (v) => v > base && ((v - base) / scale >= o.sigma
      || (base > 0 && v / base >= o.digit_ratio && v - base >= o.floor));
    let i = pts.length - 1;
    while (i > 0 && isHigh(pts[i - 1].value)) i--;
    const episode = pts.slice(i);
    const before = pts[i - 1];
    if (before && episode.every((p) => p.receipts !== undefined)) {
      const received = episode.reduce((a, p) => a + p.receipts, 0);
      if (received > 0 && received >= latest.value - before.value) {
        return { verdict: 'delivered', latest, base, sigmas: round(sigmas), received, before,
          detail: `${latest.value} against a trailing median of ${base}: ${received} received since ${before.date}, when it held ${before.value}` };
      }
    }
  }

  return {
    verdict: digitSlip ? 'digit_slip' : 'outlier',
    latest,
    base,
    sigmas: round(sigmas),
    ratio: ratio === null ? null : round(ratio),
    // How long the bad figure has already been standing. This is the number
    // that mattered on Pursuit: not that it was wrong, but that it was wrong
    // for eight days and nothing said so.
    since: runLength(pts, latest.value),
    detail: digitSlip
      ? `${latest.value} against a trailing median of ${base} (x${round(ratio)}) - the shape of a mistyped digit`
      : `${latest.value} against a trailing median of ${base}, ${round(sigmas)} robust sigmas out`,
  };
}

// AN ITEM DISCONTINUED BY DECISION IS NOT A COUNT TO CHECK.
//
// Miguel discontinued the 8.5 x 14 report paper on Azamara (Jul-Aug 2026,
// Brain recjiG7BquxTOgUGV): replaced by 11 x 17 copy paper cut on board,
// ships run the stock down and then switch. On 31 Dec 2026 the night check
// read Journey's last box as "1 against a trailing median of 8 - the shape of
// a mistyped digit", Miguel asked Jonathan whether the ship still used it,
// and the answer came back on 1 Jan 2027: discontinued, by Miguel. A count
// running to zero on an item nobody orders any more is the plan working.
// Listed by the item exactly as OBP writes it; add a line when Miguel
// discontinues another, with the record that says so.
export const DISCONTINUED = [
  { item: '8.5x14 20# Report', since: '2026-08', record: 'recjiG7BquxTOgUGV' },
];
const isDiscontinued = (item) => DISCONTINUED.some((d) => d.item.toLowerCase() === String(item).trim().toLowerCase());

// rows: [{ ship, item, date, value }] across the whole fleet.
export function findAnomalies(rows, opts = DEFAULTS) {
  const by = new Map();
  for (const r of rows) {
    // A SPACE IS NOT A SAFE DELIMITER. ("Apex", "TONER BLACK") and
    // ("Apex TONER", "BLACK") produce the same key, which silently merges two
    // series and poisons both medians. Use a byte that cannot occur in a
    // description.
    const k = `${r.ship}\u0000${r.item}`;
    if (!by.has(k)) by.set(k, { ship: r.ship, item: r.item, series: [] });
    by.get(k).series.push({ date: r.date, value: r.value, receipts: r.receipts });
  }

  const out = [];
  // High counts the receipts explain. Not findings, and not hidden either:
  // /anomalies returns them, so "why did Wonder stop being listed" has an
  // answer that does not need a session.
  const delivered = [];
  let judged = 0;
  let noBaseline = 0;
  let discontinued = 0;
  for (const { ship, item, series } of by.values()) {
    if (isDiscontinued(item)) { discontinued++; continue; }
    const v = judgeSeries(series, opts);
    if (v.verdict === 'no_baseline') { noBaseline++; continue; }
    judged++;
    if (v.verdict === 'normal') continue;
    if (v.verdict === 'delivered') { delivered.push({ ship, item, detail: `${item}: ${v.detail}`, value: v.latest.value, baseline: v.base, received: v.received }); continue; }
    out.push({
      ship,
      item,
      severity: v.verdict === 'impossible' ? 'critical' : 'warn',
      code: v.verdict.toUpperCase(),
      detail: `${item}: ${v.detail}` +
        (v.since && v.since.snapshots > 1
          ? ` - unchanged for ${v.since.snapshots} snapshots, since ${v.since.first_seen}`
          : ''),
      value: v.latest.value,
      baseline: v.base,
      since: v.since,
    });
  }

  // Loudest first, and within that the ones that have been wrong longest.
  out.sort((a, b) =>
    a.severity === b.severity
      ? (b.since ? b.since.snapshots : 0) - (a.since ? a.since.snapshots : 0)
      : a.severity === 'critical' ? -1 : 1);

  return { findings: out, delivered, judged, no_baseline: noBaseline, discontinued, series: by.size };
}

// ---- the database side ----
//
// consumption_snapshot belongs to cims-hon's ingest and its column names are
// not ours to assume. Resolve them and refuse to run rather than return an
// empty finding list, which would read as "the fleet is fine".

const ITEM_COLS = ['item', 'item_description', 'description', 'part', 'part_number', 'sku'];
const VALUE_COLS = ['on_hand', 'qty', 'quantity', 'consumed', 'usage', 'value', 'count'];
// `month` IS the date column. The live table is
// consumption_snapshot(ship, part_number, month, on_hand, receipts) - checked
// against sqlite_master on 14 Sep 2026 by the night reader, which had logged
// "anomaly_blocked: no date column the Worker recognises" for four nights. A
// naming mismatch, not missing data. One monthly snapshot per row, so the
// fourteen-snapshot window below is fourteen months.
const DATE_COLS = ['snapshot_date', 'date', 'as_of', 'ts', 'month'];
// What arrived in the period (see "A DELIVERY IS NOT A TYPING ERROR" above).
const RECEIPT_COLS = ['receipts', 'received', 'additions'];

// Fourteen snapshots is enough for a median to mean something and short enough
// that a genuine step change - a new machine, a route change - stops being
// reported after a fortnight instead of nagging forever.
export const WINDOW_SNAPSHOTS = 14;

// Above this the read is refused rather than truncated. See the check below.
export const MAX_ROWS = 200000;

export async function anomalyFindings(hon, opts = DEFAULTS) {
  const probe = await require_(hon, 'consumption_snapshot', ['ship']);
  if (!probe.ok) return { ran: false, reason: probe.reason, findings: [] };

  const itemCol = firstPresent(probe.columns, ITEM_COLS);
  const valueCol = firstPresent(probe.columns, VALUE_COLS);
  const dateCol = firstPresent(probe.columns, DATE_COLS);
  // Optional. Without it the check runs as it always did and excuses nothing.
  const receiptsCol = firstPresent(probe.columns, RECEIPT_COLS);
  const missing = [
    !itemCol && `item (looked for ${ITEM_COLS.join(', ')})`,
    !valueCol && `value (looked for ${VALUE_COLS.join(', ')})`,
    !dateCol && `date (looked for ${DATE_COLS.join(', ')})`,
  ].filter(Boolean);
  if (missing.length) {
    return {
      ran: false,
      findings: [],
      reason: `consumption_snapshot has no recognisable ${missing.join(' and no ')}. ` +
        `Anomaly detection is UNKNOWN, not clean.`,
    };
  }

  const sql = `
    WITH recent AS (
      SELECT DISTINCT ${dateCol} AS d FROM consumption_snapshot
       ORDER BY d DESC LIMIT ${WINDOW_SNAPSHOTS}
    )
    SELECT ship,
           ${itemCol}  AS item,
           ${dateCol}  AS date,
           ${valueCol} AS value,
           ${receiptsCol || 'NULL'} AS receipts
      FROM consumption_snapshot
     WHERE ${dateCol} IN (SELECT d FROM recent)
       AND ${valueCol} IS NOT NULL
     LIMIT ${MAX_ROWS}`;

  const r = await hon.prepare(sql).all();
  const rows = r.results || [];
  // UNBOUNDED READ. consumption_snapshot is 48 ships x every part x 14
  // snapshots. On the real table that is a six-figure row count pulled into a
  // Worker at 02:00, and if it blows the memory or D1's response limit the
  // whole night check dies. Refuse loudly rather than truncate: a median taken
  // over an arbitrary slice of a ship's history is a confident wrong answer,
  // which is the failure this project keeps paying for.
  if (rows.length >= MAX_ROWS) {
    return {
      ran: false,
      findings: [],
      reason: `consumption_snapshot returned ${rows.length} rows over ${WINDOW_SNAPSHOTS} snapshots, at or above the ` +
        `${MAX_ROWS} cap. Judging a subset would give a wrong median, so nothing was judged. ` +
        `Narrow the scope (fewer snapshots, or item classes that matter) before trusting this check.`,
    };
  }
  // An empty read here is itself a finding. The feed check in the watchdog only
  // watches obp_*; consumption_snapshot could stop arriving unnoticed.
  if (!rows.length) {
    return { ran: false, findings: [], reason: 'consumption_snapshot returned no rows in the last ' + WINDOW_SNAPSHOTS + ' snapshots' };
  }
  const res = findAnomalies(rows, opts);
  return { ran: true, reason: null, columns: { itemCol, valueCol, dateCol, receiptsCol: receiptsCol || null }, ...res };
}
