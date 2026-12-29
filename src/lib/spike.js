// A MONTH THAT LOOKS MISTYPED IS LEFT OUT OF THE 3-MONTH AVERAGE.
//
// Miguel, 17 Nov 2026: plan on "the higher of last month and the 3-month
// average" (Ray, same day: "review consumption vs last 3 months"), and leave a
// month flagged as a spike out of that average. Under "the higher of", a
// mistyped month inside the three becomes the plan: Pursuit's August 8.5x11,
// 30 entered for one box, would have lifted it from 15 to 22.5.
//
// TWIN OF cims-hon src/lib/consumption.js usageAnomaly() + usedInMonth().
// The flag must be the one HON's record prints, or the crew's handover and
// Monday's email disagree on which month is suspect. Change one, change both;
// test/spike.test.mjs pins the cases HON's own tests pin.

export const SPIKE_MULTIPLE = 2;   // Ray's "double"
export const SPIKE_FLOOR = 6;      // below this, doubling is noise on a slow item
export const WINDOW = 6;           // the months the flag is judged over

function median(nums) {
  const a = nums.slice().sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

// series: [{ month, used }] oldest first. The SPIKE half of HON's usageAnomaly:
// the biggest month against the median of the rest. Fewer than five measured
// months is too little history to judge.
export function spikeOf(series) {
  const rows = (series || []).filter((r) => r && r.month && r.used != null);
  if (rows.length < 5) return null;
  let hi = rows[0];
  for (const r of rows) if (r.used > hi.used) hi = r;
  const typical = median(rows.filter((r) => r !== hi).map((r) => r.used));
  if (hi.used >= SPIKE_FLOOR && typical != null && typical > 0 && hi.used >= typical * SPIKE_MULTIPLE) {
    return { month: hi.month, used: hi.used, typical: Math.round(typical) };
  }
  return null;
}

const idx = (ym) => { const [y, m] = String(ym).split('-').map(Number); return y * 12 + (m - 1); };
const ymOf = (i) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;

// rows: consumption_snapshot rows for ONE ship/part ({ month, on_hand,
// receipts, source, opening, xq }), xq = units sent to other ships that month
// (negative for stock received through a transfer booked under its sender, transfers.js form B).
// Returns { 'YYYY-MM': used } as HON's usedInMonth computes it: an export month
// carries its own opening count; any other month needs the calendar month
// before it; a negative figure is unmeasured, never zero.
export function usedByMonth(rows) {
  const by = new Map((rows || []).map((r) => [r.month, r]));
  const out = {};
  for (const cur of by.values()) {
    let open = null;
    if (cur.source === 'csv' && cur.opening != null) open = Number(cur.opening);
    else {
      const prev = by.get(ymOf(idx(cur.month) - 1));
      if (prev && prev.on_hand != null) open = Number(prev.on_hand);
    }
    if (open == null || cur.on_hand == null) continue;
    const u = open + Number(cur.receipts || 0) - Number(cur.on_hand) - Number(cur.xq || 0);
    if (u >= 0) out[cur.month] = Math.round(u);
  }
  return out;
}

// A token of the query's detail string (runwayDb.js, the `used` CTE):
// 'YYYY-MM=u', or 'YYYY-MM=u:obp:pair' - u the month's figure, 'obp' when it
// is Ray's export figure, pair the first month of the two read together when
// the month is half of a pair. Oldest first.
export function parseDetail(detail) {
  return String(detail || '').split(',').filter(Boolean)
    .map((p) => {
      const eq = p.indexOf('=');
      const month = p.slice(0, eq);
      const [u, src = '', pair = ''] = p.slice(eq + 1).split(':');
      return { month, u: Number(u), src: src === 'obp' ? 'obp' : 'calc', pair };
    })
    .filter((x) => x.month && Number.isFinite(x.u))
    .sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
}

// THE MONTHS TO LEAVE OUT OF THE 3-MONTH AVERAGE, or null. series: the six
// paired months before the run month (parseDetail), month: the run month.
// Judged on the figures the average is made of (Miguel, 29 Dec 2026): a month
// read together with the negative month after it is judged at its half, and
// a pair is one observation, left out whole or kept whole. Last month is
// never skipped (it is Ray's figure, the ship corrects it in OBP), so a pair
// that includes it stays; and only a month, or a pair with a month, inside
// the three can be skipped.
export function skipFromSeries(series, month) {
  const rows = (series || []).filter((r) => r && r.month && r.u != null);
  const s = spikeOf(rows.map((r) => ({ month: r.month, used: r.u })));
  if (!s) return null;
  const hit = rows.find((r) => r.month === s.month);
  const months = hit && hit.pair ? rows.filter((r) => r.pair === hit.pair).map((r) => r.month) : [s.month];
  const last = ymOf(idx(month) - 1);
  const three = [ymOf(idx(month) - 3), ymOf(idx(month) - 2)];
  if (months.includes(last) || !months.some((m) => three.includes(m))) return null;
  return { months, flagged: s.month, used: s.used, typical: s.typical };
}

// The same judgment from raw count rows in HON's shape, unpaired, as cims-hon
// reads them (test/spike.test.mjs pins HON's cases). The engine itself judges
// the paired series the query builds (skipFromSeries).
export function skippedMonth(rows, month) {
  const used = usedByMonth(rows);
  const months = Array.from({ length: WINDOW }, (_, k) => ymOf(idx(month) - WINDOW + k));
  const s = skipFromSeries(months.map((m) => ({ month: m, u: used[m] ?? null, src: 'calc', pair: '' })), month);
  return s ? s.months[0] : null;
}

// THE RATE: the higher of last month and the 3-month average, the average
// taken without the skipped month(s). detail: the query's tokens (parseDetail;
// a paired negative month appears as its two halves). Returns the average,
// the months in it, the rate, which of its months are Ray's export figures,
// and which months were left out.
export function rateWithout(lastm, detail, skip) {
  const skips = new Set([].concat(skip || []));
  const all = parseDetail(detail);
  const vals = all.filter((x) => !skips.has(x.month));
  const avg = vals.length ? vals.reduce((a, x) => a + x.u, 0) / vals.length : null;
  const last = lastm == null ? null : Number(lastm);
  const rate = last > 0 && avg > 0 ? Math.max(last, avg) : last > 0 ? last : (avg ?? 0);
  return {
    avg, months: vals.length, rate,
    obp: vals.filter((x) => x.src === 'obp').map((x) => x.month),
    skipped: all.filter((x) => skips.has(x.month)).map((x) => x.month),
  };
}
