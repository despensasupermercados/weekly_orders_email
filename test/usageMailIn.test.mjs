// node test/usageMailIn.test.mjs
//
// RAY'S USAGE EXPORT BY MAIL. Miguel, 28 Dec 2026: "call use usage@cims.work
// .. wire it all". Until then a session loaded the export by hand, and
// October's and November's were never loaded; on 28 Dec the email told Eclipse
// to add 11 magenta toners it did not need (RAY-LOGIC.md 6g). This drives the
// real email() handler with a raw MIME mail carrying real xlsx workbooks and a
// fake D1 that serves the month-open counts.
//
// Pinned: a complete month loads as 'ray-export' for the month whose 1st-after
// count its Endings equal (no month in the file name needed); a month in
// progress writes nothing and is logged REFUSED; two months matching equally
// are refused; a workbook that is not the export (the MLS) is not swallowed.

import assert from 'node:assert';
import * as XLSX from 'xlsx';
process.emitWarning = () => {};
const worker = (await import('../src/index.js')).default;

const HEAD = ['Part/Supply Number', 'Description', 'Beginning Inventory', 'Inventory Additions', 'Ending Inventory', 'Usage / Consumption'];
// Two ships, six consumables each and a roller; counts distinct per ship and per month.
const ITEMS = ['TN619C CYAN TONER', 'TN619M MAGENTA TONER', 'TN619Y YELLOW TONER', 'TN619K BLACK TONER', '20 LBS 8.5 x 11 DG3 PAPER', 'RADIANT WHITE', 'PAPER FEED ROLLER'];
const end = (ship, month, i) => (ship === 'Eclipse' ? 20 : 40) + i * 3 + (month === '2026-11' ? 1 : 0);
const sheetRows = (ship, month) => ITEMS.map((d, i) => [`P${i}`, d, 30, 5, end(ship, month, i), 35 - end(ship, month, i)]);
const open = (ship, month) => ITEMS.map((d, i) => ({ ship, part_number: `P${i}`, on_hand: end(ship, month, i) }));
// Month-opens on file: 1 Dec closes November, 1 Nov closes October.
const OPENS = {
  '2026-12-01': [...open('Eclipse', '2026-11'), ...open('Infinity', '2026-11')],
  '2026-11-01': [...open('Eclipse', '2026-10'), ...open('Infinity', '2026-10')],
};

const xlsx = (sheets) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Summary']]), 'Summary');
  for (const [code, rows, head = HEAD] of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([head, ...rows]), code);
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
};
function message(files, subject = 'OBP usage') {
  const parts = files.map(([name, bytes]) => [
    '--B1',
    `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet; name="${name}"`,
    `Content-Disposition: attachment; filename="${name}"`,
    'Content-Transfer-Encoding: base64', '',
    Buffer.from(bytes).toString('base64').replace(/(.{76})/g, '$1\r\n'),
  ].join('\r\n'));
  const raw = ['From: Jonathan.Alonzo@dg3.com', `Subject: ${subject}`, 'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="B1"', '', '--B1',
    'Content-Type: text/html; charset=utf-8', '', '<p>Attached.</p>', ...parts, '--B1--', ''].join('\r\n');
  const b = new TextEncoder().encode(raw);
  return { from: 'Jonathan.Alonzo@dg3.com', headers: new Map([['subject', subject]]),
    raw: new ReadableStream({ start(c) { c.enqueue(b); c.close(); } }) };
}
function fakeHon(opens = OPENS) {
  const notes = []; const batches = [];
  const hon = {
    prepare(s) {
      const st = { s, args: [], bind(...a) { st.args = a; return st; },
        async run() { if (/INSERT INTO ingest_log/.test(s)) notes.push(st.args[2]); return { meta: { changes: 1 } }; },
        async all() {
          if (/SELECT DISTINCT substr\(snapshot_date, 1, 7\) \|\| '-01' snapshot_date FROM weekly_obp_month_open/.test(s)) {
            return { results: Object.keys(opens).sort().reverse().slice(0, st.args[0]).map((d) => ({ snapshot_date: d })) };
          }
          if (/FROM weekly_obp_month_open WHERE substr\(snapshot_date, 1, 7\) = substr\(\?1, 1, 7\)/.test(s)) return { results: opens[st.args[0]] || [] };
          return { results: [] };
        },
        async first() { return null; } };
      return st;
    },
    async batch(stmts) { batches.push(stmts.map((x) => x.s)); },
  };
  return { hon, notes, batches };
}

// A complete November export, named nothing like November: loads as 2026-11.
{
  const { hon, notes, batches } = fakeHon();
  await worker.email(message([['Celebrity OBP.xlsx', xlsx([['EC', sheetRows('Eclipse', '2026-11')], ['IN', sheetRows('Infinity', '2026-11')]])]]), { HON: hon });
  assert.equal(batches.length, 1, `one atomic write: ${notes.join(' || ')}`);
  const sql = batches[0].join('\n');
  assert.match(sql, /^INSERT OR REPLACE INTO weekly_obp_consumption/);
  assert.equal((sql.match(/'2026-11'/g) || []).length, 12, 'six consumables per ship, the roller left out, all November');
  assert.ok(!/ROLLER/.test(sql), 'not a consumable');
  assert.ok(/\('Eclipse','P1','TN619M MAGENTA TONER','2026-11',30,5,24,11,'ray-export'\)/.test(sql), `Eclipse magenta row as Ray wrote it: ${sql.slice(0, 400)}`);
  const note = notes.find((n) => /^Usage export: /.test(n));
  assert.ok(note, `logged: ${notes.join(' || ')}`);
  assert.match(note, /^Usage export: 2026-11 loaded, 12 rows for 2 ships \(2 of 2 sheets matched the 2026-12-01 count\) \| files: Celebrity OBP\.xlsx/);
}

// October's export: its Endings are the 1 Nov count, so it loads as October.
{
  const { hon, notes, batches } = fakeHon();
  await worker.email(message([['Nov start OBP.xlsx', xlsx([['EC', sheetRows('Eclipse', '2026-10')], ['IN', sheetRows('Infinity', '2026-10')]])]]), { HON: hon });
  assert.equal(batches.length, 1);
  assert.match(batches[0][0], /'2026-10'/);
  assert.ok(!/'2026-11'/.test(batches[0][0]), 'the file name says Nov; the counts say October');
  assert.match(notes.find((n) => /^Usage export: /.test(n)), /2026-10 loaded/);
}

// A month in progress (14 Oct 2026, "Nov start OBP.xlsx" was 1-14 October):
// its Endings equal no month-open. Nothing written, logged REFUSED.
{
  const { hon, notes, batches } = fakeHon();
  const mid = sheetRows('Eclipse', '2026-11').map((r) => [r[0], r[1], r[2], r[3], r[4] + 7, r[5] - 7]);
  await worker.email(message([['Celebrity OBP.xlsx', xlsx([['EC', mid]])]]), { HON: hon });
  assert.equal(batches.length, 0, 'nothing written');
  const note = notes.find((n) => /^Usage export REFUSED: /.test(n));
  assert.ok(note, `refused and logged: ${notes.join(' || ')}`);
  assert.match(note, /matches none of the month-opens 2026-12-01, 2026-11-01/);
  assert.ok(!notes.some((n) => /not an Azamara MLS/.test(n)), 'handled as the export, not passed on to the MLS path');
}

// Two month-opens with the same counts: the month cannot be told. Refused.
{
  const same = { '2026-12-01': OPENS['2026-12-01'], '2026-11-01': OPENS['2026-12-01'] };
  const { hon, notes, batches } = fakeHon(same);
  await worker.email(message([['Celebrity OBP.xlsx', xlsx([['EC', sheetRows('Eclipse', '2026-11')]])]]), { HON: hon });
  assert.equal(batches.length, 0);
  assert.match(notes.find((n) => /REFUSED/.test(n)), /matches 2026-11 and 2026-10 equally/);
}

// Two months both clear the bar, one on more rows: the closer match wins. An
// older month-open missing a row per ship still maps both sheets, on fewer
// Endings; November (the 1 Dec count, every row) is the month.
{
  const thinner = OPENS['2026-12-01'].filter((r) => r.part_number !== 'P6');
  const { hon, notes, batches } = fakeHon({ '2026-12-01': OPENS['2026-12-01'], '2026-11-01': thinner });
  await worker.email(message([['Celebrity OBP.xlsx', xlsx([['EC', sheetRows('Eclipse', '2026-11')], ['IN', sheetRows('Infinity', '2026-11')]])]]), { HON: hon });
  assert.equal(batches.length, 1, notes.join(' || '));
  assert.match(batches[0][0], /'2026-11'/, 'the month-open the Endings match on most rows');
  assert.ok(!/'2026-10'/.test(batches[0][0]));
}

// No month-open on file at all: refused, not thrown.
{
  const { hon, notes, batches } = fakeHon({});
  await worker.email(message([['Celebrity OBP.xlsx', xlsx([['EC', sheetRows('Eclipse', '2026-11')]])]]), { HON: hon });
  assert.equal(batches.length, 0);
  assert.match(notes.find((n) => /REFUSED/.test(n)), /no month-open count on file/);
}

// A workbook without Ray's six headers is not the export: it goes on to the
// MLS test. This one carries the SHIP + DELIVERY DATE TO BWS columns under a
// name that says nothing, so since 28 Dec 2026 it IS the MLS by content - and
// with no Ship Load Date on its one row it is refused as one, not ignored.
{
  const { hon, notes, batches } = fakeHon();
  const other = xlsx([['MLS', [['Quest', '12/8/2026']], ['SHIP', 'DELIVERY DATE TO BWS']]]);
  await worker.email(message([['Fleet list.xlsx', other]], 'Fleet list'), { HON: hon });
  assert.equal(batches.length, 0);
  assert.ok(!notes.some((n) => /^Usage export/.test(n)), `not taken as the export: ${notes.join(' || ')}`);
  assert.ok(notes.some((n) => /^Azamara MLS REFUSED: parsed 1 rows, 0 with a loading date/.test(n)), `read as the MLS by its columns: ${notes.join(' || ')}`);
}

// A workbook with neither set of headers is nobody's file: ignored and logged.
{
  const { hon, notes, batches } = fakeHon();
  const other = xlsx([['Sheet1', [['Quest', 4]], ['Ship', 'Qty']]]);
  await worker.email(message([['Fleet list.xlsx', other]], 'Fleet list'), { HON: hon });
  assert.equal(batches.length, 0);
  assert.ok(notes.some((n) => /^not an Azamara MLS, ignored/.test(n)), `ignored: ${notes.join(' || ')}`);
}

console.log('ok - usage mail-in: a complete month loads by its counts, a month in progress or an ambiguous month writes nothing and is logged REFUSED, other workbooks pass through');
