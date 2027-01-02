# Decisions, lessons and backlog — weekly_orders_email

Kept in the repo because a code session depends on it (Miguel, 24 Sep 2026:
everything a session depends on lives in the repo). The Brain holds the same
facts with record ids; this file is the copy a session can read without a
connector. Newest at the top of each list. Dates are 2026.

## Decisions that shape the code (do not re-open)

- **2 Jan 2027 — Night check 8: one cause is one line, and a refusal made good
  is not reported.** Miguel, 2 Jan 2027, pasting a digest of "5 things need a
  human": "Why haven u fix this". Four of the five were one cause, the secret
  CABINET_UPLOAD_KEY never set (since 28 Dec), once per mail and NEW each time
  because the memory key keeps the file names. The fifth, January 2026 refused
  at 09:11 UTC on 1 Jan, had been loaded at 16:49 the same day.
  1. Cabinet failures caused by the key (unset, or refused with 403) are one
     `cabinet_key` line that says what to do. It is critical while it stands:
     mailed once, then weekly. Any other cabinet failure still has its own line.
  2. A `Usage export REFUSED` is dropped only when every workbook in the mail
     names a month and every one of those months has since been loaded from
     OBP's export for 45 ships or more (44 or fewer can mean a brand is
     missing). Any doubt keeps it.
  3. The 5-row cap is gone. It was full of cabinet lines, so an older refusal
     of Ray's MLS would have been hidden.
  This does not set the key. Only a person can.

- **1 Jan 2027 — An item Miguel discontinued is not a count to check.** The
  night check of 31 Dec read "Journey: 8.5x14 20# Report: 1 against a trailing
  median of 8 - the shape of a mistyped digit". Miguel asked Jonathan whether
  the ship still used it; Jonathan, 1 Jan 2027, from Ray: discontinued by
  Miguel about three months ago. The Brain already held it (recjiG7BquxTOgUGV,
  Jul-Aug 2026: 8.5 x 14 report paper discontinued on Azamara, replaced by
  11 x 17 cut on board, ships run the stock down). The session of 1 Jan wrote
  the question for Jonathan without finding that record: the subject asked was
  Azamara, the record sits under Ray Guerra. All four Azamara ships hold 0 and
  have nothing on order; the last receipt was 24 Sep 2026 (Pursuit, 2).
  `anomaly.js DISCONTINUED` lists the item as OBP writes it with the record
  that says so; `findAnomalies` does not judge it and counts it apart. Only
  that item: the same run-down on any other item still reports. On the live
  table the 6 findings left after PR #88 become 5.

- **1 Jan 2027 — The two 8.5 x 11 rows are added; a high count the receipts
  cover is a delivery, not a count to check.** Miguel, 1 Jan 2027, shown what
  was still open after PR #87: "u do it all whats missinf".
  1. **The ruling of 31 Dec is built** (Brain recXGoh35Bpe1XPsJ; asked which
     figure is the month's usage when OBP lists 8.5 x 11 twice on a sheet,
     Miguel: "Add both rows"). `rayExport.js buildLoad` writes a part number a
     sheet lists twice as one row with Usage added. Beginning, Additions and
     Ending are added with it so the row still balances; that part is this
     session's reading, not Miguel's words, and is his to overrule. The
     description kept is the later row's. The log line says "both rows added".
     - **No month on file changes.** Replayed under the new rule on the real
       files: October and November 2026 give 447 of 447 rows identical to
       `weekly_obp_consumption` (all four figures), January 2026 gives the
       same 438 rows as under the old rule. In all 16 sheets of each month the
       earlier row is zeros. So nothing is sent again; the ruling matters for
       a month in which a ship still drew down old paper.
     - The rule is general (any consumable part number listed twice in a
       sheet), because the table's key is (ship, part, month) and one of two
       rows was being dropped. Only 8.5 x 11 / 99PRD75632 is listed twice in
       the files held.
  2. **A delivery is not a typing error** (`anomaly.js`). The night check of
     31 Dec reported "Wonder: A50U501201 / 99PRD67071: 20 against a trailing
     median of 4, 8 robust sigmas out"; Miguel sent it to Jonathan as a count
     to check and Jonathan answered with a guess about the dry dock.
     `consumption_snapshot` had the answer in its own `receipts` column: 8
     held at the end of October, 12 received in November (OBP order
     PO380396RCL, accepted 20 Nov). A count that stands high is now judged
     against the receipts over the readings that are themselves high; when
     they cover the rise from the reading before, it is `delivered`, listed
     apart by `/anomalies` and not a finding. A fall is never excused, a
     receipt that does not cover the rise excuses nothing, and a reading with
     no receipts figure excuses nothing (unknown is not zero).
     - **Measured on the live table, 1 Jan 2027** (47,241 rows, Oct 2025 to Nov
       2026): the 7 findings of the 31 Dec digest are reproduced exactly
       without receipts; with them 6 remain and 1 is explained (Wonder). No
       new finding appears.
     - **Not changed, seen:** the 6 that remain are all falls to 1 or 5 read
       as "the shape of a mistyped digit" (Pursuit A3VX330 and A8DA130, Apex
       and Edge AC57R70122, Journey 8.5x14 20# Report, Millennium 8.5 x 11).
       Their monthly series run down steadily with no receipts; they look like
       stock running out, which is the runway check's job. Whether a fall to a
       low count is a count to check is Miguel's call.
     - Whether Wonder should have ORDERED 12 rollers against a usual 4 is a
       different question from whether the count is right, and no check asks
       it.
  3. **January 2026 is loaded by hand** from the three files of 30 Dec in the
     cabinet, through `ingestUsageExport` and the D1 tool (tools/README.md,
     the by-hand way in), because the file of 1 Jan was wrong and the right
     files were already held. The older-month path has therefore still not
     run in production BY MAIL: February 2026 is its first run, one month,
     before March to August.

- **1 Jan 2027 — A refused usage export names the two files and the ship to
  its sender.** Jonathan sent January 2026 again on 1 Jan 2027, as Miguel
  asked on 31 Dec: one email, three files. It was refused (ingest_log 4797):
  "AD in Royal January 2026.xlsx and in Celebrity January 2026.xlsx". The
  refusal was right. The three January files he sent on 30 Dec are in the
  Brain's cabinet (recsUrJw4sXEkP8N6, recwXXfBO4dsMVvJU, recEjtnegLEFIZ9y4):
  Royal has 31 ship sheets from AD to WN, Celebrity has 14 from AX to XC, no
  code in both, and replayed on 1 Jan through `ingestUsageExport` against the
  live counts they load as 2026-01, 438 rows, 47 ships, 47 of 49 sheets. So
  the file named Celebrity on 1 Jan was not the Celebrity export. What it was
  cannot be read back: the cabinet kept nothing (`CABINET_UPLOAD_KEY` is still
  not set, ingest_log 4798).
  1. **The reply was the fault.** It said the email "holds more than one month
     (or the same file twice) .. send one email per month", which is what he
     had just done. He could not act on it and forwarded it to Miguel. The two
     file names were only in the grey log line, and the cause that fits (one
     brand's export saved under another brand's name) was not among those
     offered.
  2. **Now WHY names the two files and the ship**, and WHAT TO DO says what to
     look at for each of the three causes, which the sheets alone cannot tell
     apart: a brand saved under another brand's name, one file attached twice,
     two months in one email. `mailBack.js` reads the names out of the refusal
     text and falls back to the general wording if that text changes shape;
     `rayExport.js` names the third cause in the log line. Pinned by
     `mailBack.test.mjs` 1b, 1c, 1d.
  - **Not changed:** the check itself, and no guess at which of the two files
    is wrong (file names are loose; the ship codes are not in our data).
  - **Not loaded by this change:** January 2026 (loaded by hand the same
    day from the files of 30 Dec; see the entry above).
  - **Built the same day:** Miguel's ruling of 31 Dec (recXGoh35Bpe1XPsJ),
    the two 8.5 x 11 rows ADDED. See the entry above.

- **30 Dec — A usage export older than the month-opens loads from the
  month-end counts; a correct file is never sent back.** Miguel, 29 Dec, to
  Jonathan: send the three OBP usage exports "starting with Jan to Nov 2026".
  Jonathan sent January 2026 to usage@cims.work on 30 Dec, three correct
  files. The Worker refused them (ingest_log 4673) and its reply told him to
  "Run the export for the full month .. and send it again". Miguel, 30 Dec,
  shown the diagnosis: "Fix everything u have to if needed".
  1. **Why it was refused.** The month is found by matching each sheet's
     Ending to the count on the 1st of the next month. The Worker kept those
     counts (`weekly_obp_month_open`) only since 1 Oct, so it could check
     September, October and November and nothing older.
  2. **Older months are matched to cims-hon's month-end counts**
     (`consumption_snapshot`, read only), tried only when no month-open
     matches. Its count for month M equals our month-open for the 1st of M+1
     on every row of the three months both hold (3,550 / 3,817 / 3,817 of the
     same). One read for all months tried (the table has no index on month),
     limited to the file's consumable part numbers, the 15 months before this
     one, never this month or later, never a month a month-open already
     tried.
  3. **There the match is on consumables only**, part numbers listed once in
     the sheet. Every row scored, the January files give 1,632 of 1,833
     Endings and 6 of 49 sheets: the snapshot holds the four developers under
     the DG3 part number with the old part's count (184 rows, 46 ships) and
     holds "8.5 x 11 / 99PRD75632" once where OBP lists it twice (16 rows).
     On consumables: 397 of 397 Endings, 47 of 49 sheets (HE not in service;
     LE not yet, five rows that tie). Every other month on file, Dec 2025 to
     Nov 2026: 26% to 32% of Endings, at most 1 of 49 sheets. The month-open
     test for the newest months is unchanged, and a month it covers is never
     retried on the looser row set. `rayExport.js`; proven on the real files
     through the real code against a copy of the live counts, 18 of 18
     injected faults caught.
  4. **The reply never orders a re-run it cannot justify.** A file that
     matches nothing is a part month or a month we cannot check; the reply
     says what to do in each case, and "Miguel is told automatically" (night
     check 8). Same for two months matching equally.
  5. **One month per mail.** Two files with the same ship's sheet are refused
     by name before any month is tried, and the reply says "one email per
     month". Before, each month mapped half the sheets and the sender was told
     to run the export again.
  6. **The log counts what is written.** January read "454 rows" for 438
     written: 16 sheets list 8.5 x 11 twice and INSERT OR REPLACE kept the
     later row. The later row is still the one kept; the note now says 438 and
     "16 more rows repeated a part number".
  - **Not changed, for Miguel's call:** whether those two 8.5 x 11 rows (old
    paper, DG3 paper) should be ADDED for the month's usage. In January every
    earlier row is zero, so nothing is lost; in a month where a ship still
    drew down old paper the later row alone would read low.
  - **Not loaded by this change:** January itself. The mail of 30 Dec was
    refused and a refused mail is not replayed; Jonathan sends the files
    again. October and November are still not on file as OBP's figure
    (October is ours, `computed`); they load through the month-opens as soon
    as they are sent.
  - **Known and left:** a sheet has about eight consumable rows, so one
    Ending off fails that sheet (45 of 49 must pass). If a real month is
    refused on near misses, the per-sheet report in the refusal is the
    evidence to tune on; nothing was loosened on a guess. `mlsLiveSheet.test`
    fails when the machine's time zone is not UTC (a date one day early);
    the Worker runs in UTC and `TZ=UTC npm test` is 42 of 42.

- **29 Dec — Rulings after the 28 Dec audit: OBP's figure for any month on
  file; the spike judged on the paired months; the newest inventory record
  wins.** Miguel, 29 Dec, on the four rule-level items the audit left to his
  call: "Implement 1, 2 and 4" (item 3 withdrawn, below).
  1. **OBP's figure wins for ANY month it is on file**, in the 3-month average
     exactly as for last month. Until now only last month took the export
     figure, so September's export sat unused in the December average while
     the counts stood in for it (Eclipse TN619M, 28 Dec: counts 2 and 23 for
     the 25 toners OBP booked as 14 and 11). A negative figure on file is no
     figure: the count stands. A month with a figure and no count history is a
     month of the average. Our own `computed` row is the month's figure too
     but is never tagged "(OBP)". A paired negative month with a figure on
     file on one side is not halved: the partner takes what is left of the
     pair's total (Infinity TN619Y, Sep 16 / Oct −1, Ray's October 7 on file:
     September is 8, not 16 and not 7.5); a remainder below zero is
     unmeasured. The email names whose months the average is made of: "(OBP)"
     when all of them, "(Sep OBP)" when some. `runwayDb.js` `obpall` and
     `usedo` CTEs; finding `rate_avg_obp`.
  2. **The spike check judges the SAME paired months the average is made
     of.** The query reads seven months of counts (six measurable) and the
     `spk` CTE hands them to `spike.js skipFromSeries`; a halved pair is ONE
     observation, left out whole or kept whole, never when last month is in
     it, and only when one of its months is inside the three. Until now the
     check re-derived raw counts in JS, could flag a month the pairing had
     read down to its half, drop that half and keep the other. The three
     months of the average are unchanged (`?2`). Divergence from cims-hon:
     HON's `usageAnomaly` still judges raw counts; it has no pairing.
  3. **WITHDRAWN.** The audit's claim "Watchdog check 6 counts par 'ships'
     including warehouses" was mine and was not checked against the data: live
     `par` holds exactly 48 ships, every one real, every one with eligible
     schedule rows. Nothing to change. Corrected here and in the Brain (log
     CL-2026-12-28-WOE-05).
  4. **Two inventory rows for one (ship, part) in the export: the row with
     the newest UpdateDate wins** (a tie: the last in the file, as before),
     never summed, and the ingest log names each pair. The 28 Dec export had
     six such pairs (3825 rows, 3819 keys). `obpCsv.js collapseInventory`;
     `inventory_duplicate_keys`.
  Tests: `test/rulings29dec.test.mjs`; the pins in `negativeMonth`, `runwayDb`
  and `monthEndCounts` moved to the new rule and say so.
- **28 Dec — A file not read is answered to its sender; every file goes to the
  Brain's cabinet.** Miguel: "if for whatever reason the worker does not read
  it .. send email back to the sender .. saying we can't read the file .. also
  .. save all the files in the cabinet .. read them and correct anything wrong
  in the brain .. when applicable". Built (src/lib/mailBack.js):
  1. THE REPLY goes only when a file was NOT read (a refused usage export or
     MLS, a file that would not open, a mail to usage@ with no export). It is
     not a new routine email: a loaded file gets nothing, which keeps his
     earlier "i dont wanna over load people with emails". Plain words, why and
     what to do; the technical reason only as a small "detail" line. Guards,
     each fault-injected: only mail to usage@ or azamara@ (obp-csv@ is fed by
     flows), only senders at REPLY_DOMAINS (dg3.com, typed in wrangler.toml),
     never no-reply / mailer-daemon / Auto-Submitted / cims.work (no loops, no
     backscatter to forged senders outside DG3), five a day per sender, once
     per Message-ID (cims-mailer's idempotency key). Reply-To is Ray. A reply
     not sent is logged "Reply NOT SENT" and night check 8 reports it.
  2. THE CABINET: every file on a mail to usage@ or azamara@, loaded or not, is
     PUT to the-brain /files/upload over a new BRAIN service binding (a Worker
     cannot fetch another Worker of the same account by workers.dev), origin
     `email`, with its SHA-256. The cabinet keeps one original per content, so
     Ray's weekly MLS resends cost nothing. Left out: Outlook signature
     pictures (image001.png) and the nightly OBP CSV (a machine feed, about 30
     mails a month, already in D1). Key: the existing add-only "main" key as
     secret CABINET_UPLOAD_KEY, set by Miguel. Trade-off named: that key was
     made for chat sessions; if it is ever rotated, this Worker's uploads are
     refused ("not an upload key"), which is logged "Cabinet NOT FILED" and
     reported by night check 8 the next morning, so it cannot fail silently. A
     separate slot would need a change to the-brain and a key generated by a
     person; not worth it for one add-only door.
  3. "READ THEM": the cabinet already reads each file (text extraction) and its
     hourly job writes the Brain record for any upload nobody claimed within 6
     hours, so the Brain can answer from the file. "CORRECT ANYTHING WRONG IN
     THE BRAIN" IS NOT AUTOMATED, on purpose: the usage figures' single source
     of truth is weekly_obp_consumption in D1; the Brain's corrections are
     Miguel's rulings and are read first by every answer, and a Worker writing
     52 ships of numbers into them would bury his rulings and make a second
     copy that drifts. When a session reads a loaded month and finds a Brain
     record it contradicts (e.g. "November not loaded", the Eclipse TN619M
     figure), it corrects that record by hand with a Change Log row.
  Tested: test/mailBack.test.mjs through the real email() handler; 18 of 18
  injected faults caught. Not verified until the first real mail: the route
  (it bounced on 28 Dec) and the upload over the binding (needs the secret).

- **28 Dec — Ray's usage export loads by mail, at `usage@cims.work`.** Miguel:
  "call use usage@cims.work .. wire it all". Why: the hand step (a session runs
  tools/ray-export.mjs) failed two months running; on 28 Dec the email told
  Eclipse to add 11 magenta toners it did not need (RAY-LOGIC.md 6g). Owner:
  Jonathan sends, Ray is the backup (Miguel: "keep both"). Decided:
  1. **A new address, not azamara@cims.work.** Miguel: azamara@ for all three
     brands "is confusing". The code recognises the export by its six headers,
     so either address loads it; people are told usage@.
  2. **The month comes from the counts, not the file name.** The newest three
     month-opens are tried; the one the Endings equal is the month. Two equal
     matches refuse. Ray's names are loose ("Nov start OBP.xlsx" was October).
  3. **No reply mail to the sender.** Miguel: "i dont wanna over load people
     with emails". A refusal is logged and reaches Miguel through night check 8.
  4. **One D1 batch, literal values.** D1 allows 100 bound parameters a
     statement; a month is several hundred rows. Numbers go through Number(),
     text is quoted, the same SQL the hand tool has printed since 19 Oct.
  The routing rule is Miguel's (a session has no Email Routing tool). Tests:
  `test/usageMailIn.test.mjs` (real MIME + xlsx through email()), and a case in
  `test/watchdog.test.mjs`; 13 of 13 injected faults caught. Unverified until
  the first real mail: CPU time on Ray's full 49-sheet files inside the Worker.

- **8 Dec — review of my own 16-28 Nov code: one wrong reading, one weak
  tie-break.** Miguel: "review the code and find bugs and fix them.. correct
  your logic where wrong."
  1. **Transfers booked under the sender were ignored** (`transfers.js`,
     RAY-LOGIC.md §4.2). Four lines from 11 Nov to 2 Dec ("Transfer from
     <own ship>", manual PO raised by the receiver) were read as "nobody's".
     The counts show the line ship sent the stock and its receipts carry the
     line: Liberty's November waste box planned on 6, true 2; Legend 5, true
     7; Symphony two parts 2, true 0; Adventure black toner +2 high, Vision -1
     low (November) and again Rhapsody/Vision in December. Now: 2 x qty off
     the sender, qty back to the receiver, who is named by the PO's code as
     measured on schedule_order voyage references (43 codes, each one ship).
     No stored figure needed repair: no November row exists in
     weekly_obp_consumption. cims-hon takes the same change (transfersOut.js).
  2. **The MLS live-sheet tie went to the later sheet** (`azamaraMls.js`). A
     partial copy after the live sheet with the same last loading would have
     replaced the fleet's Azamara schedule with its subset. A tie now goes to
     the sheet with more rows. Not seen live (28 Nov used "2026", 155 rows).
  Tests: `test/transfersOut.test.mjs` (the real Liberty/Legend line, the old
  "names itself" case now read as form B, a manual PO with the line's own code
  is not form B, no voyage column says so), `test/mlsLiveSheet.test.mjs` (the
  tie). Each fails on the old code.
- **7 Dec — #70 and #71 proven live; Jonathan's check; one wording fix.**
  The 7 Dec send (12:00 UTC, "27 to fix, 8 of 8 ships mailed": 24 running
  out, 1 to check, 2 with no schedule, 40 of 48 ships ok) carried both:
  Azamara rows lead with ON OBP BY (Quest 8 Nov, Pursuit 18 Nov, Journey
  5 Dec, Onward 15 Dec), the key explains the label, the sentence reads "Add
  10 to the order on OBP by Wed 18 Nov (BWS date Fri 18 Dec)"; several
  landings are named one by one ("25 more arriving Sat 19 Dec, 5 more
  arriving Wed 20 Jan"); Liberty's waste box reads "Add 12 · a waste box
  order is 12 pieces", the first live "Add 12" since PR #57. 14 rows LATE,
  all Azamara rows whose on-OBP date had passed; 1 DUE THIS WEEK (Wonder
  paper); 9 ADD TO ORDER. No "(OBP)" tag, no "you use 0 a month".
  Jonathan Alonzo, same day: "Azamara Ships: Now reflecting the correct
  order date (set to 1 month before the due date). Discrepancy Count: Only 1
  ship has an incorrect date." Pursuit: our BWS 18 Dec (so ON OBP BY 18 Nov)
  against the MLS's 19 Dec. CORRECTION TO THE 1 DEC ENTRIES BELOW: our MLS
  is NOT the 16 Sep copy any more. Ray resent "Azamara MLS 2025.xlsx" and
  the ingest wrote it on 28 Nov 22:22 UTC (sheet "2026", 155 rows, 12 with
  no PO, 5 month-only rows named and not written): the first live run of
  PR #67's parser, and the night check's mail_route critical cleared with it
  (0 critical on 7 Dec). Pursuit's row PRHOPO09485 (Busan, loading 31 Mar,
  po_state raised) carries BWS 18 Dec from that file; Jonathan reads 19 Dec
  in the MLS he has, so Ray's workbook has moved by a day since 28 Nov, or
  Jonathan reads a later version. Not a code change: Ray resends, the
  ingest replaces the set. One wording fault seen live and fixed: "Nothing to add to the
  order … The on-OBP date has passed. Put it on today." on Pursuit TNP75 and
  11x17; with nothing to add the line now stops at "has passed".
  RAY-LOGIC.md §6e.

- **1 Dec — Miguel's three rulings: the Azamara place-by date goes into the
  email; Legend's 29 Nov stands; the usage rule stays as built on 17 Nov.**
  1. **Azamara rows carry the day the order must be ON OBP.** Ray, 28 Nov:
     "Correct, if the order needs to be delivered at BWS on 12/30/2026,
     printer specialist must have their orders on OBP by 11/30/2026.. this
     helps incase schedules are moved to earlier delivery without notice."
     cims-hon built it the same day (PAYLOAD_VERSION 55, display only); the
     email had kept the BWS date alone pending Miguel. Miguel, 1 Dec: "1 month
     ahead, from delivery to BWS, this is correct." Built: `due.js placeByOf`
     (one calendar month before the BWS date, clamped to that month's last
     day: 30 Dec → 30 Nov, 31 Mar → 28 Feb), `isAzamaraBws`; the open order's
     MOT travels through `runwayDb.js` to `order_place_by` on the finding and
     `place_by` on voyage rows. The email's first tile reads ON OBP BY with
     that date on Azamara rows (DUE DATE elsewhere), the badge and the sort
     key on it ("DUE THIS WEEK" a month before the warehouse date; LATE once
     it has passed, with "The on-OBP date has passed. Put it on today."), the
     sentence carries both dates ("Add 8 to the order on OBP by Sat 5 Dec (BWS
     date Tue 5 Jan)"), and the key explains the label only when an Azamara
     row is on the page. THE BWS DATE STAYS THE LAST DAY: eligibility of the
     open order (`due_date >= today`) is unchanged, so a row past its on-OBP
     date is still listed and still addable. Published rule
     `order_timing/azamara_place_by`. `test/azamaraPlaceBy.test.mjs`. Not
     replayed on D1 (connector refused in this session); first live run 7 Dec.
  2. **Legend: the schedule file's 29 Nov is right.** OBP's alert showed
     26 Nov for the same order. That is the CT date, three days before the
     due date (the MLS ingest writes `must_be_in_ct_by = due − 3`; HON's
     `ctBy` is the same), not a second due date. No code change: the email
     already reads the schedule file. OBP's alert is not a due-date source.
  3. **Usage = the higher of last month and the 3-month average** (17 Nov,
     PR #65) restated by Miguel on 1 Dec. No change.

- **1 Dec — several landings before the empty date are named one by one,
  not summed under "by".** Jonathan Alonzo checked the 30 Nov email (Miguel:
  "Pick 5 of them and spot check them") on Quest, Journey and Vision, line by
  line: due date, arrival, on board, monthly use, next delivery. Everything
  held except one sentence. Journey TN619Y read "8 on board · 7 more
  arriving by Mon 15 Feb"; Jonathan: "Azamara Journey will receive 3 boxes
  on December 5, 2026 and the correct quantity on February 15, 2027 is 4
  boxes." The 7 was the total of two landings and "by" named the last; he
  read 7 on 15 Feb. The total was right, the sentence was wrong.
  `runsOutFirst` now keeps the landings by date (`arrive_first.lines`); the
  email prints up to three with their own date ("3 more arriving Sat 5 Dec,
  4 more arriving Mon 15 Feb") and, past three, the total with the count and
  the span. One landing reads as before. Not replayed: the Cloudflare
  connector needed re-authorising in this session, so D1 could not be read;
  proven by `test/email.test.mjs` and the 7 Dec send. RAY-LOGIC.md §6d.

- **28 Nov — the Azamara deadline stays the BWS date; the MLS parser reads
  Ray's real workbook.** Jonathan Alonzo checked the 23 Nov email on six
  ships (RAY-LOGIC.md §6c). Two dates were wrong on our side: Journey 30 Nov
  vs MLS 23 Nov (our MLS is the 16 Sep copy) and Legend 29 Nov vs OBP 26 Nov
  (schedule file vs OBP; asked of Ray). His "Azamara orders must be placed 1
  month prior to the due date" has a source this entry first missed: the
  inventory KB (Nov 2025), taught in the crew curriculum as "put your order
  on OBP one month before the BWS date, so shoreside can review it",
  unconfirmed by Ray. BWS is the deadline; the lead is when to place it.
  Miguel, sent 28 Nov: "Until
  Ray confirms it, the email keeps the BWS date as the deadline." Do not
  move the Azamara deadline, or add a "put on OBP by" date, without Ray's
  answer on file. (Overtaken: Ray confirmed the lead on 28 Nov, Miguel
  on 1 Dec, and #71 built the on-OBP date; the MLS was resent and written
  28 Nov 22:22 UTC, so "our MLS is the 16 Sep copy" held only until then;
  Legend settled 1 Dec, 29 Nov due, OBP's 26 Nov is the CT date.)
  PR #67 (squash 5c5cc26): `src/lib/azamaraMls.js` gives each sheet its own
  header, allows a two-row header, keeps only the sheet whose loadings run
  latest, skips rows marked cancelled, and returns `.sheet`,
  `.ignoredSheets`, `.cancelled`, `.undated`; the MLS ingest log names all
  four. Fixture built from Ray's layout: `test/mlsLiveSheet.test.mjs`. The
  file itself is still with Ray. Brain: rec0nY47BvBZREoJ0, recGvjF64Uz7PKL9B.
- **16 Nov — stock sent to another ship is not the sender's usage; a
  missing usage export raises an alarm.** Ray's spot check: Infinity TN619C
  "Ship uses between 7-8 toners"; we planned on 11. Eclipse accepted 4 on
  14 Oct, "transfer from infinity". PR #62: `src/lib/transfers.js` reads the
  receiving ship's order line ("from <ship>" in PO or invoice, the sender a
  ship in `par`, not the receiver) and `runwayDb.js` subtracts it from the
  month and the six-month window; `tools/computed-month.mjs` replaces the
  README SQL for our fallback month and nets the same way. Checked against
  Ray's September export: 4 of 6 differing rows explained to the unit, no
  false match. D1 repaired: October Infinity TN619C 11 → 7, Mariner 8 → 6
  (2 to Enchantment). PR #63/#64: night check 16 (`usage_export`) warns from
  the 8th, critical from the 15th, when Ray's export for last month is not
  loaded. cims-hon took the same rule in PR #163 (PAYLOAD_VERSION 51,
  `src/lib/transfersOut.js`). One rule, two copies: change both together.
  Brain: recsusHgweoVuQCEA, recrOMh9b3Ztg2zb4, reciMjAvgykcEMf3D.

- **13 Nov — Ray's 9 Nov table: "(OBP)" only on his figure; a negative
  month is read with the month before it; the rest is the usage source.**
  Ray, on the 9 Nov fleet email, marked 7 of 16 rows Incorrect, every one of
  them the usage figure: "usage is not 11, is 7" (Infinity cyan), Infinity
  yellow 12 → 7, Pursuit cyan 10 → 5, magenta 9 → 5, 11x17 21 → 13, Onward
  magenta 7 → 5, 11x17 14 → 12; and Pursuit TNP75 "no need for add, 5 coming
  in December". He attached "Stats test.xlsx": one sheet per ship with
  Ending Inventory, End of Month Consumption and his planned orders by
  month ("Vessel orders are aligned till March 2027").
  1. **The "(OBP)" tag was ours to lose.** Since 1 Nov
     `weekly_obp_consumption` holds October rows with `source = computed`
     (our fallback) beside September's `ray-export` rows. The label read the
     table, not the column, so the 2 Nov (23 tags) and 9 Nov (15 tags)
     emails printed "11 last month (OBP)" beside a figure we computed. Ray
     read his own system's number where there was none. Now `rate_source`
     is `obp` only for his rows; the run's usage source reads `computed`
     when only ours exist. `test/negativeMonth.test.mjs`.
  2. **The negative-month artifact, live.** Infinity TN619Y: 12 aboard end
     of August, 16 received in September, 12 aboard end of September (16
     used), 13 aboard end of October with nothing booked in (−1). The −1
     was dropped as a typo and the 16 averaged: "no figure for last month ·
     12 average of 2 months", and "Add 7" to a long-haul order. The two
     months together are 15 over 2 = 7.5 a month, Ray's 7; at 7.5 the 11
     aboard plus 24 arriving cover the 7 Feb landing and the row leaves the
     list (replays of 2 and 9 Nov both). The `used` CTE now shares such a
     pair evenly across both months, counts it as two months of the
     average, and the line reads "8 a month over Sep and Oct, read together:
     the Oct count went up". A negative month with no positive month before
     it, or a pair still negative, is dropped as before. Fleet-wide on the
     9 Nov data: 17 negative months Aug–Oct, 10 of them pairable; the only
     other live change is Quest TNP75's average, 3.5 → 1.3 (the backlog's
     own example; it plans on six months, so its add is unchanged).
  3. **The other six rows are the usage source, not the rule.** Our October
     figure is the count-based one (month-open 1 Oct + receipts − month-open
     1 Nov) because Ray's October export has not come; it counts toner moved
     to another ship as used (Vision "is borrowing from Allure"). His figures
     sit at or below the 3-month average on every disputed row (Pursuit
     cyan: Aug 5, Sep 6, Oct 10; his 5), and his table's header is
     "Average", though his rule since 12 Oct is last month. Not changed:
     one measured question to him, with both inputs, in the Ray draft of
     13 Nov; his export replaces the computed rows when it arrives.
  4. **Pursuit TNP75 "no need for add".** 1 aboard, 1.3 a month, 5 landing
     19 Dec and 2 on 20 Jan; the order due 23 Nov lands 24 Feb with about 4
     aboard, so the par rule said "Add 1". Ray reads the December 5 as the
     fix and judges February at month end. Left as is: a one-unit top-up on
     a par item, and PR #60 (another session, 11 Nov, Ray 28 Oct: floor
     models on overall consumption, never below par) now sets that line.
  Note: PR #60 landed on main from another session between #59 and this
  work (Azamara print-shop toner +4, Azamara paper + 5 safety, MFD toner
  top-up to max(usage, par); Brain recL5lRUS6tClwMbj). Replays here ran on
  top of it: Pursuit cyan now "12 used in 35 days + 4 spare", 11x17 "+ 5
  safety".

- **1 Nov — October usage loaded from our own counts (`source = computed`),
  523 rows, 50 ships.** Ray's October export had not arrived by 10:00 UTC, so
  the fallback in `tools/README.md` ran against the month-opens of 1 Oct
  (3,550 rows, 51 ships) and 1 Nov (3,817 rows, 52 ships; "Getaway" is new
  to the export) with receipts to 30 Oct. One row dropped as negative
  (Infinity TN619Y, 12 → 13 with no receipt). Known shapes: Silhouette
  radiant computes 0 (6 + 5 − 11), so it plans on the average by the zero
  rule; Quest TN324BK computes 3. `consumption_snapshot` still has no
  October row, so the 2 Nov run will report "ran short" and floor-model
  toner plans on these computed figures, not six months. When Ray's export
  arrives, `tools/ray-export.mjs` replaces these rows (same key). The
  Azamara MLS: Ray's 29 Oct reply to Miguel carries the current table pasted
  in the body ("no changes received, everything stands the same") but went
  to Miguel, not to azamara@cims.work; forwarding it there ingests it by the
  body path. Onward still has one due date on file.

- **27 Oct — Ray's answers to the 26 Oct email: the waste box is an order of
  12, an item that lasts past the next landing waits for the next order, the
  date join stands, and our MLS ingest refused his file.** Ray, on the fleet
  email: "System is still not understanding the 12 piece rule for waste
  toners", arrow on Star's "Add 5" (14 aboard, 5 a month, dry 19 Jan, order
  landing 6 Dec, next 20 Dec), and in his notes: "Star Waste Toner 12 / 7:
  Vessel has enough waste toner for November but needs to put order in
  December"; "Radiance 8.5x11 Paper 46 / 19: Vessel has enough paper for
  November but needs to put order for December".
  1. **12 is the order, not a par.** His words every time: "the exact order
     is 12 pieces per ship" (4 Sep), "12 pieces per order no exceptions"
     (round 8), "the 12 piece rule" (27 Oct). A session read it as a par on
     10 Sep (recN47v4lrTkjQNpO) and the email topped up to it. Now
     `WASTE_BOX_ORDER = 12`: when a waste box is due it is 12, less nothing
     for what is aboard; 0 when the order already carries enough.
  2. **The next order's business, with or without a delivery coming.** The
     rule from 13 Oct (shelf lasts past the landing after the open order →
     silent) ran only when a delivery landed first. Radiance and Star had
     nothing coming and were pinned on the open order. One rule now, in
     `runsOutFirst`. Replayed: 12 Oct 21 → 19 rows (Jewel 11x17, Star waste
     box), 19 Oct 26 → 25 (Star), 22 Oct 21 → 18 (Radiance paper, Star and
     Quest waste boxes). Every dropped row is one of these two shapes; no row
     added, no other row changed. The Oasis control in runwayDb.test moved its
     second landing past the dry day to keep proving what it proves.
  3. **Eclipse and Edge: the date join is right.** "Vessel used the last
     container before crossing to USA, no Nov 24 container not needed";
     "vessel only does one order per month unless emergency, as such the order
     is correct"; "Vessels can have multiple containers in one month, it's at
     the ship's discretion." OBP's landing dates that sit off a schedule date
     are other orders, not drift. No tolerance window. Closed.
  4. **Our ingest refused his MLS.** He sent "Azamara MLS 2025.xlsx" at
     11:13 UTC; it parsed 288 rows, 211 with a loading date, and the handler
     refused the file because one short of all was not all. Nothing written.
     Now at least half usable writes the usable rows and names every skipped
     row (ship, due date); fewer than half still refuses. `test/mlsIngest.
     test.mjs` drives the real `email()` handler. Ray has to resend; the
     77 blank load dates are his to fill or confirm as not yet fixed.
  9 of 9 fault injections caught; 30 of 30 test files.
  **Proven live 2 Nov** (12:00:49 send, 26 rows, 9 of 9 ships mailed, all
  11 mails delivered; replay of the 2 Nov D1 dumps on main 8d2ce6a matches):
  Star's waste box and Radiance's 8.5x11 paper are not listed; no waste-box
  line says "par"; no C4070 waste box fell due in the week, so "Add 12" has
  not yet printed live (proven by test only). Ray's 27 Oct table against
  ours: Journey 8.5x11 he expects 14 cases on 5 Dec, we say 20; TN634K he
  expects 8, we say 11. Same rule (+3 spare), different usage: ours is the
  computed October figure (15 cases, 6 toners), his is 13 and 4. His export
  replaces ours when it arrives. THE MLS WAS NOT RESENT: as of 11 Nov the
  last Azamara MLS ingest is still the 27 Oct refusal; Onward has one due
  date on file (3 Dec).

- **27 Oct — review of the whole engine against the Brain and live D1; three
  gaps closed, one put to Ray.** Miguel: "review the code, review this
  session, fix bugs and logic issues; we are not building, we are fixing
  gaps." Read every rule in `runway.js`, `runwayDb.js`, `due.js`,
  `quantity.js`, `email.js`, `index.js`, `watchdog.js`, `obpCsv.js`,
  `fallback.js`, `scheduleStatus.js`, `azamaraMls.js`, `anomaly.js` against
  the Brain's corrections (recdPb11Q7UJsCMxC, 43 of them) and probed D1 for
  every shape the SQL assumes: no duplicate (ship, part, month) in
  `consumption_snapshot`, none in the latest inventory snapshot, none in
  `par`; every consumable description in `par` matches exactly one quantity
  rule. The rules in force match the code. What did not hold:
  1. **A run without last month's counts said nothing.** `consumption_snapshot`
     is cims-hon's and is written a month after the month closes (September
     appeared with the 1 Oct export; on 27 Oct there is no October row). On
     the first Monday of a month, before that row exists, every floor-model
     item silently loses its six-month figure and plans on OBP's last month,
     the figure Ray struck on 19 Oct; the computed average is a month short.
     Now `fleetRunway` counts last month's rows and returns `short` when there
     are none; coverage prints "The runway check ran short — … Every ship
     was judged, on a weaker rule than agreed." to ops only; the run logs it.
     The crew's line on a floor-model item without its six-month figure ends
     "· no 6-month figure", so Ray sees the rule did not run rather than think
     it was removed. `test/monthEndCounts.test.mjs`.
  2. **"You use 0 a month."** The figure planned on was rounded whole in the
     headline: Journey TN324Y reads 0 last month and 0.33 over three, and
     would print "you use 0 a month · empty by …". The figure planned on now
     keeps one decimal under 10 (six-month or average); last month's own
     count stays whole, and the average stays whole when it is only the
     reference beside last month (Infinity, 23 Sep: "8 average of 2 months").
     The pair shows when the two printed figures differ, so 0 against 0.3 is
     shown instead of hidden as 0 = 0.
  3. **The night check could delete the only copy of Ray's Azamara MLS.**
     `saveAzamara` parks the old rows as `azamara-mls:prev`, inserts the new
     set, deletes the parked set. If the insert failed, the parked rows were
     the only copy, and check 4 deleted them the next night: four ships with
     no schedule, quietly. It now restores them when no live `azamara-mls`
     rows exist and deletes them only beside a live set. Check 10 (the
     ship-name join) now reads the in-transit copy the readers use, not the
     workbook mirror, which last moved 13 Oct.
  Put to Ray, not built: **OBP's landing date and the schedule's loading date
  do not always agree.** 213 of 242 in-transit landing groups match a schedule
  date exactly; 10 sit 4–14 days off (Eclipse 24 Nov voyage, due 29 Oct: no
  lines; 16 lines / 175 units land 3 Dec. Edge 27 Jan voyage, due 29 Oct: no
  lines; 84 units land 6 Feb. Also Silhouette, Anthem, Spectrum, Summit,
  Utopia, Vision). The exact-date join reads those voyages as unordered and
  `on_order` as 0. No crew is wrongly told today: the gap rule in `due.js`
  reads them as skippable. OBP's VoyageNum matches the schedule's voyage on
  only 184 of 242, worse than the date, so it is not the fix. Ask Ray whether
  ShipProvDate drifts from the loading date for Celebrity before matching
  within a window. 19 of 19 fault injections caught; 29 of 29 test files.
  **Proven live 2 Nov:** cims-hon had written October into
  `consumption_snapshot` (3,824 rows) before 12:00 UTC, so the six-month
  rule ran whole: 6 lines "over 6 months", 1 "no 6-month figure" (Quest
  WX-103, fewer than seven counts), no "ran short", no "you use 0 a month",
  no COULD NOT CHECK. The "ran short" guard itself has not fired live yet.

- **26 Oct — a fully scheduled fleet is clean, not COULD NOT CHECK.** The
  first Monday on the floor-model rule went out at 12:02 UTC: 21 rows, 7 of 7
  ships mailed. 20 of the 21 matched the 22 Oct preview. The two paper
  differences were real stock moving: Navigator 11x17 left the list when 40
  arrived early (24 → 62 aboard), and Explorer 8.5x11 joined it (15 aboard,
  dry 12 Nov, pallet 13 Nov). 8 lines planned on the 6-month average, all
  Azamara floor-model. Paper and C4070 stayed on last month, and Ray's 5
  gaps were all listed. The same email also printed COULD NOT CHECK over 48
  of 48 ships examined. Schedules for Solstice (20 Oct, by email), Infinity
  and Ascent (21 Oct, uploads) had been loaded since the 19 Oct run, so
  every ship in the in-transit feed had a usable schedule. Which of the
  three was schedule-free on 19 Oct cannot be read back: the old rows were
  replaced. The schedule-free check had no ship to cover and reported
  "did not run". It now counts the feed's dated rows. If there are none,
  the check did not run. If there are some, the check ran and is clean (`allScheduled`), and the run logs that it is.
  test/gapCheckAllScheduled.test.mjs, 8 of 8 fault injections caught. A
  reason ending in a full stop no longer prints "..".
  **2 Nov:** the all-scheduled path did not arise (Edge and Vision's
  schedules had ended and Getaway is new, so the schedule-free check had
  three ships to cover; 2 were asked for a schedule); it stays proven by
  test. The email carried no COULD NOT CHECK. 9 Nov: 0 actionable of 1,709
  voyages, 1 ship asked, 7 of 7 ships mailed, run line clean.

- **22 Oct — floor-model toner plans on six months (Ray).** Asked whether
  floor-model toner and waste bottles (TN324, TN514, TNP75, TNP79, TN-328,
  WX-103) should plan on the 6-month average while paper and C4070 toner stay
  on last month: "yes. six month average would work better for the floor models toners." Built in
  `runwayDb.js`: (count at the end of the month before the six + every receipt
  − count at the end of last month) ÷ 6, from `consumption_snapshot`. Counts at
  both ends cancel a receipt booked in one month and shelved in the next. An
  item without all seven month-end counts, or whose window nets to zero or
  less, stays on last month. Which items: `isFloorModel()` in `runway.js`, the
  same test the par top-up uses. The email prints "1.2 a month over 6 months ·
  3 last month (OBP) · we plan on the 6-month average", and the headline keeps
  the decimal. Published in `weekly_ordering_rules` (usage /
  floor_model_*). Replays before merging: 19 Oct identical to the measurement
  (18 rows); 12 Oct 28 → 21 and 22 Oct 29 → 21, no new rows, only Azamara
  floor-model rows change, his five confirmed gaps kept. 14 fault injections
  caught (`test/floorModelRate.test.mjs`). Also answered: his month columns
  are deliveries beside the day's count; nothing was double-counted
  (RAY-LOGIC.md §4.14).
- **20 Oct — the clicks file is READ, not kept as text.** Jerwin's daily
  `clicks.csv` (Miguel's 15 Oct ask) first came on 19 Oct, 12:27 UTC: 44,559
  lines, 2.48 MB, `ShipID,EquipmentID,ClicksDate,Color,Mono,TotalColor,
  TotalMono,is_mfd`, every machine every day from 1 Jan 2026 (year to date,
  not month to date). Color / Mono are the day's clicks (they equal the day's
  meter change); is_mfd 0 = press. `keepClicks` had cut it at 1.5 MB (24 Jun)
  and would have kept a cut 1.5 MB copy every day. `src/lib/obpClicks.js`
  reads the whole attachment into `weekly_obp_clicks` (one row per machine per
  day, every column, MFDs too; first load everything, then the last 31 days
  before the newest held); the raw table keeps a receipt only, or the text of a
  file it refuses. The file names ships by OBP's ShipID only: `obpShips.js` is
  OBP's own tblShips (IT's 9 Jul extract, SharePoint `5. IT/Data extract
  request/ships.csv`, Royal + Celebrity). ShipIDs 1, 2, 3 and 50 are not in it
  (likely the Azamara hulls, not given) and are kept with ship NULL, never
  guessed. Reader: the HR console's Score Card mono factor (presses only).

- **19 Oct — floor-model toner stays on last month until Ray answers
  (measured, not built).** SUPERSEDED 22 Oct (above): he said yes. Ray spot-checked five ships of the 19 Oct email.
  He confirmed all five real gaps it listed and added none, but called 14
  Azamara floor-model rows okay, at about 1 a month against the email's 2 to
  5 (OBP last month). Re-running the repo's engine on the 19 Oct data with
  floor-model toner and bottles on a 6-month count-based average (paper and
  C4070 unchanged): 26 rows → 18, his 5 gaps kept, 8 of his "okay" rows gone,
  no new row in the fleet. His flat 1 would have missed two of his own gaps.
  Not built because it departs from his written rule ("last month", 12 and
  15 Oct) on one week of evidence: one question to him first, drafted for
  Miguel, then a 12 Oct replay as the second check. Detail in
  `docs/RAY-LOGIC.md` §5.5; Brain recE26GAvkxgfOsbk.

- **16 Oct — the ordering rules are published for every app (Miguel).** "should
  be cross pollinated to the Brain and across the apps that use it .. coz is
  very important." A second copy of the port lists in cims-hon would be a
  second definition that drifts, so the definition stays in this repo and
  `src/lib/orderingRules.js` writes it each night (06:00 UTC cron, before the
  night check) into `weekly_ordering_rules` in D1: usage, toner spare, paper,
  radiant, waste box, MFD par, 113 port classes; 133 rows. Values are
  generated from `tonerSpare()`, `deliveryClass()` and the constants, never
  retyped. Rows from an earlier night are removed only after every write that
  night succeeded, so the table is never empty. A failure is logged and never
  stops the night check. First load done by hand on 16 Oct (133 rows). Four
  fault injections, each caught.
- **16 Oct — HON's change is written, not made.** Push access to cims-hon was
  refused by the session's permission check. The brief and a paste-in prompt
  are in `docs/cims-hon-ordering-rules-handoff-2026-10-16.md`: last-month
  usage, the +3/+4 spare read from `weekly_ordering_rules`, Azamara flat +3,
  seven acceptance cases, and the INV_04 / INV_06 update.

- **15 Oct — print-shop toner spare: +3 at home, +4 long-haul (Ray).** Asked
  whether the spare is 3 everywhere, Ray: "USA ships have a 3+ rule and
  international ships have a 4+ rule, if a ship is leaving the USA, you will
  normally start processing their international orders -3 months in advance,
  which already has to have the 4+ rule. if the ship is returning to USA, the
  3+ rule will come into play when they do their first order here." With his
  7 Sep answer (Vancouver, St Maarten, Oranjestad, Freeport, Puntarenas are
  "international" but delivered within the month), the line is delivery
  frequency: US, Canada, Caribbean islands +3; Europe, Asia, Australia, South
  America +4. Which order: +4 when the open order loads at a long-haul port or
  the next loading does (the September spec: "the last US order before the
  ship goes international takes +4"); the first order back in the USA with a
  US loading after it is +3. Azamara stays a flat +3 (September spec, not
  re-confirmed). A port on neither list gets +3 and the email line names it as
  not on file. Source: `schedule_order.loading_port`, 364 of 366 future orders,
  38 spellings, all classified. Today the +4 applies to Anthem, Edge, Equinox,
  Infinity, Millennium, Navigator, Quantum and Spectrum. The 12 Oct replay has
  no print-shop toner row, so that email would not have changed. Seven fault
  injections each caught. Supersedes "+3 at every open port" (7 Sep), which
  was a wait for the port data, not a rule. PR #46; Brain recaGgsFr06d19lkW.
- **15 Oct — usage: last month, for HON too (Ray).** "for the HON, i would
  recommend using the last month number only and guide the adjustments for
  the future based on that. the average should be viewed more for dry dock or
  quite months as the usage can pickup at any time." The email already does
  this. A numeric quiet-month switch (last month under half the average →
  plan on the average) was measured on the 12 Oct replay and rejected: +3
  rows, one of them Spectrum cyan, which Ray struck on 13 Oct. HON's
  greater-of rule is retired; the change is cims-hon's to make.

- **14 Oct — OBP's own monthly usage is the figure we plan on (PR #40).**
  Ray exported September's Consumption Statistic (Azamara / ROYAL / CEL Sept
  OBP.xlsx, one sheet per ship by two-letter code; all 49 codes mapped by
  matching Ending Inventory to our 1 Oct count: 48 ships exact, HE = Hero).
  Loaded into `weekly_obp_consumption` (443 consumable rows, source
  `ray-export`); runwayDb reads it as last month's usage ahead of the figure
  computed from counts, and the email line says "(OBP)". Replay of 12 Oct:
  28 rows → 24; Spectrum cyan, Silhouette radiant, Infinity yellow (all three
  Ray struck), Pursuit paper drop; Quest TN324BK/TN324C appear (receipts our
  copy never had).
  CORRECTION of 13 Oct: OBP's usage ≠ Begin + Additions − End on every row.
  On 5 of 419 September rows every input equals ours and OBP's usage is still
  10 lower (Ascent 8.5x11 44+40−35 = 49, OBP says 39; Brilliance ×2;
  Constellation) or 15 lower (Silhouette radiant 22+0−6 = 16, OBP 1). So the
  13 Oct claim "the error is our August closing count" was wrong for those
  rows: our counts matched; OBP subtracts something its counts do not show.
  The other 14 differences were receipts (Quest, Spectrum, Infinity: stale
  workbook) and one wrong August count (Pursuit). CONSEQUENCE: our own
  month-open + receipts formula reproduces OBP on ~99% of rows and overstates
  the rest. Ray's export is the source of truth; ask him for it each month
  (1st week). Our formula stays the fallback. Ray answered the same evening:
  transfers out ("10 cases transferred to Legend"; "the other ship accepts
  the order on OBP"); Silhouette radiant is with IT. His "Nov start" files of
  14 Oct are October 1–14, not loaded (`docs/RAY-LOGIC.md` §4.2, §4.10–12).
- **13 Oct — review by execution of the runway logic (PR #39). Four bugs,
  one latent guard, two left alone on purpose.** Each measured on the 12 Oct
  data with the repo's own SQL; the fixes change 23 rows → 28 and one quantity.
  1. A delivery landing before the shelf emptied silenced the finding even
     when the OPEN ORDER was the only route out of the dry spell. Onward: cyan
     4 aboard at 3 a month, 1 landing 7 Nov, dry 1 Dec, order due 3 Dec lands
     5 Feb, nothing else coming — not printed; the same ship WITHOUT the
     November delivery was always printed. Four Onward toner/paper rows plus
     Onward 11x17 (order lands 5 Feb, dry 6 Feb). Rule now: with a delivery
     first, silent only when there is no open order, or when the shelf lasts
     past the landing AFTER the open order (Ray struck every such row on
     13 Oct: 14 rows, unchanged). Edge/Summit test cases from 12 Oct asserted
     the wrong thing and were flipped.
  2. "Still aboard when the order lands" was zero whenever the shelf emptied
     before the landing, ignoring deliveries in between. Pursuit TNP75 (MFD par
     5): "add 5" with about 4 aboard on 24 Feb → "add 1". Now a day-by-day
     balance walk (`balanceOn`). Affects par top-ups only.
  3. A late in-transit line (counted as arriving today since PR #33) printed
     "N more arriving <today>". Explorer: 12 waste boxes on a June PO, 31 days
     past date, 18 already aboard. The email now says "N more overdue since
     <OBP's date>". Lateness on 13 Oct: 33 lines 1–7 days, 5 lines 8–30, 1
     line 31 days; nothing older.
  4. `LAG(on_hand)` took the previous ROW, not the previous MONTH; the SQL
     comment claimed a gap "drops out", it did not. Guard added. Latent: all
     10,106 month pairs Jun–Sep are consecutive today.
  Left alone: (a) Quest's open order is picked by earliest DUE (19 Oct → lands
  7 Feb) while a later-due order lands 18 Dec; retargeting would drop the ask
  for the 7 Feb landing, which closes 19 Oct. OBP shows Quest lines landing
  8 Dec, the MLS says 18 Dec — a date disagreement for Ray. (b) `severity` on
  runway findings is always 'critical' and nothing reads it; dead field.
  (c) Print-shop toner quantity (cycle + 3) ignores stock aboard at landing;
  Ray's own marks go both ways (Freedom 0, Legend +40), so it waits for him.
- **13 Oct — Ray marked the month-end sample: 2 Y, 24 N. The spare-stock
  method is NOT built.** (`Ray method sample 12 Oct 2026 RG.xlsx`, reply to the
  "Orders due this week" thread.) His rules, in his words:
  - Q1 "Paper and toner is by consumption, paper is ordered in sets of 40
    cases based on previous months consumption."
  - Q2 "local vessels are 3 months orders while international ships hold 6
    months of orders" (the pipeline of planned deliveries, not a check window).
  - Q3 zero last month → plan on the average: "correct". Live since PR #34.
  - Q4 "It becomes a concern when the paper drops below the usage level, which
    then it becomes an emergency depending when next order is expected to
    arrive." That is the live rule: a row when the ship runs dry before the
    next delivery. All five "dry after the open order lands" items (Freedom,
    Silhouette, Constellation, Ascent, Reflection paper) were in the sample;
    he marked all five N. Do not build month-end spare or that gap.
  - Q5 Wonder: twice-monthly pallets cover usage; "minimum of 40 cases till
    next orders arrive".
  Y: Legend (+40, he already asked the vessel), Infinity yellow (but his note
  says usage is low, ~3 + 4 spare; the shelf agrees: 2 used 1–13 Oct). His
  Silhouette-radiant note ("had 33, usage around 7") matches SOLSTICE's
  figures, not Silhouette's (6 on 1 Oct). Asked.
  DATA: his "had X cases" = our 1 Oct CSV count on 22 of 22 rows. Usage
  matches on 18; four rows are exactly 10 higher in ours (Ascent 8.5x11,
  Brilliance x2, Constellation 11x17). OBP receipts (weekly_obp_order) match
  ours; the gap is our AUGUST closing count, taken from the stale workbook
  mirror via cims-hon's consumption_snapshot. Same cause as Silhouette radiant
  (22 vs OBP's implied 11). Infinity yellow's 16 is a booking-timing artefact
  (8 booked received 28 Sep, on the shelf count 6 Oct). Fix: from 1 Nov,
  usage = 1st-of-month count (weekly_obp_month_open) + receipts
  (weekly_obp_order) − next 1st-of-month count, our own copy of OBP's formula.
- **13 Oct — the OBP workbook is being retired; the CSVs are the feed.**
  OBPInventoryReporting.Linked.xlsx is re-saved every night (~04:01 UTC) but
  its values change only when someone opens it in desktop Excel: obp_inventory
  held 8 Oct's content (3550 / 14269) through 12 Oct, then exactly the CSV of
  that day; same for 1 Oct. Power Automate cannot refresh Power Query, so
  "make it refresh daily" has no reliable fix, and it would only re-serve the
  CSVs anyway. The CSVs change once a day (OBP export, 04:00 UTC); the 09:00
  and 21:00 UTC mails carry the same files. `acceptedorderdetails.csv` is now
  stored in `weekly_obp_order` (ISO dates, 3 days kept) for cims-hon, which
  still builds receipts and consumption from the workbook. The night check now
  judges feed age and movement on the copy the readers use; a stale workbook
  is one worth-knowing line, a retired one is silence. Last step, Miguel's:
  remove the workbook email from "HON — nightly OBP" once cims-hon reads
  `weekly_obp_order`.
- **12 Oct — a dry spell between two planned deliveries is a finding.** The
  stock walk now sees every planned landing (late ones as today). An item that
  runs dry between two deliveries, before its open order can land, is shown
  with "If you cannot wait, tell your Inventory Manager now". That sentence
  now ends EVERY dry gap; it used to appear only when the order itself closed
  the gap (Ray 25 Sep: this line is the Azamara as-needed trigger). The
  headline names deliveries counted in the empty date ("8 more arriving Sat
  14 Nov"). Replayed on 12 Oct: 18 rows → 23, all five new (Infinity TN619Y
  dry 30 Nov–8 Dec, Quest TN619M 1–8 Dec, Pursuit 8.5x11 10–19 Dec, Quest
  TN324M 20 Dec–7 Feb, Spectrum TN619C 26 Dec–6 Jan); none changed. NOT
  built: a gap AFTER the open order lands (five paper items, Jan–Feb) — that is
  Ray's month-end planning, in his sample. Dry only after the last planned
  delivery stays the next order's business (the 47 → 272 lesson, 16 Sep).
- **12 Oct — Ray: "the usage used was from last month."** In writing, after
  his review. The rate is now last month's usage (`runwayDb.js`, `RATE`). The
  average stands in only when last month has no figure, or reads ZERO for an
  item used before: Ray's sheets never show a zero month, so his rule for it is
  unknown and was asked; planning on zero would have dropped Quest's WX-103
  waste box (0 aboard) from the email. The ship email now says "we plan on last
  month" (or "on the average" when it fell back). Replayed on 12 Oct's data:
  21 rows → 18 (Solstice radiant and Freedom yellow, both struck by Ray, and
  Quest TN324BK, 4 aboard at 1 a month); Ray's six now 5 of 6 (was 2). The
  sixth, Legend +40, needs his month-end spare rule. He also wrote: "the
  statistics shows what is expected to be ordered in the coming months,
  subject to change based on actual consumption", "Legend will need paper
  even during the transition to USA at lower usage", and "Jewel will also be
  required to align their paper order".
- **12 Oct — Miguel: "don't ask me to merge anything, go ahead and do it all."**
  Sessions merge their own PRs once tests pass and the change is measured.
- **12 Oct — Ray reviewed the 12 Oct fleet email (`email stats 10122026.xlsx`).**
  We matched him on 2 of 6 items. Causes, each proven on data (Brain
  recm81KqiNOmmYrKY, rec28jc86U9FZ6KRL):
  1. Late in-transit lines were ignored (Oasis). FIXED: a line still in transit
     with a past ETA counts as arriving today. Replayed on Monday's data: 6 of
     27 rows drop (Oasis, Eclipse, Equinox x2, Quantum, Summit), each because
     that exact item was already shipped 1–8 days late; none added.
  2. "More is coming on <date> first" printed about the order itself, and
     "already has enough" beside "none for N days" (Silhouette). FIXED.
  3. Usage rate: Ray's sheet uses LAST MONTH (42 of 44 rows), not the higher of
     last month and the average. FIXED 12 Oct after Ray confirmed (above).
  4. No spare: Ray keeps about one month of usage on board at each month end
     (Legend, Jewel). OPEN — his method scores 5/6 on replay but adds ~30 rows
     he has not seen; needs his review of a sample before it goes live.
  5. Usage derived from the stale workbook mirror (Silhouette 16 vs OBP 5).
     OBP's Consumption Statistic = day-1 count + receipts − last-day count; our
     1st-of-month CSV equals OBP's month-end count on 44 of 44 rows. Each
     month's opening count is now kept (`weekly_obp_month_open`, PR #32).
     October is the first month we can rebuild and check against OBP (1 Nov).
  Counting every in-transit delivery: the part that finds hidden dry spells
  was built the same day (entry above); the part that plans spare stock after
  the order lands belongs with Ray's method.
- **25 Sep — Azamara toner tolerance is ZERO days (Ray).** Asked how many days
  without an item is acceptable on Azamara. Ray answered with the Azamara toner
  par table: `Days without item = 0` on every toner, note "if item drops to 0,
  printer needs to communicate immediately". So the red line in the ship email
  ("It will arrive N days after you run out. If you cannot wait, tell your
  Inventory Manager now") STAYS for Azamara. It is the as-needed trigger Ray's
  low-stock model depends on. Paper tolerance was not answered; do not chase it
  until a paper gap on an Azamara ship is called "fine" by Ray.
- **24 Sep — there is no 28-day rule (Ray).** He was reading the email's own
  "none for 28 days" line back to us. Nothing to build.
- **24 Sep — Azamara holds small onboard stock by design and Ray ships more as
  needed** ("inventory cost goes up and some products move very slowly"). The
  top-ups appear as in-transit lines outside any schedule row; the email counts
  them once they are in transit. Quest's schedule row due 19 Oct lands 7 Feb
  2027 (111 days) while the row due 8 Dec lands 18 Dec: both are Ray's MLS as
  published, not a parse error.
- **24 Sep — Miguel on the two design questions of 17 Sep:** (a) a voyage with
  no PO is an issue and gets warned, even in a ship's usual skip slot (code was
  already right); (b) "filter by due date" means SORT by due date (already
  done).
- **23 Sep — Ray chose "show both".** (The MAX rule it kept was retired on
  12 Oct; see above.) The ship email prints both inputs under the headline when
  they differ: `11 last month · 8 average of 2 months · we plan on last
  month`. The average is over however many months are measurable
  (usually 2, never assume 3) and the label prints the true count.
- **23 Sep — Infinity RADIANT WHITE: 6 was June, 11 was August.** Ray still
  quotes 6. Corrected twice by email; not landed. Decision: stop emailing it,
  the Monday line carries the figures.
- **22 Sep — the night check is for ops, not crews.** Coverage ("could not
  check") goes to the ops digest only. No new automated mails to crews or to
  Miguel; the coverage check runs weekly with the send.
- **21 Sep — Miguel: "I want this to run every Monday; more emails my people
  will not read."** Noise in the night check was cut from 158 warns to 9 by
  measuring every rule against 1,200 live series first (PR #25).
- **21 Sep — sender codes SL = Solstice, SI = Silhouette, AT = Ascent
  (Miguel, with evidence).** Fact. cims-hon still has to add them.
- **16 Sep — Ray: no fixed lead time for manual orders.** For a ship with no
  schedule the email says "ask your Inventory Manager to check the next due
  date" and never invents a date.
- **16 Sep — Miguel: who can do what.** Crew can only add to an order that has
  a due date; the Inventory Manager confirms the date; Ray approves and buys.
  The email never tells a printer to raise an order of their own.

## Standing rules for anyone touching this repo

- Ray's monthly export is loaded with `tools/ray-export.mjs`, never by hand;
  it refuses a month in progress. A rule change is proven with
  `tools/replay.mjs` on the fleet's own data before it ships. Both, and the
  fallback SQL for a month Ray has not sent, are in `tools/README.md`.
- Develop on `claude/tender-cannon-jpjazq`; every PR merged to `main` deploys
  through Workers Builds. Create and merge your own PRs (Miguel's standing
  instruction) once tests pass and the deploy is verified.
- `ingest_log` is SHARED with cims-hon. Every read filters
  `source = INGEST_SOURCE`. `test/watchdogScope.test.mjs` counts every
  `FROM ingest_log` in the shipped SQL and fails if one is unscoped.
- Every send-failure note is built in `src/lib/sendNote.js`; the night check
  builds its SQL from the same constant. Never write the words by hand.
- A zero is a claim, a null is an absence. Never coerce a missing on-hand to 0.
- Never modify or redeploy cims-hon; never write other apps' D1 rows; `obp_*`
  and `schedule_order` are never written; never touch the `obp@cims.work`
  routing rule. `src/cims-mast.js` is byte-locked.
- There is NO `MAILER_URL` and NO `MAILER_TOKEN`. Sending is the `MAILER`
  service binding only. An address is only ever one a human typed in
  `FLEET_MAP`.
- DG3 / CIMS email is Outlook / Microsoft 365 only. Never Gmail.
- READ THE ENTITY'S `corrections` FIELD in the Brain before writing any rule
  about a ship, quantity or date into code (missed on 10, 16 and 18 Sep;
  Legend of the Seas was dropped from a week of emails because of it).
- A PUSH TO THE BRANCH IS A PREVIEW. Production changes only from `main`
  (README, verified 10 Sep). The Cloudflare `workers_get_worker_code` tool
  returns the LATEST UPLOADED VERSION, preview included, so it cannot prove
  what is live: on 6 Oct it showed the unmerged PR #32 code while production
  still ran the pre-PR build. The handoff's "workers_get_worker_code proves
  what is deployed" was wrong. Proof of a deploy is the Worker's Deployments
  tab, or behaviour observed in D1 (a night-check line, a log wording that
  only the new code writes).

## Lessons paid for, 20–25 Sep

1. **Read the other app's source before proposing a change to it.** I
   recommended try/catch for cims-hon's 421 bounces; it was already there and
   had never fired in 230 messages. The real cause was the Worker being
   terminated (CPU/memory), which try/catch cannot see. Fix: store then
   process (`docs/cims-hon-inbound-mail-spec.md`); cims-hon shipped it 21 Sep.
2. **Confirm which reader consumes a table before calling it a problem.** The
   mirror `obp_inventory` is frozen since 14 Sep; the Monday emails never read
   it because `obpSource.js` takes the fresher of mirror and CSV.
3. **Narrowing a match pattern needs the full inventory of writers.** PR #26
   narrowed the failure match to `%send FAILED:%` and blinded the night check
   to 4 of the 8 ways a send can fail (on-demand, THREW, per-ship NOT SENT).
4. **Verify the thing that fails, not the thing that works.** Twice I verified
   that queries return rows when the question was whether a failure is caught.
5. **Read the test COUNT, not the tail.** A backtick inside a SQL comment
   broke four test files; the tail said `ok`, the count said 19 of 23.
6. **Fault-inject every guard.** A guard not shown to bite is decoration.
7. **Print the inputs, not just the answer.** Ray disputed "11 a month" from
   memory; the data said 11. Showing both inputs ended the argument.
8. **Quote a design question verbatim when relaying it.** A paraphrase
   inverted question (a) of 17 Sep; Miguel's principle still resolved it.
9. **Regex-bearing edits go through the Edit tool, not a python heredoc**
   (escaping mangled `\r?\n`).
10. **An emailed correction that has not landed after two tries is not fixed
    by a third email.** Put the number where the reader already looks.

## Review of 6 Oct 2026 — four bugs in my own work, each proven by a failing test first

Eleven days of production evidence first (two Monday sends, 9 of 9 and 12 of
12 delivered; the monthly chase reached Solstice; no send failures), then the
code of PRs #24 to #30 re-read by execution. Fixes on the branch, not merged:
Miguel asked for corrections, not a deploy.

1. **Night-check memory called a returned finding "still standing".** The
   feed_frozen criticals stood 17–30 Sep, the mirror refreshed on 30 Sep, the
   finding was absent 1–5 Oct, and the 6 Oct digest said "STILL STANDING 19
   DAYS". The row never forgot (it ages out only after 30 unseen days) and the
   reminder clock ran from first_seen. Now a finding whose last_seen is older
   than the last night the check RAN is a return: mailed as fresh, tagged
   BACK with the date it was last seen, clock restarted. The last run night is
   read from our own "night check" log lines, so a night the cron did not fire
   is not mistaken for a clearance.
2. **A hand-queued chase for a compliant ship was logged as a failed send.**
   The per-ship line read "NOT SENT … not chased", onDemandOutcome marks every
   NOT SENT line, and the night check raises a critical on the mark. The skip
   is now its own word, SKIPPED, and carries no mark.
3. **"N of 48 ships ok" counted every name any check saw.** The OBP export
   carries warehouses ("DIS WHS", "MIAMI WHS") and a hull not in service
   ("Hero"), and a troubled ship spelt differently in its finding and in the
   checked list counted as both troubled and clean. Today the data lines up
   (48 par ships, 48 addressed, one spelling), so the live number was right by
   luck. The count is now over the addressed ships coverage examined, matched
   by normalised name.
4. **The 2021-history rule keyed on an EMPTY loading date only.** A 2021 row
   with a malformed loading date ('5/3/2021') still landed as a NO_LOADING_DATE
   critical. The rule now treats any unusable loading date on a voyage older
   than any crew can act on as history.

Lesson for the list above: **production answered back on bug 1 within eleven
days; bugs 2 to 4 were latent and only a re-read by execution found them.**
Read the live log before the code, then the code with a fault injected.

## Review of 28 Dec 2026 — the logic audit: twenty-three proven faults (PR #83)

Miguel, 28 Dec: "do a full logic audit .. of the entire work .. and fix gaps and
errors .. and bugs". Three read-only reviews covered every module (rendering and
rules; the ingest parsers; the supporting checks). Nothing was fixed on a
reading alone: each finding was reproduced by running the code first, each fix
carries the finding in a comment beside it, and each has a test that fails
without it (`test/audit28dec.test.mjs` pure, `test/audit28decDb.test.mjs` on
SQLite with the real SQL, one case appended to `watchdog.test.mjs`). Fault
injection: 39 of 39 reverted fixes caught; 41 of 41 test files pass. Live D1 was
read before fixing: none of these had yet bitten in production data on 28 Dec
(0 non-ISO dates, 0 NULL ships, 0 parked MLS rows, 0 negative usage rows), which
is the point of fixing them now.

What a crew or Ray would have seen:

1. **An Azamara loading with no PO was "skippable"** when a PO'd loading sat
   within 35 days of it (`due.js`). Journey's 10 Mar and 14 Jan loadings were
   silent in the voyage section while the stockout section told the crew to add
   toner to them. Miguel, 24 Sep: every Azamara loading needs its PO. Fixed:
   never skippable for Azamara.
2. **The stockout walk stopped at 120 days** (`runwayDb.js`). A dry day 132
   days out inside a quarterly Azamara cycle read null on 28 Dec and 4 Jan; the
   order it belonged on closed 5 Jan. Fixed: the horizon follows the open
   order's cycle.
3. **Quantities were planned on the rounded rate** (`runway.js`): 7/6 printed
   as 1.2 and "Add 3" where the arithmetic says 2. Fixed: `rate_exact`.
4. **A negative last month dropped the item** (`runwayDb.js` RATE): -3 beat the
   average of 6. Fixed: a negative last month falls back to the average.
5. **Three deliveries could not show a skipped loading** (`fallback.js`): the
   median of [28, 56] is 42, so 56 was "normal". Fixed: with two gaps the
   shorter is the ship's own interval. A NULL ship in schedule_order also made
   `NOT IN` return nothing, reading as "every ship scheduled". Fixed.
6. **One bad date killed the whole Monday send** (`email.js` dateBlock threw on
   '1/4/2027'). Fixed: a "DATE NOT READ" tile. Also: a ship whose schedule had
   ended lost its six-month strip; the grid drew one row per spelling of a ship;
   the header window said six days where due.js says seven; month labels used
   local time.
7. **MFD toner was read by the press colour rule** (`quantity.js`): TN324 black
   plus cyan was "a press missing magenta and yellow"; a TNP75 black hid a
   press order with no TN634K. Fixed: floor-model codes are left out of the
   rule. Unknown toner still reads TONER_UNREADABLE.
8. **"Your schedule has ended (last null)"** went to a ship whose rows had no
   readable due date (`scheduleStatus.js`). Fixed: unreadable, not stale.

What the ingest would have done:

9. **The MLS swap was not atomic** (`azamaraMls.js`): park, then inserts in
   batches of 50, then clear. A failure on the second insert left 50 live beside
   155 parked, and watchdog check 4 read any live row as "swap done" and
   **deleted the 155**. Fixed: one `db.batch()`, one transaction; the watchdog
   restores the parked set when it is the fuller copy. Also: '18/12/2026' was
   written as '2026-18-12' (invalid calendar dates are now "a word"); a red FILL
   read as a red font; `bgcolor=` fills were not read; "Azamara Journey" was
   not Journey; a refusal did not name the undated and cancelled rows.
10. **The inventory and in-transit writes had no short-snapshot guard**
    (`obpCsv.js`); only the orders file did. A 100-of-1200 write was the newest
    snapshot and the throw escaped the mail handler, bouncing a mail already
    read. Fixed: the guard on every file, against distinct keys (the live
    export carries 6 duplicate ship+part rows), each file fenced, a cut
    in-transit file (under a tenth of the last) refused. **The month-open was
    kept once per month**, so a ship missing from the 1st's cut file had no
    December count; fixed per ship, and the readers (`rayExport.js`) take the
    month whole.
11. **Quoted-printable decoded by code point** (`mime.js`): "Rome =E2=80=93"
    became "Rome â Civitavecchia" and a "Journey=C2=A0" row was dropped.
    RFC 2047 / RFC 2231 attachment names were not read. Fixed.
12. **A negative count hit the history gate first** (`anomaly.js`): -2 with
    three points was "no baseline". Fixed: impossible before any gate.
13. **A clicks file with a space in its name** never reached its reader
    (names joined with a space, regex `click\S*\.csv`). Fixed.

Left to Miguel's call on 28 Dec (rule-level, not bugs), ruled on 29 Dec (the
decision at the top of this file):

- The 3-month average uses computed counts even where OBP's export figure
  exists for M-2 and M-3. → Built: OBP's figure for any month on file.
- A spike month that is half of a paired negative month leaves one half in
  the average. → Built: the pair is one observation.
- ~~Watchdog check 6 counts par "ships" including warehouses.~~ WRONG, my
  claim, unchecked when written: live `par` has 48 ships, all real, all with
  eligible schedule rows. Withdrawn.
- Two inventory rows for one (ship, part) keep the last one's count; the log
  line now says how many collapsed. → Built: the newest UpdateDate wins, the
  log names each pair.

## Review of 8 Dec 2026 — three bugs, three wrong claims of mine

Miguel, 8 Dec: "review the code and find bugs and fix them … also review your
logic and correct where u are wrong." Each bug was shown on the 8 Dec replay
(D1 dumps of 8 Dec) or a failing test before the fix; every guard was
fault-injected.

1. **The open order was the earliest DUE, not the one that lands first.**
   Azamara Journey has two open orders: San Antonio (due 5 Jan, lands 10 Mar)
   and Miami (due 7 Jan, lands 14 Jan). The email told the crew to put
   11x17 and magenta on the San Antonio order, which arrives two months later,
   and the crew would have run out first. Fix (`runwayDb.js`): every open
   order that lands sooner than the earliest-due one is tried first; the item
   goes on the first order whose landing comes before the stockout, and what
   is already on that order counts against what to add.
   Test `openOrderLandsFirst.test.mjs` (fails on the old code; 6 injections).
2. **Azamara "no order yet" rows opened on the BWS date, not the on-OBP date.**
   Since #71 the deadline is one month before BWS, but the 7-day DUE NOW window
   still keyed on BWS, so the row turned up three weeks after the on-OBP date
   had passed. Fix (`due.js`): the window keys on the on-OBP date; once it
   passes the row reads LATE and says "Put it on OBP today"; MISSED still
   means the BWS date is gone. The fleet list sorts on the same deadline.
3. **My own #71 test for those rows was vacuous** (it passed whatever the
   window did, because it only asserted inside an `if`). Rewritten strict;
   it fails on the old window.

Wrong claims of mine, corrected:
- 1 and 7 Dec: "the Azamara MLS on file is still the 16 Sep copy." False —
  Ray resent it 28 Nov and it was written that night (ingest_log). Withdrawn
  in #74.
- 7 Dec: Pursuit April order (PRHOPO09485), BWS 18 Dec here vs 19 Dec in
  Jonathan's copy, called "sheet drift" without evidence. Checked 8 Dec
  against Ray's 23 Nov workbook: the cell is Excel serial 46374 = **18 Dec
  2026**, which is what the parser writes. The parser is right; the 19 Dec is
  Jonathan's own figure, not a later sheet seen here. Ask, do not assume.
  **Overtaken 15 Dec:** the parser was right, but "Jonathan's own figure" was
  wrong. Ray's live workbook on his OneDrive (read 15 Dec) says 9 Dec, and
  Jonathan reads that live file. The emailed copy of 28 Nov was the stale one.
  Lesson: the source of truth is Ray's live file. Read it (SharePoint search
  finds it) before deciding who is wrong. RAY-LOGIC §6f.
- Not a bug, checked: `scheduleStatus.js` "last try" is the ship's last mail
  on purpose; `spike.js` with a paired negative month moves the average by
  about 0.1 case, never a line.

## Backlog — not built, on purpose

- **Found 3 Dec, not built: the night check calls a ship "none on board" for a
  loading weeks away while stock lands before it.** Vision, 3 Dec: the 13 Jan
  loading was a critical "toner ordered for cyan, magenta, yellow but not
  black - none on board" with 18 black landing 16 Dec and 2 on 2 Jan. Jonathan
  Alonzo marked it incorrect the same day; the 2 Dec critical beside it was
  correct. `analyseOrder` tests `on_hand <= 0` on today's snapshot and
  `quantityFindings` reads only the in-transit lines landing ON the loading
  date. Reproduced by running `analyseOrder` on Vision's rows: both sentences
  word for word. It is the Navigator fault of September ("magenta 2 + 35 in
  transit, called none on board"); the 22 Sep rewrite read the shelf and left
  inbound stock out. The rule that matches all three of his verdicts: critical
  only when `on_hand <= 0` AND nothing of that colour lands on or before the
  loading date. **The critical went quiet on its own the next night** (on-hand
  back to 1; `on_hand > 0` raises nothing), which is not a fix. Rows, the
  reproduction, the test to write and what not to conclude:
  `docs/vision-night-check-2026-12-03.md`. Needs Miguel's yes.
- **3 Dec — a third ship for the open toner-quantity question (Ray's, see
  RAY-LOGIC.md "Our print-shop toner quantity").** Vision black: Monday 30 Nov
  said "Add 6" to the order landing 13 Jan (3 used in 18 days + 3 spare); the
  ship placed none and the January order review left it at none, with about
  14 aboard that day. Freedom and Spectrum were the first two. On this one
  line the night check said critical, the Monday email said add 6 and the
  reviewer said zero.
- **BUILT 13 Nov (see the 13 Nov entry): a negative month is now read with
  the month before it.** Kept for the record: **The average drops a negative
  month and keeps its inflated neighbour (found 19 Oct).** A receipt booked in one month and counted on the shelf in
  the next (§4.4 of RAY-LOGIC.md) shows as one high month and one negative
  one; `runwayDb.js` drops the negative as a typo and averages the high one.
  Quest TNP75 on 19 Oct: August 6, September −3 (dropped), so the email
  printed "5 average of 2 months"; the counts over the same three months say
  2 a month (3 aboard end of June + 6 received − 3 aboard end of September).
  It matters wherever the email plans on the average, which is when last
  month reads zero (Quest TN514Y: average 3, counts 1.3). Since 22 Oct
  floor-model items plan on the count-based six-month window, which cannot
  do this; it remains for paper, radiant and print-shop toner when last
  month reads zero. Fleet-wide impact on those not measured.
- Fleet-wide toner wording. "If you cannot wait" is softer than Ray's
  zero-tolerance for toner. A possible line: "Toner cannot reach zero. Tell
  your Inventory Manager today." Needs Miguel's yes; not a bug.
- Azamara paper tolerance (see decisions). Ask only when it matters.
- Night check standing warns (25 Sep: anomaly 6, coverage 1, duplicates 1,
  scope 1) are questions nobody acts on, left as warns on purpose. The two
  standing criticals are `feed_frozen` on the mirror tables and clear only
  when cims-hon retires the linked workbook.
- Is there a dead-man check for "the night reader did not run and nothing
  said so" (Action rechqPhm6CGR4XLGt, 17 Sep)? Not verified this week.

## Open on other people's side

- **cims-hon:** add SL/AT/SI to `shipCodes.js` and re-feed the parked files
  under `unparsed/` (Solstice still has 0 schedule rows; Action
  recrCrjPTxYznrBPH). Retire the frozen linked workbook or repoint HON at the
  CSV export (rec1iiLB86ZwLFsNk, recGwzmL0tcZmPSuC). An inbound-refusal alarm
  on `obp@cims.work` (recLzeixD5h8FvpDH). See
  `docs/cims-hon-handoff-2026-09-21.md`.
- **Ray (13 Oct):** both questions answered (see decisions). Open: his
  Silhouette-radiant note reads as Solstice's figures; Infinity yellow "Y"
  beside "low usage"; OBP's September Consumption Statistic for the fleet, to
  replace the four-plus rows our mirror-derived September usage gets wrong
  until our own October figure exists (1 Nov).
  Also: Quest's order due 8 Dec — OBP lines land 8 Dec, the MLS says 18 Dec;
  which is right? Explorer's 12 waste boxes (PO229591RCL, dated 12 Sep) — still
  coming, or a dead line to close in OBP?
  Answered 14 Oct: Silhouette note was Solstice's numbers (Silhouette in the
  USA, radiant not used, orders altered as needed); Infinity yellow "okay with
  current projected orders"; September export sent. New: what does OBP
  subtract on Ascent 8.5x11 (44 + 40 − 35 = 49, file says 39)? Please send the
  same export in the first week of every month.
  Answered 14 Oct (later): **Quest** — the MLS is right: due 8 Dec → on board
  18 Dec, due 18 Dec → on board 5 Jan. OBP's 11 lines (70 units, ordered
  8 Oct) carry the 8 Dec DUE date as their ETA, so the stock walk counts them
  ten days early. Fleet-wide check 14 Oct: only Quest has this (Navigator's
  9 Nov lines are an 88-day transit from 13 Aug that merely coincides with a
  due date). One ship, one order: recorded, not coded. **Explorer** — the 12
  waste boxes on PO229591RCL are missing; Ray is tracing them with Hellmann
  and keeps the line open as pending. The email counts them and says
  "overdue since 12 Sep"; 18 aboard at 3 a month, so no stockout turns on it.
  Answered 14 Oct (evening): the five usage rows are transfers out ("10 cases
  transferred to Legend"; "most of the above is related to transfers, which
  the other ship accepts the order on OBP"); Silhouette radiant "has been sent
  to IT for review". He attached "Novembers numbers up to today": measured as
  October 1–14 month-to-date (Beginning = September Ending on 2,360 of 2,369
  rows), so NOT loaded; the complete October file is still expected in the
  first week of November. Quest: "order is updated to 12/18/2026" — the 14 Oct
  CSV still shows 8 Dec on the 11 lines; verify 19 Oct. Side findings in his
  file: Legend 8.5x11 at 0 on 14 Oct, as the 12 Oct email said; Grandeur 11x17
  and Millennium radiant are rows the statistic has lost (Ending 0, live 33
  and 10) — usage 0 falls to the average, nothing to fix.
  Still open: the October export (first week of November); Silhouette radiant
  with IT.
