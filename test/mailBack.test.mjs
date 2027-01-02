// node test/mailBack.test.mjs
//
// AFTER THE READ. Miguel, 28 Dec 2026: "if for whatever reason the worker does
// not read it .. send email back to the sender .. saying we can't read the
// file .. also .. save all the files in the cabinet". This drives the real
// email() handler with raw MIME and fakes for D1, cims-mailer and the-brain.
//
// Pinned: a refused file is answered to its sender, in plain words, once; a
// loaded file is not answered; every file sent to usage@ or azamara@ goes to
// the cabinet with its SHA-256, loaded or not, signature pictures left out;
// nobody outside REPLY_DOMAINS, no automatic sender and nothing past five a
// day is answered; a missing key or a refused upload is logged "Cabinet NOT
// FILED" and night check 8 reads it; nothing here can bounce a mail.

import assert from 'node:assert';
import { createHash } from 'node:crypto';
import * as XLSX from 'xlsx';
process.emitWarning = () => {};
const worker = (await import('../src/index.js')).default;
const { runWatchdog } = await import('../src/lib/watchdog.js');

const HEAD = ['Part/Supply Number', 'Description', 'Beginning Inventory', 'Inventory Additions', 'Ending Inventory', 'Usage / Consumption'];
const ITEMS = ['TN619C CYAN TONER', 'TN619M MAGENTA TONER', 'TN619Y YELLOW TONER', 'TN619K BLACK TONER', '20 LBS 8.5 x 11 DG3 PAPER', 'RADIANT WHITE'];
const end = (i) => 20 + i * 3 + 1;
const rowsNov = ITEMS.map((d, i) => [`P${i}`, d, 30, 5, end(i), 35 - end(i)]);
const OPENS = { '2026-12-01': ITEMS.map((d, i) => ({ ship: 'Eclipse', part_number: `P${i}`, on_hand: end(i) })) };

const xlsx = (rows, head = HEAD) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([head, ...rows]), 'EC');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
};
const GOOD = xlsx(rowsNov);
const MID = xlsx(rowsNov.map((r) => [r[0], r[1], r[2], r[3], r[4] + 7, r[5] - 7]));   // a month in progress
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);

function message(files, { from = 'Jonathan.Alonzo@dg3.com', to = 'usage@cims.work', subject = 'OBP usage November', extra = {} } = {}) {
  const parts = files.map(([name, bytes, type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']) => [
    '--B1', `Content-Type: ${type}; name="${name}"`, `Content-Disposition: attachment; filename="${name}"`,
    'Content-Transfer-Encoding: base64', '', Buffer.from(bytes).toString('base64').replace(/(.{76})/g, '$1\r\n'),
  ].join('\r\n'));
  const raw = [`From: ${from}`, `Subject: ${subject}`, 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="B1"', '',
    '--B1', 'Content-Type: text/html; charset=utf-8', '', '<p>Attached.</p>', ...parts, '--B1--', ''].join('\r\n');
  const b = new TextEncoder().encode(raw);
  const headers = new Map([['subject', subject], ['message-id', `<m-${subject.length}-${files.length}@dg3.com>`], ...Object.entries(extra)]);
  return { from, to, headers, raw: new ReadableStream({ start(c) { c.enqueue(b); c.close(); } }) };
}

function env({ key = 'up_test', replyDomains = 'dg3.com', brainStatus = 200, brainBody = null, sentToday = 0, mailerOk = true } = {}) {
  const notes = []; const batches = []; const mails = []; const uploads = [];
  const HON = {
    prepare(s) {
      const st = { s, args: [], bind(...a) { st.args = a; return st; },
        async run() { if (/INSERT INTO ingest_log/.test(s)) notes.push(st.args[2]); return { meta: { changes: 1 } }; },
        async all() {
          if (/SELECT DISTINCT substr\(snapshot_date, 1, 7\) \|\| '-01' snapshot_date FROM weekly_obp_month_open/.test(s)) return { results: Object.keys(OPENS).map((d) => ({ snapshot_date: d })) };
          if (/FROM weekly_obp_month_open WHERE substr\(snapshot_date, 1, 7\) = substr\(\?1, 1, 7\)/.test(s)) return { results: OPENS[st.args[0]] || [] };
          return { results: [] };
        },
        async first() { return /Reply sent/.test(s) ? { n: sentToday, args: st.args } : null; } };
      return st;
    },
    async batch(stmts) { batches.push(stmts.map((x) => x.s)); },
  };
  const MAILER = { async fetch(url, init) { mails.push(JSON.parse(init.body)); return new Response(JSON.stringify({ ok: mailerOk }), { status: mailerOk ? 200 : 502 }); } };
  const BRAIN = { async fetch(url, init) {
    const u = new URL(url); const bytes = new Uint8Array(init.body);
    uploads.push({ path: u.pathname, q: Object.fromEntries(u.searchParams), auth: init.headers.authorization, sha: init.headers['x-content-sha256'], real: createHash('sha256').update(bytes).digest('hex') });
    const body = brainBody || { ok: true, ref: `cab:${init.headers['x-content-sha256']}`, existing: false };
    return new Response(JSON.stringify(body), { status: brainStatus });
  } };
  const e = { HON, MAILER, BRAIN, REPLY_TO: 'Ray.Guerra@dg3.com' };
  if (key) e.CABINET_UPLOAD_KEY = key;
  if (replyDomains) e.REPLY_DOMAINS = replyDomains;
  return { e, notes, batches, mails, uploads };
}

// 1. A month in progress to usage@: nothing loaded, the sender told why, the file filed.
{
  const t = env();
  await worker.email(message([['Celebrity OBP.xlsx', MID], ['image001.png', PNG, 'image/png']]), t.e);
  assert.equal(t.batches.length, 0, 'nothing written');
  assert.equal(t.mails.length, 1, `one reply: ${t.notes.join(' || ')}`);
  const m = t.mails[0];
  assert.deepEqual(m.to, ['jonathan.alonzo@dg3.com'], 'to the sender, nobody else');
  assert.ok(!m.cc, 'no copies');
  assert.equal(m.templateId, 'file-not-read');
  assert.equal(m.subject, 'We could not read your file: OBP usage November');
  assert.match(m.html, /We could not read your usage file\./);
  // 30 Dec 2026: Jonathan's January files were complete and correct, and the
  // reply ordered him to run them again. A file that matches no count is a
  // part month OR a month we cannot check; the reply says both, and never
  // gives the order without the "if".
  assert.match(m.html, /do not match the end of any month we hold counts for/, 'the reason in plain words');
  assert.match(m.html, /If the export covers only part of a month, or was run before the month closed, run it for the full month \(the 1st to the last day\)/, 'what to do when it is a part month');
  assert.match(m.html, /If it already covers one full month, you do not need to do anything: Miguel is told automatically/, 'a correct file is never sent back');
  assert.ok(!/>Run the export for the full month/.test(m.html), 'never the bare order');
  assert.match(m.html, /Celebrity OBP\.xlsx/, 'names the file');
  assert.ok(!/image001\.png/.test(m.html), 'the signature picture is not a file they sent');
  assert.match(m.idempotencyKey, /^file-not-read:<m-/, 'once per message');
  assert.equal(m.replyTo, 'Ray.Guerra@dg3.com');
  assert.equal(t.uploads.length, 1, 'the refused file is filed; the signature picture is not');
  const u = t.uploads[0];
  assert.equal(u.path, '/files/upload');
  assert.equal(u.auth, 'Bearer up_test');
  assert.equal(u.sha, u.real, 'x-content-sha256 is the hash of the bytes sent');
  assert.equal(u.q.origin, 'email'); assert.equal(u.q.domain, 'CIMS'); assert.equal(u.q.name, 'Celebrity OBP.xlsx');
  assert.match(u.q.note, /usage refused/);
  assert.ok(t.notes.some((n) => /^Usage export REFUSED: /.test(n)));
  assert.ok(t.notes.some((n) => /^Cabinet: filed 1 \| Celebrity OBP\.xlsx cab:/.test(n)), t.notes.join(' || '));
  assert.ok(t.notes.some((n) => /^Reply sent to sender jonathan\.alonzo@dg3\.com: We could not read your usage file\./.test(n)));
}

// 1b. Two months in one mail (the same ship's sheet in two files): the sender
// is told "one month per email", not to run the export again. Both files are
// filed. 30 Dec 2026: Jonathan has ten more months to send.
{
  const t = env();
  await worker.email(message([['Celebrity October.xlsx', GOOD], ['Celebrity November.xlsx', GOOD]]), t.e);
  assert.equal(t.batches.length, 0, 'nothing written');
  assert.equal(t.mails.length, 1, `one reply: ${t.notes.join(' || ')}`);
  assert.match(t.mails[0].html, /more than one file for the same ships/);
  assert.match(t.mails[0].html, /Send one email per month to usage@cims\.work, with the three files for that month only/);
  assert.ok(!/full month/.test(t.mails[0].html), 'not sent back to run the export');
  assert.equal(t.uploads.length, 2, 'both files are filed');
  assert.ok(t.notes.some((n) => /^Usage export REFUSED: two files carry the same ship sheets \(EC in "Celebrity October\.xlsx" and in "Celebrity November\.xlsx"\)/.test(n)), t.notes.join(' || '));
  assert.match(t.mails[0].html, /&quot;Celebrity October\.xlsx&quot; and &quot;Celebrity November\.xlsx&quot; both have a sheet for EC/, 'the two files and the ship are named in WHY');
}

// 1c. One month, three files, and one file carries another file's ship. On
// 1 Jan 2027 Jonathan sent January 2026 exactly as asked (one email, the three
// files) and "Celebrity January 2026.xlsx" had a sheet for AD, a Royal ship
// (ingest_log 4797). The reply said the email "holds more than one month (or
// the same file twice)" and to "send one email per month", which he had just
// done; he could not act on it and forwarded it to Miguel. The reply must name
// the two files and the ship in WHY, and say what to check for a brand saved
// under another brand's name, without telling him his one month is two.
{
  const t = env();
  const book = (sheet) => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([HEAD, ...rowsNov]), sheet);
    return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
  };
  await worker.email(message([['Azamara January 2026.xlsx', book('QS')], ['Royal January 2026.xlsx', book('AD')], ['Celebrity January 2026.xlsx', book('AD')]],
    { subject: 'January 2026' }), t.e);
  assert.equal(t.batches.length, 0, 'nothing written');
  assert.equal(t.mails.length, 1, `one reply: ${t.notes.join(' || ')}`);
  const html = t.mails[0].html;
  assert.match(html, /&quot;Royal January 2026\.xlsx&quot; and &quot;Celebrity January 2026\.xlsx&quot; both have a sheet for AD/, 'the two files and the ship are named in WHY');
  assert.match(html, /A ship belongs in one file only, so nothing was loaded\./);
  assert.match(html, /If one brand's export was saved under another brand's name, or the same file was attached twice, replace that file with the right export\./, 'the third cause is said');
  assert.match(html, /Send one email per month to usage@cims\.work, with the three files for that month only/);
  assert.ok(!/so it holds more than one month/.test(html), 'a sender with one month is not told he sent two');
  assert.ok(!/full month/.test(html), 'not sent back to run the export');
  assert.equal(t.uploads.length, 3, 'all three files are filed');
  assert.ok(t.notes.some((n) => /^Usage export REFUSED: two files carry the same ship sheets \(AD in "Royal January 2026\.xlsx" and in "Celebrity January 2026\.xlsx"\): two months in one email, one file sent twice, or one brand's export saved under another brand's name\./.test(n)), t.notes.join(' || '));
}

// 1d. The reply reads the files and the ship out of the refusal text. If that
// text ever loses its shape the reply falls back to the general wording rather
// than printing "undefined" to a sender.
{
  const { whyNotRead } = await import('../src/lib/mailBack.js');
  const named = whyNotRead({ kind: 'usage', loaded: false, reason: 'two files carry the same ship sheets (AD in "Royal January 2026.xlsx" and in "Celebrity January 2026.xlsx"): x' }, 'usage@cims.work');
  assert.equal(named.why, 'Your email had more than one file for the same ships: "Royal January 2026.xlsx" and "Celebrity January 2026.xlsx" both have a sheet for AD. A ship belongs in one file only, so nothing was loaded.');
  assert.match(named.todo, /^Open those two files and look at the sheet tabs\./);
  const bare = whyNotRead({ kind: 'usage', loaded: false, reason: 'two files carry the same ship sheets' }, 'usage@cims.work');
  assert.ok(!/undefined/.test(bare.why + bare.todo));
  assert.match(bare.why, /^Your email had more than one file for the same ships, so it holds more than one month/);
  assert.match(bare.todo, /^Send one email per month to usage@cims\.work/);
}

// 2. A complete month loads: filed, and NOBODY is mailed.
{
  const t = env();
  await worker.email(message([['Celebrity OBP.xlsx', GOOD]]), t.e);
  assert.equal(t.batches.length, 1, `loaded: ${t.notes.join(' || ')}`);
  assert.equal(t.mails.length, 0, 'a file that loads is not answered');
  assert.equal(t.uploads.length, 1);
  assert.match(t.uploads[0].q.note, /usage loaded/);
  assert.ok(!t.notes.some((n) => /Reply|No reply/.test(n)), 'nothing to say, nothing logged about a reply');
}

// 3. Not answered: a domain nobody listed, an automatic mail, REPLY_DOMAINS unset, five already today.
for (const [label, msg, opts, why] of [
  ['outside domain', message([['x.xlsx', MID]], { from: 'someone@gmail.com' }), {}, /sender domain gmail\.com is not in REPLY_DOMAINS/],
  ['no-reply', message([['x.xlsx', MID]], { from: 'no-reply@dg3.com' }), {}, /an automatic sender/],
  ['auto-submitted', message([['x.xlsx', MID]], { extra: { 'auto-submitted': 'auto-replied' } }), {}, /Auto-Submitted: auto-replied/],
  ['cims.work', message([['x.xlsx', MID]], { from: 'cims@cims.work' }), { replyDomains: 'dg3.com,cims.work' }, /sent from cims\.work itself/],
  ['no list', message([['x.xlsx', MID]]), { replyDomains: '' }, /REPLY_DOMAINS is not set/],
  ['cap', message([['x.xlsx', MID]]), { sentToday: 5 }, /5 replies already sent to jonathan\.alonzo@dg3\.com today/],
]) {
  const t = env(opts);
  await worker.email(msg, t.e);
  assert.equal(t.mails.length, 0, `${label}: not answered`);
  const n = t.notes.find((x) => /^No reply to sender: /.test(x));
  assert.ok(n && why.test(n), `${label}: says why: ${t.notes.join(' || ')}`);
}

// 4. usage@ with no file: told so. azamara@ with no file: a note, not a failed file.
{
  const t = env();
  await worker.email(message([], { subject: 'usage' }), t.e);
  assert.equal(t.mails.length, 1);
  assert.match(t.mails[0].html, /Your email had no file in it\./);
  assert.equal(t.uploads.length, 0, 'nothing to file');
  const t2 = env();
  await worker.email(message([], { to: 'azamara@cims.work', subject: 'thanks' }), t2.e);
  assert.equal(t2.mails.length, 0);
}

// 5. A workbook that is not the export, to usage@: told the columns it needs.
{
  const t = env();
  await worker.email(message([['Report.xlsx', xlsx([['a', 1]], ['Ship', 'Qty'])]]), t.e);
  assert.equal(t.mails.length, 1, t.notes.join(' || '));
  assert.match(t.mails[0].html, /We did not recognise your file\./);
  assert.match(t.mails[0].html, /Part\/Supply Number, Description, Beginning Inventory/);
  assert.equal(t.uploads.length, 1, 'still filed');
}

// 6. Ray's MLS refused at azamara@ (no row has a Ship Load Date): told why, filed.
{
  const head = ['SHIP', 'DELIVERY DATE TO BWS', 'PORT', 'COUNTRY', 'SHIP LOAD DATE', 'MONTH', 'PO NUMBER'];
  const rows = [['Journey', '2027-01-07', 'Miami', 'USA', '', 'Jan', 'P1'], ['Onward', '2027-02-01', 'Rome', 'Italy', '', 'Feb', 'P2'],
                ['Pursuit', '2026-12-09', 'Busan', 'Korea', '', 'Dec', 'P3']];
  const t = env();
  await worker.email(message([['Azamara MLS 2025.xlsx', xlsx(rows, head)]], { from: 'Ray.Guerra@dg3.com', to: 'azamara@cims.work', subject: 'Azamara MLS' }), t.e);
  assert.ok(t.notes.some((n) => /^Azamara MLS REFUSED/.test(n)), `refused: ${t.notes.join(' || ')}`);
  assert.equal(t.mails.length, 1, t.notes.join(' || '));
  assert.deepEqual(t.mails[0].to, ['ray.guerra@dg3.com']);
  assert.match(t.mails[0].html, /We could not read your Azamara MLS\./);
  assert.match(t.mails[0].html, /Only 0 of 3 rows had a Ship Load Date and a BWS date; we need at least half\. Nothing was changed\./);
  assert.equal(t.uploads.length, 1, 'the MLS is filed');
}

// 6a. The MLS under a name that says nothing, at azamara@: read by its columns, loaded, nobody mailed.
{
  const head = ['SHIP', 'DELIVERY DATE TO BWS', 'PORT', 'COUNTRY', 'SHIP LOAD DATE', 'MONTH', 'PO NUMBER'];
  const rows = [['Journey', '2027-03-15', 'Venice', 'Italy', '2027-05-05', 'Mar', 'P1'], ['Onward', '2027-02-11', 'Athens', 'Greece', '2027-04-24', 'Feb', '']];
  const t = env();
  await worker.email(message([['schedule dec.xlsx', xlsx(rows, head)]], { from: 'Ray.Guerra@dg3.com', to: 'azamara@cims.work', subject: 'FW: updated' }), t.e);
  assert.ok(t.notes.some((n) => /^Azamara MLS \(from schedule dec\.xlsx, sheet "EC"\): 2 rows, 1 with no PO/.test(n)), `loaded by content: ${t.notes.join(' || ')}`);
  assert.ok(!t.notes.some((n) => /not an Azamara MLS/.test(n)));
  assert.equal(t.mails.length, 0, 'a file that loads is not answered');
  assert.equal(t.uploads.length, 1, 'filed');
  assert.match(t.uploads[0].q.note, /mls loaded/);
}

// 6b. A workbook that will not open, at azamara@: the reply says so, not "no row had the columns".
{
  const t = env();
  // A zip header on garbage: the one shape XLSX.read refuses outright (plain
  // text it reads as a one-cell sheet, which is "no row had the columns").
  const junk = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
  await worker.email(message([['Azamara MLS 2025.xlsx', junk]], { from: 'Ray.Guerra@dg3.com', to: 'azamara@cims.work', subject: 'Azamara MLS' }), t.e);
  assert.ok(t.notes.some((n) => /^Azamara MLS REFUSED/.test(n)), `refused: ${t.notes.join(' || ')}`);
  assert.equal(t.mails.length, 1, t.notes.join(' || '));
  assert.match(t.mails[0].html, /We could not open this file: Azamara MLS 2025\.xlsx\. Send the original Excel file/);
  assert.equal(t.uploads.length, 1, 'filed all the same');
}

// 7. Cabinet failures are logged for the night check, and never bounce the mail.
{
  const t = env({ key: null });
  await worker.email(message([['Celebrity OBP.xlsx', GOOD]]), t.e);
  assert.equal(t.uploads.length, 0);
  assert.ok(t.notes.some((n) => n === 'Cabinet NOT FILED: Celebrity OBP.xlsx: CABINET_UPLOAD_KEY is not set on this Worker'), t.notes.join(' || '));
  const t2 = env({ brainStatus: 403, brainBody: { ok: false, reason: 'refused: not an upload key' } });
  await worker.email(message([['Celebrity OBP.xlsx', GOOD]]), t2.e);
  assert.ok(t2.notes.some((n) => /^Cabinet NOT FILED: Celebrity OBP\.xlsx: HTTP 403: refused: not an upload key/.test(n)), t2.notes.join(' || '));
  const t3 = env();
  t3.e.BRAIN = { async fetch() { throw new Error('binding down'); } };
  t3.e.MAILER = { async fetch() { throw new Error('mailer down'); } };
  await worker.email(message([['Celebrity OBP.xlsx', MID]]), t3.e);   // must not throw
  assert.ok(t3.notes.some((n) => /^Cabinet NOT FILED: Celebrity OBP\.xlsx: binding down/.test(n)));
  assert.ok(t3.notes.some((n) => /^Reply NOT SENT to sender jonathan\.alonzo@dg3\.com: mailer down/.test(n)), t3.notes.join(' || '));
}

// 7b. Anything that throws inside the reply step is logged, never bounces a mail already read.
{
  const t = env();
  const msg = message([['Celebrity OBP.xlsx', MID]]);
  const base = msg.headers;
  msg.headers = { get(k) { if (k === 'message-id') throw new Error('bad header'); return base.get(k); } };
  await worker.email(msg, t.e);   // must not throw
  assert.ok(t.notes.some((n) => /^Reply NOT SENT: threw bad header/.test(n)), t.notes.join(' || '));
  assert.ok(t.notes.some((n) => /^Cabinet: filed 1/.test(n)), 'the cabinet step still ran');
}

// 8. Mail to another address (obp-csv@, cims-hon's routes): no reply, no cabinet.
{
  const t = env();
  await worker.email(message([['Celebrity OBP.xlsx', MID]], { to: 'obp-csv@cims.work' }), t.e);
  assert.equal(t.mails.length, 0); assert.equal(t.uploads.length, 0);
}

// 9. Night check 8 reads both new failure lines.
{
  const seen = [];
  const hon = { prepare(s) { const st = { bind() { return st; }, async all() {
    if (/Cabinet NOT FILED/.test(s) && /Reply NOT SENT/.test(s) && /Usage export REFUSED/.test(s)) {
      seen.push(s);
      return { results: [{ ts: '2026-12-28 18:00:00', note: 'Cabinet NOT FILED: Royal.xlsx: CABINET_UPLOAD_KEY is not set on this Worker' },
                         { ts: '2026-12-28 18:00:01', note: 'Reply NOT SENT to sender ray.guerra@dg3.com: 502' }] };
    }
    return { results: [] }; }, async first() { return null; }, async run() { return {}; } }; return st; } };
  const r = await runWatchdog({ HON: hon }, '2026-12-29', { repair: false });
  const f = r.findings.filter((x) => x.check === 'ingest_refused');
  assert.equal(seen.length, 1, 'check 8 asks for all four failure lines in one query');
  const c = r.findings.filter((x) => x.check === 'cabinet_key');
  assert.equal(c.length, 1, 'the unset key is its own line (2 Jan 2027, checkEight.test.mjs)');
  assert.match(c[0].detail, /CABINET_UPLOAD_KEY is not set/);
  assert.equal(f.length, 1);
  assert.ok([...c, ...f].every((x) => x.severity === 'critical'));
  assert.match(f[0].detail, /Reply NOT SENT/);
}

console.log('ok - after the read: a file not read is answered to its sender once, in plain words; a loaded file is not; every file to usage@ or azamara@ is filed in the cabinet; failures reach night check 8');
