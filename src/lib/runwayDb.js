// The database half of the runway check. Kept apart from runway.js so the
// arithmetic stays testable without a database, which is how Ray's consumption
// formula got pinned against Onward's real figures.
//
// It resolves its columns and refuses rather than returning an empty list: an
// empty list here reads as "no ship will run out", which is the most expensive
// wrong answer this email could give.

import { inService } from './fleetStatus.js';
import { isAzamaraBws, placeByOf } from './due.js';
import { require_, columnsOf } from './schema.js';
import { runsOutFirst, withQuantity, byDueDate, isFloorModel, FLOOR_MODEL_MONTHS } from './runway.js';
import { obpSource, CSV_CONSUMPTION, CSV_ORDERS } from './obpSource.js';
import { transfersOutSql, NO_TRANSFERS_SQL, TRANSFER_COLS } from './transfers.js';
import { skipFromSeries, parseDetail, rateWithout } from './spike.js';

// The consumables the fleet orders [recQ2a7KrEQhosimV]. Matched on description:
// the black toner part number already changed once (TN619K -> TN634K) and a
// hardcoded list would have silently dropped black from the newer presses.
// The NOT LIKEs remove the machine parts that merely carry the word "paper".
// Exported as a function of the alias so tools/computed-month.mjs loads the
// same items this check plans on.
export const itemFilter = (a) => `(
      ${a}.description LIKE '%TONER%' OR ${a}.description LIKE '%PAPER%'
   OR ${a}.description LIKE '%CARD STOCK%' OR ${a}.description LIKE '%GLOSS%'
   OR ${a}.description LIKE '%RADIANT%')
  AND ${a}.description NOT LIKE '%FEED%'
  AND ${a}.description NOT LIKE '%ROLLER%'
  AND ${a}.description NOT LIKE '%KIT%'`;
const ITEM_FILTER = itemFilter('p');

export const HORIZON_DAYS = 120;
const daysAhead = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

// THE USAGE WE PLAN ON IS LAST MONTH'S. Ray, 12 Oct 2026, in writing: "the
// usage used was from last month". His projection sheets agree on 42 of 44
// rows. From 11 Sep to 12 Oct this was the higher of last month and the
// average, quoted to him as his SOP; it was never his practice, and it
// inflated Solstice's radiant (11 against his 7) and Freedom's yellow toner
// (5 against his 3), both rows he struck out of the 12 Oct email.
// The average stands in when last month cannot be measured (no reading for
// the month before it, or a negative figure dropped as a typo) AND when last
// month reads ZERO for an item the ship used before. Ray confirmed this on
// 13 Oct ("correct"), asked about Quest's WX-103 waste box: 0 aboard on
// 12 Oct, used 2 in July, 2 in August, 0 in September. Planning on zero would
// have removed it from the email when stock was lowest.
// THE HIGHER OF LAST MONTH AND THE AVERAGE, AGAIN (17 Nov 2026). Voyager's HON
// audit planned yellow toner on October's 2 against a 3-month 3; Ray, 17 Nov:
// "HON should review consumption vs last 3 months, in the case ship was
// transition, dry dock, it does not expect to have low usage"; Miguel: "the
// higher of last month and the 3-month average". The rule above was dropped on
// 12 Oct for the Solstice radiant and Freedom yellow rows Ray struck; it is back
// on his newer word, in both apps the same day (cims-hon planningRate, v52).
// A zero or unmeasured last month still falls to the average.
// A last month at or below zero is no figure (spike.js rateWithout says the
// same): read as -3 it made the item vanish from the check (audit, 28 Dec 2026).
const RATE = 'CASE WHEN a.lastm > 0 AND a.avg3 > 0 THEN MAX(a.lastm, a.avg3) WHEN a.lastm > 0 THEN a.lastm ELSE a.avg3 END';

// FLOOR-MODEL TONER IS PLANNED ON SIX MONTHS, NOT ONE. Ray, 22 Oct 2026, asked
// whether floor-model toner and waste bottles (TN324, TN514, TNP75, TNP79,
// TN-328, WX-103) should plan on the 6-month average while paper and C4070
// toner stay on last month: "yes. six month average would work better for the
// floor models toners."
// Why: they move one or two a month, so one month is noise. His 19 Oct spot
// check of the email called 14 such rows okay at about 1 a month where we had
// planned on OBP's last month, 2 to 5. Quest TN324BK, September: OBP said 4
// used, the counts said 1 (4 aboard + 2 received - 5 aboard).
// The figure is the counts over the six complete months: the count at the end
// of the month before them, plus every receipt, less the count at the end of
// last month, over 6. Unlike an average of monthly figures it cannot be
// inflated by a receipt booked in one month and shelved in the next: both
// ends are counts, so the slip cancels. Measured on the 19 Oct data before it
// was built: 26 rows became 18, all five gaps Ray confirmed still showed, and
// no row appeared that was not there before.
// It needs all seven month-end counts. Without them (an item new to the ship,
// WX-103 with four months on file), or when the window nets to zero or less
// (a miscount), the item stays on the rule above: a hole in the history is
// never read as a ship that stopped printing.
const SIX_MONTHS = FLOOR_MODEL_MONTHS;

// Which schedule rows carry an order the ship can add to. The same three
// clauses as due.js and fallback.js; `t` is the schedule_order alias.
const eligible = (t) => `(
      UPPER(REPLACE(REPLACE(${t}.mot,'-',''),' ','')) LIKE 'HOTELBIWEEKLYHOTEL%'
   OR UPPER(REPLACE(REPLACE(${t}.mot,'-',''),' ','')) LIKE 'HOTELMONTHLY%'
   OR ${t}.mot = 'AZAMARA BWS')`;

export async function fleetRunway(hon, today, opts = {}) {
  // THE FRESHER COPY OF OBP. The workbook mirror (obp_*) or this Worker's own
  // CSV copy (weekly_obp_*), whichever carries the newer snapshot. See
  // obpSource.js for why the mirror alone was not enough.
  const src = await obpSource(hon);
  for (const [table, cols] of [
    ['consumption_snapshot', ['ship', 'part_number', 'month', 'on_hand', 'receipts']],
    [src.inventory.table, ['ship', 'part_number', 'on_hand', 'snapshot_date']],
    [src.intransit.table, ['ship', 'part_number', src.intransit.etaCol, 'qty', 'snapshot_date']],
    ['par', ['ship', 'part_number', 'description']],
    ['schedule_order', ['ship', 'mot', 'due_date', 'loading_delivery_date']],
  ]) {
    const probe = await require_(hon, table, cols);
    if (!probe.ok) return { ran: false, reason: probe.reason, findings: [], measured: 0 };
  }
  // The loading port sets the print-shop toner spare (+3 or +4, runway.js
  // tonerSpare). Without the column every order gets the +3 floor; the run
  // itself does not depend on it.
  const schedCols = await columnsOf(hon, 'schedule_order');
  const hasPort = Boolean(schedCols?.has('loading_port'));

  // MONTH ARITHMETIC ON INTEGERS, NOT ON A DATE. setUTCMonth(-1) on the 31st
  // rolls forward into the same month (31 Mar - 1 -> 3 Mar), so on a month-end
  // run prevMonth equalled the current month and last month's usage was never
  // found. Found in code review, 16 Sep 2026.
  const monthsBack = (ym, n) => {
    const [y, m] = String(ym).slice(0, 7).split('-').map(Number);
    const idx = y * 12 + (m - 1) - n;
    return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
  };
  const monthName = (ym) => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(String(ym).slice(5, 7)) - 1];
  const month = String(today).slice(0, 7);
  // The three months of the average start here; the counts are read from
  // sixFrom (below) so the spike check sees six paired months.
  const avgFrom = monthsBack(month, 3);

  // OBP'S OWN FIGURE FOR LAST MONTH, WHEN WE HAVE IT. Ray's monthly export
  // (14 Oct 2026, September, three files by brand) is what he plans on. Our
  // count-derived figure matched it on 400 of 419 consumable rows; the rest
  // differed on receipts the stale workbook never carried (Quest, Spectrum,
  // Infinity), one wrong August count (Pursuit), and five rows where OBP
  // subtracts something its counts do not show (Ascent, Brilliance x2,
  // Constellation 10 low; Silhouette radiant 15 low). So OBP's number wins
  // where it exists, the computed one stands in where it does not, and the
  // email says which it used. Absent table: the computed figure, as before.
  const haveObp = Boolean(await columnsOf(hon, CSV_CONSUMPTION));
  // THE TABLE'S SOURCE COLUMN SAYS WHOSE FIGURE IT IS. Rows loaded from Ray's
  // export carry 'ray-export'; rows our own fallback computed from the
  // month-opens (tools/README.md, first run 1 Nov 2026) carry 'computed'. The
  // email's "(OBP)" tag belongs only to the first: on 2 and 9 Nov 2026 it was
  // printed beside computed October figures, and Ray read his own system's
  // number where there was none ("usage is not 11, is 7").
  const obpm = haveObp
    ? `SELECT ship, part_number, usage, source FROM ${CSV_CONSUMPTION} WHERE month = ?3`
    : `SELECT NULL ship, NULL part_number, NULL usage, NULL source WHERE 0`;
  // ... and for EVERY month in the window, not only last month (Miguel, 29
  // Dec 2026; the `usedo` CTE below says why).
  const obpall = haveObp
    // Strictly after ?5: the counts' first month (?5) has no month before
    // it to measure from, so the six months the spike check reads are the
    // six after it, and a figure on file for ?5 itself is outside them.
    ? `SELECT ship, part_number, month, usage, source FROM ${CSV_CONSUMPTION} WHERE month > ?5 AND month < ?1`
    : `SELECT NULL ship, NULL part_number, NULL month, NULL usage, NULL source WHERE 0`;

  // TONER SENT TO ANOTHER SHIP, read from the receiving ship's order lines
  // (transfers.js says how and why). Taken off the sender's month below, in
  // the monthly figures and in the six-month window, so a month in which the
  // ship lent stock away is not read as a month it printed more. Ray's export
  // rows already net it (OBP's own figure) and are not touched. Without the
  // order lines on file nothing is netted and the run says it ran short.
  const ordCols = await columnsOf(hon, CSV_ORDERS);
  const haveOrders = Boolean(ordCols) && TRANSFER_COLS.every((c) => ordCols.has(c));
  // A transfer booked under the SENDER names its receiver only by the PO's ship
  // code, measured on schedule_order's voyage references (transfers.js, form B).
  const haveCodes = Boolean(schedCols?.has('voyage'));
  const xferSql = haveOrders ? transfersOutSql('?5', { codes: haveCodes }) : NO_TRANSFERS_SQL;

  // Usage per month is Ray's formula, computed in SQL because the alternative
  // is pulling three years of snapshots for 48 ships into a Worker.
  // A negative usage is a mistyped ending inventory (the Pursuit failure) and
  // is dropped here rather than allowed to drag an average down.
  const sql = `
    WITH xfer AS (${xferSql}
    ), cons AS (
      SELECT c.ship, c.part_number, c.month, c.on_hand, c.receipts,
             LAG(c.on_hand) OVER (PARTITION BY c.ship, c.part_number ORDER BY c.month) prev,
             LAG(c.month) OVER (PARTITION BY c.ship, c.part_number ORDER BY c.month) prev_month
        FROM consumption_snapshot c
       WHERE c.month < ?1 AND c.month >= ?5
    ), used0 AS (
      -- THE PREVIOUS ROW MUST BE THE PREVIOUS MONTH. LAG takes the row before,
      -- whatever month it is: with July missing, August's "usage" would be
      -- June's count plus August's receipts minus August's count - two months
      -- of use less July's receipts, read as one month. A comment here used to
      -- claim such a row "drops out as well"; it did not. Now it does.
      -- (No gap in the data on 13 Oct 2026: 10,106 of 10,106 pairs consecutive.)
      -- Less what the ship sent to another ship that month (xfer).
      SELECT c.ship, c.part_number, c.month, (c.prev + c.receipts - c.on_hand - COALESCE(x.qty, 0)) u,
             (CAST(substr(c.month, 1, 4) AS INTEGER) * 12 + CAST(substr(c.month, 6, 2) AS INTEGER)) mi
        FROM cons c
        LEFT JOIN xfer x ON x.ship = c.ship AND x.part_number = c.part_number AND x.month = c.month
       WHERE c.prev IS NOT NULL
         AND (CAST(substr(c.month, 1, 4) AS INTEGER) * 12 + CAST(substr(c.month, 6, 2) AS INTEGER))
           - (CAST(substr(c.prev_month, 1, 4) AS INTEGER) * 12 + CAST(substr(c.prev_month, 6, 2) AS INTEGER)) = 1
    ), obpall AS (${obpall}
    ), usedo AS (
      -- OBP'S FIGURE FOR ANY MONTH IT IS ON FILE (Miguel, 29 Dec 2026). Until
      -- then only last month took Ray's export figure; the average still used
      -- our counts for September while the September export sat in
      -- weekly_obp_consumption. Eclipse TN619M, 28 Dec 2026: the counts put 2
      -- in October and 23 in November for the same 25 toners OBP booked as 14
      -- and 11, so "the higher of last month and the average" compared a
      -- figure from one set of books with an average from another. Now any
      -- month with a figure on file takes it (a row our own fallback computed
      -- too, as last month always has); a negative figure on file is no
      -- figure and the count stands; a month with a figure and no count
      -- history is still a month. cu is the count figure (may be negative),
      -- ou the figure on file (never negative here), src 'obp' Ray's export,
      -- 'tab' our computed row, 'calc' the counts.
      SELECT u.ship, u.part_number, u.month, u.mi, u.u cu,
             CASE WHEN o.usage >= 0 THEN o.usage END ou,
             CASE WHEN o.usage >= 0 THEN (CASE WHEN COALESCE(o.source, '') <> 'computed' THEN 'obp' ELSE 'tab' END) ELSE 'calc' END src
        FROM used0 u
        LEFT JOIN obpall o ON o.ship = u.ship AND o.part_number = u.part_number AND o.month = u.month
      UNION ALL
      SELECT o.ship, o.part_number, o.month,
             (CAST(substr(o.month, 1, 4) AS INTEGER) * 12 + CAST(substr(o.month, 6, 2) AS INTEGER)) mi,
             NULL cu, o.usage ou,
             CASE WHEN COALESCE(o.source, '') <> 'computed' THEN 'obp' ELSE 'tab' END src
        FROM obpall o
       WHERE o.usage >= 0
         AND NOT EXISTS (SELECT 1 FROM used0 u WHERE u.ship = o.ship AND u.part_number = o.part_number AND u.month = o.month)
    ), used1 AS (
      SELECT ship, part_number, month, cu, ou, mi, src,
             LAG(cu)    OVER (PARTITION BY ship, part_number ORDER BY month) prev_cu,
             LAG(ou)    OVER (PARTITION BY ship, part_number ORDER BY month) prev_ou,
             LAG(mi)    OVER (PARTITION BY ship, part_number ORDER BY month) prev_mi,
             LAG(month) OVER (PARTITION BY ship, part_number ORDER BY month) prev_month,
             LEAD(cu)   OVER (PARTITION BY ship, part_number ORDER BY month) next_cu,
             LEAD(ou)   OVER (PARTITION BY ship, part_number ORDER BY month) next_ou,
             LEAD(mi)   OVER (PARTITION BY ship, part_number ORDER BY month) next_mi
        FROM usedo
    ), used AS (
      -- A NEGATIVE MONTH IS READ TOGETHER WITH THE MONTH BEFORE IT. A receipt
      -- booked in one month and on the shelf in the next (RAY-LOGIC.md 4.4)
      -- shows as one high month and one negative one: Infinity TN619Y, 9 Nov
      -- 2026, September 16 (12 aboard + 16 received - 12), October -1 (12 + 0
      -- - 13). Dropping the -1 as a typo and keeping the 16 made the email
      -- plan on "12 average of 2 months" and add 7 toners to a long-haul
      -- order; the two months together say 15 over 2, 7.5 a month, which is
      -- Ray's 7. So the pair is shared evenly across both months and counts
      -- as two months of the average. A negative month with no positive
      -- month before it, or a pair that is still negative (the count rose
      -- over two months with nothing booked in), is dropped as before.
      -- WITH A FIGURE ON FILE, THE PAIR IS NOT HALVED (29 Dec 2026). The pair
      -- is read from the counts as before (head: a month followed by a
      -- negative one; tail: the negative one). A month with a figure on file
      -- takes that figure. Its partner takes WHAT IS LEFT OF THE PAIR'S TOTAL:
      -- the two months' counts together are the true two-month usage, OBP's
      -- figure for one of them is a fact, so the other month is the rest.
      -- Infinity TN619Y with Ray's October 7 on file: September 16 and
      -- October -1 are 15 over two months; October is 7, so September is 8,
      -- not the 16 that stood alone when a month on file was simply left out
      -- of the pairing. A remainder below zero is dropped as unmeasured. With
      -- no figure on either side the pair is halved, as since 13 Nov.
      -- token: 'YYYY-MM=u', then ':obp' when the figure is Ray's, then ':' and
      -- the pair's first month when the month is one half of a halved pair,
      -- so spike.js can leave such a pair out whole.
      SELECT ship, part_number, month, u, n, src, pair,
             month || '=' || u || CASE WHEN src = 'obp' OR pair <> '' THEN ':' || CASE WHEN src = 'obp' THEN 'obp' ELSE '' END || ':' || pair ELSE '' END token
        FROM (
        SELECT ship, part_number, month, src,
               CASE WHEN ou IS NOT NULL THEN ou
                    WHEN cu >= 0 AND next_cu < 0 AND next_mi = mi + 1 AND cu + next_cu >= 0 THEN
                         CASE WHEN next_ou IS NULL THEN (cu + next_cu) / 2.0
                              WHEN cu + next_cu - next_ou >= 0 THEN cu + next_cu - next_ou END
                    WHEN cu < 0 AND prev_cu >= 0 AND prev_mi = mi - 1 AND prev_cu + cu >= 0 THEN
                         CASE WHEN prev_ou IS NULL THEN (prev_cu + cu) / 2.0
                              WHEN prev_cu + cu - prev_ou >= 0 THEN prev_cu + cu - prev_ou END
                    WHEN cu >= 0 THEN cu END u,
               CASE WHEN ou IS NULL AND cu >= 0 AND next_cu < 0 AND next_mi = mi + 1 AND cu + next_cu >= 0 AND next_ou IS NULL THEN 2
                    WHEN ou IS NULL AND cu < 0 AND prev_cu >= 0 AND prev_mi = mi - 1 AND prev_cu + cu >= 0 AND prev_ou IS NULL THEN 2
                    ELSE 1 END n,
               CASE WHEN ou IS NULL AND cu >= 0 AND next_cu < 0 AND next_mi = mi + 1 AND cu + next_cu >= 0 AND next_ou IS NULL THEN month
                    WHEN ou IS NULL AND cu < 0 AND prev_cu >= 0 AND prev_mi = mi - 1 AND prev_cu + cu >= 0 AND prev_ou IS NULL THEN prev_month
                    ELSE '' END pair
          FROM used1)
       WHERE u IS NOT NULL
    ), agg0 AS (
      -- HOW MANY MONTHS THE AVERAGE IS ACTUALLY MADE OF.
      --
      -- avg3 is not always three. A month is only measurable when the month
      -- BEFORE it is inside the window too, because usage needs a previous
      -- on-hand to subtract from (the LAG above). So the oldest month in the
      -- window never counts, and any month whose predecessor is missing drops
      -- out as well. Measured 24 Sep 2026: Infinity's RADIANT WHITE average is
      -- 7.5 over TWO months, not three.
      --
      -- Printing "average over 3 months" beside it would claim a sample we do
      -- not have, on the very line added to make the figure auditable. Carry
      -- the count and say the true one.
      -- THE THREE MONTHS ONLY (?2): the counts run six months back for the
      -- spike check below; the average stays Ray's three.
      SELECT ship, part_number, AVG(u) avg3, COUNT(u) avg_months,
             GROUP_CONCAT(token) avg3_detail,
             MAX(CASE WHEN month = ?3 THEN u END) lastm_calc,
             MAX(CASE WHEN month = ?3 THEN n END) lastm_calc_months
        FROM used WHERE month >= ?2 GROUP BY ship, part_number
    ), spk AS (
      -- The six paired months the spike check reads (spike.js): the SAME
      -- figures the average is made of, so a month paired down to its half is
      -- judged at its half and a figure on file is judged as it is.
      SELECT ship, part_number, GROUP_CONCAT(token) spike_detail FROM used GROUP BY ship, part_number
    ), obpm AS (${obpm}),
    -- OBP's last-month figure over the computed one; and an item OBP reports
    -- that has no count history at all still gets a rate from OBP alone.
    agg AS (
      SELECT a0.ship, a0.part_number, a0.avg3, a0.avg_months, a0.avg3_detail,
             COALESCE(m.usage, a0.lastm_calc) lastm,
             CASE WHEN m.usage IS NOT NULL AND COALESCE(m.source, '') <> 'computed' THEN 'obp' ELSE 'calc' END last_src,
             CASE WHEN m.usage IS NOT NULL THEN 1 ELSE a0.lastm_calc_months END lastm_months
        FROM agg0 a0
        LEFT JOIN obpm m ON m.ship = a0.ship AND m.part_number = a0.part_number
      UNION ALL
      SELECT m.ship, m.part_number, NULL avg3, 0 avg_months, NULL avg3_detail, m.usage lastm,
             CASE WHEN COALESCE(m.source, '') <> 'computed' THEN 'obp' ELSE 'calc' END last_src, 1 lastm_months
        FROM obpm m
       WHERE NOT EXISTS (SELECT 1 FROM agg0 a0 WHERE a0.ship = m.ship AND a0.part_number = m.part_number)
    )
    -- Six months of counts for the floor-model rate (SIX_MONTHS above): the
    -- count at the end of ?5, every receipt after it, the count at the end of
    -- last month, less what was sent to other ships in those six months.
    -- Only when all seven month-end rows are on file.
    , xsix AS (
      SELECT ship, part_number, SUM(qty) qty FROM xfer
       WHERE month > ?5 AND month <= ?3 GROUP BY ship, part_number
    ), six AS (
      SELECT c.ship, c.part_number,
             (MAX(CASE WHEN c.month = ?5 THEN c.on_hand END)
              + SUM(CASE WHEN c.month > ?5 THEN COALESCE(c.receipts, 0) ELSE 0 END)
              - MAX(CASE WHEN c.month = ?3 THEN c.on_hand END)
              - COALESCE(MAX(xs.qty), 0)) / ${SIX_MONTHS}.0 six_avg
        FROM consumption_snapshot c
        LEFT JOIN xsix xs ON xs.ship = c.ship AND xs.part_number = c.part_number
       WHERE c.month >= ?5 AND c.month <= ?3
       GROUP BY c.ship, c.part_number
      HAVING COUNT(DISTINCT c.month) = ${SIX_MONTHS + 1}
    )
    -- Every open line, with its Excel-serial ETA already a date. Read once.
    -- A LATE DELIVERY IS STILL A DELIVERY. A line still in the in-transit
    -- export with its ETA already past has not been received yet: it is late,
    -- or on board and not yet booked in OBP. Either way the stock is coming.
    -- This query used to keep only ETA >= today, so a late line simply
    -- vanished. Oasis, 12 Oct 2026: 40 cases of 11x17 due 11 Oct, still in
    -- transit; we told the ship to add 40 more and Ray answered "no paper
    -- order required". His own projection counts it. A late line now counts
    -- as arriving today.
    , transit AS (
      SELECT t.ship, t.part_number, t.qty,
             CASE WHEN ${src.intransit.land('t')} < ?4 THEN ?4 ELSE ${src.intransit.land('t')} END land,
             ${src.intransit.land('t')} eta
        FROM ${src.intransit.table} t
       WHERE t.snapshot_date = (SELECT MAX(snapshot_date) FROM ${src.intransit.table})
         AND ${src.intransit.etaOk('t')}
    ), nxt AS (
      SELECT ship, part_number, MIN(land) next_eta
        FROM transit WHERE land >= ?4 GROUP BY ship, part_number
    ),
    -- THE ORDER STILL OPEN. Ray Q21: after the due date the order is processed
    -- or missed. This is the one with the earliest due date on or after today,
    -- and the date that order is on board. Same eligibility as due.js. An open
    -- order due later but landing sooner (Azamara) is tried per item in JS
    -- before this one: see openBy.
    open_order AS (
      SELECT ship, due_date, loading_delivery_date, ${hasPort ? 's.loading_port' : 'NULL'} loading_port, s.mot mot,
             ROW_NUMBER() OVER (PARTITION BY ship ORDER BY due_date, loading_delivery_date) rn
        FROM schedule_order s
       WHERE ${eligible('s')}
         AND s.due_date >= ?4
         AND s.due_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
         AND s.loading_delivery_date IS NOT NULL AND s.loading_delivery_date != ''
    )
    SELECT a.ship, substr(p.description, 1, 34) item, p.description description, p.par_qty, p.brand,
           -- BOTH HALVES OF THE RULE, NOT JUST ITS ANSWER. Ray, 23 Sep 2026,
           -- chose "show both" after reading a forecast he thought was too
           -- pessimistic: the email said 11 a month for Infinity when he
           -- remembered 6. The 11 was correct and it was his own SOP — last
           -- month 11 against a 3-month average of 7 — but the email showed
           -- only the answer, so there was nothing to check it against and the
           -- disagreement cost a round trip. Carry the inputs.
           ${RATE} rate,
           a.avg3_detail rate_avg_detail,
           a.lastm rate_last, a.avg3 rate_avg, a.avg_months rate_avg_months, a.last_src rate_source, a.lastm_months rate_last_months,
           k.spike_detail,
           z.six_avg,
           -- NULL STAYS NULL. No row, or a row with no reading, is an absence,
           -- not an empty shelf: the export writes real zeros (1,445 of 3,481
           -- rows on 16 Sep 2026), so a missing figure is never "0 on board".
           (SELECT i.on_hand FROM ${src.inventory.table} i
             WHERE i.ship = a.ship AND i.part_number = a.part_number
               AND i.snapshot_date = (SELECT MAX(snapshot_date) FROM ${src.inventory.table})
             LIMIT 1) on_hand,
           COALESCE(n.next_eta, '') next_eta,
           -- what lands for this item on THAT day - not the sum of every open
           -- line, which once made most of the fleet read "nothing to add".
           COALESCE((SELECT SUM(x.qty) FROM transit x
                      WHERE x.ship = a.ship AND x.part_number = a.part_number
                        AND x.land = n.next_eta), 0) on_next,
           -- EVERY planned landing for the item, late ones counted as today, so
           -- the stock walk sees a dry spell between two deliveries (runway.js,
           -- runsOutFirst). 'counted=qty=eta' triples: the day it is counted,
           -- the quantity, and the date OBP gave, so a late line is named as
           -- overdue rather than "arriving today".
           (SELECT GROUP_CONCAT(x.land || '=' || x.qty || '=' || x.eta, ',') FROM transit x
             WHERE x.ship = a.ship AND x.part_number = a.part_number
               AND x.land >= ?4) all_landings,
           o.due_date order_due,
           o.loading_delivery_date order_lands,
           o.loading_port order_port,
           o.mot order_mot,
           -- where the ship loads next: a long-haul port there makes this the
           -- last order before it leaves, which takes the +4 (tonerSpare)
           ${hasPort ? `(SELECT s.loading_port FROM schedule_order s
             WHERE s.ship = a.ship AND ${eligible('s')}
               AND s.loading_delivery_date > o.loading_delivery_date
             ORDER BY s.loading_delivery_date LIMIT 1)` : 'NULL'} order_next_port,
           COALESCE((SELECT SUM(x.qty) FROM transit x
                      WHERE x.ship = a.ship AND x.part_number = a.part_number
                        AND x.land = o.loading_delivery_date), 0) on_order,
           -- the landing after the open order: next on the schedule, else the
           -- next container of anything for the ship
           COALESCE((SELECT MIN(s.loading_delivery_date) FROM schedule_order s
                      WHERE s.ship = a.ship AND ${eligible('s')}
                        AND s.loading_delivery_date > o.loading_delivery_date),
                    (SELECT MIN(x.land) FROM transit x
                      WHERE x.ship = a.ship AND x.land > o.loading_delivery_date)) order_until,
           EXISTS (SELECT 1 FROM schedule_order s
                    WHERE s.ship = a.ship AND ${eligible('s')}) has_schedule
      FROM agg a
      JOIN par p ON p.ship = a.ship AND p.part_number = a.part_number
      LEFT JOIN nxt n ON n.ship = a.ship AND n.part_number = a.part_number
      LEFT JOIN open_order o ON o.ship = a.ship AND o.rn = 1
      LEFT JOIN six z ON z.ship = a.ship AND z.part_number = a.part_number
      LEFT JOIN spk k ON k.ship = a.ship AND k.part_number = a.part_number
     WHERE ${ITEM_FILTER}
       AND (${RATE} > 0 OR z.six_avg > 0)`;

  const prevMonth = monthsBack(month, 1);
  const sixFrom = monthsBack(month, SIX_MONTHS + 1);

  // EVERY ORDER STILL OPEN, NOT ONLY THE ONE DUE FIRST. The SQL above joins
  // the order with the earliest due date (rn = 1). On Royal and Celebrity
  // schedules due dates and loadings run in the same order, so that order is
  // also the first to land. Azamara's do not: an MLS loading from Miami has a
  // 7-day lead and one from Chile 64 days. Journey, 7 Dec 2026: the order due
  // 5 Jan lands 10 Mar (San Antonio), the order due 7 Jan lands 14 Jan
  // (Miami). The email pointed eight Journey rows at the 10 Mar order while
  // the shelf ran empty on 3 Jan, and never named the order that lands in
  // eleven days. So each item also looks at the open orders that land BEFORE
  // the one due first (alternates below), and takes the first whose cycle
  // holds its empty date. Orders that land after it stay silent, Ray's rule
  // (13 and 27 Oct): that is the later order's business.
  const openRows = ((await hon.prepare(`
      SELECT o.ship, o.due_date, o.loading_delivery_date lands,
             ${hasPort ? 'o.loading_port' : 'NULL'} port, o.mot mot,
             (SELECT MIN(s.loading_delivery_date) FROM schedule_order s
               WHERE s.ship = o.ship AND ${eligible('s')}
                 AND s.loading_delivery_date > o.loading_delivery_date) until_date,
             ${hasPort ? `(SELECT s.loading_port FROM schedule_order s
               WHERE s.ship = o.ship AND ${eligible('s')}
                 AND s.loading_delivery_date > o.loading_delivery_date
               ORDER BY s.loading_delivery_date LIMIT 1)` : 'NULL'} next_port
        FROM schedule_order o
       WHERE ${eligible('o')}
         AND o.due_date >= ?1
         AND o.due_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
         AND o.loading_delivery_date IS NOT NULL AND o.loading_delivery_date != ''`).bind(today).all()).results || []);
  const openBy = new Map();
  for (const o of openRows) {
    if (!openBy.has(o.ship)) openBy.set(o.ship, []);
    openBy.get(o.ship).push(o);
  }

  // ARE LAST MONTH'S COUNTS ON FILE AT ALL? consumption_snapshot is cims-hon's
  // table and it writes a month after the month closes (September's row
  // appeared with the 1 Oct export). When the month before this one is not
  // there yet, two rules degrade at once and nothing in the email says so:
  // every floor-model item loses its six-month figure (the window needs the
  // count at the end of last month) and plans on OBP's last month, the very
  // figure Ray struck on 19 Oct; and the computed last-month figure and the
  // average each lose a month. A quiet downgrade of Ray's rule on the first
  // Monday of a month is the kind of silence this Worker exists to remove, so
  // the run reports it (coverage: "ran short") rather than looking healthy.
  const monthEnd = await hon.prepare(`SELECT COUNT(*) n FROM consumption_snapshot WHERE month = ?1`).bind(prevMonth).first();
  const monthEndRows = Number((monthEnd && monthEnd.n) || 0);
  const short = [
    monthEndRows ? null
      : `consumption_snapshot has no month-end counts for ${prevMonth} yet, so floor-model toner planned on last month instead of six months and the average is one month short`,
    haveOrders ? null
      : `${CSV_ORDERS} is not on file, so toner a ship sent to another ship counts as toner it used`,
    !haveOrders || haveCodes ? null
      : `schedule_order has no voyage column, so a transfer booked under the sending ship is not netted`,
  ].filter(Boolean).join('; ') || null;

  // The rate each item is planned on. Floor-model items take the six-month
  // figure when it exists and is positive; everything else, and a floor-model
  // item without one, takes last month (or the average) as before. An item
  // whose chosen rate is not positive is not judged, as before.
  let usageSource = 'calc';
  if (haveObp) {
    const m = await hon.prepare(`SELECT SUM(CASE WHEN COALESCE(source, '') <> 'computed' THEN 1 ELSE 0 END) obp, COUNT(*) n FROM ${CSV_CONSUMPTION} WHERE month = ?1`).bind(prevMonth).first();
    usageSource = m && Number(m.obp) > 0 ? 'obp' : m && Number(m.n) > 0 ? 'computed' : 'calc';
  }
  // THE SPIKE MONTH, judged over six months the way cims-hon's record judges
  // it (spike.js), so the email and the handover agree on which month is
  // suspect. One extra read: the six months of counts, with transfers out.
  const rows = ((await hon.prepare(sql).bind(month, avgFrom, prevMonth, today, sixFrom).all()).results || [])
    .map((r) => {
      const six = r.six_avg == null ? null : Number(r.six_avg);
      const onSix = isFloorModel(r.description) && six > 0;
      if (onSix) return { ...r, rate: six, rate_six: six };
      // THE HIGHER OF LAST MONTH AND THE AVERAGE, the average without a month
      // that looks mistyped (17 Nov 2026), judged on the six paired months the
      // query built. Before 29 Dec 2026 the check re-derived raw counts and
      // could call a month a spike that the pairing had already read down to
      // its half, then drop that half and keep the other.
      const skip = skipFromSeries(parseDetail(r.spike_detail), month);
      const w = rateWithout(r.rate_last, r.rate_avg_detail, skip ? skip.months : null);
      const obp = w.obp.map(monthName);
      if (!skip) return { ...r, rate: Number(r.rate) || 0, rate_six: null, rate_avg_skipped: null, rate_avg_obp: obp };
      return { ...r, rate: w.rate, rate_avg: w.avg, rate_avg_months: w.months, rate_six: null,
               rate_avg_skipped: skip.months.map(monthName).join(' and '), rate_avg_obp: obp };
    })
    .filter((r) => r.rate > 0);
  if (!rows.length) {
    return {
      ran: false, findings: [], measured: 0,
      reason: 'no ship has a measurable consumption rate for any consumable. Either the ' +
        'statistics feed has stopped or the par descriptions changed. Nothing was judged, ' +
        'which is NOT the same as no ship running out.',
    };
  }

  const findings = [];
  // Items with a measured burn but no on-hand reading. Not judged - an unknown
  // shelf is not an empty one - and named, so the night check can say so.
  const unread = [];
  for (const r of rows) {
    if (r.on_hand == null || r.on_hand === '') { unread.push({ ship: r.ship, item: r.item }); continue; }
    const arrivals = String(r.all_landings || '').split(',').filter(Boolean)
      .map((triple) => { const [date, qty, eta] = triple.split('='); return { date, qty: Number(qty) || 0, eta: eta || date }; });
    // The order due first (the SQL's), and before it every open order that
    // lands EARLIER than it, in landing order (see openBy above). The first
    // whose cycle holds the empty date carries the item.
    const current = {
      due: r.order_due || null, lands: r.order_lands || null, until: r.order_until || null,
      port: r.order_port || null, nextPort: r.order_next_port || null, mot: r.order_mot || null,
      coming: Number(r.on_order) || 0,
    };
    const alternates = current.lands
      ? (openBy.get(r.ship) || [])
        .filter((o) => o.lands < current.lands && o.until_date)
        .sort((a, b) => (a.lands < b.lands ? -1 : a.lands > b.lands ? 1 : a.due_date < b.due_date ? -1 : 1))
        .map((o) => ({
          due: o.due_date, lands: o.lands, until: o.until_date, port: o.port || null, nextPort: o.next_port || null, mot: o.mot,
          coming: arrivals.filter((a) => a.date === o.lands).reduce((n, a) => n + a.qty, 0),
        }))
      : [];
    let f = null;
    let order = current;
    for (const cand of [...alternates, current]) {
      f = runsOutFirst({
        ship: r.ship,
        item: r.item,
        onHand: Number(r.on_hand),
        rate: Number(r.rate) || 0,
        arrivals,
        today,
        nextLoading: r.next_eta || null,
        orderLands: cand.lands,
        orderUntil: cand.until,
        // THE WALK REACHES THE END OF THIS ORDER'S CYCLE. A fixed 120 days
        // ended it before a quarterly Azamara cycle did: Journey's cyan, dry
        // 9 May with the order landing 10 Mar and the next 11 Jun, read null
        // on 28 Dec and on 4 Jan, and that order closed 5 Jan (audit).
        horizonDays: Math.max(opts.horizonDays ?? HORIZON_DAYS, cand.until ? daysAhead(today, cand.until) + 1 : 0),
      });
      if (f) { order = cand; break; }
    }
    if (f) findings.push({
      ...withQuantity({
        ...f,
        description: r.description,
        // The two inputs behind `rate`, so the email can show the rule working
        // rather than just its output. Null when the month has no reading —
        // absent is not zero, and the renderer drops the pair rather than
        // print a figure nobody measured.
        rate_last: r.rate_last == null ? null : Number(r.rate_last),
        rate_avg: r.rate_avg == null ? null : Number(r.rate_avg),
        rate_avg_months: r.rate_avg_months == null ? null : Number(r.rate_avg_months),
        rate_source: r.rate_source || 'calc',
        // 2 when last month's figure is a negative month read together with
        // the one before it (the `used` CTE); the email then names both.
        rate_last_months: r.rate_last_months == null ? null : Number(r.rate_last_months),
        rate_last_span: Number(r.rate_last_months) === 2 ? `${monthName(monthsBack(prevMonth, 1))} and ${monthName(prevMonth)}` : null,
        rate_last_month: monthName(prevMonth),
        // Set only when the item was planned on six months (floor-model).
        rate_six: r.rate_six,
        // The month left out of the average as one that looks mistyped (spike.js).
        rate_avg_skipped: r.rate_avg_skipped || null,
        // The months of the average that are Ray's export figures (29 Dec 2026).
        rate_avg_obp: r.rate_avg_obp || [],
      }, {
        brand: r.brand,
        parQty: r.par_qty == null ? null : Number(r.par_qty),
        due: order.due,
        // Azamara (mot AZAMARA BWS): the order must be ON OBP a month before the
        // BWS date (due.js placeByOf). The BWS date stays the last day.
        placeBy: isAzamaraBws(order.mot) ? placeByOf(order.due) : null,
        lands: order.lands,
        until: order.until,
        port: order.port,
        nextPort: order.nextPort,
        coming: order.coming,
        today,
        arrivals,
      }),
      has_schedule: Boolean(Number(r.has_schedule)),
    });
  }
  // A hull with no crew aboard cannot act on any of this, and its seeded
  // inventory reads as a ship running dry. See fleetStatus.js.
  const live = findings.filter((f) => inService(f.ship, today));
  // BY DUE DATE. Miguel, 15 Sep 2026: "always filter by the due date on these
  // emails." The first tile is the deadline, so the list runs in deadline
  // order. Fleet grouping is gone from this list on purpose: the reader is told
  // what to do first, not which brand a ship belongs to.
  live.sort(byDueDate);
  const findingsOut = live;
  // The NAMES, not just the count. The fleet email's "X of Y ships clear" needs
  // to know which ships were actually looked at; without this it fell back to
  // the ships that have an ordering schedule and reported on a smaller fleet
  // than the one reading it.
  const shipNames = [...new Set(rows.map((r) => r.ship))].filter((sh) => inService(sh, today));
  return {
    ran: true, reason: null, measured: rows.length, ships: shipNames.length, shipNames, findings: findingsOut,
    unread,
    // The check ran, but on less than it should have: see monthEnd above.
    short,
    month_end: { month: prevMonth, rows: monthEndRows },
    // 'obp' only when last month's rows are Ray's export; 'computed' when the
    // table holds our own fallback for the month; 'calc' with no table or no row.
    source: { inventory: src.inventory.source, intransit: src.intransit.source, consumption: usageSource },
  };
}
