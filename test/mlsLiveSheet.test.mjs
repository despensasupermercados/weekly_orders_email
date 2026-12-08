// node test/mlsLiveSheet.test.mjs
//
// RAY'S REAL WORKBOOK. "Azamara MLS 2025.xlsx", attached to his 23 Nov 2026
// email to Azamara ops, has eleven sheets: 2023 drafts first ("Sheet1",
// "Plan"), the live schedule ("2026"), then order logs. The live sheet's
// header takes two rows (Month and PO Number sit under the first). Read as one
// stream, the parser took the first sheet's header for every sheet: every
// order read "no PO", the 2023 drafts and the order log ("Orders", a voyage
// code read as a port) were rows, and a "cancelled" loading was a container.
// Jonathan Alonzo, 24 Nov: Journey's November due date "is listed as November
// 30 in CIMS, MLS shows November 23". The live sheet says 23 Nov; the copy on
// file, from 16 Sep, said 30 Nov.
// The rows below are copied from that workbook (Excel serials as dates).

import assert from 'node:assert';
import * as XLSX from 'xlsx';
import { rowsFromWorkbook, parseAzamaraRows } from '../src/lib/azamaraMls.js';

const d = (s) => new Date(Date.UTC(1899, 11, 30) + s * 86400000);
const wb = XLSX.utils.book_new();
const add = (name, aoa) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa, { cellDates: true }), name);
const HEAD = (bws) => ['Ship', bws, 'Port', 'Country', 'Day ', 'Ship Load Date'];
add('Sheet1', [['MIA CONT Orders'], HEAD('Delivery date to BWS / TG'),
  ['Journey', d(45094), 'Amsterdam', 'Netherlands', 'Thu', d(45155)],
  ['Quest', d(45323), 'Cadiz', 'Spain', d(45384), d(45384)]]);
add('Plan', [['MIA CONT Orders'], HEAD('Delivery date to BWS / TG'),
  ['', '', '', '', '', '', '', 'Requested', 'PO Number'],
  ['Journey', d(45181), 'Dubai', 'UAE', 'Sun', d(45242), '', 'Nov', 'JRHOPO04110 ']]);
add('2026', [['MLS'], HEAD('Delivery date to BWS'),
  ['', '', '', '', '', '', '', 'Month', 'PO Number', 'PO Number'],
  ['Journey', d(45182), 'Dubai', 'UAE', 'Sun', d(45250), '', 'Nov', 'JRHOPO04110 ', 'JRHOPO04318'],
  ['Journey', d(45503), 'Athens (Piraeus)', '', 'Thu', d(45589), '', 'cancelled'],
  ['Journey', d(46342), 'San Juan', 'Puerto Rico', '', d(46361), '', 'Dec', 'JRHOPO09412'],
  ['Journey', d(46394), 'Miami', 'USA', '', d(46401), '', 'Jan'],
  ['Journey', d(46349), 'Montevideo', 'Uruguay', '', d(46433), '', 'Feb', 'JRHOPO09413'],
  ['Journey', 'November', 'Venice', 'Italy', '', d(46512), '', 'May'],
  ['Onward', d(46359), 'Lisbon', 'Portugal', '', d(46423), '', 'Feb', 'ONHOPO09486'],
  ['Onward', d(46402), 'Barcelona', 'Spain', '', d(46458), '', 'Mar/Apr'],
  ['Onward', 'October', 'Barcelona', 'Spain', '', d(46546), '', 'Jun'],
  ['Quest', d(46353), 'Miami', 'USA', '', d(46364), '', 'Dec', 'cancelled'],
  ['Quest', d(46364), 'Miami', 'USA', '', d(46374), '', 'Dec ', 'QSHOPO09482']]);
add('Orders', [['Ship', 'order date', 'voyage', 'delivery', 'onboard', 'items', 'creator', 'notes', '', 'PO'],
  ['Journey', d(45154), 'JR0009', d(45221), d(45312), 5, 'Ray Guerra', 'February Order', 'needed', 'JRHOPO04430']]);
add('BWS', [['Ship', 'Port', 'Country', 'Day ', 'Date', 'ETA', 'ETD', 'Mode', 'Vendor cutoff'],
  ['Azamara Journey', 'Venice (Fusina 3)', 'Italy', 'Fri', d(45779), 0.33, '', 'Dry container', d(45693)]]);
const bytes = new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));

const rows = parseAzamaraRows(rowsFromWorkbook(XLSX.read, XLSX.utils, bytes));
assert.equal(rows.sheet, '2026', 'the live sheet is the one whose loadings run latest');
assert.deepEqual(rows.ignoredSheets, ['Sheet1', 'Plan'], 'the 2023 drafts are named, not read');
assert.ok(!rows.some((r) => r.loading_port === 'JR0009'), 'the order log is not a schedule');

const key = (r) => `${r.ship} ${r.due_date} -> ${r.loading_delivery_date}`;
assert.deepEqual(rows.map(key), [
  'Journey 2023-09-13 -> 2023-11-20',
  'Journey 2026-11-16 -> 2026-12-05',
  'Journey 2027-01-07 -> 2027-01-14',
  'Journey 2026-11-23 -> 2027-02-15',
  'Onward 2026-12-03 -> 2027-02-05',
  'Onward 2027-01-15 -> 2027-03-12',
  'Quest 2026-12-08 -> 2026-12-18',
]);
const feb = rows.find((r) => r.loading_delivery_date === '2027-02-15');
assert.equal(feb.due_date, '2026-11-23', 'Journey Montevideo: BWS 23 Nov, as Jonathan read it');
assert.equal(feb.po_number, 'JRHOPO09413', 'the PO is on the row under the header, and is read');
assert.equal(feb.po_state, 'raised');
assert.equal(feb.month_label, 'Feb');
assert.equal(rows.find((r) => r.loading_delivery_date === '2027-01-14').po_state, 'none', 'no PO yet is still no PO');
assert.equal(rows.find((r) => r.due_date === '2023-09-13').po_number, 'JRHOPO04110', 'first PO column wins');

assert.equal(rows.cancelled.length, 2, 'Journey Athens and Quest Miami 8 Dec are cancelled, not loadings');
assert.ok(rows.cancelled.every((c) => /cancelled/i.test(c.row)));
assert.ok(!rows.some((r) => r.ship === 'Quest' && r.loading_delivery_date === '2026-12-08'));

assert.deepEqual(rows.undated.map((u) => `${u.ship} ${u.bws} ${u.loading_delivery_date}`), [
  'Journey November 2027-05-05',
  'Onward October 2027-06-08',
], 'a month written where the BWS date belongs is named, never turned into a date');

// A one-sheet, one-row-header file (the shape the first tests pinned) still reads.
const one = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(one, XLSX.utils.aoa_to_sheet([
  ['SHIP', 'DELIVERY DATE TO BWS', 'PORT', 'COUNTRY', 'SHIP LOAD DATE', '', 'MONTH', 'PO NUMBER'],
  ['Quest', '12/8/2026', 'Miami', 'USA', '12/18/2026', '', 'December', 'PO-4411'],
]), 'MLS');
const r1 = parseAzamaraRows(rowsFromWorkbook(XLSX.read, XLSX.utils, new Uint8Array(XLSX.write(one, { type: 'array', bookType: 'xlsx' }))));
assert.equal(r1.length, 1);
assert.equal(r1.sheet, 'MLS');
assert.deepEqual(r1.ignoredSheets, []);
assert.equal(r1[0].po_number, 'PO-4411');

// A PARTIAL COPY AFTER THE LIVE SHEET DOES NOT REPLACE IT. Same last loading
// (a tie): the sheet with more rows is the schedule. Until 8 Dec 2026 the later
// sheet won the tie and one ship's rows would have replaced the fleet's.
const tie = XLSX.utils.book_new();
const TIE_HEAD = ['Ship', 'Delivery date to BWS', 'Port', 'Country', 'Ship Load Date', 'Month', 'PO Number'];
XLSX.utils.book_append_sheet(tie, XLSX.utils.aoa_to_sheet([TIE_HEAD,
  ['Journey', '11/23/2026', 'Montevideo', 'Uruguay', '2/15/2027', 'Feb', 'JRHOPO09413'],
  ['Onward', '1/15/2027', 'Barcelona', 'Spain', '3/12/2027', 'Mar', ''],
  ['Quest', '12/18/2026', 'Miami', 'USA', '1/5/2027', 'Jan', 'QSHOPO09482']]), '2026');
XLSX.utils.book_append_sheet(tie, XLSX.utils.aoa_to_sheet([TIE_HEAD,
  ['Onward', '1/15/2027', 'Barcelona', 'Spain', '3/12/2027', 'Mar', '']]), 'Onward copy');
const rt = parseAzamaraRows(rowsFromWorkbook(XLSX.read, XLSX.utils, new Uint8Array(XLSX.write(tie, { type: 'array', bookType: 'xlsx' }))));
assert.equal(rt.sheet, '2026', 'a tie on the last loading goes to the sheet with more rows');
assert.equal(rt.length, 3);
assert.deepEqual(rt.ignoredSheets, ['Onward copy']);

console.log('ok - Azamara MLS live sheet: each sheet read with its own two-row header, only the live sheet used (a tie goes to the fuller sheet), PO read, cancelled loadings skipped, a word for a date named');
