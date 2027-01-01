// WHAT HAPPENS AFTER A MAIL IS READ: the cabinet, and a reply when it was not.
//
// Miguel, 28 Dec 2026: "if for whatever reason the worker does not read it ..
// send email back to the sender .. saying we can't read the file .. also ..
// save all the files in the cabinet".
//
// THE REPLY. Until now a file the Worker refused told only the night check,
// and the night check tells Miguel the next morning. The sender, who is the
// one person who can fix the file, heard nothing (Ray's MLS was refused twice
// on 27 Oct and he learned it from Miguel). Now the sender is told within the
// minute, in plain words, with what to do. It is NOT a new routine email:
// nothing is sent when a file loads (Miguel, 28 Dec: "i dont wanna over load
// people with emails"). It goes only:
//   - to mail sent to usage@ or azamara@ (the two addresses people send to;
//     obp-csv@ is fed by automatic flows and the night check covers them),
//   - from a domain a human listed in REPLY_DOMAINS (wrangler.toml),
//   - never to an automatic sender (no-reply, mailer-daemon, Auto-Submitted),
//     never to cims.work itself, at most REPLIES_PER_SENDER_PER_DAY a day,
//     and once per message (cims-mailer's idempotency key).
// A mail that fails those tests is logged "No reply: <why>", so a reply that
// did not go is never a mystery.
//
// THE CABINET. Every file on a mail to those two addresses goes to the CIMS
// Brain's file cabinet (the-brain, /files/upload, over the BRAIN service
// binding), whether the Worker loaded it or not: a refused file is the one
// somebody will want to open later. The cabinet keeps the original once per
// content (a resend costs nothing), extracts its text, and its hourly job
// writes the Brain record for any upload nobody claimed within 6 hours, so the
// Brain can answer from the file. Outlook's signature pictures (image001.png)
// are not files anyone sent and are left out. The OBP CSV (about 30 automatic
// mails a month) is not filed: it is a machine feed already held in D1.
// A file that could not be filed is logged "Cabinet NOT FILED", which night
// check 8 reports to Miguel as critical.
//
// NEITHER STEP MAY THROW. They run after the mail was read; a throw from here
// would make Cloudflare bounce a mail whose file was already loaded.

import { mastRows } from '../cims-mast.js';

export const HUMAN_INBOXES = ['usage@cims.work', 'azamara@cims.work'];
export const USAGE_INBOX = 'usage@cims.work';
export const REPLY_TEMPLATE = 'file-not-read';
export const REPLIES_PER_SENDER_PER_DAY = 5;

const NAVY = '#1B3A5C', DEEP = '#142D48', SLATE = '#6B7280', CLOUD = '#F3F4F6', BODY = '#374151';
const RED = '#96281B', RED_BG = '#FDF2F0', GINK = '#3E7F2E';
const FH = "'Outfit',Helvetica,Arial,sans-serif";
const FB = "'DM Sans',Helvetica,Arial,sans-serif";
const FM = "ui-monospace,SFMono-Regular,Menlo,Consolas,'Courier New',monospace";
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const addr = (s) => String(s || '').trim().toLowerCase().replace(/^.*<([^>]+)>.*$/, '$1');
const domainOf = (s) => (addr(s).split('@')[1] || '');

// Outlook attaches signature pictures as image001.png, image002.jpg, ...
export const isSignatureImage = (a) => /^image\d{3}\.(png|jpe?g|gif|bmp)$/i.test(String(a && a.filename || ''));
export const filesOf = (attachments) => (attachments || []).filter((a) => a && a.filename && !isSignatureImage(a));

export function isHumanInbox(to) {
  const t = addr(to);
  return HUMAN_INBOXES.includes(t);
}

// ---- the cabinet -------------------------------------------------------------

async function sha256Hex(bytes) {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// One PUT per file. Returns { filed: [{name, ref, existing}], failed: [{name, why}], skipped }.
export async function fileToCabinet(env, attachments, { note = '' } = {}) {
  const files = filesOf(attachments);
  if (!files.length) return { filed: [], failed: [], skipped: 'no files' };
  if (!env.BRAIN) return { filed: [], failed: files.map((f) => ({ name: f.filename, why: 'BRAIN service binding not configured' })) };
  if (!env.CABINET_UPLOAD_KEY) return { filed: [], failed: files.map((f) => ({ name: f.filename, why: 'CABINET_UPLOAD_KEY is not set on this Worker' })) };
  const out = { filed: [], failed: [] };
  for (const f of files) {
    try {
      const bytes = f.bytes instanceof Uint8Array ? f.bytes : new TextEncoder().encode(String(f.content || ''));
      const sha = await sha256Hex(bytes);
      const q = new URLSearchParams({ name: f.filename.slice(0, 200), origin: 'email', domain: 'CIMS', note: note.slice(0, 300) });
      const res = await env.BRAIN.fetch(`https://the-brain/files/upload?${q}`, {
        method: 'PUT',
        headers: { authorization: `Bearer ${env.CABINET_UPLOAD_KEY}`, 'x-content-sha256': sha,
          'content-type': f.contentType || 'application/octet-stream' },
        body: bytes,
      });
      const text = await res.text().catch(() => '');
      let j = {};
      try { j = JSON.parse(text); } catch (_) { /* not JSON */ }
      if (res.ok && j.ok) out.filed.push({ name: f.filename, ref: j.ref || `cab:${sha}`, existing: Boolean(j.existing) });
      else out.failed.push({ name: f.filename, why: `HTTP ${res.status}: ${String(j.reason || j.refused || j.error || text).slice(0, 160)}` });
    } catch (e) {
      out.failed.push({ name: f.filename, why: String((e && e.message) || e).slice(0, 160) });
    }
  }
  return out;
}

// The ingest_log line. "Cabinet NOT FILED" is what night check 8 reads.
export function cabinetNote(r) {
  if (!r || r.skipped) return null;
  const ok = r.filed.map((f) => `${f.name} ${String(f.ref).slice(0, 16)}${f.existing ? ' (already held)' : ''}`);
  const bad = r.failed.map((f) => `${f.name}: ${f.why}`);
  if (bad.length) return `Cabinet NOT FILED: ${bad.join('; ')}` + (ok.length ? ` | filed: ${ok.join(', ')}` : '');
  return `Cabinet: filed ${ok.length} | ${ok.join(', ')}`;
}

// ---- the reply -----------------------------------------------------------------

const USAGE_HEADERS = 'Part/Supply Number, Description, Beginning Inventory, Inventory Additions, Ending Inventory, Usage / Consumption';

// What went wrong, in the sender's words, and what to do. `outcome` is what
// ingestEmail returned; null means nothing to say.
export function whyNotRead(outcome, to) {
  if (!outcome) return null;
  const unread = outcome.unreadable || [];
  const cantOpen = unread.length
    ? `We could not open ${unread.length === 1 ? 'this file' : 'these files'}: ${unread.join(', ')}. Send the original Excel file (.xlsx), not a PDF or a picture.`
    : null;
  if (outcome.kind === 'usage') {
    if (outcome.loaded) return cantOpen ? { headline: 'We could not open one of your files.', why: cantOpen,
      todo: `The other files were loaded. Send the one above again to ${USAGE_INBOX}.`, saved: true } : null;
    const r = String(outcome.reason || '');
    let why = 'The file did not pass our checks, so nothing was loaded.';
    let todo = `Check the export and send it again to ${USAGE_INBOX}.`;
    // NEVER TELL A SENDER TO RUN A CORRECT EXPORT AGAIN. On 30 Dec 2026
    // Jonathan sent January 2026, complete and correct; the Worker held no
    // count to check January against and answered "Run the export for the
    // full month .. and send it again". A file that matches no count we hold
    // is either a part month or a month we cannot check, and from the file
    // alone we cannot tell which. The reply says both, and what to do in each.
    if (/same ship sheets/.test(r)) {
      // NAME THE TWO FILES AND THE SHIP. On 1 Jan 2027 Jonathan sent January
      // 2026 again, one email, three files, as asked: "Celebrity January
      // 2026.xlsx" carried a sheet for AD, a ship of the Royal file (ingest_log
      // 4797). The reply said "it holds more than one month (or the same file
      // twice) .. send one email per month", which is what he had just done, so
      // he could not act on it and forwarded it to Miguel. The two file names
      // were only in the grey log line. A third cause was missing: one brand's
      // export saved under another brand's name. From the sheets alone the
      // three causes cannot be told apart, so the reply names the files and the
      // ship, and says what to look at for each.
      const m = r.match(/\((.+?) in "([^"]+)" and in "([^"]+)"\)/);
      why = m
        ? `Your email had more than one file for the same ships: "${m[2]}" and "${m[3]}" both have a sheet for ${m[1]}. A ship belongs in one file only, so nothing was loaded.`
        : 'Your email had more than one file for the same ships, so it holds more than one month (or the same file twice). We load one month per email.';
      todo = (m ? 'Open those two files and look at the sheet tabs. If one brand\'s export was saved under another brand\'s name, or the same file was attached twice, replace that file with the right export. If they are two different months, split them. ' : '') +
        `Send one email per month to ${USAGE_INBOX}, with the three files for that month only (Azamara, Royal, Celebrity).`;
    } else if (/matches none of the month-opens/.test(r)) {
      why = 'The stock counts in the file do not match the end of any month we hold counts for, so we could not tell which month it covers.';
      todo = `If the export covers only part of a month, or was run before the month closed, run it for the full month (the 1st to the last day) and send it again to ${USAGE_INBOX}. If it already covers one full month, you do not need to do anything: Miguel is told automatically and will check it on our side.`;
    } else if (/equally/.test(r)) {
      why = 'The counts fit two months equally, so we cannot tell which month the file covers.';
      todo = `Check that the export covers one full month (the 1st to the last day). If it does not, run it again for the full month and send it to ${USAGE_INBOX}. If it does, you do not need to do anything: Miguel is told automatically and will check it on our side.`;
    } else if (/no month-open count/.test(r)) {
      why = 'We do not yet hold the stock count for the 1st of the month to check it against.';
      todo = `Send the same file again tomorrow to ${USAGE_INBOX}.`;
    } else if (/no consumable rows|no rows read/.test(r)) {
      why = 'The sheets have no usage figures for toner, paper, card stock or gloss.';
    } else if (/load threw/.test(r)) {
      why = 'Our system failed while saving it. That is our fault, not the file\'s.';
      todo = 'You do not need to do anything: Miguel has been told.';
    }
    return { headline: 'We could not read your usage file.', why: cantOpen ? `${why} ${cantOpen}` : why, todo, detail: r };
  }
  if (outcome.kind === 'mls') {
    if (outcome.loaded) return null;
    // A workbook that would not open is named as such. Without this the reply
    // said "no row had the SHIP and DELIVERY DATE TO BWS columns" about a file
    // the Worker never got to read, and Ray would have checked his columns.
    return { headline: 'We could not read your Azamara MLS.', why: `${cantOpen ? `${cantOpen} ` : ''}${outcome.reason || 'The file did not pass our checks.'} Nothing was changed.`,
      todo: 'Check the Ship Load Date and Delivery Date to BWS columns and send Azamara MLS 2025.xlsx again to azamara@cims.work.' };
  }
  if (outcome.kind === 'ignored') {
    const usage = addr(to) === USAGE_INBOX;
    const files = outcome.files || 0;
    if (!files && !usage) return null;   // a note to azamara@ with no file is not a failed file
    if (!files) return { headline: 'Your email had no file in it.', why: 'Nothing was attached, so nothing was loaded.',
      todo: `Attach the OBP monthly usage export (one Excel file per brand: Azamara, Royal, Celebrity) and send it again to ${USAGE_INBOX}.` };
    if (usage) return { headline: 'We did not recognise your file.', why: `${USAGE_INBOX} takes only the OBP monthly usage export. None of the sheets had the columns ${USAGE_HEADERS}.${cantOpen ? ` ${cantOpen}` : ''}`,
      todo: `Send the export itself, one Excel file per brand (Azamara, Royal, Celebrity), to ${USAGE_INBOX}.` };
    return { headline: 'We did not recognise your file.', why: `The file is not the Azamara MLS or the OBP usage export.${cantOpen ? ` ${cantOpen}` : ''}`,
      todo: 'Send Azamara MLS 2025.xlsx to azamara@cims.work, or the monthly usage export to usage@cims.work.' };
  }
  return null;
}

// Who may be answered. Returns null when allowed, else the reason not to.
export function replyBlocked(message, env) {
  const from = addr(message.from);
  const h = (k) => String((message.headers && message.headers.get && message.headers.get(k)) || '');
  if (!isHumanInbox(message.to)) return `sent to ${addr(message.to) || 'an unknown address'}, not usage@ or azamara@`;
  const allowed = String(env.REPLY_DOMAINS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!allowed.length) return 'REPLY_DOMAINS is not set';
  if (!from.includes('@')) return 'no sender address';
  if (/^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounces?)[@+.-]/i.test(from)) return 'an automatic sender';
  if (domainOf(from) === 'cims.work') return 'sent from cims.work itself';
  if (!allowed.includes(domainOf(from))) return `sender domain ${domainOf(from)} is not in REPLY_DOMAINS`;
  const auto = h('auto-submitted').toLowerCase();
  if (auto && auto !== 'no') return `the mail is automatic (Auto-Submitted: ${auto.slice(0, 30)})`;
  if (/^(bulk|list|junk)$/i.test(h('precedence').trim())) return 'the mail is a list or bulk mail';
  return null;
}

export function replySubject(subject) {
  const s = String(subject || '').replace(/\s+/g, ' ').trim();
  return `We could not read your file${s ? `: ${s.slice(0, 110)}` : ''}`;
}

export function renderNotRead({ headline, why, todo, detail }, { subject, files, received }) {
  const list = (files || []).length
    ? (files || []).map((n) => `<div style="font-family:${FM};font-size:13px;color:${DEEP};padding:2px 0;">${esc(n)}</div>`).join('')
    : `<div style="font-family:${FB};font-size:14px;color:${SLATE};">no file attached</div>`;
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${esc(replySubject(subject))}</title>
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@600;700&family=DM+Sans:wght@400;700&display=swap" rel="stylesheet">
</head>
<body style="margin:0;padding:0;background:${CLOUD};" bgcolor="${CLOUD}">
<div style="display:none;max-height:0;overflow:hidden;font-size:1px;color:${CLOUD};">${esc(why)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${CLOUD}" style="background:${CLOUD};"><tr><td align="center" style="padding:16px 8px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="background:#FFFFFF;width:600px;max-width:100%;">
${mastRows()}
<tr><td style="padding:26px 24px 8px 24px;">
 <div style="font-family:${FH};font-size:24px;font-weight:700;color:${DEEP};line-height:1.25;">${esc(headline)}</div>
</td></tr>
<tr><td style="padding:10px 24px 0 24px;">
 <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
  <td width="6" bgcolor="${RED}" style="background:${RED};width:6px;font-size:0;">&nbsp;</td>
  <td bgcolor="${RED_BG}" style="background:${RED_BG};padding:12px 14px;">
   <div style="font-family:${FH};font-size:12px;font-weight:700;letter-spacing:1.5px;color:${RED};">WHY</div>
   <div style="font-family:${FB};font-size:15px;color:${DEEP};line-height:1.45;padding-top:4px;">${esc(why)}</div>
  </td>
 </tr></table>
</td></tr>
<tr><td style="padding:16px 24px 0 24px;">
 <div style="font-family:${FH};font-size:12px;font-weight:700;letter-spacing:1.5px;color:${GINK};">WHAT TO DO</div>
 <div style="font-family:${FB};font-size:15px;color:${BODY};line-height:1.45;padding-top:4px;">${esc(todo)}</div>
</td></tr>
<tr><td style="padding:16px 24px 0 24px;">
 <div style="font-family:${FH};font-size:12px;font-weight:700;letter-spacing:1.5px;color:${SLATE};">YOUR EMAIL</div>
 <div style="font-family:${FB};font-size:14px;color:${BODY};line-height:1.45;padding-top:4px;">&ldquo;${esc(subject || '(no subject)')}&rdquo;${received ? `, received ${esc(received)}` : ''}</div>
 <div style="padding-top:6px;">${list}</div>
</td></tr>
${detail ? `<tr><td style="padding:14px 24px 0 24px;font-family:${FB};font-size:12px;color:${SLATE};line-height:1.4;">Detail for the system log: ${esc(String(detail).slice(0, 300))}</td></tr>` : ''}
<tr><td style="padding:20px 24px 22px 24px;font-family:${FB};font-size:12px;color:${SLATE};line-height:1.5;border-top:1px solid ${CLOUD};">
 This is an automatic reply from the CIMS weekly orders system. It is sent only when a file could not be read.
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

// Decide, send, and say what happened. Returns the ingest_log line, or null
// when there was nothing to say (the file loaded).
export async function replyIfNotRead(env, message, outcome, { send, countToday } = {}) {
  const w = whyNotRead(outcome, message.to);
  if (!w) return null;
  const blocked = replyBlocked(message, env);
  if (blocked) return `No reply to sender: ${blocked} | would have said: ${w.headline}`;
  let n = 0;
  try { n = countToday ? await countToday(addr(message.from)) : 0; } catch (_) { n = 0; }
  if (n >= REPLIES_PER_SENDER_PER_DAY) return `No reply to sender: ${n} replies already sent to ${addr(message.from)} today | would have said: ${w.headline}`;
  const subject = (message.headers && message.headers.get && message.headers.get('subject')) || '';
  const mid = (message.headers && message.headers.get && message.headers.get('message-id')) || '';
  const html = renderNotRead(w, { subject, files: outcome.fileNames || [], received: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC' });
  const key = `${REPLY_TEMPLATE}:${(mid || `${addr(message.from)}|${subject}|${(outcome.fileNames || []).join(',')}`).slice(0, 180)}`;
  let r;
  try { r = await send(env, [addr(message.from)], replySubject(subject), html, REPLY_TEMPLATE, [], env.REPLY_TO || null, key); }
  catch (e) { r = { sent: false, body: String((e && e.message) || e) }; }
  if (r && r.sent) return `Reply sent to sender ${addr(message.from)}${r.dedup ? ' (already sent for this mail)' : ''}: ${w.headline}`;
  return `Reply NOT SENT to sender ${addr(message.from)}: ${r ? `${r.status || ''} ${r.reason || r.body || ''}`.trim().slice(0, 200) : 'no answer'} | would have said: ${w.headline}`;
}
