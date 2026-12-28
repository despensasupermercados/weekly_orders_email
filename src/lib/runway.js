// Will this ship run out before its next container lands?
//
// THIS IS THE QUESTION THE EMAIL WAS NOT ASKING. It knew whether an order
// existed for a loading. It did not know whether the ship had anything left.
// Those are different questions and only the second one costs money:
//
//   "You have an order coming Wednesday, and you're going to run out of black
//    toner. You either fix it now, or you wait until the next biweekly order."
//                                                       - Miguel, 11 Sep 2026
//
// Adding a line to an order that has not closed is free. Missing it means the
// ship runs dry and waits ~28 days for the next loading, or somebody pays
// emergency freight - which is the whole objective [recOxbIZytNBd64AM].
//
// THE CONSUMPTION FORMULA IS RAY'S, NOT MINE [recQ2a7KrEQhosimV], verified on
// every row of the statistics file:
//
//   Usage Consumption = Beginning Inventory + Inventory Additions - Ending
//
// which over the monthly snapshots is on_hand(prev) + receipts(m) - on_hand(m).
// Checked against Onward cyan: Jun 7, Jul 7, Aug 7 a month. It holds.
//
// THE RATE IS LAST MONTH'S USAGE - Ray, 12 Oct 2026, in writing. Until then it
// was the greater of last month or the 3-month average, chosen as the
// pessimistic one and quoted to him as his SOP; his sheets never used it. The
// rule is runwayDb.js, const RATE.
//
// ON QUANTITIES. The first version of this file refused to print one: par is
// what should be ABOARD and an order line is a different number, and the
// waste-box rule had already tripped that unit error once. That refusal was
// right for as long as the only rule in hand was a par. It is not the only rule
// any more. Ray answered the ordering questions in writing on 1 Sep and 4 Sep
// 2026 (Questions for Ray -RG09012026.docx; Ray_Questions_Round4 RG.docx), and
// every quantity below is one of his rules applied to one of his numbers. See
// orderQuantity() - each branch names its source. Nothing in here is estimated.

// The consumables the fleet actually orders [recQ2a7KrEQhosimV]. Matched on the
// description, never a part number: the black toner part number already changed
// once (TN619K -> TN634K) and hardcoding it would have silently dropped black
// from every ship on the newer machine.
const CONSUMABLE = /\b(toner|paper|card stock|gloss text|radiant white|report)\b/i;
// A waste box is consumed too, but it is a par item and not a print consumable;
// it is kept because running out of one stops the press just as hard.
export const isConsumable = (description) => CONSUMABLE.test(String(description || ''));

export const MONTH_DAYS = 30;

const nextMonthOf = (m) => {
  const [y, mo] = String(m).split('-').map(Number);
  return `${mo === 12 ? y + 1 : y}-${String(mo === 12 ? 1 : mo + 1).padStart(2, '0')}`;
};

// snapshots: [{ month:'2026-08', on_hand, receipts }] for ONE (ship, part).
// Returns monthly usage, oldest first. The current month is excluded: it is
// half-counted and reads as a collapse in consumption.
export function monthlyUsage(snapshots, currentMonth) {
  const rows = snapshots
    .filter((s) => s && s.month && s.month < currentMonth)
    .sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    // Adjacent months only: a count two months after the last is not one
    // month's usage (the SQL `used` CTE has said so since 13 Oct 2026).
    if (nextMonthOf(rows[i - 1].month) !== rows[i].month) continue;
    const used = Number(rows[i - 1].on_hand || 0) + Number(rows[i].receipts || 0) - Number(rows[i].on_hand || 0);
    // Negative usage is a data fault, not a negative burn - most often the
    // Pursuit failure mode, a mistyped ending inventory. Drop it rather than
    // let it pull the average down and hide a real stockout.
    if (Number.isFinite(used) && used >= 0) out.push({ month: rows[i].month, used });
  }
  return out;
}

// THE RATE RULE LIVES IN ONE PLACE: runwayDb.js, const RATE (last month;
// the average only when last month has no figure or reads zero - Ray, 12 Oct
// 2026). A JS copy here said "the greater of last month or the average" for a
// month after that stopped being the rule; it was removed so no reader takes
// it for the live one.

const addDays = (iso, n) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);

// Walks the balance forward a day at a time, adding each arrival on its date.
// Returns the first date the balance would hit zero, or null if it never does
// inside the horizon.
export function stockoutDate({ onHand, rate, arrivals = [], today, horizonDays = 120 }) {
  if (!rate || rate <= 0) return null;             // no measured burn, no claim
  if (onHand == null || onHand === '' || !Number.isFinite(Number(onHand))) return null; // no reading, no claim
  const daily = rate / MONTH_DAYS;
  const due = new Map();
  for (const a of arrivals) {
    if (!a || !a.date || !Number.isFinite(Number(a.qty))) continue;
    due.set(a.date, (due.get(a.date) || 0) + Number(a.qty));
  }
  let bal = Number(onHand || 0);
  for (let i = 0; i <= horizonDays; i++) {
    const day = addDays(today, i);
    bal += due.get(day) || 0;
    if (bal <= 0) return day;
    bal -= daily;
  }
  return null;
}

// What is on the shelf on the morning of `date`, before anything lands that
// day: today's count, every arrival before `date` (a late one counts today),
// daily usage taken off, and never below zero - a dry shelf uses nothing.
// Used for what is still aboard the day the open order lands. The formula it
// replaced (13 Oct 2026) was today's count plus arrivals minus straight-line
// usage, and ZERO whenever the shelf emptied before the landing - so a
// delivery that landed between the empty day and the order was ignored.
// Pursuit's MFD black toner: dry 11 Dec, 5 landing 19 Dec, order landing
// 24 Feb with about 4 still aboard; the top-up to a par of 5 read "add 5".
export function balanceOn({ onHand, rate, arrivals = [], today, date }) {
  if (onHand == null || onHand === '' || !Number.isFinite(Number(onHand))) return null;
  const daily = (Number(rate) || 0) / MONTH_DAYS;
  const due = new Map();
  for (const a of arrivals) {
    if (!a || !a.date || !Number.isFinite(Number(a.qty))) continue;
    due.set(a.date, (due.get(a.date) || 0) + Number(a.qty));
  }
  let bal = Number(onHand);
  for (let d = today; d < date; d = addDays(d, 1)) {
    bal += due.get(d) || 0;
    bal = Math.max(0, bal - daily);
  }
  return bal;
}

// THE FINDING. An item runs out BEFORE the next delivery that could have
// carried it - so the fix is to add it to an order that is still open, and the
// cost of missing it is a full cycle.
//
// arrivals: every planned landing for the item, { date, qty, eta? }. `date` is
// the day it is counted (a late line counts today); `eta` is the date OBP gave,
// so the email can say "overdue since" instead of "arriving today".
export function runsOutFirst({ ship, item, onHand, rate, arrivals, today, nextLoading, horizonDays, orderLands = null, orderUntil = null }) {
  const out = stockoutDate({ onHand, rate, arrivals, today, horizonDays });
  if (!out) return null;
  const known = (arrivals || []).filter((a) => a && a.date >= today && Number(a.qty) > 0);
  const first = known.filter((a) => a.date <= out);
  const after = known.filter((a) => a.date > out).map((a) => a.date).sort()[0] || null;
  // WHEN A DELIVERY LANDS BEFORE THE SHELF EMPTIES. Until 12 Oct 2026 that
  // alone silenced the finding ("the next order's business"), and the comment
  // said a dry spell after such a delivery "cannot occur in this data". On
  // 12 Oct it hid Infinity's yellow toner, dry 30 Nov to 8 Dec with 8 landing
  // each month; and on 13 Oct, four Onward toner and paper rows dry from
  // December with the open order landing 5 Feb and nothing else coming - the
  // same ship WITHOUT its one November delivery would have been flagged.
  // The rule now asks the question the email exists for: can the OPEN order
  // still fix this?
  //  - No open order: what comes after the pipeline is an order not raised
  //    yet (16 Sep 2026; without this the 15 Sep snapshot went from 47
  //    findings to 272). Silent.
  //  - The order lands BEFORE the shelf empties: if the shelf also lasts past
  //    the landing AFTER it, that later order's business - Ray, 13 Oct 2026,
  //    struck every such row ("current order projections do not affect paper
  //    usage"). Otherwise this order must carry the item: a finding, and the
  //    email says it arrives in time.
  //  - The order lands ON OR AFTER the empty day: a finding. A later planned
  //    delivery ends the dry spell, or the order does; either way the crew
  //    must hear it now ("if you cannot wait, tell your Inventory Manager").
  if (first.length && !orderLands) return null;
  // THE SHELF LASTS PAST THE LANDING AFTER THIS ORDER: the later order's
  // business, whether or not something else is on its way. Until 27 Oct 2026
  // this test ran only when a delivery landed first, so an item with nothing
  // coming was pinned on the open order however far off it ran dry: Radiance
  // paper (48 aboard, dry 10 Jan, order landing 14 Nov) read "add a pallet",
  // and Star's waste box (14 aboard, dry 19 Jan, order landing 6 Dec) read
  // "add 5". Ray, 27 Oct, on both: "Vessel has enough ... for November but
  // needs to put order in December." One rule, both cases.
  if (orderLands && orderLands < out && orderUntil && out > orderUntil) return null;
  const refill = first.length ? after : (nextLoading || after);
  // What lands BEFORE the empty date and is already counted in it, so the
  // reader can check the date: 18 aboard at 16 a month is mid-November, and
  // only the 8 landing on 14 Nov make it 30 Nov. A line OBP dated before today
  // is overdue, not "arriving today"; it is named apart with its real date.
  let arriveFirst = null;
  if (first.length) {
    const onTime = first.filter((a) => !a.eta || a.eta >= today);
    const late = first.filter((a) => a.eta && a.eta < today);
    // EACH LANDING, NOT ONLY THE TOTAL. "7 more arriving by Mon 15 Feb" was
    // 3 on 5 Dec and 4 on 15 Feb (Journey TN619Y, 30 Nov 2026); Jonathan
    // Alonzo read it as 7 on 15 Feb and marked the line wrong. The crew needs
    // the dates they will see on the dock, so the lines are kept by date.
    const byDate = new Map();
    for (const a of onTime) byDate.set(a.date, (byDate.get(a.date) || 0) + Number(a.qty));
    const lines = [...byDate.entries()].sort(([d1], [d2]) => (d1 < d2 ? -1 : 1)).map(([date, qty]) => ({ date, qty }));
    arriveFirst = {
      qty: onTime.reduce((n, a) => n + Number(a.qty), 0),
      by: onTime.length ? onTime.map((a) => a.date).sort().pop() : null,
      count: lines.length,
      lines,
    };
    if (late.length) arriveFirst.late = { qty: late.reduce((n, a) => n + Number(a.qty), 0), since: late.map((a) => a.eta).sort()[0] };
  }
  return {
    ship, item,
    code: 'RUNS_OUT',
    severity: out <= (refill || out) ? 'critical' : 'warn',
    on_hand: Number(onHand || 0),
    rate: Math.round(rate * 10) / 10,
    // The figure the quantity is planned on. The rounded one is for reading:
    // planned on 1.2 instead of 7/6 a 51-day top-up read "add 3" for 2 (audit).
    rate_exact: rate,
    stockout: out,
    next_loading: refill,
    arrive_first: arriveFirst,
    detail: `${item}: ${Number(onHand || 0)} on board, using about ${Math.round(rate)} a month. ` +
      `Runs out around ${out}` +
      (refill ? `, and the next loading after that is ${refill}.` : '.'),
  };
}

// ---------------------------------------------------------------------------
// HOW MUCH TO ADD. Ray's ordering rules, verbatim sources, one branch each.
//
// WHICH ORDER. Ray, 1 Sep 2026 Q21: the printer "looks at the order due date
// which is the physical date they have to process the order or it's missed."
// So a line can only be added to an order whose DUE DATE is still ahead. The
// first cut of this file aimed the quantity at the next container already in
// transit for the item - an order that closed months ago (Quest's 14 Oct
// container was due 3 Jul). Live data on 15 Sep: every in-transit landing
// matched a schedule row whose due date had passed. The quantity now targets
// the ship's next OPEN order (earliest due date on or after today), covers the
// stretch from THAT landing to the landing after it (cycleDays), less whatever
// the item already has on that order (coming).
//
//  PRINT-SHOP TONER (TN619 / TN634 for the C4070):
//    "Toners are based on consumption and based on statistics the required
//     amount is ordered ... order 3 toners over their consumption amount ...
//     a safety net in case you print a little bit more."  - Ray, 1 Sep 2026 Q20
//    The spare is +3 where delivery comes within the month and +4 on a
//    long-haul itinerary; see tonerSpare() below (Ray, 15 Oct 2026, read with
//    his 7 Sep answer on the five ports). Until 15 Oct the code used +3
//    everywhere, waiting for the loading ports to be on file; they are, in
//    schedule_order.loading_port.
//  WASTE TONER BOX (C4070): 12 IS THE ORDER, LIKE PAPER'S PALLET.
//    "the exact order is 12 pieces per ship from all brands" - Ray, 4 Sep Q7;
//    "12 pieces per order no exceptions" - Ray, round 8 [recarBWzogzbK7BFO];
//    "12 base, 24 permitted on high volume" - Ray, round 9 [recGzzU4LphovQ1ne].
//    A session read 12 as a PAR on 10 Sep 2026 [recN47v4lrTkjQNpO] and the
//    email topped up to it: Star, 26 Oct, 14 aboard, "Add 5". Ray, 27 Oct:
//    "System is still not understanding the 12 piece rule for waste toners"
//    and, on Star, "Vessel has enough waste toner for November but needs to
//    put order in December." So: when a waste box order is needed it is 12,
//    and it is needed when the shelf runs dry before the landing after this
//    one - the same test as every other item. Ray's words beat a session's
//    reading of them.
//  20 LB PAPER, Royal and Celebrity:
//    "always ordered in a pallet of 40 cases" - Ray, 1 Sep Q19. Paper has no
//    par; 40 is the order set.
//  20 LB PAPER, Azamara (and Azamara card stock / gloss text):
//    "Azamara it's based on strict consumption due to space so they could not
//     accept 40 cases rather what they use." - Ray, 1 Sep Q19. And 28 Oct 2026,
//    asked whether Azamara paper is held at par: "paper is order per
//    consumption plus 5 pieces as a safety net". So consumption + 5 cases, no
//    pallet (AZAMARA_PAPER_SAFETY).
//  RADIANT WHITE (Celebrity maps):
//    "minimum of 10 cases ... if a ship needs 14 cases, they can order the 14"
//    - Ray, 1 Sep Q20 and 4 Sep Q8.
//  AZAMARA MFD TONER and MFD waste bottles (TN324, TN514, TNP48, TNP75, TNP79,
//  TN-328, WX-103, WB-P05):
//    Ray, 4 Sep Q1: "they have a par level assigned on OBP, we follow this par
//    level and replenish only as needed". Superseded 28 Oct 2026: "floor models
//    are based on overall consumption"; Miguel, 11 Nov 2026: "we go for overall
//    consumption .. assuming that we always need a min that is set by the par
//    level". So the line tops up to the usage until the next landing (the
//    six-month rate, runwayDb.js), never below the OBP par.
// ---------------------------------------------------------------------------

export const TONER_BUFFER = 3;      // Ray Q20; delivered within the month (US, Canada, Caribbean)
export const TONER_BUFFER_LONG_HAUL = 4; // Ray 15 Oct: "international ships have a 4+ rule"
export const WASTE_BOX_ORDER = 12;  // Ray 4 Sep Q7, round 8, round 9, 27 Oct: "12 pieces per order"
export const PAPER_PALLET = 40;     // Ray 1 Sep Q19, Royal and Celebrity only
export const RADIANT_MIN = 10;      // Ray 1 Sep Q20
export const TONER_BUFFER_AZAMARA = 4; // Ray 28 Oct 2026: "print shop toners are consumption +4"
export const AZAMARA_PAPER_SAFETY = 5; // Ray 28 Oct 2026: "paper is order per consumption plus 5 pieces as a safety net"

export const PRINT_SHOP_TONER = /\bTN(619|634)[A-Z]?\b/i; // the press's toner; quantity.js reads the colour rule with it
export const MFD_TONER = /\b(TN324|TN514|TNP48|TNP75|TNP79|TN-?328)/i; // the floor models' toner; quantity.js leaves it out of the press colour rule
const WASTE_BOX_C4070 = /WASTE TONER BOX \(DG3\)/i;
const MFD_WASTE = /WX-103|WB-P05|WASTE TONER BOTTLE|WASTE TONER BOX$/i;
const PAPER_20LB = /20 LBS .* PAPER/i;
const RADIANT = /RADIANT/i;
const AZAMARA_STOCK = /CARD STOCK|GLOSS TEXT/i;

// Floor-model (MFD) toner and waste bottles: the items that top up to the OBP
// par, and since 22 Oct 2026 the items planned on six months of usage
// (runwayDb.js). One definition for both, so the quantity rule and the rate
// rule can never disagree about which items they cover.
export const FLOOR_MODEL_MONTHS = 6; // Ray 22 Oct 2026: "six month average would work better for the floor models toners"
export const isFloorModel = (description) => {
  const d = String(description || '');
  return MFD_TONER.test(d) || MFD_WASTE.test(d);
};

const ceil = (n) => Math.max(0, Math.ceil(n - 1e-9));

// ---------------------------------------------------------------------------
// THE PRINT-SHOP TONER SPARE FOLLOWS DELIVERY FREQUENCY.
//
// Ray, 15 Oct 2026, asked whether the spare is 3 everywhere:
//   "USA ships have a 3+ rule and international ships have a 4+ rule, if a ship
//    is leaving the USA, you will normally start processing their international
//    orders -3 months in advance, which already has to have the 4+ rule. if the
//    ship is returning to USA, the 3+ rule will come into play when they do
//    their first order here, allowing them to adjust to new consumption."
// Read with his 7 Sep answer on the five ports he had not classified
// [recO6GtPOyx4uTxYM]:
//   "Vancouver is considered international but since its next to the USA, it
//    gets delivered within the month. ST MAARTEN, ORANJESTAD, FREEPORT,
//    PUNTARENAS is also considered international but again nearby so the
//    delivery once a month works. Canada, Caribbean Islands deliver on a
//    shorter timeframe than other international sectors."
// The two agree once "international" means long-haul. So the line is how
// often a container can reach the ship, not the flag on the port:
//   delivered within the month (USA, Canada, Caribbean islands)  -> +3
//   long-haul (Europe, Asia, Australia, South America)           -> +4
//
// WHICH ORDER CARRIES THE +4. The spare covers where the ship will be while
// the order is being used: from its landing to the next one. The September
// spec of Ray's SOP [recJFeQFxD78KCbaX]: "The last US order before the ship
// goes international takes +4; the first order on return to the US takes +3".
// So +4 when this order loads at a long-haul port OR the next loading does.
// The first order back in the USA, with a US loading after it, is +3.
//
// AZAMARA is a flat +4 on every itinerary. Ray, 28 Oct 2026, asked whether
// Azamara toner is held at par: "print shop toners are consumption +4". It
// was a flat +3 from the September spec ("exception cruise line, flat") until
// then.
//
// A PORT ON NEITHER LIST gets +3, the floor, and the line names the port as
// not on file, so the list is extended by a person rather than guessed by code.
// Names are compared on letters only: the schedule writes "PORTEVERGLADES",
// "Miami" and "VENICE (RAVENNA)".
export const portKey = (p) => String(p || '').toUpperCase().replace(/[^A-Z]/g, '');
export const MONTHLY_PORTS = new Set([
  // USA, Puerto Rico and the US Virgin Islands
  'MIAMI', 'PORTMIAMI', 'PORTEVERGLADES', 'FORTLAUDERDALE', 'PORTCANAVERAL', 'CAPECANAVERAL',
  'TAMPA', 'GALVESTON', 'NEWORLEANS', 'BAYONNE', 'CAPELIBERTY', 'NEWYORK', 'BROOKLYN', 'BOSTON',
  'BALTIMORE', 'NORFOLK', 'CHARLESTON', 'JACKSONVILLE', 'MOBILE', 'LOSANGELES', 'SANPEDRO',
  'LONGBEACH', 'SANDIEGO', 'SANFRANCISCO', 'SEATTLE', 'HONOLULU', 'SEWARD', 'WHITTIER', 'JUNEAU',
  'SANJUAN', 'STTHOMAS', 'CHARLOTTEAMALIE',
  // Canada (Ray, 7 Sep: "Canada ... deliver on a shorter timeframe")
  'VANCOUVER', 'VICTORIA', 'QUEBEC', 'QUEBECCITY', 'MONTREAL', 'HALIFAX', 'SAINTJOHN',
  // the four he named, and the Caribbean islands ("Caribbean Islands deliver on a shorter timeframe")
  'STMAARTEN', 'SINTMAARTEN', 'PHILIPSBURG', 'ORANJESTAD', 'ARUBA', 'FREEPORT', 'PUNTARENAS',
  'NASSAU', 'WILLEMSTAD', 'CURACAO', 'BRIDGETOWN', 'BARBADOS', 'CASTRIES', 'BASSETERRE',
  'STJOHNS', 'FORTDEFRANCE', 'POINTEAPITRE',
]);
export const LONG_HAUL_PORTS = new Set([
  // Europe
  'CIVITAVECCHIA', 'ROME', 'BARCELONA', 'VENICE', 'RAVENNA', 'VENICERAVENNA', 'LISBON',
  'SOUTHAMPTON', 'DOVER', 'COPENHAGEN', 'AMSTERDAM', 'ROTTERDAM', 'PIRAEUS', 'ATHENS', 'ISTANBUL',
  'KIEL', 'HAMBURG', 'STOCKHOLM', 'MARSEILLE', 'GENOA', 'NAPLES', 'MALAGA', 'PALMA', 'VALLETTA',
  'TRIESTE', 'REYKJAVIK',
  // Asia ("Soul" is how the schedule writes Seoul)
  'SINGAPORE', 'BUSAN', 'SEOUL', 'SOUL', 'INCHEON', 'OSAKA', 'NAGASAKI', 'TOKYO', 'YOKOHAMA',
  'KOBE', 'SHANGHAI', 'TIANJIN', 'HONGKONG', 'KEELUNG', 'MANILA',
  // Australia and New Zealand
  'SYDNEY', 'BRISBANE', 'MELBOURNE', 'FREMANTLE', 'AUCKLAND', 'TAURANGA',
  // South America ("San Antonio" is Chile's: Journey, between Montevideo and the Pacific)
  'MONTEVIDEO', 'BUENOSAIRES', 'SANANTONIO', 'VALPARAISO', 'RIODEJANEIRO', 'SANTOS', 'CALLAO',
  // Middle East and Africa
  'DUBAI', 'ABUDHABI', 'CAPETOWN',
]);
const portLabel = (p) => String(p || '').trim().toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

// 'monthly' | 'long-haul' | null (no port, or a port on neither list)
export function deliveryClass(port) {
  const k = portKey(port);
  if (!k) return null;
  if (MONTHLY_PORTS.has(k)) return 'monthly';
  if (LONG_HAUL_PORTS.has(k)) return 'long-haul';
  return null;
}

// The spare for one print-shop toner line on the order loading at `port`,
// with the ship's next loading at `nextPort`. `note` is what the email prints
// after the number; empty when the spare is the plain +3.
export function tonerSpare({ brand = null, port = null, nextPort = null } = {}) {
  if (/azamara/i.test(String(brand || ''))) return { spare: TONER_BUFFER_AZAMARA, note: '' };
  const here = deliveryClass(port);
  const next = deliveryClass(nextPort);
  if (here === 'long-haul') return { spare: TONER_BUFFER_LONG_HAUL, note: `long-haul delivery, ${portLabel(port)}` };
  if (next === 'long-haul') return { spare: TONER_BUFFER_LONG_HAUL, note: `next loading ${portLabel(nextPort)} is long-haul` };
  if (portKey(port) && !here) return { spare: TONER_BUFFER, note: `delivery frequency for ${portLabel(port)} not on file` };
  if (portKey(nextPort) && !next) return { spare: TONER_BUFFER, note: `delivery frequency for ${portLabel(nextPort)}, the next loading, not on file` };
  return { spare: TONER_BUFFER, note: '' };
}

// Returns { qty, basis } or null when no sourced rule applies to the item.
// qty is what to ADD to the open order. inTransit is what the item already has
// on that order; onHandAtLanding is what will still be aboard the day it lands
// (zero for a true stockout, more when the order arrives before the item runs
// dry) - it matters only to the par rule, which is a top-up.
export function orderQuantity({ item, brand, rate, inTransit = 0, cycleDays = MONTH_DAYS, parQty = null, onHandAtLanding = 0, port = null, nextPort = null }) {
  const desc = String(item || '');
  const azamara = /azamara/i.test(String(brand || ''));
  const need = ceil((Number(rate) || 0) * (cycleDays / MONTH_DAYS)); // units used until the next landing
  const coming = Number(inTransit) || 0;
  const left = Math.max(0, Math.floor(Number(onHandAtLanding) || 0));

  if (WASTE_BOX_C4070.test(desc)) {
    if (coming >= need) return { qty: 0, basis: coming >= WASTE_BOX_ORDER ? `${WASTE_BOX_ORDER} waste boxes are already on that order` : `${coming} waste boxes already on that order` };
    return { qty: WASTE_BOX_ORDER, basis: `a waste box order is ${WASTE_BOX_ORDER} pieces` };
  }
  if (PRINT_SHOP_TONER.test(desc)) {
    const { spare, note } = tonerSpare({ brand, port, nextPort });
    return { qty: Math.max(0, need + spare - coming), basis: `${need} used in ${cycleDays} days + ${spare} spare${note ? ` (${note})` : ''}` };
  }
  if (isFloorModel(desc)) {
    // The usage until the next landing, never below the OBP par (Ray 28 Oct,
    // Miguel 11 Nov). A top-up: what is still aboard when it lands counts.
    const par = parQty == null ? null : Number(parQty);
    const target = Math.max(need, par ?? 0);
    const aboard = left > 0 ? `, about ${left} still aboard when it lands` : '';
    const basis = par == null ? `${need} used in ${cycleDays} days (no OBP par on file)${aboard}`
      : par > need ? `OBP par is ${par}, more than the ${need} used in ${cycleDays} days${aboard}`
        : `${need} used in ${cycleDays} days (OBP par ${par})${aboard}`;
    return { qty: Math.max(0, target - left - coming), basis };
  }
  if (RADIANT.test(desc)) {
    if (coming >= need) return { qty: 0, basis: 'already on the way' };
    return { qty: Math.max(RADIANT_MIN, need - coming), basis: `${need} used in ${cycleDays} days, minimum ${RADIANT_MIN} cases` };
  }
  if (PAPER_20LB.test(desc)) {
    if (azamara) return { qty: Math.max(0, need + AZAMARA_PAPER_SAFETY - coming), basis: `${need} cases used in ${cycleDays} days + ${AZAMARA_PAPER_SAFETY} safety` };
    if (coming >= need) return { qty: 0, basis: coming >= PAPER_PALLET ? 'a pallet is already on that order' : `${coming} cases already on that order` };
    return { qty: PAPER_PALLET, basis: `paper is one pallet of ${PAPER_PALLET} cases` };
  }
  if (AZAMARA_STOCK.test(desc)) {
    return { qty: Math.max(0, need + AZAMARA_PAPER_SAFETY - coming), basis: `${need} used in ${cycleDays} days + ${AZAMARA_PAPER_SAFETY} safety` };
  }
  return null;
}

// Attach the order and the quantity to a RUNS_OUT finding.
//   due / lands  - the ship's next OPEN order: its due date and the date it is
//                  on board (Ray Q21's two dates). Both null when no order is
//                  open, or the ship has no ordering schedule loaded.
//   until        - the landing after `lands`, so the order covers one full
//                  cycle; absent, one month.
//   coming       - what the item already has on that order.
//   today, arrivals - to project what is still aboard the day the order lands.
//   port, nextPort - where that order loads and where the next one does; they
//                  set the print-shop toner spare (tonerSpare).
export function withQuantity(finding, { brand, parQty, due = null, lands = null, until = null, coming = 0, today = null, arrivals = [], port = null, nextPort = null, placeBy = null }) {
  if (!finding) return finding;
  const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  const cycleDays = lands && until && until > lands ? daysBetween(lands, until) : MONTH_DAYS;
  // What is aboard the morning the order lands: the shelf walked day by day
  // with every arrival before that day, floored at zero (balanceOn).
  const rate = finding.rate_exact ?? finding.rate;
  const onHandAtLanding = lands && today
    ? (balanceOn({ onHand: finding.on_hand, rate, arrivals, today, date: lands }) ?? 0)
    : 0;
  // Match the rule on the FULL description: `item` is cut to 34 characters for
  // the email, and a long description can lose its part number in the cut.
  const q = orderQuantity({ item: finding.description || finding.item, brand, rate, inTransit: coming, cycleDays, parQty, onHandAtLanding, port, nextPort });
  return {
    ...finding,
    order_due: due || null,
    // Azamara: the day the order must be on OBP (a month before the BWS date).
    order_place_by: placeBy || null,
    order_lands: lands || null,
    on_order: Number(coming) || 0,
    cover_to: lands && until && until > lands ? until : null,
    cycle_days: cycleDays,
    add_qty: q ? q.qty : null,
    add_basis: q ? q.basis : null,
  };
}

// DEADLINE ORDER for RUNS_OUT findings. Miguel, 15 Sep 2026: "always filter by
// the due date on these emails." No open order (nothing to add to, a manual
// order to ask for today) sorts first; then the earliest due date; then the
// day the item runs dry; then ship and item so the order is stable.
export const deadlineOf = (f) => f.order_place_by || f.order_due || '';
export function byDueDate(a, b) {
  const da = deadlineOf(a), db = deadlineOf(b);
  if (da !== db) return da < db ? -1 : 1;
  const sa = a.stockout || '', sb = b.stockout || '';
  if (sa !== sb) return sa < sb ? -1 : 1;
  const ka = `${a.ship}|${a.item}`, kb = `${b.ship}|${b.item}`;
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}
