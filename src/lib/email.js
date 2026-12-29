// The weekly email. Action first, reference second, nothing else.
//
// Design rules that are not negotiable, learned the expensive way:
//  - Name the exact items and the exact date. Vague warnings hand back the
//    "I didn't know" excuse, which is the thing this exists to remove.
//  - Sort by deadline, not alphabetically.
//  - Say nothing when there is nothing due. A weekly email that always fires
//    gets filtered within a month.

// BRAND TOKENS ARE NOT A PALETTE TO TASTE. These are the values in
// EMAIL-CONVENTION section 3, and three of them had drifted here: cloud was
// #F4F5F7, red was #8F231A, amber was #8A5B00. Small drifts are exactly how
// fifteen competing letterheads happened once already.
import { mastRows } from '../cims-mast.js';
import { byFleetOrder } from './fleetStatus.js';
import { byDueDate, deadlineOf, isFloorModel } from './runway.js';
import { normShip } from './fleet.js';
import { WINDOW_DAYS } from './due.js';
import { CREW_LINE, STATUS } from './scheduleStatus.js';
// Ship names do not agree across sources ("Allure of the Seas" / "Allure");
// the send planner groups by normShip, so every per-ship filter here must too.
const sameShip = (a, b) => normShip(a) === normShip(b);

const NAVY = '#1B3A5C', GREEN_INK = '#3E7F2E';
const SLATE = '#6B7280', CLOUD = '#F3F4F6', BORDER = '#E5E7EB', BODY = '#374151';
const RED = '#96281B', RED_BG = '#FBE7E4', AMBER = '#B7791F', AMBER_BG = '#FBF0D8';
// The container's own tile: a fact, so it takes no alarm colour.
const INK = '#374151', INK_BG = '#EEF0F3';
const GREY = '#9CA3AF';
const FH = "'Outfit',Helvetica,Arial,sans-serif";
const FB = "'DM Sans',Helvetica,Arial,sans-serif";

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DOW = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

// THE WEEKDAY IS THE PART A CREW ACTUALLY HOLDS IN THEIR HEAD.
// "23 Sep" is an abstraction you have to look up. "Wed 23" is a day you either
// have already lived or can count to on your fingers, and on a ship - where the
// date blurs and the day does not - it is the only half of the date that means
// anything without a calendar. Miguel asked for this format by name.
// A DATE THAT IS NOT A DATE MUST NOT KILL THE SEND. schedule_order is
// cims-hon's ingest and a '1/4/2027' can reach here; dowOf threw on it, and
// renderWeekly runs outside every try, so one bad date would have lost the
// whole Monday send for every ship (audit, 28 Dec 2026). A non-ISO value is
// printed as it is, never looked up.
const ISO = /^\d{4}-\d{2}-\d{2}/;
const dowOf = (isoDate) => {
  if (!isoDate || !ISO.test(String(isoDate))) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  return DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
};
// "Wed 23" - inside the seven-day window, where the month is never in doubt.
const fmtDow = (isoDate) => (!isoDate ? '' : !ISO.test(String(isoDate)) ? esc(isoDate) : `${dowOf(isoDate)} ${Number(isoDate.slice(8, 10))}`);
// "Wed 23 Sep" - anywhere the date could be next month or later.
const fmtDowFull = (isoDate) => (!isoDate ? '' : !ISO.test(String(isoDate)) ? esc(isoDate) : `${fmtDow(isoDate)} ${MONTHS[Number(isoDate.slice(5, 7)) - 1]}`);

// WHICH COPY OF RAY'S MLS THE AZAMARA DATES CAME FROM, AND HOW OLD IT IS.
// Ray edits the MLS in place on his OneDrive; this Worker sees only what is
// emailed to azamara@cims.work. On 14 Dec our 28 Nov copy had Pursuit's BWS
// nine days late (9 Dec in the live file) and nothing on the page said how old
// the copy was (RAY-LOGIC 6f). No threshold: Ray changes the file when he
// changes it, so the age is printed every week and the reader judges.
export function mlsCopyText(received, today) {
  if (!received) return null;
  const d = String(received).slice(0, 10);
  const age = Math.round((Date.parse(today) - Date.parse(d)) / 86400000);
  const ago = age <= 0 ? 'today' : age === 1 ? '1 day ago' : `${age} days ago`;
  return `${fmtDowFull(d)} (${ago})`;
}

// A DATE BLOCK, NOT A DATE IN A SENTENCE. A reader who does not read still
// parses a calendar tile: weekday, number, month, stacked. It carries the
// row's colour, so the deadline and its urgency are one object rather than two
// things to connect.
// TWO TILES, NOT ONE. Ray, 1 Sep 2026 Q21: the printer "looks at the order due
// date which is the physical date they have to process the order or it's
// missed. After that ... the only thing they really care about is the loading
// delivery date which is the date that the items are gonna be on board." Those
// are the two dates, side by side, each with a one-word label a crew can learn
// once. The first carries the row's colour; the second is neutral - it is a fact
// about the container, not an instruction.
// THE TWO LABELS, THE SAME ON EVERY ROW OF THE EMAIL. Miguel, 15 Sep 2026:
// "call it DUE DATE, because that is what you want to show - the last day this
// order needs to be placed. Next to it, if they make the order, when it will be
// on board." A stockout row once led with the day the item runs EMPTY; that is a
// consequence, not a deadline, and the printer cannot act on it. The deadline
// is the due date of the order still open; the empty day moves into the text.
const DUE_LABEL = 'DUE DATE';
const ARRIVES_LABEL = 'ARRIVES';
// AZAMARA HAS TWO DATES. Ray, 28 Nov 2026: "printer specialist must have their
// orders on OBP by 11/30/2026" for a BWS date of 30 Dec; Miguel, 1 Dec: "this
// is correct". The tile carries the day the order must be ON OBP; the BWS
// warehouse date, which stays the last day, is in the sentence beside it.
const PLACE_BY_LABEL = 'ON OBP BY';
// NEVER "RUNS OUT" ON A TILE. Miguel, 16 Sep 2026: "never on these two tiles
// run out, but always due date - that is the value I like." With no open order
// the deadline is the day the email lands: the manual order has to be asked
// for now, and the tile says so with today's date.
function dateBlock(isoDate, fg, bg, label = '') {
  if (!isoDate) return '';
  const cap = label
    ? `<div style="font-family:${FB};font-size:8px;font-weight:700;letter-spacing:1px;color:${fg};line-height:1.2;padding-bottom:2px;">${label}</div>`
    : '';
  if (!ISO.test(String(isoDate))) {
    // Not a date we can read: the tile says so and shows the value, and the
    // rest of the email still goes out.
    return `<td width="62" bgcolor="${bg}" style="background:${bg};width:62px;padding:6px 4px;text-align:center;vertical-align:top;">${cap}
<div style="font-family:${FB};font-size:9px;font-weight:700;color:${fg};line-height:1.3;">DATE NOT READ<br>${esc(String(isoDate).slice(0, 12))}</div>
</td>`;
  }
  return `<td width="62" bgcolor="${bg}" style="background:${bg};width:62px;padding:6px 4px;text-align:center;vertical-align:top;">${cap}
<div style="font-family:${FB};font-size:10px;font-weight:700;letter-spacing:1.2px;color:${fg};line-height:1.2;">${dowOf(isoDate).toUpperCase()}</div>
<div style="font-family:${FH};font-size:24px;font-weight:700;color:${fg};line-height:1.1;">${Number(isoDate.slice(8, 10))}</div>
<div style="font-family:${FB};font-size:10px;font-weight:600;letter-spacing:.6px;color:${fg};line-height:1.2;">${MONTHS[Number(isoDate.slice(5, 7)) - 1].toUpperCase()}</div>
</td>`;
}
const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ONE CODE, NOT THREE. [recQ2a7KrEQhosimV, point 3]: "The three-state legend is
// the same red / yellow / green language as OBP and as the weekly email. Keep
// the language consistent across all three so the crew learn one code, not
// three." The crew already read below / correct / above on the statistics file
// and in OBP.
//
// This email used RED for anything inside three days and AMBER beyond it, and
// NO GREEN ANYWHERE. Every row a printer saw was an alarm colour, there was no
// "you are covered" state at all, and the vocabulary was a third one they had
// to learn on top of the two they use. Red for a deadline five days out also
// spends the colour that has to mean "too late" - after which nothing is left
// to say it with.
// THE WORDS ARE A REMINDER, NOT A LESSON. Each state carried a full clause of
// explanation - "past the cut-off, or nothing on board" - which wrapped to two
// lines and pushed the first real row off the first screen. The colour is the
// code the crew already read on OBP; two or three words is all the key needs.
export const LEGEND = [
  [RED, RED_BG, 'LATE', 'the date passed'],
  [AMBER, AMBER_BG, 'ORDER NOW', 'order before the date'],
  [GREEN_INK, '#EAF5E6', 'OK', 'already ordered'],
];

function chip(row) {
  // RED is reserved for past the cut-off. Nothing a crew can still act on is
  // red, because then red stops meaning "too late".
  // THE BADGE SAYS WHAT THE LEGEND SAYS. The key teaches LATE / ORDER NOW /
  // OK; a badge reading "3 DAYS" or "TODAY" is a fourth word, and TODAY in red
  // broke the file's own rule that red means the date has passed. The days
  // left go in the text, where a number belongs.
  if (row.state === 'MISSED') return [RED, RED_BG, 'LATE'];
  if (row.state === 'ORDERED') return [GREEN_INK, '#EAF5E6', 'OK'];
  // Azamara: the on-OBP date has passed, the BWS date has not. LATE, as on the
  // runs-out rows; the line says the order can still go on today.
  if (row.place_by && row.days_to_place != null && row.days_to_place < 0) return [RED, RED_BG, 'LATE'];
  return [AMBER, AMBER_BG, 'ORDER NOW'];
}

// Stated in the email, in the crew's own words, so the colour is readable by
// someone who has never seen this email before.
const legendHtml = () => `
<tr><td style="padding:12px 26px 0;font-family:${FB};font-size:11px;color:${SLATE};line-height:2.1;">${
  LEGEND.map(([fg, bg, label, what]) =>
    `<span style="white-space:nowrap;"><span style="font-weight:700;letter-spacing:.4px;color:${fg};background:${bg};padding:2px 6px;">${label}</span> ${what}</span>`
  ).join('&nbsp;&nbsp; ')}</td></tr>`;

function rowHtml(row, i) {
  const [fg, bg, label] = chip(row);
  const zb = i % 2 ? '#FAFBFC' : '#FFFFFF';
  const moved = row.date_changed
    ? `<div style="font-family:${FB};font-size:12px;color:${RED};padding-top:3px;">The due date changed. Please check it.</div>`
    : '';
  const left = row.days_to_due;
  const what = row.state === 'MISSED'
    ? 'No order yet. The due date already passed.'
    : row.place_by && row.days_to_place != null && row.days_to_place < 0
      ? `No order yet. The on-OBP date was <strong>${fmtDowFull(row.place_by)}</strong>. Put it on OBP today. The BWS warehouse date is <strong>${fmtDowFull(row.due_date)}</strong>.`
    : row.place_by
      ? `No order yet. Put it on OBP by <strong>${fmtDowFull(row.place_by)}</strong>. The BWS warehouse date is <strong>${fmtDowFull(row.due_date)}</strong>.`
      : `No order yet. Please order now. ${left <= 0 ? 'It is due today.' : left === 1 ? 'You have 1 day left.' : `You have ${left} days left.`}`;
  // THE DEADLINE LEADS. It used to be the third line, inside a sentence, after
  // the ship name and a restatement of what the reader could already see from
  // the colour. The date block is now the first thing in the row and carries
  // the row's colour, so "when" and "how urgent" are one object.
  return `<tr><td bgcolor="${zb}" style="background:${zb};border-left:4px solid ${fg};padding:0;border-bottom:1px solid ${BORDER};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      ${row.place_by && row.state !== 'MISSED' ? dateBlock(row.place_by, fg, bg, PLACE_BY_LABEL) : dateBlock(row.due_date, fg, bg, DUE_LABEL)}
      ${dateBlock(row.loading_delivery_date, INK, INK_BG, ARRIVES_LABEL)}
      <td style="padding:10px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
          <td style="font-family:${FH};font-size:16px;font-weight:600;color:${NAVY};">${esc(row.ship)}</td>
          <td align="right"><span style="background:${bg};color:${fg};font-family:${FB};font-size:11px;font-weight:700;letter-spacing:.8px;padding:3px 9px;white-space:nowrap;">${label}</span></td>
        </tr></table>
        <div style="font-family:${FB};font-size:14px;color:${BODY};padding-top:4px;">${what}</div>
        <div style="font-family:${FB};font-size:12px;color:${SLATE};padding-top:5px;line-height:1.5;">
          ${esc(row.loading_port || 'port TBC')}${row.voyage ? ` &middot; ${esc(row.voyage)}` : ''}
        </div>${moved}
      </td>
    </tr></table>
  </td></tr>`;
}

// audience 'fleet' is the dry-run digest to Miguel and Ray and lists every ship.
// audience 'ship' is what a printer actually receives: their vessel only, no
// fleet counts, no other ship's business. The two must never be confused - a
// crew member reading a fleet-wide table looks for their own line, does not
// THE SIX-MONTH GRID. The Brain's locked decision for this email is "action
// list first, SIX-MONTH GRID AS REFERENCE", and the grid was simply missing:
// the email showed only what closes in the next seven days.
//
// Why it matters more than it looks. The action list answers "what do I do this
// week". The grid answers the question a printer actually has - "when is my next
// one, and did I already cover it" - and it is the only place a ship can see the
// biweekly cadence, which is the thing nobody believes until they see their own
// loadings sitting 25 to 28 days apart. It also makes an expired schedule
// visible as empty months rather than as silence.
const MON_LABEL = (d) => `${MONTHS[d.getUTCMonth()]}`; // UTC like the key beside it; local read 'Mar' for an April key west of Greenwich

// Six months starting with the month `today` falls in.
function monthKeys(today) {
  const [y, m] = today.split('-').map(Number);
  const out = [];
  for (let i = 0; i < 6; i++) {
    const d = new Date(Date.UTC(y, m - 1 + i, 1));
    out.push({ key: d.toISOString().slice(0, 7), label: MON_LABEL(d), year: d.getUTCFullYear() });
  }
  return out;
}

// COVERAGE, NOT A TABLE OF LABELS.
//
// The first version was a grid of chips reading "12 ordered", "26 skip". Three
// things were wrong with it and only one was cosmetic.
//
// 1. "12 ordered" IS A DATE AND READS AS A QUANTITY. The 12th, ordered. A
//    printer scanning it sees twelve units ordered. There is no worse failure
//    in an operational email than a number that means something else.
// 2. "skip" IS NOT DATA. It is the absence of an obligation, and it filled half
//    the grid. Forty-odd cells telling the reader "this one does not concern
//    you" is forty-odd cells of nothing.
// 3. EVERY CELL HAD EQUAL WEIGHT. About 130 green chips and three amber ones,
//    so the eye had nowhere to land and the three that mattered were the
//    hardest to find. That is the catalogued failure: eight hues when the
//    story is one number. The fix is EMPHASIS - quiet everything that is fine,
//    and let the holes be the only thing carrying colour.
//
// So: ships that are covered every month collapse into ONE LINE of names. Only
// ships with a hole get a row. The row is six fixed cells, equal height, months
// anchored above them, so the eye tracks straight down a column. Nothing inside
// a covered cell - there is nothing to say about it.
const monthsOf = (rows) => {
  const by = new Map();
  for (const r of rows) {
    if (!r.loading_delivery_date) continue;
    const k = r.loading_delivery_date.slice(0, 7);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(r);
  }
  return by;
};

// What one ship's month cell has to say. Order matters: an action outranks
// coverage, because a month can hold both.
function cellState(rowsThisMonth, gapsThisMonth) {
  const act = rowsThisMonth.find((r) => r.state === 'MISSED')
    || rowsThisMonth.find((r) => r.state === 'DUE NOW');
  if (act) {
    // A word, never a number: "8 order" reads as eight orders to a printer.
    return act.state === 'MISSED'
      ? { bg: RED_BG, fg: RED, text: 'late' }
      : { bg: AMBER_BG, fg: AMBER, text: 'order' };
  }
  if (gapsThisMonth.length) return { bg: AMBER_BG, fg: AMBER, text: 'gap' };
  if (rowsThisMonth.some((r) => r.state === 'ORDERED')) {
    return { bg: '#EAF5E6', fg: GREEN_INK, text: '' };
  }
  return null; // nothing scheduled: normal this far out, and it stays quiet
}

// A SHIP WITH NO SCHEDULE STILL HAS A NEXT SIX MONTHS. Miguel, 15 Sep 2026:
// "Navigator is missing the bottom section with orders for the next 6 months."
// The strip was drawn from voyage rows, which exist only for ships with an
// ordering schedule. For the others the same picture is drawn from the
// containers already on their way (obp_intransit, read by fallback.js): a
// month with a landing is green, a month the gap check flagged is amber. The
// email says which source it read, because the two are not the same evidence.
function coverageHtml(all, today, forShip, shipName, gaps, deliveries) {
  const months = monthKeys(today);
  const keys = new Set(months.map((m) => m.key));
  // A SHIP WHOSE SCHEDULE HAS ENDED HAS NO NEXT SIX MONTHS ON IT. Only rows
  // still ahead make a ship "scheduled" here - the test fallback.js applies
  // before it reports that ship's in-transit gaps - and the names are compared
  // normalised. Until 28 Dec 2026 a single 'past' row hid a ship's in-transit
  // months while the gap section below drew on them (audit).
  const scheduled = new Set(all.filter((r) => r.state !== 'past').map((r) => normShip(r.ship)));
  const fromTransit = (deliveries || [])
    .filter((d) => d.date && !scheduled.has(normShip(d.ship)))
    .map((d) => ({ ship: d.ship, loading_delivery_date: d.date, state: 'ORDERED', from_transit: true }));
  const rows = [...all, ...fromTransit].filter((r) => r.loading_delivery_date && keys.has(r.loading_delivery_date.slice(0, 7))
    && (!forShip || sameShip(r.ship, shipName)));
  if (!rows.length) return '';
  const readFromTransit = forShip && rows.every((r) => r.from_transit);

  const gapList = (gaps || []).filter((g) => !forShip || sameShip(g.ship, shipName));
  // ONE ROW PER SHIP, whichever way a source spells it (the rule at the top
  // of this file): grouped by normShip, named as the first row names it.
  const nameOf = new Map();
  for (const r of rows) if (!nameOf.has(normShip(r.ship))) nameOf.set(normShip(r.ship), r.ship);
  const ships = [...nameOf.values()].sort(byFleetOrder);

  const built = ships.map((ship) => {
    const by = monthsOf(rows.filter((r) => sameShip(r.ship, ship)));
    const cells = months.map((mo) => cellState(
      by.get(mo.key) || [],
      gapList.filter((g) => sameShip(g.ship, ship) && String(g.next_delivery || '').slice(0, 7) === mo.key)));
    return { ship, cells, needsEye: cells.some((c) => c && c.text) };
  });

  // EMPHASIS. A ship with nothing to act on is a name, not a row.
  const calm = built.filter((b) => !b.needsEye);
  const loud = built.filter((b) => b.needsEye);

  // ONE SHIP NEEDS NO SHIP COLUMN. On a ship's own email the name column held a
  // single word under a "SHIP" header and ate 40% of the width, so six months
  // were squeezed into the right-hand half of a page about one vessel. Dropped,
  // and the months take the whole width.
  const W = forShip ? Math.floor(100 / months.length) : 13;
  // THE YEAR, ONCE, WHERE IT CHANGES. Repeating "26" on all six columns is five
  // characters of noise per row of the header; dropping it entirely leaves a
  // reader guessing which January. Mark it only when it turns over.
  const y0 = months[0].year;
  const head = months.map((mo) =>
    `<th width="${W}%" align="center" style="font-family:${FB};font-size:10px;font-weight:700;letter-spacing:.8px;` +
    `color:${SLATE};padding:0 2px 6px;white-space:nowrap;">${mo.label.toUpperCase()}` +
    (mo.year !== y0 ? `<span style="font-weight:400;color:${SLATE};"> '${String(mo.year).slice(2)}</span>` : '') +
    `</th>`).join('');

  // A CALM WEEK IS ONE LINE, NOT TWENTY-TWO ROWS. If no ship has anything to act
  // on, a full grid of green says exactly what a sentence says, at twenty times
  // the length, and trains the reader to scroll past the section for good. A
  // ship's own email always keeps its row: one row is its whole reference.
  if (!forShip && !loud.length) {
    return `
<tr><td style="padding:26px 26px 0;">
<div style="font-family:${FH};font-size:13px;font-weight:600;color:${NAVY};padding:0 0 3px;">Next six months</div>
<div style="font-family:${FB};font-size:13px;color:${BODY};">No ship has a gap in the next six months. ${built.length === 1 ? 'The 1 ship checked is' : `All ${built.length} ships checked are`} ok.</div>
</td></tr>`;
  }

  const body = (loud.length ? loud : built).map((b, i) => {
    const zb = i % 2 ? '#FAFBFC' : '#FFFFFF';
    const cells = b.cells.map((c) => {
      if (!c) {
        return `<td align="center" bgcolor="${zb}" style="background:${zb};padding:5px 2px;">` +
          `<div style="height:${forShip ? 30 : 20}px;line-height:${forShip ? 30 : 20}px;font-family:${FB};font-size:11px;color:#D7DBE0;">&middot;</div></td>`;
      }
      // The colour sits on the cell: bgcolor is not valid on a div and Word
      // renders a div background unreliably.
      return `<td align="center" bgcolor="${c.bg}" style="background:${c.bg};padding:5px 2px;">` +
        `<div style="height:${forShip ? 30 : 20}px;line-height:${forShip ? 30 : 20}px;font-family:${FB};` +
        `font-size:11px;font-weight:${c.text ? 700 : 400};color:${c.fg};white-space:nowrap;">${c.text || '&nbsp;'}</div></td>`;
    }).join('');
    const name = forShip ? '' :
      `<td bgcolor="${zb}" style="background:${zb};padding:5px 8px 5px 2px;font-family:${FB};` +
      `font-size:13px;font-weight:600;color:${NAVY};white-space:nowrap;">${esc(b.ship)}</td>`;
    return `<tr>${name}${cells}</tr>`;
  }).join('');

  // A PICTURE PLUS ONE SENTENCE. A strip shows the shape; it does not say what
  // the shape means, and a reader who is unsure does not act. On a ship's own
  // email that sentence is the point: how far the cover reaches, in words.
  let shipLine = '';
  if (forShip && built.length) {
    const b = built[0];
    let lastCovered = -1;
    b.cells.forEach((c, k) => { if (c) lastCovered = k; });
    const firstHole = b.cells.findIndex((c) => c && c.text);
    const say = (t) => `<div style="font-family:${FB};font-size:14px;color:${BODY};padding:12px 4px 0;">${t}</div>`;
    if (firstHole >= 0 && b.cells[firstHole].text === 'gap') {
      shipLine = say('Please check the gap with your Inventory Manager today.');
    } else if (firstHole >= 0) {
      shipLine = say(`Please act in <strong>${months[firstHole].label} ${months[firstHole].year}</strong>.`);
    } else if (lastCovered >= 0) {
      shipLine = say(`Stock is coming until <strong>${months[lastCovered].label} ${months[lastCovered].year}</strong>.` +
        (lastCovered < months.length - 1
          ? ' After that, nothing is ordered yet. That is normal.'
          : ''));
    }
  }

  const calmLine = (loud.length && calm.length)
    ? `<div style="font-family:${FB};font-size:12px;color:${SLATE};padding:10px 4px 0;">` +
      `<strong style="color:${GREEN_INK};">${calm.length} ship${calm.length === 1 ? ' is' : 's are'} ok every month:</strong> ` +
      `${calm.map((b) => esc(b.ship)).join(', ')}.</div>`
    : '';

  const title = forShip ? 'Your next six months' : 'Next six months';
  return `
<tr><td style="padding:26px 22px 0;">
<div style="font-family:${FH};font-size:13px;font-weight:600;color:${NAVY};padding:0 4px 3px;">${title}</div>
<div style="font-family:${FB};font-size:11px;color:${SLATE};padding:0 4px 10px;">Green means stock is coming. Nothing to do here.${readFromTransit ? ' This is from your open orders in OBP. We have no order schedule for your ship.' : ''}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;table-layout:fixed;">
<tr>${forShip ? '' : `<th align="left" style="font-family:${FB};font-size:10px;font-weight:700;letter-spacing:.8px;color:${SLATE};padding:0 8px 6px 2px;">SHIP</th>`}${head}</tr>
${body}
</table>${shipLine}${calmLine}</td></tr>`;
}

// WILL YOU RUN OUT BEFORE THE NEXT CONTAINER. The section that matches the
// objective's demand for "these exact items":
//
//   "You have an order coming Wednesday, and you're going to run out of black
//    toner. You either fix it now, or you wait until the next biweekly order."
//
// It reports a DATE, never a quantity. Par is what should be aboard and an
// order line is a different number; the crew turns two facts - what is on
// board, what it burns a month - into an order in seconds.
// THE DAYS WITH NONE. Between the day the item runs dry and the first day
// something for it is aboard again - a container already on its way, or the
// open order once a line is added. The cost of the miss, in days, stated as a
// fact the reader can weigh without being told what to feel about it.
function dryUntil(f) {
  if (!f.stockout) return null;
  // The open order lands before the item is empty: no dry days at all, whatever
  // else is in transit. (A row once said "add nothing, it arrives first" and
  // "none for 4 days" in the same breath.)
  if (f.order_lands && f.order_lands <= f.stockout) return null;
  const ends = [f.next_loading, f.order_lands].filter((d) => d && d > f.stockout).sort();
  if (!ends.length) return null;
  const d = Math.round((Date.parse(ends[0]) - Date.parse(f.stockout)) / 86400000);
  // byOrder: the first thing to arrive after the item runs dry IS the open
  // order. This used to also require that no in-transit line landed the same
  // day, but the open order's own lines ARE in transit, so when they matched
  // the email said "More is coming on Sat 7 Nov first" about the very order
  // it was talking about (Silhouette, 12 Oct 2026).
  return { date: ends[0], days: d, byOrder: ends[0] === f.order_lands };
}
const redDays = (n) => `<strong style="color:${RED};">${n} day${n === 1 ? '' : 's'}</strong>`;

// THE NUMBER, AND WHICH ORDER IT GOES ON. Miguel, 15 Sep 2026: "since you have
// the usage, I need to add here how much I need you to add on that order of
// that specific item." The quantity comes from runway.orderQuantity(), each
// branch sourced to Ray's written answers; the basis is printed small so the
// crew can see why, and Ray can see it is his rule. The order is the one still
// open (Ray Q21) - never a container whose due date has passed.
// SHOW THE RULE WORKING, NOT JUST ITS ANSWER.
//
// Ray, 23 Sep 2026, choosing between leaving the forecast alone, switching to
// the 3-month average, and showing both: "Show both." He had read Infinity's
// notice as too pessimistic — it said 11 a month where he remembered 6 — and
// August really was 11 against an average of 7. The 6 was June.
//
// The email gave him one number and no way to check it, so a correct forecast
// cost a round trip to defend. Printing both inputs makes the rule auditable
// at a glance: anyone who thinks the figure is wrong can see which half drove
// it and which month to go and look at.
//
// WHICH HALF WE PLAN ON. Until 12 Oct this line said "we plan on the higher
// one". Ray, 12 Oct 2026: "the usage used was from last month". We plan on
// last month, and on the average only when last month has no figure or reads
// zero (runwayDb's RATE says why). The line names the one used, never a rule
// that did not run.
//
// AND NEVER CLAIM A SAMPLE WE DO NOT HAVE. The average is over however many
// months are actually measurable, which is rarely three — Infinity's is 7.5
// over TWO. runwayDb counts them; this prints that count and nothing else.
//
// ONLY WHEN THEY DISAGREE. When last month and the average are the same
// number, printing it twice is noise on a line the crew has to read at the
// start of a shift, and the pair carries no information the headline does not.
// The whole point of the pair is the gap between them.
//
// FLOOR-MODEL TONER NAMES ITS OWN RULE. Since 22 Oct 2026 (Ray: "six month
// average would work better for the floor models toners") those items plan on
// six months of counts, so the pair is that figure and last month, and the
// line says which one was used. Shown to one decimal under 10: at 1 or 2 a
// month, "1.7" and "2" are different shelves by Christmas.
// THE FIGURE WE PLAN ON KEEPS ITS DECIMAL UNDER 10. A six-month rate, or a
// trailing average standing in for a zero month, is a fraction: Journey's
// TN324Y reads 0 last month and 0.33 over three. Rounded whole that is "you
// use 0 a month" beside an empty date, which no reader can act on. Last
// month's own figure is a count and stays whole. One rule, so the headline and
// the line under it always print the same number.
const fmt1 = (x) => (Number(x) < 10 ? String(Math.round(Number(x) * 10) / 10) : String(Math.round(Number(x))));
// Since 17 Nov the average is also what we plan on when it is the higher of the two.
const onAverage = (f) => f.rate_six == null && (f.rate_last == null || Number(f.rate_last) === 0
  || (f.rate_avg != null && Number(f.rate_avg) > Number(f.rate_last)));
const shownRate = (f) => (f.rate_six != null ? fmt1(f.rate_six) : onAverage(f) ? fmt1(f.rate) : String(Math.round(f.rate)));

// LAST MONTH'S FIGURE, AND WHOSE IT IS. "(OBP)" only when the figure is OBP's
// own Consumption Statistic from Ray's monthly export (rate_source 'obp'), so
// Ray reads his number, not ours, and knows which to check; a figure we
// computed from the counts carries no tag. When last month's count rose with
// nothing booked in, the figure is the two months read together (runwayDb.js,
// the `used` CTE) and the line says so instead of calling it last month.
function lastMonthText(f, last) {
  if (f.rate_last == null) return 'no figure for last month';
  if (Number(f.rate_last_months) === 2 && f.rate_last_span) {
    return `${last} a month over ${f.rate_last_span}, read together: the ${f.rate_last_month} count went up`;
  }
  return `${last} last month${f.rate_source === 'obp' ? ' (OBP)' : ''}`;
}

function rateBasis(f) {
  if (f.rate_six != null) {
    const six = Number(f.rate_six);
    const sixText = shownRate(f);
    const lastSix = f.rate_last == null ? null : Math.round(f.rate_last);
    if (lastSix === Math.round(six) && Math.abs(six - lastSix) < 0.05) return '';
    const lastSixText = lastMonthText(f, lastSix);
    return `<div style="font-family:${FB};font-size:11px;color:${SLATE};padding-top:1px;">`
      + `${sixText} a month over 6 months &middot; ${lastSixText} &middot; we plan on the 6-month average</div>`;
  }
  // A FLOOR-MODEL ITEM WITHOUT ITS SIX-MONTH FIGURE SAYS SO. The rule needs
  // seven month-end counts; an item new to the ship has fewer, and on the first
  // Monday of a month the newest count may not be on file yet. Either way the
  // item is planned on last month, and the line names that, so Ray can see the
  // six-month rule did not run rather than think it was taken away.
  const floor = isFloorModel(f.description);
  const last = f.rate_last == null ? null : Math.round(f.rate_last);
  const avg = f.rate_avg == null ? null : Math.round(f.rate_avg);
  const n = Number(f.rate_avg_months) || 0;
  // WHOSE MONTHS THE AVERAGE IS MADE OF (29 Dec 2026): "(OBP)" when every
  // month in it is Ray's export figure, the months named when only some are,
  // nothing when it is all our counts - the same tag last month carries.
  const obpMonths = Array.isArray(f.rate_avg_obp) ? f.rate_avg_obp : [];
  const whose = !obpMonths.length ? '' : (obpMonths.length >= n ? ' (OBP)' : ` (${obpMonths.join(', ')} OBP)`);
  const over = (n > 1 ? ` of ${n} months` : '') + whose + (f.rate_avg_skipped ? `, ${f.rate_avg_skipped} left out (looks mistyped)` : '');
  const planned = onAverage(f) ? 'the average' : 'last month';
  const lastText = lastMonthText(f, last);
  // The average is printed to the decimal only when it is the figure planned
  // on (then it must match the headline); as a reference beside last month it
  // stays whole, as Ray has read it since 23 Sep. The pair is shown when the
  // two PRINTED figures differ: 0 last month against 0.3 is the whole point of
  // the line, and rounding both to 0 first hid exactly that case.
  const avgShown = avg == null ? null : (onAverage(f) ? fmt1(f.rate_avg) : String(avg));
  const parts = [];
  if (avgShown != null && avgShown !== String(last)) {
    parts.push(lastText, `${avgShown} average${over}`, `we plan on ${planned}`);
  } else if (floor || Number(f.rate_last_months) === 2) {
    // A pair of months read together is always named, equal average or not.
    parts.push(lastText, `we plan on ${planned}`);
  }
  if (floor) parts.push('no 6-month figure');
  if (!parts.length) return '';
  return `<div style="font-family:${FB};font-size:11px;color:${SLATE};padding-top:1px;">${parts.join(' &middot; ')}</div>`;
}

// THE DELIVERIES BEHIND THE EMPTY DATE. When stock lands before the shelf
// empties, "18 on board, 16 a month, empty by 30 Nov" does not add up for the
// reader - 18 at 16 a month is mid-November. Name what was counted.
// A LATE LINE IS NOT "ARRIVING TODAY". A line OBP dated before today is still
// counted (Ray: a late delivery is still a delivery) but it is overdue, and a
// crew told "12 more arriving today" will look and find nothing. Explorer,
// 13 Oct 2026: 12 waste boxes on a June PO, 31 days past their date.
function arriveFirst(f) {
  const a = f.arrive_first;
  if (!a) return '';
  const parts = [];
  // SEVERAL LANDINGS ARE NAMED ONE BY ONE. "7 more arriving by Mon 15 Feb"
  // (Journey TN619Y, 30 Nov 2026) was 3 on 5 Dec and 4 on 15 Feb; Jonathan
  // Alonzo read it as 7 on 15 Feb. Up to three landings print with their
  // own date; more than three print the total, the count and the span.
  const lines = Array.isArray(a.lines) ? a.lines.filter((l) => l && Number(l.qty) > 0) : [];
  if (lines.length > 1 && lines.length <= 3) {
    parts.push(lines.map((l) => `<strong>${l.qty}</strong> more arriving ${fmtDowFull(l.date)}`).join(', '));
  } else if (lines.length > 3) {
    parts.push(`<strong>${a.qty}</strong> more arriving in ${lines.length} deliveries, ${fmtDowFull(lines[0].date)} to ${fmtDowFull(lines[lines.length - 1].date)}`);
  } else if (a.qty) {
    parts.push(`<strong>${a.qty}</strong> more arriving ${a.count > 1 ? 'by ' : ''}${fmtDowFull(a.by)}`);
  }
  if (a.late && a.late.qty) parts.push(`<strong>${a.late.qty}</strong> more overdue since ${fmtDowFull(a.late.since)}`);
  return parts.length ? ` &middot; ${parts.join(' &middot; ')}` : '';
}

function addLine(f, fg, today) {
  const big = (n) => `<span style="font-family:${FH};font-size:20px;font-weight:700;color:${fg};">${n}</span>`;
  const dry = dryUntil(f);
  // NEVER SAY "ENOUGH UNTIL" AND "YOU WILL HAVE NONE" IN THE SAME BOX.
  //
  // Ray, reviewing the 21 Sep test send: "We either tell the user they have
  // enough until X date - this causes confusion." He flagged two emails, and
  // both carried the same pair. Star: "you will have none for 2 days" sitting
  // directly above "a pallet is already on that order - enough until Sun 1 Nov".
  // Infinity: "none for 28 days" above "enough until Sat 2 Jan".
  //
  // Both halves were true and they are about DIFFERENT THINGS. `cover_to` is
  // the end of the cycle AFTER the order lands - "once this order arrives you
  // are covered to here" - while the dry gap is about right now, before it
  // arrives. A Printer Specialist reading a phone at the start of a shift has
  // no way to see that distinction, and reads a flat contradiction.
  //
  // When there is a gap, the gap is the message. The reassurance waits.
  const coverTo = f.cover_to && !dry ? ` &middot; enough until ${fmtDowFull(f.cover_to)}` : '';
  const why = f.add_basis ? `<div style="font-family:${FB};font-size:11px;color:${SLATE};padding-top:1px;">${esc(f.add_basis)}${coverTo}</div>` : '';
  if (!f.order_due) {
    // Ray, 1 Sep 2026 Q22: a missed order goes through the inventory manager on
    // board as a manual order. That is who to ask; this is what to ask for.
    const whyNot = f.has_schedule
      ? 'There is no open order to add this to.'
      : 'Your ship has no order dates yet. So there is no order to add this to.';
    const ask = f.add_qty != null
      // WHO CAN DO WHAT. Miguel, 16 Sep 2026: "the crew can only order when
      // there is a due date available. All they can do is ask the inventory
      // manager if the due date is correct, so they can add the missing items.
      // Ray is the one who approves the order and buys from the suppliers. The
      // inventory manager is a guide, Ray is the boss." So the email never tells
      // a printer to raise an order of their own; it tells them to get the due
      // date confirmed and add to it.
      ? `Do this today: ask your Inventory Manager to check the next due date. Then add ${big(f.add_qty)} to that order.`
      : 'Do this today: ask your Inventory Manager to check the next due date.';
    const coming = dry
      ? ` More is coming on <strong>${fmtDowFull(dry.date)}</strong>. But you will have none for ${redDays(dry.days)} before that.`
      : ' Nothing more is coming.';
    return `<div style="font-family:${FB};font-size:13px;color:${RED};padding-top:5px;">${whyNot} ${ask}</div>` +
      `<div style="font-family:${FB};font-size:12px;color:${BODY};padding-top:2px;">${coming.trim()}</div>${why}`;
  }
  // What happens between running dry and the order being aboard.
  let after;
  if (!dry) after = 'It will arrive before you run out. Good.';
  else if (dry.byOrder) after = `It will arrive ${redDays(dry.days)} after you run out. If you cannot wait, tell your Inventory Manager now.`;
  // The same action whichever delivery ends the gap. Until 12 Oct it was only
  // printed when the order itself ended it, so a gap closed by another
  // delivery told the crew they would have none and stopped there. Ray, 25 Sep
  // 2026: on Azamara "if item drops to 0, printer needs to communicate
  // immediately" - this sentence is that trigger, and adding to the order
  // cannot close a gap that ends before the order lands.
  else after = `More is coming on <strong>${fmtDowFull(dry.date)}</strong> first. But you will have none for ${redDays(dry.days)} before that. If you cannot wait, tell your Inventory Manager now.`;
  const order = f.order_place_by
    ? `the order on OBP by <strong>${fmtDowFull(f.order_place_by)}</strong> (BWS date <strong>${fmtDowFull(f.order_due)}</strong>)`
    : `the order due <strong>${fmtDowFull(f.order_due)}</strong>`;
  // The on-OBP date is past but the BWS date is not: the order can still be
  // raised, today. Ray's month is the safety margin, the BWS date the last day.
  // "Nothing to add" and "put it on today" cannot share a sentence (7 Dec
  // 2026, Pursuit TNP75 and 11x17): when there is nothing to add, say only
  // that the date has passed.
  const placeLate = f.order_place_by && today && f.order_place_by < today
    ? (f.add_qty === 0 ? ' The on-OBP date has passed.' : ' The on-OBP date has passed. Put it on today.') : '';
  let head;
  if (f.add_qty == null) head = `Add it to ${order}. Look in your statistics file for the number.`;
  // "ALREADY HAS ENOUGH" BESIDE "YOU WILL HAVE NONE" IS A CONTRADICTION.
  // Nothing to add means the order covers the cycle after it lands; it says
  // nothing about the days before it lands. When there is a gap, say only
  // what is true: nothing to add, and the gap follows in the next sentence.
  else if (f.add_qty === 0) head = dry
    ? `Nothing to add to ${order}.`
    : `${order[0].toUpperCase()}${order.slice(1)} already has enough. Add nothing.`;
  else head = `Add ${big(f.add_qty)} to ${order}.`;
  return `<div style="font-family:${FB};font-size:13px;color:${BODY};padding-top:5px;">${head}${placeLate} ${after}</div>${why}`;
}

function runsOutHtml(findings, forShip, shipName, today) {
  // Deadline order whatever the caller passed: the first tile is the due date,
  // and a list whose first column is out of order reads as noise.
  const list = (findings || []).filter((f) => !forShip || sameShip(f.ship, shipName)).sort(byDueDate);
  if (!list.length) return '';
  const soon = (d) => today && d && Math.round((Date.parse(d) - Date.parse(today)) / 86400000) <= 7;
  const rows = list.map((f, i) => {
    const zb = i % 2 ? '#FAFBFC' : '#FFFFFF';
    // THE BADGE IS THE STATE OF THE ORDER, AND IT MUST AGREE WITH THE LINE
    // BELOW IT. RED when there is no open order to add a line to (the only
    // route is a manual order) or the open order is due within the week.
    // AMBER when a line can still be added in time.
    // Azamara rows are judged on the day the order must be ON OBP (a month
    // before the BWS date); past it, the row is LATE even though the BWS date,
    // the last day, is still ahead - the sentence says the order can still go on.
    const deadline = deadlineOf(f) || null;
    const [fg, bg, label] = !f.order_due
      ? [RED, RED_BG, f.has_schedule ? 'NO ORDER' : 'NO SCHEDULE']
      : f.order_place_by && today && f.order_place_by < today ? [RED, RED_BG, 'LATE']
        : (soon(deadline) ? [RED, RED_BG, 'DUE THIS WEEK'] : [AMBER, AMBER_BG, 'ADD TO ORDER']);
    // The ship name is redundant on a ship's own email, and repeating it on
    // every row is the kind of noise that makes a page feel long.
    const who = forShip ? esc(f.item) : `${esc(f.ship)} &middot; ${esc(f.item)}`;
    // Tile one is always the deadline. With an open order it is that order's
    // due date; with none, it is today - the manual order is due now, and the
    // day it runs out lives in the text, not on the tile. Tile two is the day
    // that order (or, failing one, the container on its way) is aboard.
    const tiles = f.order_due
      ? dateBlock(deadline, fg, bg, f.order_place_by ? PLACE_BY_LABEL : DUE_LABEL) + dateBlock(f.order_lands, INK, INK_BG, ARRIVES_LABEL)
      : dateBlock(today, fg, bg, DUE_LABEL) + (f.next_loading ? dateBlock(f.next_loading, INK, INK_BG, ARRIVES_LABEL) : '');
    return `<tr><td bgcolor="${zb}" style="background:${zb};padding:0;border-bottom:1px solid ${BORDER};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
${tiles}
<td style="padding:9px 12px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
  <td style="font-family:${FB};font-size:13px;font-weight:600;color:${NAVY};">${who}</td>
  <td align="right"><span style="font-family:${FB};font-size:10px;font-weight:700;letter-spacing:.5px;color:${fg};background:${bg};padding:2px 6px;white-space:nowrap;">${label}</span></td>
  </tr></table>
  <div style="font-family:${FB};font-size:12px;color:${BODY};padding-top:3px;"><strong>${f.on_hand}</strong> on board${arriveFirst(f)} &middot; you use <strong>${shownRate(f)}</strong> a month &middot; empty by <strong>${fmtDowFull(f.stockout)}</strong></div>
  ${rateBasis(f)}
  ${addLine(f, fg, today)}
</td></tr></table>
</td></tr>`;
  }).join('');
  const title = forShip ? 'These will run out soon' : 'Ships running out soon';
  return `
<tr><td style="padding:24px 22px 0;">
<div style="font-family:${FH};font-size:13px;font-weight:600;color:${NAVY};padding:0 4px 3px;">${title}</div>
<div style="font-family:${FB};font-size:11px;color:${SLATE};padding:0 4px 10px;">DUE DATE is the last day you can add to the order. ARRIVES is the day it comes on board. If you miss the due date, you wait for the next order.${list.some((f) => f.order_place_by) ? ' ON OBP BY (Azamara) is the day your order must be on OBP: one month before the BWS warehouse date.' : ''}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:1px solid ${BORDER};">${rows}</table>
</td></tr>`;
}

// SHIPS WITH NO ORDERING SCHEDULE. 25 of 48 have none, and until now they got
// nothing at all - which reads exactly like "nothing is due for you". The
// objective record calls that out by name: silence is how an order gets
// forgotten and an emergency shipment gets paid.
//
// This section is deliberately quieter than the action list above it. Without a
// schedule there is no due date, so it can never say "order by". It asks a
// question of someone who knows the answer, and says on its face that the
// evidence is thinner. An instruction we cannot stand behind would cost more
// credibility than the warning is worth.
function gapsHtml(gaps, forShip, shipName) {
  const list = (gaps || []).filter((g) => !forShip || sameShip(g.ship, shipName));
  if (!list.length) return '';
  const rows = list.map((g, i) => {
    const zb = i % 2 ? '#FAFBFC' : '#FFFFFF';
    return `<tr><td bgcolor="${zb}" style="background:${zb};padding:9px 10px;border-bottom:1px solid ${BORDER};">
<div style="font-family:${FB};font-size:13px;font-weight:600;color:${NAVY};">${esc(g.ship)}</div>
<div style="font-family:${FB};font-size:12px;color:${BODY};padding-top:2px;">Nothing arrives between <strong>${fmtDowFull(g.after_delivery)}</strong> and <strong>${fmtDowFull(g.next_delivery)}</strong>. That is <strong>${g.gap_days} days</strong>. Your ship usually gets one every ${g.own_interval} days.</div>
</td></tr>`;
  }).join('');
  const title = forShip ? 'A long wait between deliveries' : 'Ships with no order schedule';
  return `
<tr><td style="padding:24px 22px 0;">
<div style="font-family:${FH};font-size:13px;font-weight:600;color:${NAVY};padding:0 4px 3px;">${title}</div>
<div style="font-family:${FB};font-size:11px;color:${SLATE};padding:0 4px 10px;">We have no order schedule for ${forShip ? 'your ship' : 'these ships'}, so we only see the open orders. Please check: <strong>did someone forget an order?</strong></div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:1px solid ${BORDER};">${rows}</table>
</td></tr>`;
}

// SEND YOUR ORDERING SCHEDULE FIRST. Miguel, 16 Sep 2026: "if that's the
// case, the email should say: you are missing this file, do it first." A ship
// with no usable schedule is told so at the top, with the reason the last
// attempt failed (a screenshot, an unreadable file, a file with no ship name),
// because "send your schedule" to a crew that already sent one is ignored.
// On the fleet email it is one short table, so Ray can see who still owes
// a file without reading thirteen emails.
const SCHEDULE_LABEL = {
  [STATUS.NEVER]: 'never sent',
  [STATUS.NOFILE]: 'mail had no file',
  [STATUS.IMAGE]: 'sent a picture, not the file',
  [STATUS.UNREADABLE]: 'file could not be read',
  [STATUS.UNMATCHED]: 'file has no ship name',
  [STATUS.WRONGTYPE]: 'sent a PDF, not the Excel file',
  [STATUS.STALE]: 'schedule has ended',
};
function scheduleHtml(schedules, forShip, shipName) {
  const list = (schedules || []).filter((s) => s && s.status && s.status !== STATUS.OK
    && (!forShip || sameShip(s.ship, shipName)));
  if (!list.length) return '';
  if (forShip) {
    const s = list[0];
    const why = s.status === STATUS.STALE && s.last_due
      ? `Your Ordering Schedule ended on <strong>${fmtDowFull(s.last_due)}</strong>. We need the new one.`
      : (CREW_LINE[s.status] || CREW_LINE[STATUS.NEVER]);
    return `
<tr><td style="padding:18px 22px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;"><tr>
<td bgcolor="${RED_BG}" style="background:${RED_BG};border-left:4px solid ${RED};padding:12px 14px;">
<div style="font-family:${FB};font-size:10px;font-weight:700;letter-spacing:.8px;color:${RED};">DO THIS FIRST</div>
<div style="font-family:${FH};font-size:16px;font-weight:600;color:${NAVY};padding-top:3px;">Send us your Ordering Schedule</div>
<div style="font-family:${FB};font-size:14px;color:${BODY};padding-top:6px;line-height:1.5;">${why}</div>
<div style="font-family:${FB};font-size:14px;color:${BODY};padding-top:6px;line-height:1.5;">Send the file to <strong>obp@cims.work</strong>. Put your ship name in the file name.</div>
<div style="font-family:${FB};font-size:12px;color:${SLATE};padding-top:6px;line-height:1.5;">Until we have it, the dates below come from your open orders in OBP, not from your ship's real due dates.</div>
</td></tr></table>
</td></tr>`;
  }
  const rows = list.map((s, i) => {
    const zb = i % 2 ? '#FAFBFC' : '#FFFFFF';
    return `<tr>
<td bgcolor="${zb}" style="background:${zb};padding:7px 10px;border-bottom:1px solid ${BORDER};font-family:${FB};font-size:13px;font-weight:600;color:${NAVY};white-space:nowrap;">${esc(s.ship)}</td>
<td bgcolor="${zb}" style="background:${zb};padding:7px 10px;border-bottom:1px solid ${BORDER};font-family:${FB};font-size:12px;color:${BODY};">${esc(SCHEDULE_LABEL[s.status] || s.status)}${s.status === STATUS.STALE && s.last_due ? ` (${fmtDowFull(s.last_due)})` : ''}</td>
<td bgcolor="${zb}" style="background:${zb};padding:7px 10px;border-bottom:1px solid ${BORDER};font-family:${FB};font-size:12px;color:${SLATE};white-space:nowrap;">${s.last_attempt ? `last try ${fmtDowFull(s.last_attempt)}` : ''}</td>
</tr>`;
  }).join('');
  return `
<tr><td style="padding:24px 22px 0;">
<div style="font-family:${FH};font-size:13px;font-weight:600;color:${NAVY};padding:0 4px 3px;">Ships with no Ordering Schedule</div>
<div style="font-family:${FB};font-size:11px;color:${SLATE};padding:0 4px 10px;">Each of these ships was asked to send its file to obp@cims.work. Until then their dates come from open orders only.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:1px solid ${BORDER};">${rows}</table>
</td></tr>`;
}

// find it quickly, and stops opening the email.
// WHAT THIS RUN COULD NOT DO — OPS ONLY, NEVER A CREW.
//
// A Printer Specialist cannot fix an OBP export, a dead D1 query or a ship
// missing from the snapshot, and due.js:226 already settled that a warning
// nobody can act on is worse than silence. So this block renders on the fleet
// email to onboardsupport and on nothing else: `forShip` returns empty, and
// there is no per-ship variant to get wrong.
//
// It exists because the alternative is the run LOOKING healthy while it is
// blind. Amber, not red: nothing here is known to be wrong, which is the whole
// problem — it is the part of the fleet we cannot make a statement about.
function couldNotCheckHtml(coverage, forShip) {
  if (forShip || !coverage || coverage.ok || !(coverage.lines || []).length) return '';
  const items = coverage.lines.map((l) =>
    `<li style="margin:0 0 6px;">${esc(l)}</li>`).join('');
  return `
<tr><td style="padding:22px 22px 0;">
 <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
  <td width="6" bgcolor="${AMBER}" style="background:${AMBER};width:6px;font-size:0;">&nbsp;</td>
  <td bgcolor="${AMBER_BG}" style="background:${AMBER_BG};padding:13px 15px;">
   <div style="font-family:${FB};font-size:11px;font-weight:700;letter-spacing:1.2px;color:${AMBER};">COULD NOT CHECK &middot; ${coverage.examined} OF ${coverage.addressed} SHIPS EXAMINED</div>
   <ul style="margin:8px 0 0;padding-left:18px;font-family:${FB};font-size:13px;line-height:1.5;color:${BODY};">${items}</ul>
   <div style="font-family:${FB};font-size:12px;color:${SLATE};padding-top:8px;">These ships were not told. Nothing above means they have a problem &mdash; it means this run could not say either way.</div>
  </td>
 </tr></table>
</td></tr>`;
}

export function renderWeekly(act, all, today, opts = {}) {
  const forShip = opts.audience === 'ship';
  const shipName = opts.ship || '';
  const missed = act.filter((r) => r.state === 'MISSED').length;
  const rows = act.map(rowHtml).join('');
  // "102 ships clear" ON A 48-SHIP FLEET. This counted ORDERED **voyages** and
  // printed them as ships, so the header of the email announced a number that
  // cannot exist. A reader who spots that stops believing the rest of the page,
  // and they are right to. Count ships.
  const askAll = (opts.schedules || []).filter((s) => s && s.status && s.status !== STATUS.OK);
  const troubled = new Set([
    ...act.map((r) => r.ship),
    ...(opts.runsOut || []).map((f) => f.ship),
    ...(opts.gaps || []).map((g) => g.ship),
    ...askAll.map((s) => s.ship),
  ]);
  // AND COUNT THE RIGHT SHIPS. `all` is the classified voyage rows, which exist
  // only for ships with an ordering schedule - 27 of the 47 in service. So a
  // fleet email read "18 of 27 ships clear" while the runway check had in fact
  // measured all 48 and the gap check another 19. The denominator has to be
  // every ship this run actually looked at, or the header is quietly reporting
  // on a smaller fleet than the one reading it.
  const checked = new Set([
    ...all.map((r) => r.ship),
    ...(opts.checked || []),
  ]);
  // AND ONLY ADDRESSED SHIPS, MATCHED BY NORMALISED NAME. `checked` is every
  // name any check saw, warehouses and unbuilt hulls included, and a troubled
  // ship spelt "Vision of the Seas" in its finding and "Vision" in the checked
  // list counted as both troubled and clean (review, 6 Oct 2026). When
  // coverage names the addressed ships it examined, count over those.
  const troubledKeys = new Set([...troubled].map(normShip));
  const examined = opts.coverage && Array.isArray(opts.coverage.examinedShips)
    ? opts.coverage.examinedShips
    : [...checked];
  const clean = examined.filter((sh) => !troubledKeys.has(normShip(sh))).length;
  // WRITTEN FOR THE PERSON WHO READS IT. The crew are Filipino printer
  // specialists reading English as a second language, often on a phone, at the
  // start of a shift. The old version opened with two dense paragraphs of
  // policy before a single actionable line, and sentences like "the last day
  // the ship's inventory manager will accept an order for that container" -
  // three subordinate clauses deep.
  //
  // Short words. One idea a line. The instruction first, the policy in the
  // small print at the bottom where it belongs. Everything the reader needs in
  // the first screen: is there something for me, what, and by when.
  // A SHIP WHOSE ONLY FINDING IS A DELIVERY GAP MUST NOT READ "0 to do". That
  // is the header contradicting the body, and the body is the part that matters.
  const gapCount = (opts.gaps || []).filter((g) => !forShip || sameShip(g.ship, shipName)).length;
  const dryCount = (opts.runsOut || []).filter((f) => !forShip || sameShip(f.ship, shipName)).length;
  const askCount = askAll.filter((s) => !forShip || sameShip(s.ship, shipName)).length;
  const todo = act.length + dryCount + gapCount + askCount;
  // NAME THE WINDOW, NOT THE SEND DATE. "Orders due - 11 Sep" is the day the
  // email went out, which tells the reader nothing about what it covers. This
  // report looks at the next seven days, so it should say which seven: a crew
  // member who knows the window knows whether their date is inside it without
  // working anything out.
  // The window ends where DUE NOW does: due.js calls a voyage due in
  // WINDOW_DAYS "DUE NOW", so the header names that last day too. With a
  // fixed six it read "to Sun 3 Jan" over a row due Mon 4 Jan (audit, 28 Dec).
  const last = new Date(Date.parse(today + 'T00:00:00Z') + WINDOW_DAYS * 86400000).toISOString().slice(0, 10);
  const window = `${fmtDowFull(today)} to ${fmtDowFull(last)}`;
  const heading = forShip
    ? `${esc(shipName)} &mdash; ${todo} to do`
    : 'Orders due this week';
  // EXCLUSIVE COUNTS. "2 to order · 1 late" read as three things when the late
  // row was one of the two.
  const bits = [
    missed ? `${missed} late` : null,
    act.length - missed ? `${act.length - missed} to order` : null,
    dryCount ? `${dryCount} running out` : null,
    gapCount ? `${gapCount} to check` : null,
    askCount ? (forShip ? 'send your Ordering Schedule' : `${askCount} with no schedule`) : null,
  ].filter(Boolean);
  const counts = forShip
    ? (bits.join(' &middot; ') || 'Nothing to do this week')
    // THE DENOMINATOR IS THE FLEET WE ADDRESS. It used to be the ships this run
    // happened to examine, so a ship that vanished from the data shrank the
    // total instead of raising a problem: "35 of 45 ships ok" reads perfectly
    // well while three ships are missing. coverage.addressed only moves when a
    // human edits FLEET_MAP.
    : `${bits.join(' &middot; ') || 'Nothing due'} &middot; ${clean} of ${(opts.coverage && opts.coverage.addressed) || checked.size} ships ok`;
  // opts.mls is absent when the caller did not look (tests, replay); present
  // with received null when it looked and found no copy on file.
  const mlsText = opts.mls ? mlsCopyText(opts.mls.received, today) : null;
  const mlsStrap = forShip || !opts.mls ? '' : ` &middot; ${mlsText ? `Azamara MLS received ${mlsText}` : 'no Azamara MLS on file'}`;
  const strap = `${window} &middot; ${counts}${mlsStrap}`;
  // THE PREHEADER IS THE FIRST AND OFTEN THE ONLY LINE READ. On a phone it sits
  // next to the subject in the inbox list, before anyone opens anything. It was
  // hardcoded to act.length, so the 12 Sep fleet email - 39 items running out
  // across 15 ships, 3 gaps to confirm - announced itself as
  // "0 orders to raise before the container closes." An email that argues
  // against its own contents in the inbox list does not get opened again.
  const plain = [
    act.length ? `${act.length} to order` : null,
    dryCount ? `${dryCount} running out` : null,
    gapCount ? `${gapCount} to check` : null,
    askCount ? (forShip ? 'send your Ordering Schedule' : `${askCount} with no schedule`) : null,
  ].filter(Boolean).join(', ');
  const preheader = todo
    ? `${todo} to do this week: ${plain}.`
    : 'Nothing to order this week.';
  // A WARM OPENER, THEN ONE INSTRUCTION. Miguel, 16 Sep 2026: the crew are
  // Filipino printer specialists; "some words are too complex - write for them
  // like a brother would." Short words, one idea a line, no policy up front.
  const intro = `${forShip ? `Hi ${esc(shipName)} team,` : 'Hi team,'} here is what to order this week. Please order in OBP <strong>before the DUE DATE</strong>.`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Orders due this week</title></head>
<body style="margin:0;padding:0;background:${CLOUD};" bgcolor="${CLOUD}">
<div style="display:none;font-size:0;line-height:0;max-height:0;overflow:hidden;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${CLOUD}" style="background:${CLOUD};"><tr><td align="center" style="padding:26px 10px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="background:#FFFFFF;max-width:620px;">

${mastRows()}

<tr><td style="padding:26px 26px 6px;">
<div style="font-family:${FH};font-size:22px;font-weight:600;color:${NAVY};line-height:1.25;">${heading}</div>
<div style="font-family:${FB};font-size:12px;color:${SLATE};padding-top:6px;">${strap}</div>
</td></tr>
${legendHtml()}

<tr><td style="padding:14px 26px 0;font-family:${FB};font-size:15px;line-height:1.5;color:${BODY};">
<p style="margin:0;">${intro}</p>
</td></tr>
${forShip ? scheduleHtml(opts.schedules, forShip, shipName) : ''}

${act.length ? `<tr><td style="padding:22px 22px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${rows}</table></td></tr>` : ''}

${runsOutHtml(opts.runsOut, forShip, shipName, today)}
${gapsHtml(opts.gaps, forShip, shipName)}
${forShip ? '' : scheduleHtml(opts.schedules, forShip, shipName)}
${coverageHtml(all, today, forShip, shipName, opts.gaps, opts.deliveries)}
${couldNotCheckHtml(opts.coverage, forShip)}

<tr><td style="padding:22px 26px 0;font-family:${FB};font-size:14px;line-height:1.65;color:${BODY};">
<p style="margin:0 0 14px;">${forShip ? 'That is all for this week.' : (opts.coverage && !opts.coverage.ok ? 'Ships not listed have nothing due this week &mdash; except those named above, which could not be checked.' : 'Ships not listed have nothing due this week.')} Next email: <strong>Monday 08:00 Miami time</strong>.</p>
<p style="margin:0;">Thank you, and take care,<br><strong>Ray Guerra</strong><br><span style="color:${SLATE};">Supply Chain Manager &middot; DG3 Diversified Global Graphics Group</span></p>
</td></tr>

<tr><td style="padding:22px 26px 28px;"><div style="border-top:1px solid ${BORDER};padding-top:13px;font-family:${FB};font-size:11px;line-height:1.65;color:${GREY};">
<strong>After the due date, you cannot add to that order.</strong> Then it must go by air. That costs a lot.<br>
<strong>No PO means no order.</strong><br><br>
Dates come from your ship's Ordering Schedule. Azamara ships use the BWS date on Ray's MLS${mlsText ? `, as last sent to us on <strong>${mlsText}</strong>` : ''}. We count an order as done when OBP shows it open for that date. If something looks wrong, reply to this email and we will check it.
</div></td></tr>

</table></td></tr></table></body></html>`;
}
