// node test/audit28dec.test.mjs
//
// THE 28 DEC 2026 LOGIC AUDIT, the pure half. Each block pins one fault that
// three read-only reviews found and proved by running the code; the fix is in
// the file the block names. Revert any one fix and its block fails.

import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
process.emitWarning = () => {};
import { classifyAll, actionable } from '../src/lib/due.js';
import { renderWeekly } from '../src/lib/email.js';
import { analyseOrder, colourOf } from '../src/lib/quantity.js';
import { toIso, rowsFromHtml, parseAzamaraRows } from '../src/lib/azamaraMls.js';
import { attachmentsOf, htmlPartOf } from '../src/lib/mime.js';
import { gapFindings } from '../src/lib/fallback.js';
import { judgeSeries } from '../src/lib/anomaly.js';
import { judgeShips, STATUS, CREW_LINE } from '../src/lib/scheduleStatus.js';
import { runsOutFirst, withQuantity, monthlyUsage } from '../src/lib/runway.js';
import { isObpCsvMail } from '../src/lib/obpCsv.js';

const T = '2026-12-28';

// ---- due.js: every Azamara loading needs its PO (Miguel, 24 Sep 2026) ----
{
  const today = '2026-12-07';
  const az = (lands, due, po) => ({ ship: 'Journey', voyage: po || null, mot: 'AZAMARA BWS', loading_port: 'x', loading_delivery_date: lands, due_date: due,
    po_state: po ? 'confirmed' : 'none', date_changed: 0, days_to_due: Math.round((Date.parse(due) - Date.parse(today)) / 86400000), order_lines: 0 });
  // Journey's MLS rows of 28 Nov: Montevideo PO'd; San Antonio and Miami with
  // no PO, 23 and 32 days from it, on OBP by 5 and 7 Dec.
  const j = classifyAll([az('2027-02-15', '2026-11-23', 'JRHOPO09413'), az('2027-03-10', '2027-01-05'), az('2027-01-14', '2027-01-07'), az('2027-03-29', '2027-03-19')], today);
  assert.ok(!j.some((r) => r.state === 'skippable'), `no Azamara loading is ever "skippable": ${j.map((r) => `${r.loading_delivery_date}:${r.state}`).join(' ')}`);
  assert.deepEqual(actionable(j).map((r) => r.loading_delivery_date).sort(), ['2027-01-14', '2027-03-10'], 'both no-PO loadings on OBP by this week are due now');
  assert.equal(j.find((r) => r.loading_delivery_date === '2027-03-29').state, 'upcoming');
  console.log('ok - due: an Azamara loading with no PO is never skipped for sitting near a PO\'d one');
}

// ---- email.js: a date that is not a date does not kill the send ----
{
  const f = { ship: 'Vision', item: 'TN634K BLACK TONER', description: 'TN634K BLACK TONER', on_hand: 1, rate: 5, stockout: '2027-01-03',
    next_loading: null, arrive_first: null, order_due: '1/4/2027', order_place_by: null, order_lands: '2027-02-10', on_order: 0, cover_to: null,
    cycle_days: 30, add_qty: 8, add_basis: '5 used in 30 days + 3 spare', has_schedule: true };
  const h = renderWeekly([], [], T, { runsOut: [f], audience: 'ship', ship: 'Vision', gaps: [], deliveries: [], schedules: [] });
  assert.match(h, /DATE NOT READ/, 'the tile says the date was not read');
  assert.match(h, /1\/4\/2027/, 'and shows the value as it came');
  console.log('ok - email: a non-ISO order date renders a "not read" tile instead of throwing');
}

// ---- email.js: a ship whose schedule has ended still gets its next six months from in-transit ----
{
  const all = [{ ship: 'Navigator', voyage: 'N1', mot: 'HOTEL BIWEEKLY HOTEL', due_date: '2026-09-01', loading_delivery_date: '2026-10-01', loading_port: 'MIAMI', po_state: '', date_changed: 0, days_to_due: -118, order_lines: 0, state: 'past' }];
  const deliveries = [{ ship: 'Navigator', date: '2027-01-06' }, { ship: 'Navigator', date: '2027-02-03' }, { ship: 'Navigator', date: '2027-04-20' }];
  const gaps = [{ ship: 'Navigator', gap_days: 76, after_delivery: '2027-02-03', next_delivery: '2027-04-20', own_interval: 28 }];
  const h = renderWeekly([], all, T, { audience: 'ship', ship: 'Navigator', gaps, runsOut: [], schedules: [{ ship: 'Navigator', status: 'stale', last_due: '2026-09-01' }], deliveries });
  assert.match(h, /next six months/i, 'the six-month section is drawn from the open orders');
  assert.match(h, /A long wait between deliveries/, 'beside the gap the same deliveries produced');
  console.log('ok - email: one expired schedule row no longer hides a ship\'s in-transit months');
}

// ---- email.js: one grid row per ship however the sources spell it ----
{
  const all = [
    { ship: 'Allure of the Seas', voyage: 'A1', mot: 'HOTEL BIWEEKLY HOTEL', due_date: '2027-01-20', loading_delivery_date: '2027-02-03', loading_port: 'MIAMI', po_state: '', date_changed: 0, days_to_due: 23, order_lines: 5, state: 'ORDERED' },
    { ship: 'Allure', voyage: 'A2', mot: 'HOTEL BIWEEKLY HOTEL', due_date: '2027-02-17', loading_delivery_date: '2027-03-03', loading_port: 'MIAMI', po_state: '', date_changed: 0, days_to_due: 51, order_lines: 0, state: 'DUE NOW' }];
  const g = renderWeekly([], all, T, { audience: 'ship', ship: 'Allure of the Seas', gaps: [], runsOut: [], schedules: [], deliveries: [] });
  const grid = g.slice(g.indexOf('Your next six months'));
  const rows = (grid.match(/<tr>(<td align="center"[\s\S]*?)<\/tr>/g) || []).length;
  assert.equal(rows, 1, `one row for Allure, not one per spelling: ${rows}`);
  console.log('ok - email: the coverage grid groups by normalised ship name');
}

// ---- email.js: month labels are UTC like the keys beside them ----
{
  const code = `
    import { renderWeekly } from '${new URL('../src/lib/email.js', import.meta.url).href}';
    const all = [{ ship: 'Vision', voyage: 'V1', mot: 'HOTEL BIWEEKLY HOTEL', due_date: '2027-01-20', loading_delivery_date: '2027-02-03', loading_port: 'MIAMI', po_state: '', date_changed: 0, days_to_due: 23, order_lines: 5, state: 'ORDERED' },
      { ship: 'Vision', voyage: 'V2', mot: 'HOTEL BIWEEKLY HOTEL', due_date: '2027-03-20', loading_delivery_date: '2027-04-03', loading_port: 'MIAMI', po_state: '', date_changed: 0, days_to_due: 80, order_lines: 0, state: 'DUE NOW' }];
    const h = renderWeekly([], all, '2026-12-28', { audience: 'ship', ship: 'Vision', gaps: [], runsOut: [], schedules: [], deliveries: [] });
    console.log([...h.matchAll(/<th[^>]*>([A-Z]{3})(?:<span[^>]*> '(\\d\\d)<\\/span>)?<\\/th>/g)].map((m) => m[1]).join(' '));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TZ: 'America/New_York' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'DEC JAN FEB MAR APR MAY', `west of Greenwich the header still reads from December: ${r.stdout.trim()}`);
  console.log('ok - email: the six-month header reads the same in New York as in UTC');
}

// ---- quantity.js: the colour rule reads press toner, not the floor models' ----
{
  const mfdOnly = analyseOrder({ ship: 'Quest', loading_delivery_date: '2027-01-14', lines: [{ description: 'TN324K BLACK TONER', qty: 2 }, { description: 'TN324C CYAN TONER', qty: 2 }], azamara: true });
  assert.deepEqual(mfdOnly, [], `an MFD top-up of two colours is not a press missing two: ${JSON.stringify(mfdOnly)}`);
  const hidden = analyseOrder({ ship: 'Quest', loading_delivery_date: '2027-01-14', lines: [
    { description: 'TN619C CYAN TONER', qty: 4 }, { description: 'TN619M MAGENTA TONER', qty: 4 }, { description: 'TN619Y YELLOW TONER', qty: 4 },
    { description: 'TNP75 BLACK TONER BH 5000i (YIELD: 20K)', qty: 1 }], on_hand: { black: 0, cyan: 9, magenta: 9, yellow: 9 } });
  const mc = hidden.find((f) => f.code === 'MISSING_COLOUR');
  assert.ok(mc && /not black/.test(mc.detail) && /none on board/.test(mc.detail), `the MFD black does not stand in for the press's TN634K: ${JSON.stringify(hidden)}`);
  assert.equal(colourOf('TONER TN324BK'), 'black', 'a BK suffix is black');
  console.log('ok - quantity: MFD toner is left out of the press colour rule, both ways round');
}

// ---- azamaraMls.js: dates that are not dates, fills that are not fonts, the brand before the name ----
{
  assert.equal(toIso('18/12/2026'), null, 'a month of 18 is not a date');
  assert.equal(toIso('2/30/2026'), null, '30 Feb is not a date');
  assert.equal(toIso('2026-13-01'), null);
  assert.equal(toIso('10/2/2026 12:00:00 AM'), '2026-10-02', 'a time after the date is dropped');
  assert.equal(toIso('10/2/2026'), '2026-10-02');
  assert.equal(toIso('2-Oct-26'), '2026-10-02');
  const head = '<tr><td>SHIP</td><td>DELIVERY DATE TO BWS</td><td>PORT</td><td>COUNTRY</td><td>SHIP LOAD DATE</td><td>MONTH</td><td>PO NUMBER</td></tr>';
  const cells = rowsFromHtml(`<table>${head}<tr><td>Journey</td><td style="background-color:#FF0000">11/16/2026</td><td>Miami</td><td>USA</td><td style="color:#FF0000">12/5/2026</td><td>Nov</td><td bgcolor="#C6EFCE">PO1</td></tr></table>`);
  assert.equal(cells[1][1].red, false, 'a red FILL is not a red font');
  assert.equal(cells[1][4].red, true, 'a red font is');
  assert.equal(cells[1][6].green, true, 'a bgcolor= fill is read as green');
  const rows = parseAzamaraRows(cells);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].po_state, 'confirmed');
  assert.equal(rows[0].date_changed, 1, 'the load date moved (red font), the BWS date did not (red fill)');
  const branded = parseAzamaraRows(rowsFromHtml(`<table>${head}<tr><td>Azamara Journey</td><td>11/16/2026</td><td>Miami</td><td>USA</td><td>12/5/2026</td><td>Nov</td><td></td></tr></table>`));
  assert.equal(branded.length, 1, '"Azamara Journey" is Journey');
  assert.equal(branded[0].ship, 'Journey');
  const none = parseAzamaraRows(rowsFromHtml(`<table>${head}<tr><td>Quest</td><td>November</td><td>Miami</td><td>USA</td><td>12/18/2026</td><td>Dec</td><td></td></tr><tr><td>Onward</td><td>10/6/2026</td><td>Rome</td><td>Italy</td><td>12/22/2026</td><td>cancelled</td><td></td></tr></table>`));
  assert.equal(none.length, 0);
  assert.equal(none.undated.length, 1, 'with no sheet picked, the undated row is still named');
  assert.equal(none.cancelled.length, 1, 'and the cancelled one');
  console.log('ok - azamara: invalid dates are "a word", fills are not fonts, the brand prefix is dropped, a refusal names what it skipped');
}

// ---- mime.js: quoted-printable is bytes in the part's charset; names as mailers write them ----
{
  const B = '_000_qp_';
  const html = '<table><tr><td>SHIP</td><td>DELIVERY DATE TO BWS</td><td>PORT</td><td>COUNTRY</td><td>SHIP LOAD DATE</td><td>MONTH</td><td>PO NUMBER</td></tr>' +
    '<tr><td>Journey=C2=A0</td><td>11/16/2026</td><td>Rome =E2=80=93 Civitavecchia</td><td>Italy</td><td>12/5/2026</td><td>Nov</td><td>PO1</td></tr></table>';
  const raw = `From: Ray.Guerra@dg3.com\r\nSubject: Azamara MLS\r\nContent-Type: multipart/mixed; boundary="${B}"\r\n\r\n` +
    `--${B}\r\nContent-Type: text/html; charset="utf-8"\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n${html}\r\n` +
    `--${B}\r\nContent-Type: application/octet-stream\r\nContent-Disposition: attachment;\r\n filename="=?utf-8?B?QXphbWFyYSBNTFMg4oCTIDIwMjUueGxzeA==?="\r\nContent-Transfer-Encoding: base64\r\n\r\nUEsDBA==\r\n` +
    `--${B}\r\nContent-Type: application/octet-stream\r\nContent-Disposition: attachment; filename*=utf-8''Azamara%20MLS%20%E2%80%93%202026.xlsx\r\nContent-Transfer-Encoding: base64\r\n\r\nUEsDBA==\r\n` +
    `--${B}\r\nContent-Type: text/plain; name="onboardinventory.csv"\r\nContent-Disposition: inline\r\n\r\nShipName,Quantity\r\nAllure,4\r\n` +
    `--${B}--\r\n`;
  const rows = parseAzamaraRows(rowsFromHtml(htmlPartOf(raw)));
  assert.equal(rows.length, 1, 'Journey plus a non-breaking space is Journey');
  assert.equal(rows[0].loading_port, 'Rome \u2013 Civitavecchia', `the en dash survives: ${JSON.stringify(rows[0].loading_port)}`);
  const names = attachmentsOf(raw).map((a) => a.filename);
  assert.deepEqual(names, ['Azamara MLS \u2013 2025.xlsx', 'Azamara MLS \u2013 2026.xlsx', 'onboardinventory.csv'], JSON.stringify(names));
  console.log('ok - mime: UTF-8 quoted-printable, RFC 2047 and RFC 2231 names, and a named inline text part all read');
}

// ---- fallback.js: three deliveries can show a skipped loading ----
{
  const d = (ship, ...dates) => dates.map((date) => ({ ship, date }));
  assert.equal(gapFindings(d('Skip', '2027-01-07', '2027-02-04', '2027-04-01'), T).length, 1, '28 then 56 days: one loading skipped');
  assert.equal(gapFindings(d('Even', '2027-01-07', '2027-02-04', '2027-03-04'), T).length, 0, '28 then 28: nothing');
  console.log('ok - fallback: with two gaps the shorter is the ship\'s own interval');
}

// ---- anomaly.js: a negative count needs no history ----
{
  const v = judgeSeries([{ date: '2026-12-01', value: 5 }, { date: '2026-12-02', value: 5 }, { date: '2026-12-03', value: -2 }]);
  assert.equal(v.verdict, 'impossible', JSON.stringify(v));
  console.log('ok - anomaly: -2 with two points behind it is impossible, not "no baseline"');
}

// ---- scheduleStatus.js: rows with no due date are not an ended schedule ----
{
  const out = judgeShips({ ships: [{ ship: 'Icon', address: 'ic@rccl.com' }], schedule: [{ ship: 'Icon', upcoming: 0, last_due: null }], attempts: [
    { sender: 'ic@rccl.com', ts: '2026-12-20 10:00:00', note: '1 spreadsheet(s) \u2014 Icon Ordering Schedule.xlsx \u2192 Icon (via filename): 30 DG3 orders (12 upcoming) from 900 rows' },
  ], today: T });
  assert.notEqual(out[0].status, STATUS.STALE, out[0].detail);
  assert.equal(out[0].status, STATUS.UNREADABLE);
  assert.ok(!/has ended/.test(CREW_LINE[out[0].status]), 'the crew is not told their schedule ended');
  console.log('ok - schedule status: no readable due date is unreadable, not stale');
}

// ---- runway.js: the quantity is planned on the exact rate; a missing month is not one month ----
{
  const rate = 7 / 6; // six months of floor-model counts
  const f = runsOutFirst({ ship: 'Quest', item: 'TN324BK BLACK TONER', onHand: 1, rate, arrivals: [], today: T, nextLoading: null, orderLands: '2027-01-01', orderUntil: '2027-02-21' });
  assert.equal(f.rate, 1.2, 'read as 1.2');
  assert.equal(f.rate_exact, rate, 'planned on 7/6');
  const q = withQuantity({ ...f, description: 'TN324BK BLACK TONER' }, { brand: 'Azamara', parQty: 0, due: '2026-12-30', lands: '2027-01-01', until: '2027-02-21', coming: 0, today: T, arrivals: [] });
  assert.equal(q.add_qty, 2, `51 days at 7/6 a month is 2, not 3: ${q.add_basis}`);
  const used = monthlyUsage([{ month: '2026-08', on_hand: 20, receipts: 0 }, { month: '2026-10', on_hand: 4, receipts: 8 }], '2026-12');
  assert.deepEqual(used, [], `August to October is not one month: ${JSON.stringify(used)}`);
  console.log('ok - runway: quantities use the unrounded rate; monthlyUsage skips across a missing month');
}

// ---- obpCsv.js: a clicks file with a space in its name is routed ----
{
  assert.ok(isObpCsvMail('clicks report.csv'), 'the router and the reader agree');
  assert.ok(isObpCsvMail('Azamara MLS.xlsx, clicks.csv'));
  assert.ok(!isObpCsvMail('Azamara MLS.xlsx'));
  console.log('ok - obp csv: a clicks file named with a space reaches its reader');
}

console.log('ok - audit 28 Dec 2026 (pure): every proven fault stays fixed');
