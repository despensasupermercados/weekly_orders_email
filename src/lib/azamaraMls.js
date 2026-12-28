// Parses Ray's monthly "Azamara MLS - <Month> <Year>" email.
//
// Handles BOTH an .xlsx/.xls attachment AND a table pasted into the HTML body,
// because Ray does the latter and the existing cims-hon ingest returns before it
// ever looks at the body.
//
// Colour carries meaning and must survive parsing:
//   green-filled PO cell  -> po_state 'confirmed'
//   PO present, no fill   -> po_state 'raised'
//   PO blank, Month set   -> po_state 'none'   <-- the miss signal
//   red font on a date    -> date_changed = 1  (moved since last publication)

export const AZ_SHIPS = ['Journey', 'Onward', 'Pursuit', 'Quest'];

const GREEN = /green|c6efce|a9d08e|92d050|00b050|b6d7a8|d9ead3/i;
// `color:` not preceded by `background-`: a red FILL is not a red FONT (a
// red-filled cell set date_changed until 28 Dec 2026 - audit).
const RED_FONT = /(?:^|[^-\w])color:\s*(red|#(ff0000|c00000|e00000|cc0000))/i;

const norm = (s) => String(s == null ? '' : s).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

export function isAzamaraMls(filename, subject, bodyText) {
  const hay = `${filename || ''} ${subject || ''}`.toUpperCase();
  if (/AZAMARA\s+MLS/.test(hay)) return true;
  // Fallback: the body carries the distinctive header even if the subject changed.
  return /DELIVERY\s*DATE\s*TO\s*BWS/i.test(bodyText || '');
}

const MONTH_NUM = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

export function toIso(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
  // A time after the date ("10/2/2026 12:00:00 AM", a datetime-formatted cell
  // pasted into Outlook) says nothing about the day: dropped before reading.
  const s = norm(v).replace(/\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:[AP]M)?$/i, '');
  const pad = (x) => String(x).padStart(2, '0');
  // A MONTH OF 18 OR A 30 FEB IS NOT A DATE. '18/12/2026' read as 2026-18-12
  // and its lead days as NaN, bound to D1 mid-swap (audit, 28 Dec 2026). The
  // parts must make the calendar day they claim, or the cell is "a word".
  const valid = (y, mo, d) => {
    const dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d
      ? `${y}-${pad(mo)}-${pad(d)}` : null;
  };
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); // 10/2/2026 (US order)
  if (m) return valid(Number(m[3]), Number(m[1]), Number(m[2]));
  // 10/2/26: Excel's DEFAULT Short Date (numFmtId 14) as SheetJS renders it.
  // The strict parser of 17 Sep dropped this form and an attached MLS
  // workbook would have parsed to 0 rows and been refused (review, 18 Sep).
  const m2 = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/);
  if (m2) return valid(2000 + Number(m2[3]), Number(m2[1]), Number(m2[2]));
  // 2-Oct-2026, 02-Oct-26: a year is present, so it is a date, not a guess.
  const m3 = s.match(/^(\d{1,2})[- ]([A-Za-z]{3})[- ](\d{2}|\d{4})$/);
  if (m3 && MONTH_NUM[m3[2].toLowerCase()]) {
    const y = m3[3].length === 2 ? 2000 + Number(m3[3]) : Number(m3[3]);
    return valid(y, MONTH_NUM[m3[2].toLowerCase()], Number(m3[1]));
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const [y, mo, d] = s.slice(0, 10).split('-').map(Number);
    return valid(y, mo, d);
  }
  const n = Number(s); // Excel serial
  if (isFinite(n) && n > 20000 && n < 80000) {
    return new Date(Date.UTC(1899, 11, 30) + n * 86400000).toISOString().slice(0, 10);
  }
  // No Date(s) fallback: "2-Oct" became 2001-10-02 and "2026" became
  // 2026-01-01 (review, 17 Sep 2026). A date we cannot read is null.
  return null;
}

// ---------- HTML body path ----------
export function rowsFromHtml(html) {
  const out = [];
  const rowRe = /<tr[\s\S]*?<\/tr>/gi;
  const cellRe = /<t[dh]([^>]*)>([\s\S]*?)<\/t[dh]>/gi;
  let tr;
  while ((tr = rowRe.exec(html))) {
    const cells = [];
    let td;
    cellRe.lastIndex = 0;
    while ((td = cellRe.exec(tr[0]))) {
      const attrs = td[1] || '';
      const inner = td[2] || '';
      const text = norm(
        inner.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')
             .replace(/&nbsp;|&#160;|&#xa0;|&ensp;|&emsp;|&thinsp;|&#8203;|&#x200b;/gi, ' ').replace(/&amp;/gi, '&')
      );
      // The fill: a style background, or Excel's own bgcolor= attribute on the
      // cell (read as 'raised' for a confirmed PO until 28 Dec 2026 - audit).
      const bg = (attrs.match(/background(?:-color)?:\s*([^;"']+)/i) || attrs.match(/\bbgcolor\s*=\s*"?([^"'\s>]+)/i) || [])[1] || '';
      cells.push({ text, green: GREEN.test(bg), red: RED_FONT.test(attrs) || RED_FONT.test(inner) });
    }
    if (cells.length) out.push(cells);
  }
  return out;
}

// ---------- workbook path (xlsx must be read with cellStyles: true) ----------
// buf is a Uint8Array (mime.attachmentsOf().bytes). Community SheetJS does
// not read cell fills, so `green` and `red` come back false from this path:
// po_state reads 'raised' rather than 'confirmed' and date_changed is 0. The
// pasted-body path still sees the colours. Dates and PO numbers are complete.
// EACH ROW CARRIES ITS SHEET NAME (`row.sheet`), so the interpreter reads every
// sheet with that sheet's own header. Ray's real workbook (23 Nov 2026, "Azamara
// MLS 2025.xlsx") has eleven sheets: 2023 drafts first ("Sheet1", "Plan"), the
// live schedule ("2026"), then order logs, photo paper and a UK schedule. Read
// as one stream, the first sheet's header - which has no Month or PO column -
// was used for all of them.
export function rowsFromWorkbook(readSync, utils, buf) {
  const wb = readSync(buf, { type: typeof buf === 'string' ? 'binary' : 'array', cellStyles: true, cellDates: true });
  const out = [];
  for (const name of wb.SheetNames) {
    const sh = wb.Sheets[name];
    if (!sh['!ref']) continue;
    const r = utils.decode_range(sh['!ref']);
    for (let R = r.s.r; R <= r.e.r; R++) {
      const cells = [];
      for (let C = r.s.c; C <= r.e.c; C++) {
        const c = sh[utils.encode_cell({ r: R, c: C })];
        const fill = c && c.s && c.s.fgColor && c.s.fgColor.rgb ? String(c.s.fgColor.rgb) : '';
        const font = c && c.s && c.s.color && c.s.color.rgb ? String(c.s.color.rgb) : '';
        cells.push({
          text: c ? norm(c.w != null ? c.w : c.v) : '',
          // The typed value of a date cell. cellDates gives a Date whatever
          // the display format; the formatted text can be 'm/d/yy' or worse.
          date: c && c.v instanceof Date && !isNaN(c.v) ? c.v : null,
          green: GREEN.test(fill),
          red: /^ff(0000|c000|e000)/i.test(font) || /^(ff0000|c00000)/i.test(font),
        });
      }
      cells.sheet = name;
      out.push(cells);
    }
  }
  return out;
}

// ---------- shared row interpreter ----------
// Columns are located by header text, so the blank spacer columns between the
// left block (Ship..Ship Load Date) and the right block (Month, PO Number) do
// not matter, and neither does Ray moving them.
const HEADERS = {
  ship: /^SHIP$/i,
  bws: /DELIVERY\s*DATE\s*TO\s*BWS/i,
  port: /^PORT$/i,
  ctry: /^COUNTRY$/i,
  load: /SHIP\s*LOAD\s*DATE/i,
  month: /^MONTH$/i,
  po: /^PO\s*NUMBER$/i,
};

const COUNTRYISH = /^(usa|united states|puerto rico|italy|spain|greece|china|south korea|new zealand|iceland|france|canada|japan)$/i;

// A LOADING RAY HAS CANCELLED IS NOT A LOADING. His live sheet keeps the row
// and writes "cancelled" in the Month or PO cell (Quest, Miami 8 Dec 2026;
// Journey, Athens 2024). Read as a row, it is a container the email would tell
// a ship to add to.
const CANCELLED = /^cancel+ed$/i;

// Returns the rows of ONE sheet: the live one. Properties on the array say what
// was read and what was not, for the ingest log:
//   .sheet          the sheet the rows came from (null for a pasted table)
//   .ignoredSheets  other sheets that carried the same header, not used
//   .cancelled      rows Ray marked cancelled, skipped
//   .undated        rows whose BWS cell holds a word, not a date ("November"):
//                   skipped, never guessed, and named so Ray can date them
export function parseAzamaraRows(rows) {
  const bySheet = new Map();
  let idx = null;
  let sheet;
  let cur = null;
  for (const cells of rows) {
    // A NEW SHEET STARTS A NEW HEADER. The last sheet's columns say nothing
    // about this one's.
    if (cells.sheet !== sheet || !cur) {
      sheet = cells.sheet;
      idx = null;
      if (!bySheet.has(sheet ?? null)) bySheet.set(sheet ?? null, { rows: [], cancelled: [], undated: [] });
      cur = bySheet.get(sheet ?? null);
    }
    const texts = cells.map((c) => c.text);

    if (!idx) {
      const found = {};
      texts.forEach((t, i) => {
        for (const [k, re] of Object.entries(HEADERS)) if (found[k] == null && re.test(t)) found[k] = i;
      });
      // The BWS column is the fingerprint of this file. Nothing else has it.
      if (found.bws != null && found.ship != null) idx = found;
      continue;
    }

    const at = (k) => (idx[k] == null ? null : cells[idx[k]]);
    const shipCell = at('ship');
    // "Azamara Journey" is Journey: the brand before the name is not a ship.
    const ship = norm(shipCell && shipCell.text).replace(/^azamara\s+/i, '');
    // Skips the solid black separator rows and the trailing blank placeholder rows.
    if (!AZ_SHIPS.some((s) => s.toLowerCase() === ship.toLowerCase())) {
      // A HEADER CAN TAKE TWO ROWS. On Ray's live sheet "Month" and "PO Number"
      // sit on the row under "Ship ... Ship Load Date", so a header read from
      // one row has no PO column and every order reads "no PO". A row that is
      // not a ship's row may finish the header, for the columns not yet found.
      texts.forEach((t, i) => {
        for (const [k, re] of Object.entries(HEADERS)) if (idx[k] == null && re.test(t)) idx[k] = i;
      });
      continue;
    }

    if (cells.some((c, i) => i !== idx.ship && CANCELLED.test(String(c && c.text || '').trim()))) {
      cur.cancelled.push({ ship, row: texts.filter(Boolean).join(' | ').slice(0, 120) });
      continue;
    }

    const bws = at('bws');
    const dueDate = toIso(bws && (bws.date || bws.text));
    if (!dueDate) {
      // placeholder row for a loading not yet scheduled - unless the cell holds
      // a word where the date belongs, which is Ray telling us something we
      // cannot read as a date. Named, not guessed.
      const word = norm(bws && bws.text);
      const load = at('load');
      if (word) cur.undated.push({ ship, bws: word, loading_delivery_date: toIso(load && (load.date || load.text)), loading_port: norm(at('port') && at('port').text) || null });
      continue;
    }

    const load = at('load');
    const po = at('po');
    const monthCell = at('month');
    const portCell = at('port');
    const ctryCell = at('ctry');
    let port = norm(portCell && portCell.text);
    let country = norm(ctryCell && ctryCell.text);
    // Ray swaps these on some rows (Port "New Zealand", Country "Auckland").
    if (COUNTRYISH.test(port) && !COUNTRYISH.test(country)) {
      const t = port; port = country; country = t;
    }

    // A PO is letters or digits; an entity or punctuation left in a blank
    // cell is not a PO and must not read as "raised".
    const poRaw = norm(po && po.text);
    const poNum = /[A-Za-z0-9]/.test(poRaw) ? poRaw : '';
    cur.rows.push({
      ship,
      po_number: poNum || null,
      po_state: !poNum ? 'none' : (po && po.green ? 'confirmed' : 'raised'),
      due_date: dueDate,
      loading_delivery_date: toIso(load && (load.date || load.text)),
      loading_port: port || null,
      dest_country: country || null,
      month_label: norm(monthCell && monthCell.text) || null,
      date_changed: ((bws && bws.red) || (load && load.red)) ? 1 : 0,
    });
  }
  // THE LIVE SHEET IS THE ONE THAT REACHES FURTHEST AHEAD. Ray keeps old
  // drafts beside the live schedule; the 2023 "Sheet1" and "Plan" carry the
  // same BWS header and loadings that ended in 2024. Every sheet is read with
  // its own header and only the one whose loadings run latest is used; the
  // others are named. The live 2026 sheet carries the whole history anyway.
  // A TIE GOES TO THE SHEET WITH MORE ROWS, then to the first. Until 8 Dec 2026
  // a tie went to the later sheet, so a partial copy placed after the live
  // sheet (one ship's rows, same last loading) would have replaced the whole
  // fleet's schedule with its subset.
  const groups = [...bySheet.entries()].filter(([, g]) => g.rows.length);
  const latest = (g) => g.rows.reduce((m, r) => (r.loading_delivery_date && r.loading_delivery_date > m ? r.loading_delivery_date : m), '');
  let pick = null;
  for (const [name, g] of groups) {
    if (!pick) { pick = [name, g]; continue; }
    const a = latest(g), b = latest(pick[1]);
    if (a > b || (a === b && g.rows.length > pick[1].rows.length)) pick = [name, g];
  }
  const out = pick ? pick[1].rows.slice() : [];
  out.sheet = pick ? pick[0] : null;
  out.ignoredSheets = groups.filter(([name]) => !pick || name !== pick[0]).map(([name]) => name);
  // No sheet gave a row: name what every sheet skipped, so the refusal says
  // what it saw (it named nothing until 28 Dec 2026 - audit).
  const all = [...bySheet.values()];
  out.cancelled = pick ? pick[1].cancelled : all.flatMap((g) => g.cancelled);
  out.undated = pick ? pick[1].undated : all.flatMap((g) => g.undated);
  return out;
}

// Ray writes per-ship deadlines in the covering prose that appear nowhere in the
// table: "PR - make final updates if needed for your order due 9/25/2026".
export function notesFromBody(text) {
  const out = [];
  const re = /\b(JR|ON|PR|QS)\b[^.\n]{0,120}/gi;
  let m;
  while ((m = re.exec(text || ''))) {
    const line = norm(m[0]);
    if (/due|order|adjust|review|update/i.test(line)) out.push(line);
  }
  return out.slice(0, 20);
}

// One loading's VALUES and its twelve bound values, in the same order.
const ROW_SQL = "(?, ?, 'AZAMARA BWS', 'monthly', ?, ?, ?, ?, date(?, '-3 day'), ?, ?, ?, ?, ?)";
export const ROW_PARAMS = 12;
export const ROWS_PER_INSERT = Math.floor(100 / ROW_PARAMS); // D1 binds at most 100 values a statement
function rowValues(r, source, today) {
  const lead = r.loading_delivery_date
    ? Math.round((Date.parse(r.loading_delivery_date) - Date.parse(r.due_date)) / 86400000)
    : null;
  const status = r.due_date < today ? 'past_ct' : 'on_track';
  return [
    r.ship, r.po_number, r.loading_port, r.loading_delivery_date,
    Number.isFinite(lead) ? lead : null, r.due_date, r.due_date, status, source,
    r.po_number, r.po_state, r.date_changed,
  ];
}

export async function saveAzamara(db, rows, source) {
  if (!rows.length) return { written: 0, missing: 0 };
  // ONE TRANSACTION. Park the old set, insert the new one, drop the parked
  // set - all in a single db.batch(), which D1 runs as one transaction: a
  // failure anywhere leaves the old set live and untouched. Until 28 Dec 2026
  // the inserts went in batches of 50, each its own transaction, so a failure
  // on the second left 50 new rows live beside 155 parked ones - a state night
  // check 4 then read as "swap done, parked rows are orphans" and deleted,
  // leaving the Monday email 50 of Ray's 155 loadings (audit).
  const today = new Date().toISOString().slice(0, 10);
  const stmts = [db.prepare("UPDATE schedule_order SET source = 'azamara-mls:prev' WHERE source = 'azamara-mls'")];
  for (let i = 0; i < rows.length; i += ROWS_PER_INSERT) {
    const chunk = rows.slice(i, i + ROWS_PER_INSERT);
    stmts.push(db.prepare(
      `INSERT INTO schedule_order
         (ship, voyage, mot, cadence, loading_port, loading_delivery_date,
          total_lead_days, due_date, must_be_in_ct_by, status, source,
          po_number, po_state, date_changed)
       VALUES ${chunk.map(() => ROW_SQL).join(', ')}`
    ).bind(...chunk.flatMap((r) => rowValues(r, source, today))));
  }
  stmts.push(db.prepare("DELETE FROM schedule_order WHERE source = 'azamara-mls:prev'"));
  await db.batch(stmts);
  return { written: rows.length, missing: rows.filter((r) => r.po_state === 'none').length };
}
