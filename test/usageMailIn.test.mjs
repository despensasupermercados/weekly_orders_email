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

// ---- A MONTH OLDER THAN THE MONTH-OPENS (30 Dec 2026) -------------------------
// Jonathan sent January 2026 on 30 Dec; the Worker held month-opens for 1 Oct,
// 1 Nov and 1 Dec only and refused three correct files (ingest_log 4673). The
// month-end counts cims-hon keeps (consumption_snapshot) now serve the months
// the month-opens do not, matched on consumables only. These run the real SQL
// on a real SQLite: the guards that matter are in the WHERE clause.
{
  const { DatabaseSync } = await import('node:sqlite');
  const thisMonth = new Date().toISOString().slice(0, 7);
  const back = (n) => { const [y, m] = thisMonth.split('-').map(Number); const i = y * 12 + (m - 1) - n; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`; };
  const M1 = back(8), M2 = back(9);            // two older months, inside the window
  const TOO_OLD = back(16);                    // outside HISTORY_MONTHS (15)
  // Month-opens on file close back(1) and back(2), as on 30 Dec they closed Nov and Oct.
  const O1 = `${thisMonth}-01`, O2 = `${back(1)}-01`;
  // An older month's counts: far from any month-open's, distinct per month and ship.
  const endH = (ship, month, i) => (ship === 'Eclipse' ? 120 : 160) + i * 3 + (month === M1 ? 0 : 11);
  const rowsH = (ship, month) => ITEMS.map((d, i) => [`P${i}`, d, 30, 5, endH(ship, month, i), 9 + i]);

  function real({ history = {}, opens = { [O1]: ['2026-11'], [O2]: ['2026-10'] } } = {}) {
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE ingest_log (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, source TEXT, sender TEXT, had_attachment INTEGER, note TEXT);
      CREATE TABLE weekly_obp_month_open (ship TEXT NOT NULL, part_number TEXT NOT NULL, description TEXT, on_hand REAL, update_date TEXT, snapshot_date TEXT NOT NULL, PRIMARY KEY (ship, part_number, snapshot_date));
      CREATE TABLE consumption_snapshot (ship TEXT NOT NULL, part_number TEXT NOT NULL, month TEXT NOT NULL, on_hand REAL, receipts REAL, source TEXT, opening REAL, PRIMARY KEY (ship, part_number, month));
      CREATE TABLE weekly_obp_consumption (ship TEXT NOT NULL, part_number TEXT NOT NULL, description TEXT, month TEXT NOT NULL, begin_qty REAL, additions REAL, end_qty REAL, usage REAL NOT NULL, source TEXT, loaded_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (ship, part_number, month));`);
    const o = db.prepare('INSERT INTO weekly_obp_month_open (ship, part_number, on_hand, snapshot_date) VALUES (?, ?, ?, ?)');
    for (const [date, [m]] of Object.entries(opens)) for (const ship of ['Eclipse', 'Infinity']) ITEMS.forEach((d, i) => o.run(ship, `P${i}`, end(ship, m, i), date));
    const h = db.prepare('INSERT INTO consumption_snapshot (ship, part_number, month, on_hand) VALUES (?, ?, ?, ?)');
    for (const [month, fn] of Object.entries(history)) for (const ship of ['Eclipse', 'Infinity']) ITEMS.forEach((d, i) => { const v = fn(ship, i); if (v !== undefined) h.run(ship, `P${i}`, month, v); });
    const seen = { history: 0 };
    const hon = {
      prepare(sql) {
        const binds = [];
        const st = { sql, bind(...a) { binds.push(...a); return st; },
          async all() { if (/FROM consumption_snapshot/.test(sql)) seen.history++; return { results: db.prepare(sql).all(...binds) }; },
          async first() { return db.prepare(sql).get(...binds) ?? null; },
          async run() { return db.prepare(sql).run(...binds); } };
        return st;
      },
      async batch(stmts) { db.exec('BEGIN'); try { for (const x of stmts) db.exec(x.sql); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } },
    };
    return { hon, seen,
      notes: () => db.prepare('SELECT note FROM ingest_log ORDER BY id').all().map((r) => r.note),
      written: () => db.prepare('SELECT ship, part_number, description, month, end_qty, usage, source FROM weekly_obp_consumption ORDER BY ship, part_number').all(),
      stock: () => db.prepare('SELECT ship, part_number, description, begin_qty, additions, end_qty, usage FROM weekly_obp_consumption ORDER BY ship, part_number').all() };
  }
  const both = (month, rows = rowsH) => xlsx([['EC', rows('Eclipse', month)], ['IN', rows('Infinity', month)]]);
  // The counts as cims-hon holds them: equal on every consumable, WRONG on the
  // roller (as the four developers are on 46 ships in the real January counts).
  const heldAs = (month) => (ship, i) => (i === 6 ? 999 : endH(ship, month, i));

  // H1. The older month loads, as that month, on its consumables.
  {
    const t = real({ history: { [M1]: heldAs(M1), [M2]: heldAs(M2) } });
    await worker.email(message([['Celebrity January.xlsx', both(M1)]]), { HON: t.hon });
    const w = t.written();
    assert.equal(w.length, 12, `six consumables per ship, written: ${t.notes().join(' || ')}`);
    assert.ok(w.every((r) => r.month === M1 && r.source === 'ray-export'), 'the month the counts say, as OBP\'s own figure');
    assert.ok(!w.some((r) => /ROLLER/.test(r.description)), 'the roller is not a consumable and is not written');
    assert.deepEqual(w.find((r) => r.ship === 'Eclipse' && r.part_number === 'P1'),
      { ship: 'Eclipse', part_number: 'P1', description: 'TN619M MAGENTA TONER', month: M1, end_qty: 123, usage: 10, source: 'ray-export' });
    assert.match(t.notes().find((n) => /^Usage export: /.test(n)),
      new RegExp(`^Usage export: ${M1} loaded, 12 rows for 2 ships \\(2 of 2 sheets matched the month-end count on file for ${M1}\\)`));
    assert.equal(t.seen.history, 1, 'one read of the month-end counts, however many months are tried');
  }

  // H2. Scored on every row, the same file is refused: the roller's count on
  // file is wrong and 6 of 7 is under MIN_SHARE. That is the rule the
  // month-opens keep, and why the month-end counts are matched on consumables.
  {
    const { buildLoad } = await import('../src/lib/rayExport.js');
    const counts = ['Eclipse', 'Infinity'].flatMap((ship) => ITEMS.map((d, i) => ({ ship, part_number: `P${i}`, on_hand: heldAs(M1)(ship, i) })));
    const wb = [{ file: 'a.xlsx', wb: XLSX.read(both(M1), { type: 'array' }) }];
    assert.match(buildLoad({ workbooks: wb, monthOpen: counts, month: M1, utils: XLSX.utils }).refused, /0 of 2 sheets match the month-open/);
    assert.equal(buildLoad({ workbooks: wb, monthOpen: counts, month: M1, utils: XLSX.utils, consumablesOnly: true }).rows, 12);
  }

  // H3. A part number OBP lists twice in a sheet (old paper and DG3 paper,
  // "8.5 x 11 / 99PRD75632" on 16 ships in January 2026) is held once in the
  // counts and is not scored. It is written once with BOTH ROWS ADDED (Miguel,
  // 31 Dec 2026: "Add both rows", Brain recXGoh35Bpe1XPsJ). Until 1 Jan 2027
  // the later row alone was written, which reads low in a month a ship still
  // draws down old paper. The row still balances; the description is the
  // later row's.
  {
    const OLD = ['P4', '20 LBS 8.5 x 11 PAPER', 6, 0, 4, 2];   // old paper: began 6, ended 4, used 2
    const twice = (ship, month) => { const r = rowsH(ship, month); r.splice(4, 0, OLD.slice()); return r; };
    const t = real({ history: { [M1]: heldAs(M1) } });
    await worker.email(message([['Celebrity January.xlsx', both(M1, twice)]]), { HON: t.hon });
    const w = t.written();
    assert.equal(w.length, 12, `loaded on the five rows that can be compared: ${t.notes().join(' || ')}`);
    const dg3 = rowsH('Eclipse', M1)[4];   // the DG3 paper row as the sheet has it
    const got = t.stock().find((r) => r.ship === 'Eclipse' && r.part_number === 'P4');
    assert.equal(got.description, '20 LBS 8.5 x 11 DG3 PAPER');
    assert.equal(dg3[5], 13, 'the fixture: the later row alone is 13');
    assert.equal(got.usage, 13 + 2, 'both rows added, not the later row alone');
    assert.equal(got.begin_qty, dg3[2] + 6); assert.equal(got.additions, dg3[3] + 0); assert.equal(got.end_qty, dg3[4] + 4);
    // The log counts what landed, and says what was added (January 2026 read "454 rows" for 438 written).
    assert.match(t.notes().find((n) => /^Usage export: /.test(n)), /loaded, 12 rows for 2 ships \(2 of 2 sheets matched[^)]*\); 2 more rows repeated a part number in their sheet, both rows added \| files:/);
  }
  // H3b. An earlier row of zeros adds nothing: the months on file on 1 Jan
  // 2027 (January, October, November 2026) do not change under the ruling.
  {
    const twice = (ship, month) => { const r = rowsH(ship, month); r.splice(4, 0, ['P4', '20 LBS 8.5 x 11 PAPER', 0, 0, 0, 0]); return r; };
    const t = real({ history: { [M1]: heldAs(M1) } });
    await worker.email(message([['Celebrity January.xlsx', both(M1, twice)]]), { HON: t.hon });
    const got = t.stock().find((r) => r.ship === 'Eclipse' && r.part_number === 'P4');
    const dg3 = rowsH('Eclipse', M1)[4];
    assert.deepEqual([got.begin_qty, got.additions, got.end_qty, got.usage], [dg3[2], dg3[3], dg3[4], dg3[5]]);
  }

  // H4. A month in progress matches no month-open and no month-end count.
  {
    const t = real({ history: { [M1]: heldAs(M1), [M2]: heldAs(M2) } });
    const mid = (ship, month) => rowsH(ship, month).map((r) => [r[0], r[1], r[2], r[3], r[4] + 7, r[5] - 7]);
    await worker.email(message([['Celebrity OBP.xlsx', both(M1, mid)]]), { HON: t.hon });
    assert.equal(t.written().length, 0, 'nothing written');
    const note = t.notes().find((n) => /^Usage export REFUSED: /.test(n));
    assert.ok(note.includes(`matches none of the month-opens ${O1}, ${O2} nor the month-end counts on file for ${M2} to ${M1}; closest `), note);
  }

  // H4b. MIN_SHARE holds on the consumables too: one Ending off in six is
  // 83%, under the bar, and the sheet does not map. (A real sheet has about
  // eight such rows, so one Ending off fails that sheet; nine sheets in ten
  // must still pass.)
  {
    const t = real({ history: { [M1]: heldAs(M1) } });
    const oneOff = (ship, month) => rowsH(ship, month).map((r, i) => (i === 0 ? [r[0], r[1], r[2], r[3], r[4] + 2, r[5]] : r));
    await worker.email(message([['Celebrity OBP.xlsx', both(M1, oneOff)]]), { HON: t.hon });
    assert.equal(t.written().length, 0, `5 of 6 is not a match: ${t.notes().join(' || ')}`);
    assert.match(t.notes().find((n) => /REFUSED/.test(n)), /matches none of the month-opens/);
  }

  // H5. Two older months holding the same counts: refused, never guessed.
  {
    const t = real({ history: { [M1]: heldAs(M1), [M2]: heldAs(M1) } });
    await worker.email(message([['Celebrity OBP.xlsx', both(M1)]]), { HON: t.hon });
    assert.equal(t.written().length, 0);
    assert.ok(t.notes().find((n) => /REFUSED/.test(n)).includes(`matches ${M1} and ${M2} equally`), t.notes().join(' || '));
  }

  // H6. A month a month-open matches never reaches the month-end counts.
  {
    const t = real({ history: { [M1]: heldAs(M1) } });
    await worker.email(message([['Celebrity OBP.xlsx', xlsx([['EC', sheetRows('Eclipse', '2026-11')], ['IN', sheetRows('Infinity', '2026-11')]])]]), { HON: t.hon });
    assert.equal(t.written().length, 12, t.notes().join(' || '));
    assert.equal(t.written()[0].month, back(1), 'the month the newest month-open closes');
    assert.equal(t.seen.history, 0, 'the month-end counts were not read');
    assert.match(t.notes().find((n) => /^Usage export: /.test(n)), new RegExp(`matched the ${O1} count`));
  }

  // H7. A month the month-opens cover keeps their test. Its file fails that
  // test (the roller is off, 6 of 7); the month-end count for the same month,
  // equal on every consumable, must not let it in by the side door.
  {
    const offRoller = (ship) => sheetRows(ship, '2026-11').map((r, i) => (i === 6 ? [r[0], r[1], r[2], r[3], r[4] + 50, r[5]] : r));
    const t = real({ history: { [back(1)]: (ship, i) => end(ship, '2026-11', i) } });
    await worker.email(message([['Celebrity OBP.xlsx', xlsx([['EC', offRoller('Eclipse')], ['IN', offRoller('Infinity')]])]]), { HON: t.hon });
    assert.equal(t.written().length, 0, `refused: ${t.notes().join(' || ')}`);
    assert.match(t.notes().find((n) => /REFUSED/.test(n)), /matches none of the month-opens/);
  }

  // H8. THIS MONTH'S COUNT IS NEVER TRIED. A month still running has no
  // month-end count; if one were written early, a file run the same day would
  // match it and part of a month would become the planning rate.
  {
    const t = real({ opens: {}, history: { [thisMonth]: heldAs(M1) } });
    await worker.email(message([['Celebrity OBP.xlsx', both(M1)]]), { HON: t.hon });
    assert.equal(t.written().length, 0, `a month in progress is never loaded: ${t.notes().join(' || ')}`);
    assert.match(t.notes().find((n) => /REFUSED/.test(n)), /no month-open count on file/);
  }

  // H9. A count older than the window is not tried.
  {
    const t = real({ history: { [TOO_OLD]: heldAs(M1) } });
    await worker.email(message([['Celebrity OBP.xlsx', both(M1)]]), { HON: t.hon });
    assert.equal(t.written().length, 0, t.notes().join(' || '));
  }

  // H10. The month-end counts cannot be read (the table is cims-hon's): the
  // refusal is the old one, it says why, and nothing throws.
  {
    const t = real({ history: { [M1]: heldAs(M1) } });
    const prepare = t.hon.prepare;
    t.hon.prepare = (sql) => { if (/FROM consumption_snapshot/.test(sql)) { const st = { bind: () => st, all: async () => { throw new Error('no such table: consumption_snapshot'); } }; return st; } return prepare(sql); };
    await worker.email(message([['Celebrity OBP.xlsx', both(M1)]]), { HON: t.hon });
    assert.equal(t.written().length, 0);
    const note = t.notes().find((n) => /^Usage export REFUSED: /.test(n));
    assert.match(note, /matches none of the month-opens .* \(the month-end counts could not be read: no such table: consumption_snapshot\); closest /);
  }

  // H11. ONE MONTH PER MAIL. Two files with the same ship's sheet are refused
  // by name before any month is tried, even when one of them would load alone.
  {
    const t = real({ history: { [M1]: heldAs(M1), [M2]: heldAs(M2) } });
    await worker.email(message([['Celebrity January.xlsx', both(M1)], ['Celebrity February.xlsx', both(M2)]]), { HON: t.hon });
    assert.equal(t.written().length, 0, 'neither month is written');
    const note = t.notes().find((n) => /^Usage export REFUSED: /.test(n));
    assert.ok(note.includes('two files carry the same ship sheets (EC in "Celebrity January.xlsx" and in "Celebrity February.xlsx")'), note);
    assert.equal(t.seen.history, 0, 'no month was tried');
  }
  // ... and three brand files of one month, no ship twice, still load together.
  {
    const t = real({ history: { [M1]: heldAs(M1) } });
    await worker.email(message([['Celebrity January.xlsx', xlsx([['EC', rowsH('Eclipse', M1)]])], ['Royal January.xlsx', xlsx([['IN', rowsH('Infinity', M1)]])]]), { HON: t.hon });
    assert.equal(t.written().length, 12, t.notes().join(' || '));
  }
}

console.log('ok - usage mail-in: a complete month loads by its counts, the newest from the month-opens and an older one from the month-end counts on consumables; a month in progress, an ambiguous month, this month, or two months in one mail writes nothing and is logged REFUSED; other workbooks pass through');
