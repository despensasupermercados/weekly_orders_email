// Does the order that exists actually contain what the ship needs?
//
// Everything before this module answered one question: is there AN order for
// this voyage. That is not the same question as whether the ship will be able
// to print. An order can exist, be raised on time, carry a PO, and still be
// missing cyan - and cyan does not arrive by itself, it waits for the next
// container or it flies.
//
// SCOPE, HONESTLY STATED. Two of these rules stand on their own evidence and
// two do not:
//
//   * Colour completeness and "an order with no toner at all" are self-evident
//     from the order lines. A four-colour press needs four colours. No external
//     figure is required and none is assumed.
//   * The waste-box count is a QUANTITY, and it stays OFF. See below - the
//     figure is confirmed but it is the wrong KIND of number for this check.
//
// TWO THINGS THE CIMS BRAIN CORRECTS, READ BEFORE TOUCHING THE RULES:
//
//  1. THE +3/+4 IS NOT A NATIONALITY RULE. The 9 Sep handover called it a
//     "USA / international buffer" and this file repeated that. The Brain
//     corrected it on 7 Sep 2026: transit time exists per port for 192 ports,
//     in days, and the buffer follows DELIVERY FREQUENCY and transit time, not
//     which country the port is in - all five open ports are +3 regardless of
//     nationality [recDYPEyS01bhp6vR, recO6GtPOyx4uTxYM "THE TONER BUFFER
//     FOLLOWS DELIVERY FREQUENCY, NOT NATIONALITY", Resolved]. This module
//     does not size quantities. The spare is built in runway.js tonerSpare()
//     since 15 Oct 2026, from the schedule's loading ports (Ray: +3 within
//     the month, +4 long-haul).
//
//  2. "WASTE BOX 12" IS AN ORDER QUANTITY (Ray, 27 Oct 2026: "the 12 piece
//     rule"; round 8: "12 pieces per order no exceptions"), 24 permitted on
//     high volume [recGzzU4LphovQ1ne, recarBWzogzbK7BFO]. The 10 Sep reading
//     of 12 as a par was a session's, not Ray's. The check below still stays
//     OFF: whether a waste box is NEEDED on an order depends on the shelf and
//     the landing after it, which runway.js judges and this module does not
//     read, so an order with no waste box is not a finding here.
//
// That split is deliberate. The alternative - shipping a plausible-looking
// number - is exactly how this project produced four confident wrong answers in
// one session. A check that says "I cannot run" is worth more than one that
// says zero because it was looking at the wrong column.

import { require_, firstPresent } from './schema.js';
import { obpSource } from './obpSource.js';
import { MFD_TONER } from './runway.js';

// The four process colours. A press missing any one of them is stopped.
export const COLOURS = ['black', 'cyan', 'magenta', 'yellow'];

// Word first, Konica TN-code suffix second. "TONER TN-514K" carries the colour
// only in that trailing letter, and roughly half of Ray's descriptions are the
// short form.
const COLOUR_WORD = {
  black: /\bblack\b|\bbk\b/i,
  cyan: /\bcyan\b/i,
  magenta: /\bmagenta\b/i,
  yellow: /\byellow\b/i,
};
const TN_SUFFIX = /\b(?:TN|DV|IU|DR)[-\s]?\d{3,4}\s*(BK|[KCMY])\b/i;
const SUFFIX_TO_COLOUR = { K: 'black', BK: 'black', C: 'cyan', M: 'magenta', Y: 'yellow' };

// Toner is filed under Parts but is a consumable, and is identified by its
// DESCRIPTION, never by the category column. That is a standing fact in the
// INV_ series and the reason this matches on text.
const IS_TONER = /\btoner\b/i;
const IS_WASTE = /\bwaste\b.*\b(box|bottle|container|toner)\b|\bwb[-\s]?\d/i;

// THE WORD "TONER" IS NOT THE SAME THING AS "A TONER CARTRIDGE".
//
// This check was dead on every real order and the test fixture hid it. A
// WASTE TONER BOX contains the word toner, so it was counted as a toner line;
// it has no colour, so it landed in `unknown`; and one unknown line suppresses
// the missing-colour finding entirely. Every real order carries a waste box,
// so the headline check - "an order can be raised on time and still be missing
// cyan" - reported TONER_UNREADABLE instead of MISSING_COLOUR, always. Proven
// against a four-colour order plus a waste box: cyan removed, still no
// MISSING_COLOUR.
//
// The same trap is set by every other part with "toner" in its name. A filter,
// a hopper or a duct is a Part, not a colour, and none of them should be able
// to silence the check.
const TONER_NOT_A_CARTRIDGE =
  /\b(waste|filter|hopper|duct|assy|assembly|unit|motor|sensor|gear|seal|screw|guide|cover|holder|cleaner|blade|auger|conveyance|suction)\b/i;

// NOT THE FLOOR MODELS' TONER. The rule is about the press - "the press stops
// when the first of those runs out". The floor-model toners (runway.js
// MFD_TONER: TN324, TN514, TNP48/75/79, TN-328) top up to a par one colour at
// a time and stop no press, yet until 28 Dec 2026 they were pooled in: an MFD
// top-up of black and cyan read as a press missing magenta and yellow, and
// an MFD black on the order hid a press order with no TN634K (audit). They
// are left out by their codes, not the press's kept by its own, so a toner
// under a description this file has never seen still reads TONER_UNREADABLE
// rather than vanishing from the check.
const isColourCartridge = (d) =>
  IS_TONER.test(d) && !MFD_TONER.test(d) && !IS_WASTE.test(d) && !TONER_NOT_A_CARTRIDGE.test(d);

export function colourOf(description) {
  const d = String(description || '');
  for (const [colour, re] of Object.entries(COLOUR_WORD)) if (re.test(d)) return colour;
  const m = d.match(TN_SUFFIX);
  return m ? SUFFIX_TO_COLOUR[m[1].toUpperCase()] : null;
}

// Defaults are the CONSERVATIVE reading: only the two rules that need no
// external figure are enabled. See the scope note above.
export const DEFAULT_RULES = {
  colour_completeness: true,
  waste_box: false,
  waste_box_base: 12,
  waste_box_high_volume: 24,
  waste_box_azamara: 12,
  // NOT IMPLEMENTED, and deliberately not named after a country. See note 1
  // above: the buffer is a per-port transit-time rule, not a nationality rule.
  buffers: false,
};

export function rulesFrom(json) {
  if (!json) return { ...DEFAULT_RULES };
  try {
    const parsed = typeof json === 'string' ? JSON.parse(json) : json;
    return { ...DEFAULT_RULES, ...parsed };
  } catch (_) {
    // A malformed rules variable must not silently fall back to defaults and
    // then be reported as "checked". The caller surfaces this as a finding.
    return { ...DEFAULT_RULES, _invalid: true };
  }
}

// Pure. Takes the order lines already grouped for one (ship, loading) and says
// what is wrong with them. No database, no dates, no I/O - so it is testable
// against a fixture and the fixture is the thing Ray can be shown.
// order.on_hand, when given, is { black: n, cyan: n, magenta: n, yellow: n } -
// toner ON BOARD from the latest obp_inventory snapshot. Ray predicted the
// failure of not reading it: "a ship that doesn't need toner would be pushed
// to order it or would start ignoring the report", and on 10 Sep 2026 Explorer
// was flagged for black with 14 black on board. A missing colour is critical
// only when the ship holds none of it; with stock aboard it is a warn that
// states the figure. Without an on-hand read it stays critical, as before.
export function analyseOrder(order, rules = DEFAULT_RULES) {
  const { ship, loading_delivery_date, lines = [], azamara = false, on_hand = null } = order;
  const out = [];
  const say = (code, severity, detail) =>
    out.push({ ship, loading_delivery_date, code, severity, detail });

  const toner = lines.filter((l) => isColourCartridge(l.description));

  if (rules.colour_completeness) {
    if (!toner.length) {
      // Not automatically wrong - a paper-only top-up is a real order - so this
      // is a question, not an accusation.
      // SILENT ON PURPOSE, AND THIS COMMENT IS THE RECORD OF WHY.
      //
      // This fired on every paper-only order: 15 a night on 21 Sep 2026. The
      // rule's own note above concedes "a paper-only top-up is a real order -
      // so this is a question, not an accusation". It was a question nobody
      // could answer and it arrived every night regardless.
      //
      // Work out what it would take to answer it: you would have to know
      // whether the ship's toner lasts until the next container. That is not a
      // guess this rule can make - it is exactly what runwayDb computes, from
      // consumption rate and the next arrival, and what the ship is already
      // told about. So the question belongs there and is already answered
      // there. Asking it again here, nightly, with no way to act on it, is how
      // 158 warnings buried three real criticals.
      void lines;
    } else {
      const present = new Set(toner.map((l) => colourOf(l.description)).filter(Boolean));
      const unknown = toner.filter((l) => !colourOf(l.description));
      const missing = COLOURS.filter((c) => !present.has(c));
      // Only call a colour missing when every toner line was identifiable. If
      // one description did not parse, the colour may well be in the box and
      // the honest finding is that we could not read it.
      if (unknown.length) {
        say('TONER_UNREADABLE', 'warn',
          `${unknown.length} of ${toner.length} toner lines have no readable colour ` +
          `(e.g. "${String(unknown[0].description).slice(0, 60)}") - colour completeness not checked`);
      } else if (missing.length) {
        const held = (c) => (on_hand && Number.isFinite(Number(on_hand[c])) ? Number(on_hand[c]) : null);
        // A NULL ON-HAND IS NOT "NONE ON BOARD". Unread and empty are both
        // critical, but the words must not claim a figure that was not read.
        const bare = missing.filter((c) => held(c) !== null && held(c) <= 0);
        const unread = missing.filter((c) => held(c) === null);
        const stocked = missing.filter((c) => held(c) > 0);
        if (bare.length) {
          say('MISSING_COLOUR', 'critical',
            `toner ordered for ${[...present].sort().join(', ')} but not ${bare.join(', ')} - ` +
            `none on board - the press stops when the first of those runs out`);
        }
        if (unread.length) {
          say('MISSING_COLOUR', 'critical',
            `toner ordered for ${[...present].sort().join(', ')} but not ${unread.join(', ')} - ` +
            `on-hand not read for ${unread.join(', ')} - the press stops when the first of those runs out`);
        }
        // A COLOUR THE SHIP ALREADY HOLDS IS NOT AN INCOMPLETE ORDER.
        //
        // 47 of these a night on 21 Sep 2026 - the single largest source of
        // noise in the whole digest. The rule was rebuilt to READ on_hand and
        // then still warned whatever it read: holding one unit and holding
        // fifty produced the same line, because the only test was `> 0`. Eight
        // of eight spot-checks were false. Nobody reorders a colour they have.
        //
        // The two branches above are the real finding and they stay CRITICAL:
        // a colour not ordered with NONE on board stops the press, and one we
        // could not read is not one we may call clean. What is left here is
        // "you did not reorder something you have", and whether that stock
        // actually lasts until the next container is runwayDb's question, with
        // the consumption rate and the arrival date to answer it properly. It
        // already reports those ships, to the ships, every Monday.
        void stocked;
      }
    }
  }

  if (rules.waste_box) {
    const waste = lines.filter((l) => IS_WASTE.test(l.description));
    const qty = waste.reduce((s, l) => s + (Number(l.qty) || 0), 0);
    const want = azamara ? rules.waste_box_azamara : rules.waste_box_base;
    if (!waste.length) say('NO_WASTE_BOX', 'warn', `no waste toner box on the order (expected ${want})`);
    else if (qty < want) say('WASTE_BOX_SHORT', 'warn', `${qty} waste boxes ordered, expected at least ${want}`);
  }

  return out;
}

// ---- the database side ----
//
// obp_intransit is Ray's export mirrored byte for byte and its column names are
// not ours to assume. Resolve them, and if they cannot be resolved say so
// instead of returning an empty list that reads like a clean bill of health.
const DESC_COLS = ['item_description', 'description', 'item', 'part_description', 'part', 'material_description'];
const QTY_COLS = ['qty', 'quantity', 'order_qty', 'qty_ordered', 'open_qty'];

// D1's limit is 100 bound variables per statement; stay well under it.
export const BIND_CHUNK = 40;

export async function quantityFindings(hon, states, rules = DEFAULT_RULES) {
  // The fresher copy of the in-transit list - see obpSource.js.
  const src = await obpSource(hon);
  const probe = await require_(hon, src.intransit.table, ['ship', src.intransit.etaCol, 'snapshot_date']);
  if (!probe.ok) return { ran: false, reason: probe.reason, findings: [] };

  const descCol = firstPresent(probe.columns, DESC_COLS);
  const qtyCol = firstPresent(probe.columns, QTY_COLS);
  if (!descCol) {
    return {
      ran: false,
      findings: [],
      reason:
        `${src.intransit.table} has no recognisable description column (looked for ${DESC_COLS.join(', ')}). ` +
        `Order lines cannot be read, so completeness is UNKNOWN, not clean.`,
    };
  }

  // Only voyages that HAVE an order. A voyage with none is already the weekly
  // email's business and saying it twice in two voices helps nobody.
  const ordered = states.filter((s) => s.state === 'ORDERED' && s.loading_delivery_date);
  if (!ordered.length) return { ran: true, reason: null, findings: [], checked: 0 };

  const ETA = src.intransit.land('i');
  const loadings = [...new Set(ordered.map((o) => o.loading_delivery_date))];
  const ships = [...new Set(ordered.map((o) => o.ship))];
  // Plain placeholders rather than json_each, BUT NEVER MORE THAN D1 ALLOWS:
  // 100 bound variables per statement. Binding every loading date and every
  // ship at once passed that on 17 Sep 2026 ("too many SQL variables") and
  // the whole check was blocked. Ships go in chunks; the landing dates are
  // filtered here, where a Set costs nothing.
  const marks = (n) => Array(n).fill('?').join(',');
  const wanted = new Set(loadings);
  const rows = [];
  for (let i = 0; i < ships.length; i += BIND_CHUNK) {
    const chunk = ships.slice(i, i + BIND_CHUNK);
    const sql = `
    SELECT i.ship AS ship, ${ETA} AS loading, i.${descCol} AS description
           ${qtyCol ? `, i.${qtyCol} AS qty` : ', NULL AS qty'}
      FROM ${src.intransit.table} i
     WHERE i.snapshot_date = (SELECT MAX(snapshot_date) FROM ${src.intransit.table})
       AND i.ship IN (${marks(chunk.length)})`;
    const r = await hon.prepare(sql).bind(...chunk).all();
    for (const row of r.results || []) if (wanted.has(row.loading)) rows.push(row);
  }

  // WHAT IS ON BOARD, per ship and colour, from the latest inventory snapshot.
  // Without this the rule compares an order line to nothing and calls every
  // correctly-sized top-up a missing colour.
  const onHandByShip = new Map();
  try {
    const invRows = [];
    for (let i = 0; i < ships.length; i += BIND_CHUNK) {
      const chunk = ships.slice(i, i + BIND_CHUNK);
      const inv = await hon.prepare(
        `SELECT i.ship AS ship, p.description AS description, i.on_hand AS on_hand
           FROM ${src.inventory.table} i JOIN par p ON p.ship = i.ship AND p.part_number = i.part_number
          WHERE i.snapshot_date = (SELECT MAX(snapshot_date) FROM ${src.inventory.table})
            AND i.ship IN (${marks(chunk.length)})
            AND p.description LIKE '%TONER%'`).bind(...chunk).all();
      invRows.push(...(inv.results || []));
    }
    for (const row of invRows) {
      if (!isColourCartridge(row.description)) continue;
      const colour = colourOf(row.description);
      if (!colour) continue;
      if (!onHandByShip.has(row.ship)) onHandByShip.set(row.ship, {});
      const m = onHandByShip.get(row.ship);
      if (row.on_hand == null || row.on_hand === '') continue; // absent, not zero
      m[colour] = (m[colour] || 0) + (Number(row.on_hand) || 0);
    }
  } catch (_) { /* no on-hand read: the rule falls back to critical, as before */ }

  const byKey = new Map();
  for (const row of rows) {
    const k = `${row.ship}|${row.loading}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push({ description: row.description, qty: row.qty });
  }

  const findings = [];
  for (const o of ordered) {
    const lines = byKey.get(`${o.ship}|${o.loading_delivery_date}`) || [];
    // due.js already proved an order exists for this loading. If the line-level
    // read comes back empty the two queries disagree, and a disagreement between
    // our own two reads is a bug in us, not a finding about the ship.
    if (!lines.length) continue;
    findings.push(...analyseOrder({
      ship: o.ship,
      loading_delivery_date: o.loading_delivery_date,
      lines,
      azamara: o.mot === 'AZAMARA BWS',
      on_hand: onHandByShip.get(o.ship) || null,
    }, rules));
  }
  return { ran: true, reason: null, findings, checked: ordered.length, description_column: descCol };
}
