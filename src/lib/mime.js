// Outlook does not send plain HTML. It sends MIME with the html part encoded
// as quoted-printable (or occasionally base64), so `=` becomes `=3D`, `#`
// becomes `=23`, and long lines are broken with soft `=\r\n` wraps that can
// split a tag in half.
//
// Feeding that straight to an HTML parser is silently destructive: a style
// attribute reads `background:=23C6EFCE` instead of `background:#C6EFCE`, the
// green-PO test fails, tags broken across a soft wrap stop matching, and rows
// are either dropped entirely or written with null loading date, month and
// country. Decode first, always.

const CRLF = /\r?\n/;

// QUOTED-PRINTABLE IS BYTES, NOT CHARACTERS. Outlook writes a UTF-8 body as
// QP, so an en dash is =E2=80=93 and a non-breaking space =C2=A0. Decoded a
// byte at a time into characters they read "â\u0080\u0093" and "Â ": a port
// written wrong, and a ship cell "Journey" plus NBSP became "JourneyÂ", not a
// ship, and its row was dropped uncounted (audit, 28 Dec 2026). Decode to
// bytes, then read them in the part's charset.
function qpBytes(s) {
  const t = s.replace(/=\r?\n/g, ''); // soft line breaks
  const out = [];
  const enc = new TextEncoder();
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (c === 0x3d && /^[0-9A-Fa-f]{2}$/.test(t.slice(i + 1, i + 3))) { out.push(parseInt(t.slice(i + 1, i + 3), 16)); i += 2; continue; }
    if (c < 0x80) { out.push(c); continue; }
    // A character already decoded upstream (the raw mail is read as UTF-8
    // text): keep its UTF-8 bytes, a surrogate pair as one character.
    const pair = c >= 0xd800 && c <= 0xdbff && i + 1 < t.length;
    out.push(...enc.encode(t.slice(i, i + (pair ? 2 : 1))));
    if (pair) i++;
  }
  return Uint8Array.from(out);
}
function textIn(bytes, charset) {
  try { return new TextDecoder(charset || 'utf-8').decode(bytes); }
  catch (_) { return new TextDecoder('utf-8').decode(bytes); } // an unknown label reads as UTF-8
}
function charsetOf(head) {
  const m = headerValue(head, 'Content-Type').match(/charset\s*=\s*"?([^";\s]+)"?/i);
  return m ? m[1] : 'utf-8';
}
function decodeQuotedPrintable(s, charset = 'utf-8') {
  return textIn(qpBytes(s), charset);
}

function base64Bytes(s) {
  const clean = s.replace(/[^A-Za-z0-9+/=]/g, '');
  if (!clean) return new Uint8Array(0);
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
function decodeBase64(s, charset = 'utf-8') {
  return textIn(base64Bytes(s), charset);
}
// The BYTES of a part, for a workbook attachment. Running an .xlsx through the
// UTF-8 text decoder above replaces every invalid byte with U+FFFD, which is
// why the workbook path could never be wired on `content` alone.
function bodyBytes(head, body) {
  const enc = headerValue(head, 'Content-Transfer-Encoding').toLowerCase();
  if (enc.startsWith('base64')) return base64Bytes(body);
  if (enc.startsWith('quoted-printable')) return qpBytes(body);
  return new TextEncoder().encode(body);
}

function headerValue(head, name) {
  const m = head.match(
    new RegExp(`^${name}\\s*:\\s*([^\\r\\n]*(?:\\r?\\n[ \\t][^\\r\\n]*)*)`, 'im')
  );
  return m ? m[1].replace(/\r?\n[ \t]*/g, ' ').trim() : ''; // every fold, not the first
}

// AN ATTACHMENT NAME AS MAILERS WRITE IT. Exchange encodes any non-ASCII name
// as an RFC 2047 word ("=?utf-8?B?...?="); Gmail and others use RFC 2231
// ("filename*=utf-8''Azamara%20MLS.xlsx"). Read raw, the first kept its
// encoded form (no .xlsx at the end: the workbook was never opened) and the
// second was not a filename= at all, so the part was dropped (audit, 28 Dec
// 2026). Both now read to the name Ray typed.
function decodeWords(s) {
  return String(s || '')
    .replace(/(\?=)\s+(=\?)/g, '$1$2') // adjacent encoded words join without the space
    .replace(/=\?([^?\s]+)\?([BbQq])\?([^?\s]*)\?=/g, (all, cs, enc, txt) => {
      try { return textIn(/b/i.test(enc) ? base64Bytes(txt) : qpBytes(txt.replace(/_/g, ' ')), cs); }
      catch (_) { return all; }
    });
}
function paramOf(header, name) {
  const h = String(header || '');
  const ext = h.match(new RegExp(`(?:^|[;\\s])${name}\\*\\s*=\\s*"?([^";\\r\\n]+)"?`, 'i'));
  if (ext) {
    const m = ext[1].match(/^([^']*)'[^']*'(.*)$/);
    const cs = m && m[1] ? m[1] : 'utf-8';
    const v = m ? m[2] : ext[1];
    const bytes = [];
    for (let i = 0; i < v.length; i++) {
      if (v[i] === '%' && /^[0-9A-Fa-f]{2}$/.test(v.slice(i + 1, i + 3))) { bytes.push(parseInt(v.slice(i + 1, i + 3), 16)); i += 2; }
      else bytes.push(...new TextEncoder().encode(v[i]));
    }
    return textIn(Uint8Array.from(bytes), cs).trim();
  }
  const plain = h.match(new RegExp(`(?:^|[;\\s])${name}\\s*=\\s*"?([^";\\r\\n]+)"?`, 'i'));
  return plain ? decodeWords(plain[1]).trim() : '';
}

function splitHeadBody(part) {
  const i = part.search(/\r?\n\r?\n/);
  if (i < 0) return [part, ''];
  const gap = part.slice(i).match(/^\r?\n\r?\n/)[0].length;
  return [part.slice(0, i), part.slice(i + gap)];
}

function decodeBody(head, body) {
  const enc = headerValue(head, 'Content-Transfer-Encoding').toLowerCase();
  if (enc.startsWith('base64')) return decodeBase64(body, charsetOf(head));
  if (enc.startsWith('quoted-printable')) return decodeQuotedPrintable(body, charsetOf(head));
  return body; // 7bit / 8bit / binary / absent
}

// Walks a MIME message, including a multipart/alternative nested inside a
// multipart/mixed, and returns the DECODED text/html part. Falls back to
// text/plain, then to the whole decoded body.
// SPLIT A MULTIPART BODY INTO ITS PARTS. ONE DEFINITION, TWO CALLERS.
//
// htmlPartOf and attachmentsOf each carried their own copy of this line, and
// each copy carried the same bug — which is the argument for it living here.
//
// THE BUG: RFC 2046 lets the final `--boundary--` be the last thing in the
// message, with no trailing CRLF, and real senders do exactly that. The old
// pattern required a newline AFTER the delimiter, so that closing marker never
// split. It stayed glued to the end of the last part's body.
//
// It did not throw, which would have been the kind outcome. base64Bytes strips
// every character outside the base64 alphabet, so a trailing `--X_BOUND_1--`
// quietly became `XBOUND1`, was appended to the payload, and decoded into FIVE
// EXTRA BYTES on the end of the attachment. Measured 22 Sep 2026: a CSV of
// "ship,qty / Allure,4" came back with four junk bytes and an `=` glued on.
// A corrupt final row in an Ordering Schedule, or a corrupt zip inside an
// .xlsx, out of a message that is perfectly legal — and nothing anywhere
// would have said so. In htmlPartOf the same fault corrupts the tail of the
// HTML, which is where the Azamara MLS table is read from.
//
// End of input terminates a part too. The empty tail that produces is dropped.
export function mimeParts(body, boundary) {
  const esc = String(boundary).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return String(body).split(new RegExp(`--${esc}(?:--)?(?:\\r?\\n|$)`)).filter(Boolean);
}

export function htmlPartOf(raw) {
  const [head, body] = splitHeadBody(raw);
  const ctype = headerValue(head, 'Content-Type');
  const boundary = (ctype.match(/boundary\s*=\s*"?([^";\r\n]+)"?/i) || [])[1];

  if (!boundary) {
    const decoded = decodeBody(head, body);
    return /text\/plain/i.test(ctype) && !/<t[dr][\s>]/i.test(decoded) ? '' : decoded;
  }

  const parts = mimeParts(body, boundary);
  let html = '';
  let plain = '';
  for (const part of parts) {
    if (!part || !part.trim()) continue;
    const [ph, pb] = splitHeadBody(part);
    const pct = headerValue(ph, 'Content-Type');
    if (/multipart\//i.test(pct)) {
      const nested = htmlPartOf(part);
      if (nested) html = html || nested;
    } else if (/text\/html/i.test(pct)) {
      html = html || decodeBody(ph, pb);
    } else if (/text\/plain/i.test(pct)) {
      plain = plain || decodeBody(ph, pb);
    }
  }
  return html || plain;
}

export const _internals = { decodeQuotedPrintable, decodeBase64, headerValue, decodeWords, paramOf };

// Attachments, by filename and decoded bytes.
//
// Ray was asked to attach the MLS as an .xlsx as well as pasting it, because
// the attachment keeps the cell colours and colour is data in that file. The
// Worker does not yet parse the workbook - rowsFromWorkbook() exists and takes
// the xlsx library by injection, but no library is bundled - so the honest
// behaviour is to SEE the attachment and say so. An attachment that arrives and
// is silently ignored is the same failure that discarded eighteen ships'
// schedules: the file was there, nothing read it, and nothing said anything.
export function attachmentsOf(raw) {
  const [head, body] = splitHeadBody(raw);
  const ctype = headerValue(head, 'Content-Type');
  const boundary = (ctype.match(/boundary\s*=\s*"?([^";\r\n]+)"?/i) || [])[1];
  if (!boundary) return [];

  const parts = mimeParts(body, boundary);
  const out = [];
  for (const part of parts) {
    if (!part || !part.trim()) continue;
    const [ph, pb] = splitHeadBody(part);
    const pct = headerValue(ph, 'Content-Type');
    if (/multipart\//i.test(pct)) { out.push(...attachmentsOf(part)); continue; }

    const disp = headerValue(ph, 'Content-Disposition');
    const name = paramOf(disp, 'filename') || paramOf(pct, 'name') || '';
    // An inline text/html part is the message, not an attachment. A text part
    // that CARRIES A FILE NAME with a file's extension is a file, whatever its
    // disposition says: a CSV sent as text/plain inline was dropped (audit).
    const isAttachment = /attachment/i.test(disp)
      || (name && (!/^text\/(html|plain)/i.test(pct) || /\.(csv|xlsx?|xlsm|pdf|png|jpe?g|txt|docx?)$/i.test(name)));
    if (!isAttachment || !name) continue;

    out.push({
      filename: name.trim(),
      contentType: pct.split(';')[0].trim(),
      // Bytes are decoded but not parsed. Whoever wires the workbook path gets
      // a buffer, not another decoding problem.
      content: decodeBody(ph, pb),
      bytes: bodyBytes(ph, pb),
    });
  }
  return out;
}
