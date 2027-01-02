// The night agent.
//
// Runs every night. Its job is to notice the things that break quietly, repair
// what is safe to repair, and stay silent when there is nothing to say. Every
// check here exists because that exact failure already happened once.
//
// DESIGN RULES
//  1. Repairs are only ever DELETES of rows that should not exist. It never
//     invents data, never rewrites a value, never touches obp_* tables - those
//     are a mirror of Ray's export and must stay byte-faithful.
//  2. Anything it cannot repair it reports. Anything it repairs it also reports.
//  3. Silence means healthy. A nightly mail that always arrives gets filtered.
//  4. Every finding names the number AND the population. A bare count is how
//     this project produced three confident wrong answers in one week.

// NORMALISE BY REMOVING HYPHENS *AND* SPACES. Symphony's schedule carries
// "HOTEL BIWEEKLY - HOTEL"; replacing the hyphen with a space leaves a double
// space and the LIKE fails. With the old expression this watchdog would have
// classified all 10 of Symphony's real voyages as out-of-scope and DELETED THEM.
export const ELIGIBLE_MOT_SQL = `(
     UPPER(REPLACE(REPLACE(mot,'-',''),' ','')) LIKE 'HOTELBIWEEKLYHOTEL%'
  OR UPPER(REPLACE(REPLACE(mot,'-',''),' ','')) LIKE 'HOTELMONTHLY%'
  OR mot = 'AZAMARA BWS')`;

// Rows this Worker wrote and may therefore delete. Anything else in
// schedule_order was put there by cims-hon's own ingest and is NOT ours to
// repair - the standing guardrail is that each app manages its own rows. We
// report those and leave them alone.
export const OWNED_SOURCES = "('azamara-mls', 'ordering-schedule')";

// ingest_log IS SHARED. cims-hon's own obp@cims.work route writes into the same
// table - on 10 Sep 2026 it held forty-odd mails from ships' printers, none of
// them ours. So "has any mail arrived?" is not a question this Worker can answer
// by counting rows in that table: it has to count its OWN rows. Everything
// index.js logs carries this source, and the mail-route check below reads it.
export const INGEST_SOURCE = 'weekly-orders-email';

// WHEN THE AZAMARA MLS WE HOLD ARRIVED: the ts of the last ingest that wrote
// it, or null. One definition for the night check and the Monday email, so the
// two can never name different copies. Scoped to this Worker's rows like every
// ingest_log read (the table is shared with cims-hon).
export async function lastAzamaraMls(hon) {
  const r = await hon.prepare(
    `SELECT MAX(ts) ts FROM ingest_log
      WHERE source = '${INGEST_SOURCE}'
        AND note LIKE 'Azamara MLS%' AND note NOT LIKE '% REFUSED:%'`).first();
  return (r && r.ts) || null;
}

// Ray publishes the Azamara MLS monthly. A month plus a week of slack.
export const AZAMARA_MAX_SILENCE_DAYS = 40;
// Ray's monthly usage export is due in the first week of the month
// (tools/README.md). From this day it is missing; a week later it is critical,
// so the night check repeats it weekly until it lands.
export const RAY_EXPORT_DUE_DAY = 8;
export const RAY_EXPORT_CRITICAL_DAY = 15;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

import { voyageStates, dataFaults, escalations, MISSED_CREW_DAYS } from './due.js';
import { quantityFindings, rulesFrom } from './quantity.js';
import { anomalyFindings } from './anomaly.js';
import { SEND_FAILED_MARK } from './sendNote.js';
import { normShip } from './fleet.js';
import { obpSource, CSV_CONSUMPTION } from './obpSource.js';
import { columnsOf } from './schema.js';

const one = async (db, sql, ...b) => (await db.prepare(sql).bind(...b).first()) || {};
const many = async (db, sql, ...b) => ((await db.prepare(sql).bind(...b).all()).results || []);

// ---- check 8 helpers ----
// A cabinet failure whose cause is the key itself, not the file: every mail
// fails the same way until a person fixes the key. null for any other note.
export function cabinetKeyFault(note) {
  const n = String(note || '');
  if (!n.startsWith('Cabinet NOT FILED')) return null;
  if (/CABINET_UPLOAD_KEY is not set/.test(n)) return 'unset';
  if (/HTTP 403: [^;|]*not an upload key/.test(n)) return 'refused';
  return null;
}

// The months a refused usage mail was about, from its workbook names ("Royal
// January 2026.xlsx"). null unless EVERY workbook names one: a mail that
// cannot be placed stays reported.
const MONTH_RE = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s._-]+(20\d\d)\b/i;
const MON3 = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export function refusedMonths(note) {
  const m = String(note || '').match(/^Usage export REFUSED:[\s\S]* \| files: (.+)$/);
  if (!m) return null;
  const books = m[1].split(', ').filter((f) => !/\.(png|jpe?g|gif|bmp)$/i.test(f.trim()));
  if (!books.length) return null;
  const months = new Set();
  for (const f of books) {
    const x = f.match(MONTH_RE);
    if (!x) return null;
    months.add(`${x[2]}-${String(MON3.indexOf(x[1].toLowerCase()) + 1).padStart(2, '0')}`);
  }
  return [...months];
}

// 48 ships; the smallest brand file (Azamara) is 4 of them. 44 or fewer can
// mean a brand is missing, so only 45 or more is a whole month. January and
// February 2026 loaded 47, October and November 49.
const WHOLE_MONTH_SHIPS = 45;
// True when every month the refused mail was about has since been loaded whole
// from OBP's export. Any doubt, or a read that fails, answers false.
export async function usageRefusalMadeGood(hon, row) {
  const months = refusedMonths(row && row.note);
  if (!months) return false;
  try {
    for (const mo of months) {
      const r = await hon.prepare(
        `SELECT COUNT(DISTINCT ship) ships FROM ${CSV_CONSUMPTION}
          WHERE month = ?1 AND source = 'ray-export' AND loaded_at > ?2`).bind(mo, row.ts).first();
      if (!r || !(Number(r.ships) >= WHOLE_MONTH_SHIPS)) return false;
    }
    return true;
  } catch (_) { return false; }
}

export async function runWatchdog(env, today, { repair = true } = {}) {
  const hon = env.HON;
  const findings = [];
  const repairs = [];
  const add = (severity, check, detail) => findings.push({ severity, check, detail });

  // ---- 1. Is the OBP feed still arriving? ----
  // Every number this system prints is a statement about stale data if this
  // stops and nobody notices.
  //
  // JUDGE THE COPY THE READERS USE. Checks 1 and 1b once watched only the
  // workbook mirror (obp_*). From 17 Sep that copy was frozen while every
  // reader ran on the fresh CSV copy, so "needs a human" stood 26 days about a
  // table nothing here read (13 Oct 2026). Worse, once the workbook mail is
  // retired the mirror stops entirely and check 1 would page critical every
  // night forever. So age and movement are judged on obpSource's choice; the
  // CSV copy's age is check 1c. The mirror gets one worth-knowing line below.
  let using = null;
  try { using = await obpSource(hon); } catch (_) { using = null; }
  const onCsv = (kind) => Boolean(using && using[kind] && using[kind].source === 'csv');
  const snap = await one(hon,
    `SELECT MAX(snapshot_date) inv, (SELECT MAX(snapshot_date) FROM obp_intransit) it FROM obp_inventory`);
  for (const [name, d, kind] of [['obp_inventory', snap.inv, 'inventory'], ['obp_intransit', snap.it, 'intransit']]) {
    if (onCsv(kind)) continue;
    const age = d ? Math.round((Date.parse(today) - Date.parse(d)) / 86400000) : null;
    if (age === null) add('critical', 'feed', `${name} has no snapshot at all`);
    else if (age >= 2) add(age >= 4 ? 'critical' : 'warn', 'feed',
      `${name} last snapshot ${d}, ${age} days old`);
  }

  // ---- 1b. Is the feed MOVING, or only being re-stamped? ----
  // snapshot_date is stamped at ingest and advances every morning whether or
  // not a single value changed, so a permanently frozen source reads as
  // permanently fresh to check 1. 10-14 Sep 2026: five snapshots of
  // obp_inventory, 3482 rows / 13990 on hand every one of them, and check 1
  // said "fresh" every night. The night reader found it by hand, not this
  // Worker. Same class of error as the quantity and waste-box rules before it:
  // the check read the wrong column. Compare CONTENT across recent snapshots.
  // On the CSV copy this is the real alarm: OBP's own export has stopped.
  const frozenFor = async (table, valueCol) => {
    const rows = (await many(hon,
      `SELECT snapshot_date d, COUNT(*) n, ROUND(SUM(${valueCol}), 2) s
         FROM ${table} GROUP BY snapshot_date ORDER BY snapshot_date DESC LIMIT 7`)) || [];
    let run = rows.length ? 1 : 0;
    for (let i = 1; i < rows.length; i++) {
      if (rows[i].n === rows[0].n && rows[i].s === rows[0].s) run++;
      else break;
    }
    return { run, latest: rows[0] || null, since: run ? rows[run - 1].d : null };
  };
  for (const [kind, col] of [['inventory', 'on_hand'], ['intransit', 'qty']]) {
    const table = onCsv(kind) ? using[kind].table : `obp_${kind}`;
    const f = await frozenFor(table, col);
    if (f.run >= 3) add(f.run >= 5 ? 'critical' : 'warn', 'feed_frozen',
      `${table} content identical for ${f.run} consecutive snapshots ` +
      `(${f.latest.n} rows, total ${f.latest.s}) - the source is not moving even though snapshot_date is`);
  }

  // The workbook mirror, while the readers are on the CSV copy: worth knowing,
  // not a page. It refreshes only when someone opens the workbook in desktop
  // Excel, and cims-hon still builds receipts and consumption from it until it
  // is repointed at the CSV copy. Silent once the workbook mail stops.
  // obpSource's own frozen flag is only computed when the CSV copy is older,
  // so on a same-day tie (the normal case) it reads false: measure it here.
  if (onCsv('inventory')) {
    const mAge = snap.inv ? Math.round((Date.parse(today) - Date.parse(snap.inv)) / 86400000) : null;
    const m = mAge !== null && mAge < 2 ? await frozenFor('obp_inventory', 'on_hand') : null;
    if (m && m.run >= 3) add('warn', 'mirror_stale',
      `the OBP workbook copy (obp_inventory) last changed ${m.since} and has been re-sent unchanged since - ` +
      `it refreshes only when someone opens OBPInventoryReporting.Linked.xlsx in desktop Excel. This Worker reads the CSV copy ` +
      `(${using.csv.inventory}); cims-hon still builds receipts and consumption from the workbook until it reads weekly_obp_order`);
  }

  // ---- 1c. Which copy of OBP is being read, and is the CSV route alive? ----
  // The readers take the fresher of the workbook mirror and this Worker's own
  // CSV copy (obpSource.js). Once the CSV route exists it is the copy that
  // moves every night; if it stops, the readers fall back to the mirror, which
  // is the copy that stalls - so the fallback itself is worth a line.
  let source = null;
  try {
    const src = await obpSource(hon);
    source = { inventory: src.inventory.source, intransit: src.intransit.source,
      csv_snapshot: src.csv.inventory, mirror_snapshot: src.mirror.inventory };
    if (src.csv.inventory) {
      const age = Math.round((Date.parse(today) - Date.parse(src.csv.inventory)) / 86400000);
      if (age >= 2) add(age >= 4 ? 'critical' : 'warn', 'csv_feed',
        `the OBP CSV copy last arrived ${src.csv.inventory}, ${age} days ago - the readers have fallen back ` +
        `to the workbook mirror (${src.mirror.inventory || 'none'}), the copy that stalls. Check the ` +
        `"HON — nightly OBP" flow (Miguel's Power Automate) still attaches the three CSVs and sends to obp-csv@cims.work`);
    }
  } catch (e) {
    add('warn', 'csv_feed', `source check threw: ${String(e && e.message || e)}`);
  }

  // ---- 1d. Readings that are absent, not zero. ----
  // runwayDb skips an item whose on-hand is NULL instead of calling it empty.
  // That silence has to be visible somewhere, or a broken column would just
  // make the fleet look calm. Counted from the latest inventory snapshot.
  try {
    const src = await obpSource(hon);
    const t = src.inventory.table;
    const r = await hon.prepare(
      `SELECT COUNT(*) n, SUM(CASE WHEN on_hand IS NULL THEN 1 ELSE 0 END) blank
         FROM ${t} WHERE snapshot_date = (SELECT MAX(snapshot_date) FROM ${t})`).first();
    const n = Number((r && r.n) || 0);
    const blank = Number((r && r.blank) || 0);
    if (n && blank) add(blank > n * 0.05 ? 'critical' : 'warn', 'on_hand_unread',
      `${blank} of ${n} rows in the latest ${src.inventory.source} inventory snapshot carry no on-hand reading - ` +
      `those items are not judged for stockouts (an unknown shelf is not an empty one). Check the Quantity column of the export`);
  } catch (e) {
    add('warn', 'on_hand_unread', `unread check threw: ${String(e && e.message || e)}`);
  }

  // ---- 2. ETA format drift ----
  // obp_intransit.eta is an Excel serial in a TEXT column. If Ray's export ever
  // switches to real dates, every date comparison silently matches nothing and
  // the weekly email goes quiet while ships miss containers.
  const eta = await one(hon,
    `SELECT COUNT(*) n, SUM(CASE WHEN eta GLOB '[0-9]*' THEN 0 ELSE 1 END) bad
       FROM obp_intransit WHERE snapshot_date = (SELECT MAX(snapshot_date) FROM obp_intransit)`);
  if (eta.n && eta.bad) add('critical', 'eta_format',
    `${eta.bad} of ${eta.n} in-transit rows have a non-numeric eta - the export format may have changed`);

  // ---- 3. Scope boundary: only our supply stream may be stored ----
  // Ray, 9 Sep 2026: the other MOTs belong to other departments and are not
  // ours to touch or even look at.
  const strays = await many(hon,
    `SELECT mot, source, COUNT(*) n FROM schedule_order
      WHERE NOT ${ELIGIBLE_MOT_SQL} GROUP BY mot, source`);
  const ours = strays.filter((r) => ['azamara-mls', 'ordering-schedule'].includes(r.source));
  const theirs = strays.filter((r) => !['azamara-mls', 'ordering-schedule'].includes(r.source));
  if (ours.length) {
    const total = ours.reduce((s, r) => s + r.n, 0);
    if (repair) {
      await hon.prepare(
        `DELETE FROM schedule_order WHERE NOT ${ELIGIBLE_MOT_SQL} AND source IN ${OWNED_SOURCES}`
      ).run();
      repairs.push(`removed ${total} out-of-scope rows we wrote (${ours.map((r) => r.mot).join(', ')})`);
    } else {
      add('warn', 'scope', `${total} out-of-scope rows from our own ingest: ${ours.map((r) => `${r.mot} x${r.n}`).join(', ')}`);
    }
  }
  // NEVER auto-delete another app's rows. cims-hon's schedule ingest owns them,
  // and a watchdog that quietly deletes a neighbour's data is worse than the
  // problem it is solving.
  for (const t of theirs) {
    add('warn', 'scope',
      `${t.n} rows with MOT "${t.mot}" from source "${t.source}" are outside our stream - NOT touched, ${t.source} owns them`);
  }

  // ---- 4. Orphaned Azamara swap rows ----
  // saveAzamara parks the previous publication as 'azamara-mls:prev' and deletes
  // it after the insert. If that run dies between the two, the parked set stays
  // and every Azamara voyage appears twice.
  // WHICH HALF OF THE SWAP DIED DECIDES THE REPAIR. saveAzamara parks the old
  // set, writes the new one, then deletes the parked set. Die AFTER the write
  // and the parked rows are a duplicate: delete them. Die BEFORE it (the
  // insert batch failed) and the parked rows are the ONLY copy of Ray's MLS:
  // deleting them would leave the four Azamara ships with no schedule at all,
  // quietly, the night after a bounce nobody read. Restore those instead.
  const orphan = await one(hon,
    `SELECT COUNT(*) n FROM schedule_order WHERE source = 'azamara-mls:prev'`);
  if (orphan.n) {
    const live = await one(hon, `SELECT COUNT(*) live FROM schedule_order WHERE source = 'azamara-mls'`);
    const liveN = Number(live.live) || 0;
    // FEWER LIVE ROWS THAN PARKED ONES IS A SWAP THAT DIED MID-WRITE, not a
    // finished one: the parked set is the fuller copy. Until 28 Dec 2026 any
    // live row at all read as "done" and the parked set was deleted - 50 of
    // 155 loadings kept (audit). saveAzamara now swaps in one transaction, so
    // this is the repair for a state older code could leave.
    if (liveN < Number(orphan.n)) {
      if (repair) {
        if (liveN) await hon.prepare(`DELETE FROM schedule_order WHERE source = 'azamara-mls'`).run();
        await hon.prepare(`UPDATE schedule_order SET source = 'azamara-mls' WHERE source = 'azamara-mls:prev'`).run();
        repairs.push(liveN
          ? `restored ${orphan.n} parked azamara-mls:prev rows and removed ${liveN} partial new rows: the MLS swap died mid-write, so the parked set was the whole copy`
          : `restored ${orphan.n} parked azamara-mls:prev rows: the MLS swap wrote no new set, so they were the only copy`);
      } else add('critical', 'orphan_rows', liveN
        ? `${orphan.n} azamara-mls:prev rows beside only ${liveN} live azamara-mls rows - a swap died mid-write and the parked set is the fuller copy; restore it, never delete it`
        : `${orphan.n} azamara-mls:prev rows and NO live azamara-mls rows - a failed swap left the parked set as the only copy; restore it, never delete it`);
    } else if (repair) {
      await hon.prepare(`DELETE FROM schedule_order WHERE source = 'azamara-mls:prev'`).run();
      repairs.push(`cleared ${orphan.n} orphaned azamara-mls:prev rows from a failed swap`);
    } else add('warn', 'orphan_rows', `${orphan.n} azamara-mls:prev rows left behind beside ${live.live} live rows`);
  }

  // ---- 5. Duplicate voyages ----
  // A re-ingest without a clean delete doubles rows, which doubles a ship in the
  // weekly email and destroys its credibility faster than a missed order.
  //
  // TWO BUGS LIVED IN THIS REPAIR AND BOTH COULD DESTROY DATA.
  //
  // 1. The DELETE had NO WHERE CLAUSE beyond the id test, and its subquery
  //    grouped over the WHOLE TABLE. Detecting a duplicate among our own rows
  //    therefore de-duplicated every other MOT and every other app's rows too,
  //    keeping whichever happened to have the lower id. That breaks design rule
  //    1 and the standing guardrail that each app manages its own rows. Both
  //    the DELETE and its subquery are now scoped to our stream and our sources.
  //
  // 2. It grouped on `voyage`, which is NULL for every Azamara row with no PO,
  //    and SQLite groups NULLs together. Two genuinely different loadings that
  //    happened to share a due date looked like duplicates and one was deleted.
  //    Use the SAME never-null key as due.js - one definition per concept.
  const DUPE_KEY = "ship, COALESCE(voyage, loading_delivery_date, due_date), mot, due_date";
  const SCOPE = `${ELIGIBLE_MOT_SQL} AND source IN ${OWNED_SOURCES}`;
  const dupes = await many(hon,
    `SELECT ship, voyage, mot, due_date, COUNT(*) n FROM schedule_order
      WHERE ${SCOPE}
      GROUP BY ${DUPE_KEY} HAVING COUNT(*) > 1`);
  // Duplicates in rows we do NOT own are reported and left completely alone.
  const foreignDupes = await many(hon,
    `SELECT source, COUNT(*) n FROM (
       SELECT source FROM schedule_order
        WHERE ${ELIGIBLE_MOT_SQL} AND source NOT IN ${OWNED_SOURCES}
        GROUP BY ${DUPE_KEY}, source HAVING COUNT(*) > 1)
      GROUP BY source`);
  if (dupes.length) {
    if (repair) {
      await hon.prepare(
        `DELETE FROM schedule_order
          WHERE ${SCOPE}
            AND id NOT IN (
              SELECT MIN(id) FROM schedule_order
               WHERE ${SCOPE}
               GROUP BY ${DUPE_KEY})`
      ).run();
      repairs.push(`de-duplicated ${dupes.length} voyage rows we wrote`);
    } else add('warn', 'duplicates', `${dupes.length} duplicated voyage rows in our own sources`);
  }
  for (const f of foreignDupes) {
    add('warn', 'duplicates',
      `${f.n} duplicated voyage groups from source "${f.source}" - NOT touched, ${f.source} owns them`);
  }

  // ---- 6. Schedule coverage and staleness ----
  // A ship whose schedule runs out stops being checkable and says nothing about
  // it. Silence is exactly how an order gets forgotten.
  const cover = await many(hon,
    `SELECT ship, MAX(loading_delivery_date) last_load, COUNT(*) rows_
       FROM schedule_order WHERE ${ELIGIBLE_MOT_SQL} GROUP BY ship`);
  const fleet = await one(hon, `SELECT COUNT(DISTINCT ship) n FROM par`);
  const covered = cover.length;
  if (fleet.n && covered < fleet.n) {
    add('warn', 'coverage',
      `${covered} of ${fleet.n} ships have an ordering schedule loaded - the rest cannot be checked at all`);
  }
  for (const c of cover) {
    const daysLeft = Math.round((Date.parse(c.last_load) - Date.parse(today)) / 86400000);
    if (daysLeft < 0) add('critical', 'schedule_expired',
      `${c.ship} schedule ended ${c.last_load} - it is invisible to the weekly check`);
    else if (daysLeft < 30) add('warn', 'schedule_expiring',
      `${c.ship} schedule runs out in ${daysLeft} days (${c.last_load}) - ask Ray for the next one`);
  }

  // ---- 7. Did the weekly email actually send? ----
  //
  // EVERY QUERY IN THIS FILE READS OUR OWN ROWS ONLY. `ingest_log` is SHARED
  // with cims-hon, and index.js already learned this once: "rows that look
  // exactly like ours once source said 'email' for both". Five of the six reads
  // here still scanned the whole table by note text.
  //
  // It went off on 22 Sep 2026, the morning after cims-hon deployed the
  // store-then-process inbox sweeper we specified for it. The sweeper writes
  // sender='cron', note "swept 1: 1 done, 0 failed" - and `note LIKE '%FAILED%'`
  // is case-insensitive in SQLite, so a row reporting ZERO failures raised a
  // CRITICAL "send_failed" against a send that never happened and never failed.
  //
  // Two faults, so two fixes. The scope is the real one: a check that reads
  // another app's rows will break every time that app ships anything, and the
  // contract we handed cims-hon only protected OUR reads of THEIR existing
  // rows - it could not protect us from a NEW row type, because scoping was
  // always our side of the bargain. The wording is the second: every failure
  // this project writes is "<something> send FAILED: ...", which cannot match
  // "0 failed", so match that and nothing else.
  //
  // The sender list is ('cron','watchdog'), not 'cron' alone: the night
  // check's OWN digest failure is written by 'watchdog' (index.js), and
  // 'cron' alone had never caught it. An alarm system that cannot report
  // its own failure to deliver is the one blind spot worth the most.
  const lastSend = await one(hon,
    `SELECT MAX(ts) ts FROM ingest_log
      WHERE source = '${INGEST_SOURCE}' AND sender = 'cron' AND note LIKE '%send%'`);
  const fails = await many(hon,
    `SELECT ts, note FROM ingest_log
      WHERE source = '${INGEST_SOURCE}' AND sender IN ('cron', 'watchdog')
        AND note LIKE '%${SEND_FAILED_MARK}%' AND ts >= datetime(?, '-8 day')
      ORDER BY ts DESC LIMIT 5`, today);
  for (const f of fails) add('critical', 'send_failed', `${f.ts}: ${f.note}`);

  // ---- 8. Ingest refusals ----
  // The Azamara handler refuses partial writes rather than corrupting the table.
  // A refusal is correct behaviour AND a thing a human must look at.
  // So does the usage-export mail-in (rayExport.js, 28 Dec 2026): a month in
  // progress, the wrong file or a month with no count on file writes nothing,
  // and the sender is told by mail (mailBack.js, 28 Dec 2026); this is how
  // Miguel hears. Also a file that could not be put in the Brain's cabinet
  // (Miguel, 28 Dec: "save all the files in the cabinet") and a reply to the
  // sender that cims-mailer did not send: both mean a person was not told.
  const refused = await many(hon,
    `SELECT ts, note FROM ingest_log
      WHERE source = '${INGEST_SOURCE}'
        AND (note LIKE 'Azamara MLS REFUSED%' OR note LIKE 'Usage export REFUSED%'
             OR note LIKE 'Cabinet NOT FILED%' OR note LIKE 'Reply NOT SENT%')
        AND ts >= datetime(?, '-8 day')
      ORDER BY ts DESC LIMIT 200`, today);
  // ONE CAUSE, ONE LINE; A REFUSAL THAT WAS MADE GOOD IS NOT ONE (2 Jan 2027).
  // The digest of 2 Jan said "5 things need a human". Four were the same unset
  // secret, one line per mail, each NEW because the file names differ; the
  // fifth was January 2026, loaded 13 hours before the digest went out. The
  // cap of 5 rows was also full of cabinet lines, so an older MLS refusal
  // would have been pushed out of sight.
  const keyFaults = refused.filter((r) => cabinetKeyFault(r.note));
  const rest = refused.filter((r) => !cabinetKeyFault(r.note));
  if (keyFaults.length) {
    const unset = keyFaults.filter((r) => cabinetKeyFault(r.note) === 'unset');
    const wrong = keyFaults.filter((r) => cabinetKeyFault(r.note) === 'refused');
    // Counts only, no file names: the finding's memory key masks digits, so
    // the line is NEW once, then quiet, then a weekly reminder.
    if (unset.length && !env.CABINET_UPLOAD_KEY) {
      add('critical', 'cabinet_key', `The secret CABINET_UPLOAD_KEY is not set on weekly-orders-email, so no file mailed to ` +
        `usage@ or azamara@ is kept in the Brain's cabinet (${unset.length} mail(s) in the last 8 days). The files are still read and loaded. ` +
        `Set it in Cloudflare: Workers & Pages, weekly-orders-email, Settings, Variables and Secrets`);
    } else if (unset.length) {
      add('warn', 'cabinet_key', `CABINET_UPLOAD_KEY is set now. Files on ${unset.length} mail(s) that came before it were not kept in the cabinet: file them by hand or have them mailed again`);
    }
    if (wrong.length) {
      add('critical', 'cabinet_key', `The Brain's cabinet refuses the key in CABINET_UPLOAD_KEY (HTTP 403, ${wrong.length} mail(s) in the last 8 days). Replace it with the current upload key`);
    }
  }
  let shown = 0;
  for (const r of rest) {
    if (await usageRefusalMadeGood(hon, r)) continue;
    if (shown++ < 10) add('critical', 'ingest_refused', `${r.ts}: ${r.note}`);
  }
  if (shown > 10) add('critical', 'ingest_refused', `${shown - 10} more refusal(s) in the last 8 days, see ingest_log`);

  // ---- 9. Is any mail reaching this Worker at all? ----
  // THE FAILURE THIS EXISTS FOR. On 10 Sep 2026 Ray's MLS bounced back to Ray:
  //   550 5.1.1 Address does not exist  (route1.mx.cloudflare.net)
  // The Cloudflare Email Routing rule for azamara@cims.work had never been
  // created, so the mail never reached this Worker's email() handler. Not one
  // MLS has ever been ingested here. Every other check ran clean, because a
  // feed that has NEVER delivered looks exactly like a feed with nothing new
  // to say - and /health reported 14 azamara-mls rows the whole time, because
  // those were loaded by another path. Ray found out. This system did not.
  //
  // The three cases are kept apart on purpose: each one is a different person
  // doing a different thing, and "the feed is quiet" tells nobody which.
  //   nothing has ever arrived   -> the ROUTE does not exist    (Cloudflare)
  //   mail arrives, no MLS in it -> the route works, the identity test or the
  //                                 format does not             (code, or Ray)
  //   an MLS arrived, long ago   -> Ray has stopped sending     (Ray)
  const lastMls = { ts: await lastAzamaraMls(hon) };
  const inbound = await one(hon,
    `SELECT COUNT(*) n, MAX(ts) ts FROM ingest_log
      WHERE source = '${INGEST_SOURCE}' AND sender NOT IN ('cron', 'watchdog')`);
  const mlsAge = lastMls.ts
    ? Math.round((Date.parse(today) - Date.parse(String(lastMls.ts).slice(0, 10))) / 86400000)
    : null;

  if (!inbound.n) {
    add('critical', 'mail_route',
      'no email has EVER reached this Worker. The Azamara MLS arrives by mail and nothing else ' +
      'feeds it, so this is not a quiet month - the Email Routing rule for azamara@cims.work is ' +
      'missing or points elsewhere. A bounce on 10 Sep 2026 read 550 5.1.1 "Address does not ' +
      'exist". Any azamara-mls rows already in schedule_order came from another path and are ' +
      'frozen: nothing can refresh them, and a date that moves will not be seen.');
  } else if (mlsAge === null) {
    add('critical', 'mail_route',
      `${inbound.n} emails have reached this Worker and NOT ONE was recognised as an Azamara MLS ` +
      `(the most recent arrived ${inbound.ts}). The route works; the subject and attachment test ` +
      `or Ray's format does not. Every rejected mail is in ingest_log with its subject - read ` +
      `those before changing the test.`);
  } else if (mlsAge > AZAMARA_MAX_SILENCE_DAYS) {
    add('critical', 'mail_route',
      `the last Azamara MLS was ingested ${lastMls.ts}, ${mlsAge} days ago. Ray publishes it ` +
      `monthly, so more than ${AZAMARA_MAX_SILENCE_DAYS} days means it has stopped arriving and ` +
      `the Azamara due dates are going stale.`);
  }

  // ---- 10. Does the ship name in the schedule match the ship name in OBP? ----
  // The whole "is it ordered" test is a join on ship name. If the two sources
  // ever spell a ship differently - "Allure of the Seas" against "Allure" -
  // that ship's order_lines is 0 for every voyage and it is reported as MISSING
  // EVERYTHING, confidently, forever. Or the reverse: a rename makes the fleet
  // look clean. Neither failure raises an error anywhere. Check it explicitly.
  // ON THE COPY THE READERS USE. due.js joins on the fresher copy (obpSource);
  // this read the workbook mirror whatever the readers used, so once the
  // mirror stops (it last moved 13 Oct 2026) the check would fall silent on
  // an empty list while the join it guards ran on the CSV copy.
  const trTable = using && using.intransit && using.intransit.table ? using.intransit.table : 'obp_intransit';
  const schedShips = (await many(hon,
    `SELECT DISTINCT ship FROM schedule_order WHERE ${ELIGIBLE_MOT_SQL}`)).map((r) => r.ship);
  const obpShips = (await many(hon,
    `SELECT DISTINCT ship FROM ${trTable}
      WHERE snapshot_date = (SELECT MAX(snapshot_date) FROM ${trTable})`)).map((r) => r.ship);
  const obpSet = new Set(obpShips.map(normShip));
  const unmatched = schedShips.filter((s2) => s2 && !obpSet.has(normShip(s2)));
  if (obpShips.length && unmatched.length) {
    add(unmatched.length === schedShips.length ? 'critical' : 'warn', 'ship_join',
      `${unmatched.length} of ${schedShips.length} scheduled ships have no name match in the ` +
      `latest OBP in-transit snapshot (${trTable}), so every voyage they have reads as unordered: ` +
      `${unmatched.slice(0, 8).join(', ')}${unmatched.length > 8 ? ', ...' : ''}`);
  }

  // ---- 11. Did the weekly run happen at all? ----
  // The weekly cron used to return silently when nothing was due, which is
  // indistinguishable from the cron never firing. That is not hypothetical: a
  // cron on this Worker has already been wrong twice, once pointing at Sunday
  // and once running the wrong code path entirely. index.js now logs every
  // weekly run including the quiet ones, so an absence here is real.
  const lastWeekly = await one(hon,
    `SELECT MAX(ts) ts FROM ingest_log
      WHERE source = '${INGEST_SOURCE}' AND sender = 'cron' AND note LIKE 'weekly run%'`);
  const weeklyAge = lastWeekly.ts
    ? Math.round((Date.parse(today) - Date.parse(String(lastWeekly.ts).slice(0, 10))) / 86400000)
    : null;
  if (weeklyAge === null) {
    add('warn', 'weekly_silent', 'no weekly run has ever been logged - the Monday cron may not be firing');
  } else if (weeklyAge > 8) {
    add('critical', 'weekly_silent',
      `the last weekly run was ${lastWeekly.ts} (${weeklyAge} days ago) - the Monday cron has stopped`);
  }

  // ---- 12 to 14. Everything that needs the classified voyage list ----
  // Wrapped: a failure in an added check must never stop the repairs above from
  // being reported. A watchdog that dies mid-run is a watchdog that lies.
  let states = null;
  try {
    states = await voyageStates(hon, today);
  } catch (e) {
    add('critical', 'self_check', `voyageStates failed: ${String(e && e.message || e)}`);
  }

  if (states) {
    // 12. Rows with no due date. They cannot be shown to a ship - a deadline
    // warning with no deadline in it is the exact excuse this system removes -
    // so they are an ingest fault and they belong here, not in the fleet email.
    const faults = dataFaults(states);
    if (faults.length) {
      add('critical', 'no_due_date',
        `${faults.length} of ${states.length} eligible voyages are UNUSABLE - no due date or no loading ` +
        `date - so they can neither be checked nor told to a ship: ` +
        `${faults.slice(0, 5).map((f) => `${f.ship} ${f.loading_delivery_date || 'no loading date'} (${f.state})`).join(', ')}`);
    }

    // Past the cut-off long enough that no crew can act. These leave the weekly
    // email on purpose; if they left it silently as well, a missed container
    // would simply stop being mentioned by anything.
    const stale = escalations(states);
    if (stale.length) {
      add('critical', 'escalation',
        `${stale.length} voyages are more than ${MISSED_CREW_DAYS} days past their cut-off. The ship cannot ` +
        `order these now - they need an emergency-freight decision: ` +
        `${stale.slice(0, 5).map((f) => `${f.ship} due ${f.due_date}`).join(', ')}`);
    }

    // 13. Does the order that exists contain what the ship needs?
    try {
      const q = await quantityFindings(hon, states, rulesFrom(env.QUANTITY_RULES));
      if (!q.ran) {
        add('warn', 'quantity_blocked', `completeness check did not run - ${q.reason}`);
      } else {
        for (const f of q.findings) {
          add(f.severity, 'quantity', `${f.ship} loading ${f.loading_delivery_date}: ${f.detail}`);
        }
      }
    } catch (e) {
      add('warn', 'quantity_blocked', `completeness check threw: ${String(e && e.message || e)}`);
    }
  }

  // 14. Inventory anomalies against each ship's own trailing history.
  try {
    const a = await anomalyFindings(hon);
    if (!a.ran) add('warn', 'anomaly_blocked', `anomaly check did not run - ${a.reason}`);
    else for (const f of a.findings) add(f.severity, 'anomaly', `${f.ship}: ${f.detail}`);
  } catch (e) {
    add('warn', 'anomaly_blocked', `anomaly check threw: ${String(e && e.message || e)}`);
  }

  // ---- 14b. A queue row claimed and never finished. ----
  // runSendRequests claims a row before sending; if the isolate dies mid-way
  // the row stays 'claimed' with nothing sent and nothing said.
  try {
    const stuck = await many(hon,
      `SELECT id, ship, kind, done_at, requested_at, result FROM weekly_send_request
        WHERE (result = 'claimed' AND done_at < datetime('now', '-30 minutes'))
           OR (result LIKE 'waiting:%' AND done_at IS NULL AND requested_at < datetime('now', '-2 hours'))
        ORDER BY id LIMIT 20`);
    for (const r of stuck) add('critical', 'queue_stuck', r.result === 'claimed'
      ? `send request #${r.id} (${r.kind || 'weekly'} ${r.ship}) was claimed at ${r.done_at} and never finished - re-queue it or mark it done by hand`
      : `send request #${r.id} (${r.kind || 'weekly'} ${r.ship}) has been ${String(r.result).slice(0, 160)} since ${r.requested_at}; it is retried every 15 minutes and nothing has gone out`);
  } catch (_) { /* table may not exist yet */ }

  // ---- 15. Did the Monday emails actually land? ----
  // cims-mailer records every send and Resend's delivery webhooks update it:
  // delivered, delayed, bounced, complained. Forty-eight emails went out and
  // nothing read the answer. MAIL is a read-only binding to cims-mail's D1;
  // without it this check cannot run and says so in counts, never as a finding
  // that would make a clean fixture look sick.
  let delivery = 'no MAIL binding';
  if (env.MAIL) {
    try {
      const mails = await many(env.MAIL,
        `SELECT to_json, subject, status, delivery_status, delivery_detail, created_at
           FROM mail_log
          WHERE app = 'weekly-orders-email' AND template_id IN ('orders-due-weekly', 'ordering-schedule-chase')
            AND created_at >= datetime(?, '-8 day')
          ORDER BY created_at DESC LIMIT 200`, today);
      for (const m of mails) {
        let to = '';
        try { to = JSON.parse(m.to_json || '[]').join(', '); } catch (_) { to = String(m.to_json || ''); }
        const bad = ['failed', 'dead'].includes(m.status) || ['bounced', 'complained', 'failed'].includes(m.delivery_status);
        if (bad) {
          add('critical', 'delivery',
            `${m.subject} -> ${to}: ${m.delivery_status || m.status}` +
            (m.delivery_detail ? ` (${String(m.delivery_detail).slice(0, 120)})` : '') +
            ` - that ship did not get its email`);
        } else if (m.delivery_status === 'delayed') {
          add('warn', 'delivery', `${m.subject} -> ${to}: delayed since ${m.created_at}`);
        }
      }
      delivery = `${mails.length} weekly emails checked`;
    } catch (e) {
      add('warn', 'delivery_blocked', `delivery check threw: ${String(e && e.message || e)}`);
    }
  }

  // ---- 16. Is last month's usage OBP's figure, or only ours? ----
  // The email plans on the higher of last month and the 3-month average
  // (since 17 Nov 2026; last month alone before that, Ray 12 Oct). OBP's figure,
  // from Ray's monthly export, nets everything OBP knows. Ours is the counts,
  // with transfers to other ships netted and nothing else (transfers.js).
  // Ray's October 2026 export never came: the 16 Nov email planned on our
  // October, and two of the five lines Ray checked were wrong on usage
  // (Infinity: 4 toners sent to Eclipse; Pursuit: counts he says are wrong).
  // Nothing anywhere said the export was missing. This says it, to Miguel.
  // A row counts as OBP's when its source is not 'computed', the engine's
  // own test (runwayDb.js). No table: the Worker's DDL has not run, which the
  // other checks surface; this one says nothing rather than guess.
  try {
    const day = Number(String(today).slice(8, 10));
    const cols = day >= RAY_EXPORT_DUE_DAY ? await columnsOf(hon, CSV_CONSUMPTION) : null;
    if (cols && cols.has('source')) {
      const [y, mo] = String(today).slice(0, 7).split('-').map(Number);
      const idx = y * 12 + (mo - 1) - 1;
      const prev = `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
      const name = MONTHS[idx % 12];
      const m = await one(hon,
        `SELECT SUM(CASE WHEN COALESCE(source, '') <> 'computed' THEN 1 ELSE 0 END) obp,
                SUM(CASE WHEN source = 'computed' THEN 1 ELSE 0 END) ours
           FROM ${CSV_CONSUMPTION} WHERE month = ?`, prev);
      if (!Number(m.obp)) {
        add(day >= RAY_EXPORT_CRITICAL_DAY ? 'critical' : 'warn', 'usage_export',
          `Ray's ${name} usage export from OBP is not loaded. The Monday email plans on ` +
          (Number(m.ours) ? `our own ${name} figures, from the counts` : `cims-hon's month-end counts`) +
          `, not OBP's own figure. The three brand files (Azamara, Royal, ` +
          `Celebrity) go to usage@cims.work, which loads them: Jonathan sends them, Ray is the backup`);
      }
    }
  } catch (e) {
    add('warn', 'usage_export_blocked', `usage export check threw: ${String(e && e.message || e)}`);
  }

  return {
    today,
    healthy: findings.length === 0 && repairs.length === 0,
    repairs,
    findings,
    counts: {
      critical: findings.filter((f) => f.severity === 'critical').length,
      warn: findings.filter((f) => f.severity === 'warn').length,
      ships_covered: covered,
      fleet: fleet.n || null,
      last_send: lastSend.ts || null,
      obp_source: source,
      delivery,
    },
  };
}

// ---- Memory: what has this watchdog already said? ----
//
// Miguel, 10 Sep 2026, on why WATCHDOG_TO was emptied: "this watchdog HAS NO
// STATE - it cannot tell that it said the same thing yesterday, so a standing
// condition would have arrived nightly forever. A nightly mail that always
// arrives is one that gets filtered." So: a finding is NEW the first night it
// appears and is mailed then; after that it is standing and stays quiet; a
// CRITICAL finding still standing a week later is mentioned again, once a
// week, so a real problem cannot go silent either. The key strips digits, so
// "3 days old" and "4 days old" are the same finding, not two new ones.
//
// weekly_watchdog_seen is this Worker's own table. Rows older than 30 days
// are dropped; a finding that comes back after a month is new again.
//
// A FINDING THAT CLEARED AND CAME BACK IS NEWS, NOT "STILL STANDING".
// Production, 6 Oct 2026: feed_frozen stood 17-30 Sep, the mirror refreshed
// on 30 Sep, the finding was ABSENT on five consecutive nights, and when it
// returned the digest read "STILL STANDING 19 DAYS" - a weekly reminder for a
// condition that had cleared. The row never forgot, because a row only ages
// out after 30 UNSEEN days, and the reminder clock ran from first_seen.
// So: a finding whose last_seen is older than the last night the check RAN
// has genuinely cleared in between; its return is mailed as fresh, tagged
// `returned`, and its clock restarts. The last run night is read from this
// Worker's own "night check" lines in ingest_log, so a night the cron did not
// fire at all is not mistaken for a night the finding was absent.
export const SEEN_TABLE = 'weekly_watchdog_seen';
export const REMIND_EVERY_DAYS = 7;
export const findingKey = (f) => `${f.check}|${String(f.detail || '').replace(/\d+/g, '#').slice(0, 300)}`;

// A finding is remembered by check and detail (digits masked), NOT by
// severity: the same feed finding grows from warn to critical as the days
// pass, and that growth is news - it is mailed as fresh (review of 17 Sep
// 2026: it used to be "standing", heard at day 7 at the earliest). Reminders
// run from the last time the finding was mailed, not from an exact multiple
// of seven days after first sight, so one missed night cannot skip a week.
//
// "MAILED" MEANS THE DIGEST WENT OUT. This function only decides; the caller
// stamps last_mailed with markMailed() after the send succeeded (review of
// 18 Sep 2026: stamping here claimed a mail that a failed send never made,
// and the finding was then silent for a week). A finding that has never been
// mailed is fresh however many nights it has been seen. An escalation is
// measured against the severity it was LAST MAILED at, so a severity that
// flaps between warn and critical is not "new" every other night.
export async function rememberFindings(hon, report, today) {
  const findings = report.findings || [];
  const out = { fresh: [], standing: [], reminders: [] };
  try {
    await hon.prepare(
      `CREATE TABLE IF NOT EXISTS ${SEEN_TABLE} (key TEXT PRIMARY KEY, check_ TEXT, first_seen TEXT NOT NULL, last_seen TEXT NOT NULL, severity TEXT, last_mailed TEXT, mailed_severity TEXT)`).run();
    const cols = ((await hon.prepare(`PRAGMA table_info(${SEEN_TABLE})`).all()).results || []).map((c) => c.name);
    for (const col of ['severity', 'last_mailed', 'mailed_severity']) {
      if (cols.length && !cols.includes(col)) await hon.prepare(`ALTER TABLE ${SEEN_TABLE} ADD COLUMN ${col} TEXT`).run();
    }
    const seen = new Map(((await hon.prepare(`SELECT key, first_seen, last_seen, severity, last_mailed, mailed_severity FROM ${SEEN_TABLE}`).all()).results || [])
      .map((r) => [r.key, r]));
    // The last night this check ran before tonight. index.js writes the
    // "night check" line before calling here, so tonight's own line is
    // excluded by date. Our own rows only: ingest_log is shared with cims-hon.
    let lastRun = null;
    try {
      const r = await hon.prepare(
        `SELECT MAX(date(ts)) d FROM ingest_log
          WHERE source = '${INGEST_SOURCE}' AND sender = 'watchdog'
            AND note LIKE 'night check%' AND date(ts) < ?1`).bind(today).first();
      lastRun = (r && r.d) || null;
    } catch (_) { /* no log to read: no return can be proven, treat as standing */ }
    const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
    for (const f of findings) {
      const key = findingKey(f);
      const rec = seen.get(key);
      // Seen before, but not on the last night the check ran: it cleared and
      // is back. Fresh, tagged, clock restarted, owed a mail again.
      const returned = Boolean(rec && lastRun && rec.last_seen && rec.last_seen < lastRun);
      if (returned) {
        out.fresh.push({ ...f, first_seen: today, returned: true, absent_since: rec.last_seen });
        await hon.prepare(
          `UPDATE ${SEEN_TABLE} SET first_seen = ?2, last_seen = ?2, severity = ?3, last_mailed = NULL, mailed_severity = NULL WHERE key = ?1`)
          .bind(key, today, f.severity || null).run();
        continue;
      }
      if (!rec || !rec.last_mailed) {
        out.fresh.push(rec ? { ...f, first_seen: rec.first_seen } : f);
      } else if (f.severity === 'critical' && rec.mailed_severity !== 'critical') {
        out.fresh.push({ ...f, first_seen: rec.first_seen, escalated: true });
      } else {
        out.standing.push({ ...f, first_seen: rec.first_seen });
        const days = daysBetween(rec.first_seen, today);
        if (f.severity === 'critical' && days > 0 && daysBetween(rec.last_mailed, today) >= REMIND_EVERY_DAYS) {
          out.reminders.push({ ...f, first_seen: rec.first_seen, days });
        }
      }
      await hon.prepare(
        `INSERT INTO ${SEEN_TABLE} (key, check_, first_seen, last_seen, severity) VALUES (?1, ?2, ?3, ?3, ?4)
         ON CONFLICT(key) DO UPDATE SET last_seen = ?3, severity = ?4`)
        .bind(key, f.check, today, f.severity || null).run();
    }
    await hon.prepare(`DELETE FROM ${SEEN_TABLE} WHERE last_seen < date(?1, '-30 day')`).bind(today).run();
  } catch (e) {
    // If memory fails, mail everything: a duplicate digest costs less than a
    // finding nobody hears about.
    out.fresh = findings.slice();
    out.error = String((e && e.message) || e);
  }
  return out;
}

// The digest carrying these findings went out today: remember it, with the
// severity each was mailed at. Never called on a failed send.
export async function markMailed(hon, findings, today) {
  for (const f of findings || []) {
    try {
      await hon.prepare(`UPDATE ${SEEN_TABLE} SET last_mailed = ?2, mailed_severity = ?3 WHERE key = ?1`)
        .bind(findingKey(f), today, f.severity || null).run();
    } catch (_) { /* a missed stamp costs one repeated line tomorrow, never a lost one */ }
  }
}
