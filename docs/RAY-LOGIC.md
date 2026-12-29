# How Ray decides what a ship orders — the model behind the Monday email

Kept in the repo because a session depends on it (Miguel, 14 Oct 2026: "keep
in the brain all you have been learning from Ray … learn the logic behind").
The Brain holds the same model (recgdbUC2oXqQD3Nl, linked to Ray Guerra,
CIMS Inventory Reporting and this repo) and Ray's usage statement as a
correction on his subject (recos9rpgrWV2vKIo). Dates are 2026 unless marked.
Sources: Ray's written answers of 1 Sep (Q19–Q22) and 4 Sep (Q1, Q7, Q8); his
emails of 24–25 Sep; his review of the 12 Oct email (`email stats
10122026.xlsx`); his marked sample of 13 Oct (`Ray method sample 12 Oct 2026
RG.xlsx`, 2 Y / 24 N, Q1–Q5); his September OBP export of 14 Oct; his email
answers of 14 Oct, and his evening reply the same day with the October-to-date
files. Every quote below is verbatim. Where each piece lives in the Brain is
in §8; the master record there carries the same rules with the WHY behind
each, so another app asking the Brain gets the reason, not only the rule.

## 1. The logic, in one paragraph

Ray plans each ship forward from **last month's usage**, counts **every
delivery already ordered** (late ones included), and acts when the stock will
**drop below a month of usage before the next delivery lands**: "It becomes a
concern when the paper drops below the usage level, which then it becomes an
emergency depending when next order is expected to arrive." He does **not**
hold a fixed spare at month end; shown 26 rows built on that idea he struck
24 ("current order projections do not affect paper usage"). Paper moves in
**pallets of 40 cases**, sized on last month. Print-shop toner is ordered on
**consumption plus a spare: 3 where delivery comes within the month, 4 on a
long-haul itinerary**. **Azamara is kept lean on purpose** and topped
up as needed, with **zero tolerance** for a toner at nil: its paper is
consumption **+ 5 cases**, its print-shop toner consumption **+ 4** (28 Oct).
MFD toner and waste bottles go on **overall consumption, never below the OBP
par** (Ray 28 Oct, Miguel 11 Nov). He trusts **OBP's own usage figure**, which on
about 1% of rows is lower than the arithmetic of its counts; most of those
rows are stock **sent to another ship**, which is not usage and which our own
figure has netted out since 16 Nov (§4.2). He reads the
**due date** as the deadline: after it the order "is processed or it's missed".

## 2. The rules, each with its source and where it lives in the code

| Rule | Ray's words | When | Code |
|---|---|---|---|
| **Usage = the HIGHER of last month and the 3-month average** (paper, radiant, print-shop toner), a month that looks mistyped left out of the average | Ray, on the Voyager HON audit: "HON should review consumption vs last 3 months, in the case ship was transition, dry dock, it does not expect to have low usage." Miguel: "the higher of last month and the 3-month average", and leave a flagged month out | 17 Nov | `runwayDb.js` `RATE` + `spike.js` (twin of cims-hon `usageAnomaly`); email names the half planned on and "AUG left out (looks mistyped)". Supersedes the 12 Oct row below. It brings back Freedom yellow and Star cyan, which Ray struck on 12 Oct; since 29 Dec the spike is judged on the paired months the average is made of (`spk` CTE → `spike.js skipFromSeries`), a halved pair left out whole or kept whole |
| ~~Usage = last month's consumption~~ (superseded 17 Nov) (paper, radiant, print-shop toner) | "the usage used was from last month, then the statistics shows what is expected to be ordered in the coming months. subject to change based on actual consumption." | 12 Oct | `runwayDb.js` `RATE`; email "we plan on last month" |
| A zero month → plan on the average | "correct" (Q3, Quest WX-103: 2, 2, then 0) | 13 Oct | `RATE` = `COALESCE(NULLIF(lastm,0), avg)` |
| Floor-model toner and waste bottles plan on six months | asked whether TN324, TN514, TNP75, TNP79, TN-328 and WX-103 should plan on the 6-month average while paper and C4070 toner stay on last month: "yes. six month average would work better for the floor models toners." | 22 Oct | `runwayDb.js` six-month window (`FLOOR_MODEL_MONTHS`, `isFloorModel`); email "we plan on the 6-month average"; falls back to last month without seven month-end counts |
| Azamara orders go ON OBP one calendar month before the BWS date; the BWS date stays the last day | "Correct, if the order needs to be delivered at BWS on 12/30/2026, printer specialist must have their orders on OBP by 11/30/2026.. this helps incase schedules are moved to earlier delivery without notice" (28 Nov); Miguel 1 Dec: "1 month ahead, from delivery to BWS, this is correct" | 1 Dec | `due.js placeByOf`; email tile ON OBP BY, sentence "(BWS date …)"; Brain recbqObegomvKbcEN |
| The same on-OBP date drives the week a voyage with no order yet shows as DUE NOW, and LATE once it passes | follows from the 28 Nov rule (Miguel 8 Dec review) | 8 Dec | `due.js` (window on `place_by`), email chip LATE |
| OBP's usage figure over our computed one | the September export, one sheet per ship | 14 Oct | `weekly_obp_consumption`; email "(OBP)" only on a `ray-export` row, never on our `computed` fallback (13 Nov); since 29 Dec (Miguel) OBP's figure takes ANY month it is on file in the average too (`obpall`/`usedo` CTEs), a negative figure is no figure, and the email names the months: "(Sep OBP)", "(OBP)" when all three |
| Two inventory rows for one (ship, part) in the export: the record the ship last updated wins | Miguel, 29 Dec, after the 28 Dec export carried six such pairs (3825 rows, 3819 keys): the newest UpdateDate, the last in the file on a tie, never summed; the ingest log names each pair | 29 Dec | `obpCsv.js collapseInventory`; ingest log `inventory_duplicate_keys` |
| Stock sent to another ship is not usage | 16 Nov spot check, Infinity TN619C: "Incorrect consumption. Ship uses between 7-8 toners" (we said 11; 4 went to Eclipse, "transfer from infinity") | 16 Nov | `transfers.js`; `runwayDb.js` `xfer` CTE (monthly figures, average, six months); `tools/computed-month.mjs` |
| A negative month is read together with the month before it | his 9 Nov table: Infinity yellow "usage is not 12, is 7" (Sep 16, Oct −1 → 7.5) | 13 Nov | `runwayDb.js` `used` CTE; email "8 a month over Sep and Oct, read together" |
| Every ordered delivery counts, late ones too | Oasis, 40 cases due 11 Oct still in transit: "no paper order required" | 12 Oct | `transit` CTE, late = today; email "overdue since" |
| Act when the shelf empties before the next delivery the open order could beat | Q4 above | 13 Oct | `runsOutFirst` (PR #35, #39) |
| No month-end spare; no pallet for a small shortfall months out | 24 of 26 N; "current order projections do not affect paper usage" | 13 Oct | not built, on purpose |
| Paper in sets of 40, sized on last month | "always ordered in a pallet of 40 cases" (Q19); "paper is ordered in sets of 40 cases based om previous months consumption" (Q1) | 1 Sep, 13 Oct | `PAPER_PALLET = 40` |
| Azamara paper is strict consumption, no pallets | "based on strict consumption due to space so they could not accept 40 cases rather what they use" (Q19) | 1 Sep | `orderQuantity` Azamara branch |
| Azamara paper: consumption plus 5 cases | asked whether Azamara paper is held at par: "paper is order per consumption plus 5 pieces as a safety net" | 28 Oct | `AZAMARA_PAPER_SAFETY = 5`, the Azamara paper, card stock and gloss text branches; published as `paper.azamara_safety` |
| Radiant white: minimum 10, more if needed | "minimum of 10 cases … if a ship needs 14 cases, they can order the 14" (Q20, Q8) | 1 Sep, 4 Sep | `RADIANT_MIN = 10` |
| Print-shop toner: consumption plus a spare | "order 3 toners over their consumption amount … a safety net in case you print a little bit more" (Q20) | 1 Sep | `orderQuantity` toner branch |
| The spare is 3 at home, 4 long-haul | "USA ships have a 3+ rule and international ships have a 4+ rule, if a ship is leaving the USA, you will normally start processing their international orders -3 months in advance, which already has to have the 4+ rule. if the ship is returning to USA, the 3+ rule will come into play when they do their first order here, allowing them to adjust to new consumption." | 15 Oct | `tonerSpare()`, from the order's loading port and the next one |
| "International" means long-haul, not the flag | "Vancouver is considered international but since its next to the USA, it gets delivered within the month. ST MAARTEN, ORANJESTAD, FREEPORT, PUNTARENAS is also considered international but again nearby so the delivery once a month works. Canada, Caribbean Islands deliver on a shorter timeframe than other international sectors." | 7 Sep | `deliveryClass()`: US, Canada, Caribbean +3; Europe, Asia, Australia, South America +4 |
| The last US order before leaving takes +4 | "The last US order before the ship goes international takes +4; the first order on return to the US takes +3" (Sep spec, recJFeQFxD78KCbaX) | 8 Sep | `tonerSpare()`: +4 when the next loading is long-haul |
| ~~Azamara toner spare is a flat +3~~ | "+3 Azamara (exception cruise line, flat)" (Sep spec) | 8 Sep | superseded 28 Oct |
| Azamara toner spare is a flat +4 | asked whether Azamara toner is held at par: "print shop toners are consumption +4" | 28 Oct | `TONER_BUFFER_AZAMARA = 4`, `tonerSpare()` Azamara branch |
| HON plans on last month too; the average is for dry dock and quiet months | "for the HON, i would recommend using the last month number only and guide the adjustments for the future based on that. the average should be viewed more for dry dock or quite months as the usage can pickup at any time" | 15 Oct | cims-hon to change; the email already shows the average beside last month and plans on it when last month is zero |
| Waste box (C4070): the order is 12, 24 on high volume | "the exact order is 12 pieces per ship from all brands" (Q7); round 8: "12 pieces per order no exceptions"; "12 base, 24 permitted on high volume"; 27 Oct, on Star's "Add 5": "System is still not understanding the 12 piece rule for waste toners" | 4 Sep, 27 Oct | `WASTE_BOX_ORDER = 12`, the order quantity when the box is needed, never a top-up (a session read it as a par 10 Sep–27 Oct) |
| An item that lasts past the landing after the open order waits for that order | 13 Oct, paper rows struck: "current order projections do not affect paper usage"; 27 Oct, Radiance paper and Star waste box with nothing coming: "Vessel has enough ... for November but needs to put order in December" | 13 Oct, 27 Oct | `runway.js` `runsOutFirst`: `orderLands < out` and `out > orderUntil` → silent, whether or not a delivery is already coming (until 27 Oct only when one was) |
| ~~MFD toner and bottles: top up to the OBP par~~ | "they have a par level assigned on OBP, we follow this par level and replenish only as needed" (Q1) | 4 Sep | superseded 28 Oct / 11 Nov |
| MFD toner and bottles: overall consumption, never below the par | Ray: "floor models are based on overall consumption"; Miguel, asked whether that replaces the par: "we go for overall consumption .. assuming that we always need a min that is set by the par level" | 28 Oct, 11 Nov | MFD branch of `orderQuantity`: top up to the greater of the usage until the next landing (the six-month rate) and the OBP par |
| Azamara holds little by design; top-ups as needed | "inventory cost goes up and some products move very slowly" | 24 Sep | top-ups appear as in-transit lines outside the schedule |
| Azamara toner tolerance is zero days | "Days without item 0 … if item drops to 0, printer needs to communicate immediately" | 25 Sep | red line "If you cannot wait, tell your Inventory Manager now" |
| The due date is the deadline | "looks at the order due date which is the physical date they have to process the order or it's missed. After that … the loading delivery date which is the date that the items are gonna be on board" (Q21) | 1 Sep | `open_order` = earliest due ≥ today; two tiles |
| A missed order goes through the Inventory Manager as a manual order | Q22 | 1 Sep | "ask your Inventory Manager to check the next due date" |
| Crew adds; IM confirms the date; Ray approves and buys | Miguel, "the inventory manager is a guide, Ray is the boss" | 16 Sep | email never tells a printer to raise an order |
| Twice-monthly ships: a pallet each order, keep ≥ 40 aboard | "Wonder orders twice a month in sets of 40 cases … stays with a minimun of 40 cases till next orders arrive" (Q5) | 13 Oct | not coded; the pipeline rule covers it |
| Pipeline depth: local 3 months, international 6 | "local vessels are 3 months orders while international ships hold 6 months of orders" (Q2) | 13 Oct | not coded |
| Ships in transition use less | Brilliance "repositioning to USA, paper is adequate"; Legend "will need paper even during the transition to USA at lower usage" | 13 Oct | not coded; shows in last month's figure |
| No fixed lead time for a manual order | — | 16 Sep | the email never invents a date |
| There is no 28-day rule | he was reading our own line back to us | 24 Sep | nothing |

## 3. What Ray rejected, and what that tells us

- **Month-end spare stock** (one month of usage on board at each month end,
  ~3 months ahead). 24 of 26 sample rows N. Yet two of his own marks are that
  method: Legend +40 "to balance usage in November" and Jewel +40 (12 Oct).
  His rule is not a formula; it is "will it run short before the next
  delivery", judged with context we cannot see (repositioning, emergency
  top-ups, a ship about to switch paper).
- **Re-ordering on top of an emergency top-up.** Spectrum cyan: "overage due
  to emergency request". A recent emergency delivery means the next order is
  smaller, not bigger.
- **The higher-of-two usage rule** we had quoted back to him as his SOP. His
  sheets use last month on 42 of 44 rows; he struck the two rows the higher
  figure produced (Solstice radiant, Freedom yellow).
- **Our print-shop toner quantity** (one cycle + 3, ignoring stock aboard at
  landing). Freedom yellow: we said 6, he said 0 with 14 aboard. Spectrum: we
  said 21, his method 9. The +3 is his; the base is not yet his. Open.
- **Planning floor-model toner on last month (19 Oct, spot check).** Asked to
  check five ships of the 19 Oct email, he called 14 Azamara floor-model rows
  okay ("consumption is okay"; Quest "vessel will be USA in December, to be
  restocked if required"). His "Average usage" column reads about 1 a month
  per item; the email had planned on OBP's last month, 2 to 5. He confirmed
  the five real gaps the email had (Pursuit TNP75, TN324BK at more than 2 a
  month; Onward waste box, TN-328C, TN-328M) and added none: "Based on
  consumption changes, we may need to order some floor model toners for 2
  ships, we can target that at end of month based on final usage." Settled
  22 Oct (§5.5): floor-model toner now plans on six months.

## 4. Data facts about OBP and the MLS, each proven on data

1. **Our 1st-of-month CSV count = OBP's previous-month ending inventory**
   (44 of 44 rows, 12 Oct; 48 of 48 ships by code, 14 Oct). Kept for good in
   `weekly_obp_month_open`.
2. **OBP's usage = Begin + Additions − End − cases transferred out.**
   September: 400 of 419 consumable rows equal our arithmetic; 5 rows lower
   with every input equal. Ray, 14 Oct, on Ascent 8.5x11 (49 → 39), Brilliance
   11x17 and 8.5x11, Constellation 11x17: "10 cases transferred to Legend";
   "most of the above is related to transfers, which the other ship accepts
   the order on OBP." The receiving ship books the transfer as an Addition
   (Legend's September Additions, 60, carry them).
   **The transfer is in our own data (16 Nov).** The receiver's accepted
   line carries the sender in its PO number or vendor invoice: "transfer from
   infinity", "transferred from beyond", "transfer from celebrity edge",
   "return from quest". Netting those lines off the sender reproduces OBP's
   September figure on all four transfer rows above (10 each) and flags no
   row where OBP's figure equals the arithmetic. Built 16 Nov
   (`transfers.js`): the email's monthly figures, its average and the
   six-month window net them, and so does our computed fallback month. Silhouette radiant
   (16 → 1): "IT will be checking this one … Silhouette is an issue and has
   been sent to IT for review." Our own formula overstates a sender's usage by
   the transfer; Ray's export is the source (Brain recg5ns8T9RAGYj0G).
   **A second form, booked under the SENDER (seen from 11 Nov; read 8 Dec).**
   The note names the line's own ship ("Transfer from Liberty" on Liberty's
   line) and the PO is a manual order raised by the receiver (LEMANUAL6809,
   LE = Legend, the code on Legend's voyage references). The counts moved the
   other way from form A: Liberty's waste box 6 -> 4, Legend's 1 -> 3, the day
   it was booked; Rhapsody -> Vision and Symphony -> Independence the same.
   The line sits in the sender's receipts, so the arithmetic overstated the
   sender by twice the quantity (Liberty November 6, used 2) and understated
   the receiver by it (Legend 5, used 7). From 16 Nov to 8 Dec `transfers.js`
   called such a line "names its own receiver, nobody's" and netted nothing:
   my wrong reading. Fixed 8 Dec: 2 x qty off the sender, qty back to the
   receiver named by the PO's measured code. A code alone is not a transfer
   (supplier orders carry other ships' codes too); the note must name the
   line's own ship.
3. **Receipts in the old workbook mirror were incomplete** (Quest ×11,
   Spectrum, Infinity). The CSV `acceptedorderdetails` is right.
4. **A receipt can be booked before the shelf rises.** Infinity yellow: 8
   booked received 28 Sep, on the shelf 6 Oct. A month boundary between the
   two inflates one month and deflates the next.
5. **An in-transit ETA can be the order's due date, not its landing.** Quest:
   11 lines with ETA 8 Dec are on board 18 Dec (Ray). Only Quest, 14 Oct.
6. **A late line can be lost, not late.** Explorer's 12 waste boxes
   (PO229591RCL, dated 12 Sep) are missing with Hellmann; Ray keeps the line
   open. We count it and print "overdue since".
7. **The Azamara MLS has long leads that are real.** Quest due 19 Oct → on
   board 7 Feb; due 8 Dec → 18 Dec; due 18 Dec → 5 Jan. All as published.
8. **OBP sheet codes** (September export): JR Journey, OW Onward, PR Pursuit,
   QS Quest; AD Adventure, AL Allure, AN Anthem, BR Brilliance, EN
   Enchantment, EX Explorer, FR Freedom, GR Grandeur, HM Harmony, IC Icon, ID
   Independence, JW Jewel, LE Legend, LB Liberty, MA Mariner, NV Navigator,
   OA Oasis, OY Odyssey, OV Ovation, QN Quantum, RD Radiance, RH Rhapsody, SR
   Serenade, SC Spectrum, ST Star, SY Symphony, UT Utopia, VI Vision, VY
   Voyager, WN Wonder; AX Apex, AT Ascent, BY Beyond, CS Constellation, EC
   Eclipse, EG Edge, EQ Equinox, IN Infinity, ML Millennium, RF Reflection,
   SI Silhouette, SL Solstice, SM Summit, XC Xcel; HE Hero (not in service).
9. **Ray's "had X cases" = our 1 Oct count** on 22 of 22 rows: we and he
   start from the same shelf; disagreements are about usage and judgement.
10. **A file Ray calls "Nov start" is October to date.** 14 Oct, evening:
    "Novembers numbers up to today are attached" = AZA / Royal / CEL "Nov start
    OBP.xlsx". Beginning = September's Ending on 2,360 of 2,369 rows; usage
    about 45% of September's (14 of 30 days). A month in progress is never
    loaded as a planning month (on 1 Nov it would become the rate), so these
    stayed out of `weekly_obp_consumption`. The complete October file, first
    week of November, is the one to load.
11. **The statistic loses rows.** Beginning > 0, Ending 0, Usage 0 while OBP's
    live count is > 0: Grandeur 11x17 (statistic 0, live 33 on 14 Oct),
    Millennium radiant white (statistic 0 in September and October, live 10).
    Not a transfer, not a dry shelf. Usage 0 falls to the trailing average by
    the zero rule in `runwayDb.js` (`COALESCE(NULLIF(lastm, 0), avg3)`), and
    the stock walk uses the live count, so neither the rate nor the shelf is
    misread. Do not "fix" such a row at load time.
12. **The engine's Legend call held.** 12 Oct email: Legend 8.5x11, 2 cases,
    44 a month, dry 14 Oct, 40 landing 22 Oct. OBP's statistic on 14 Oct:
    Beginning 23, Ending 0, Usage 23; live count 1.
13. **On floor-model toner, OBP's month figure and the counts can disagree.**
    Quest TN324BK, September: OBP's export says 4 used; the counts say 1
    (4 aboard end of August + 2 received − 5 aboard end of September). At 1
    or 2 a month one such month is the whole signal. Found on 19 Oct;
    settled with §5.5 on 22 Oct: floor-model items plan on six months of
    counts, where one such month cannot dominate.
14. **Ray's month columns are deliveries beside the day's count, not stock
    added to it.** 19 Oct spot check, Onward: his "Oct-26" column (TNP75 2,
    TN-328K 3, 11x17 20, 8.5x11 17) was received on 6 Oct and is inside the
    19 Oct counts. Asked whether he had added it on top, 22 Oct: "the count
    was never 4, the count was capture from that date and historical number
    of deliveries for the upcoming months". His Current Inventory is the count
    on the day; the month columns show the deliveries, past and coming, beside
    it. Our concern was unfounded.
15. **The 19 Oct replay matches production.** The repo's `fleetRunway` on the
    19 Oct data gives 26 rows; the email's subject said "27 to fix" (26 + 1
    with no schedule).

16. **The monthly CIMS report workbooks are OBP's month-end snapshot, not
    Ray's usage export.** Miguel sent ten on 16 Nov ("JAN_2026_CIMS_Report"
    to "OCT_2026_CIMS_File"): the three OBP sheets (acceptedorderdetails,
    intransititems, onboardinventory) as at each month's last day, plus pivot
    tabs. Checked against `consumption_snapshot`, consumables, 48 ships:
    February to October agree to the unit (e.g. October 8,838 units on 419
    rows); January differs on one row, Onward 8.5x11, 21 in the file and 17 on
    file, outside every planning window. They carry no Usage column, so they
    do not replace Ray's export; with transfers netted (§4.2) our arithmetic applies
    OBP's formula to them. The "CIMS Final Data" rollup tab in the July to
    October files still holds 2025 only.
17. **OBP's own due date per open order is in its alert email, not in the
    export.** "[PROD] Urgent – PO Due Date Approaching", from
    no-reply@dg3.com, names the container and carries order date, DUE DATE,
    warehouse date, loading date, item count and PO. Read 28 Nov for Legend
    RLE261220006: order 11/20, DUE 11/26, warehouse 12/18, loading 12/20,
    5 items, no PO. The CSV export has no due-date column. Not ingested.
    Use it to settle a due date when OBP and an Ordering Schedule file
    disagree (§6c, Legend).
18. **Ray's real Azamara MLS workbook is not the one-sheet table the parser
    was written for** ("Azamara MLS 2025.xlsx", seen attached to his 23 Nov
    email to Azamara ops). Several sheets, a 2023 draft first with no PO
    column; the live sheet is "2026"; a header can span two rows; "cancelled"
    sits in the Month or PO cell; five rows carry a month name in the BWS
    cell. PR #67 (28 Nov) reads it as it is: header per sheet, two-row header,
    the sheet whose loadings run latest only, cancelled rows skipped, undated
    rows named in the ingest log. Proven on a copy of his layout
    (`test/mlsLiveSheet.test.mjs`); the file itself still has to be sent to
    azamara@cims.work.

## 5. Contradictions the Brain still carries — for Miguel to settle

1. **Usage rule — SETTLED 15 Oct.** Ray: "for the HON, i would recommend
   using the last month number only and guide the adjustments for the future
   based on that. the average should be viewed more for dry dock or quite
   months as the usage can pickup at any time." HON's "greater of last month
   and the 3-month average" (recJFeQFxD78KCbaX) is retired; cims-hon owns the
   change. The email needed none: it plans on last month, prints the average
   beside it, and plans on the average when last month is zero (a dry-dock
   month). A numeric "quiet month" switch was measured and NOT built: last
   month below half the average → the average would add 3 rows to the 12 Oct
   replay, one of them Spectrum cyan, which Ray struck on 13 Oct because its
   average is inflated by an emergency top-up.
2. **Toner buffer — SETTLED 15 Oct.** Ray: "USA ships have a 3+ rule and
   international ships have a 4+ rule". Read with his 7 Sep answer on the five
   ports, "international" means long-haul: Vancouver, St Maarten, Oranjestad,
   Freeport, Puntarenas are international but delivered within the month and
   stay +3. The 7 Sep correction (recO6GtPOyx4uTxYM, recN47v4lrTkjQNpO) was
   right about the principle (delivery frequency) and waited only for the
   ports to be on file; the +3-everywhere code was that wait, not a rule.
   Built 15 Oct from `schedule_order.loading_port` (364 of 366 future orders
   carry one; 38 spellings, all classified).
3. **His own marks.** Legend Y (+40) is a month-end-spare decision; the 24 N
   reject that method; Infinity Y on 13 Oct, "okay with current projected
   orders" on 14 Oct. Treat his marks as judgement, not as a rule set.
4. **"OBP consumption statistic" vs the HON projection engine.** Brain
   recDbvRjsKBigZeoJ ("3-month rolling average, +25%") describes HON's
   engine. OBP's statistic is a reported figure per ship and month. Do not
   conflate them.
5. **Floor-model toner usage — SETTLED 22 Oct.** Rule 1 says last month (12 Oct;
   for HON 15 Oct, "last month number only"). His 19 Oct spot check plans
   Azamara floor-model toner on an average of about 1 (Brain
   recE26GAvkxgfOsbk). Measured the same day with the repo's engine on the
   19 Oct data, changing one thing — floor-model toner and bottles planned on
   the last 6 months (start count + receipts − end count, ÷ 6), paper and
   C4070 toner unchanged:

   | | now (last month) | 6-month, floor-model only |
   |---|---|---|
   | rows in the email | 26 | 18 |
   | Ray's 5 gaps shown | 5 | 5 |
   | rows Ray called okay, still listed | 20 | 12 |
   | new rows anywhere in the fleet | — | 0 |

   Gone: Quest TN324BK, TN324C, TN324M, TN514C, TN514M, TN514Y; Onward
   TN-328K; Pursuit TN324M. Still listed against his "okay": Quest TNP75 (dry
   10 Dec, delivery 18 Dec), Onward TNP75 and TNP79K, and the WX-103 rows,
   which have only four months of counts, so the 6-month figure cannot form
   yet and they stay on the current rule. Planning on his flat 1 instead
   would miss two of his own five gaps (Onward TN-328C, TN-328M), which he
   flagged on the August–September jump; a 6-month window still sees it.
   One sample, 25 rows, one week: a replay of 12 Oct was the second check
   before building.

   Ray, 22 Oct, asked the question: "yes. six month average would work better for the floor models toners."
   Built the same day: floor-model toner and bottles plan on the six-month
   count figure, paper and C4070 toner stay on last month. Checked by replay
   before merging:
   - 19 Oct data: identical to the measurement above (18 rows).
   - 12 Oct data: 28 rows → 21, no new row; the 7 that drop are all Azamara
     floor-model rows he called okay on 19 Oct; every paper and C4070 row is
     unchanged, so nothing he kept on 12 Oct is lost.
   - 22 Oct live data (preview of Monday 26 Oct): 29 → 21, no new row; his 5
     gaps all still show (Pursuit TNP75 more urgent: dry 9 Nov, not 22 Nov);
     the 13 paper and C4070 rows unchanged.
   Without seven month-end counts (WX-103 today) or when the window nets to
   zero or less, an item stays on last month.

## 6. Open with Ray (14 Oct, evening; updated 22 Oct and 28 Nov)

Open as of 28 Nov (from Miguel's sent emails of 16 and 28 Nov; Brain
recdpADMN0vRQCUku):
- Pursuit: recount all toner and paper, correct OBP (§6b).
- October usage export, all three brands (night check 16 flags it).
- ~~Current Azamara MLS to azamara@cims.work~~ (received and written 28 Nov 22:22 UTC; re-send on a cadence, it drifts: Pursuit 18 → 19 Dec by 7 Dec); dates for its five month-only rows (§6c, still open).
- ~~Legend RLE261220006: OBP 26 Nov or the schedule file's 29 Nov (§6c).~~ Settled 1 Dec: 29 Nov; OBP's date is the CT date.
- ~~Jonathan's "1 month before the due date" for Azamara: his rule or not.~~ Ray 28 Nov and Miguel 1 Dec: it is; built in the email 1 Dec (§2).
- The handover count rule Miguel set on 16 Nov (§6b): acknowledged or not.

Answered 22 Oct: floor-model toner on six months (§5.5, built); his month
columns are deliveries beside the day's count (§4.14).

- The complete October export in the first week of November. He sent October
  to date on 14 Oct under the name "Nov start" (§4.10); the ask is re-stated
  in the reply drafted the same evening.
- Quest's 11 lines (70 units, ordered 8 Oct): "order is updated to
  12/18/2026". DONE 19 Oct: the export reads 18 Dec (Brain reckf7iZlrCvHgXrc).
- Silhouette radiant white: with IT on his side. Nothing to ask until IT
  answers; the engine plans on OBP's 1, which matches his own judgement.
- ~~Azamara's toner spare~~: answered 28 Oct, a flat +4.
- Azamara paper tolerance (ask only when a paper gap on Azamara is called fine).

Answered 14 Oct: what OBP subtracts on the five rows (§4.2, transfers out).

### Shared with other apps (16 Oct)

Miguel, 16 Oct: the settled rules "should be cross pollinated to the Brain and
across the apps that use it". The weekly email now publishes them every night
into `weekly_ordering_rules` in the shared D1 database (`src/lib/orderingRules.js`):
usage basis, the toner spare (+3, +4, leaving and returning, Azamara flat +4,
unknown port), paper (Azamara + 5), radiant white, waste box, the MFD rule, and every port with
its delivery class. Values come from the same functions the email runs, so the
table cannot disagree with the email. Other apps read it; none keeps a copy.

HON (cims-hon) still runs the old usage and buffer. Push access to cims-hon was
refused on 16 Oct, so the change is written as a brief with a paste-in prompt:
`docs/cims-hon-ordering-rules-handoff-2026-10-16.md`. The INV_04 and INV_06
canonical docs need the same update; they sit with cims-hon.

## 6b. Spot check of the 16 Nov 2026 email (five rows)

Miguel forwarded the email: "Plz spot check .. 5". Ray's verdicts, verbatim:

| Ship · item | Email said | Ray | What the data says |
|---|---|---|---|
| Vision TN634K | add 3, 5 a month | "Correct" · "Vessel is borrowing toner from Allure on Nov 25th" | nothing to change; the loan will show as Vision's Addition and come off Allure's month |
| Legend waste box (DG3) | add 12 | "Correct" · "Ship has order for 12/06/2026 arrival" | the 12-piece rule (27 Oct fix) holds |
| Infinity TN619C | 11 a month, add 9 | "Incorrect consumption" · "Ship uses between 7-8 toners, ship will adjust March order as needed" | **he was right**: Eclipse accepted 4 on 14 Oct, "transfer from infinity"; 11 - 4 = 7. Fixed (§4.2) |
| Pursuit TN619C | 10 a month, add 10 | "Incorrect consumption" · "Kevin left the ship with inventory count errors, not 10 in consumption" | no transfer out. The counts say 13 → 8 in October with 5 received, and 8 → 4 from 1 to 15 Nov. Magenta moved the same way (9 in October). If the counts are wrong, the 4 aboard is wrong too: a recount settles it, code cannot |
| Quest TN619C | nothing to add | "Correct" · "Vessel in drydock, nothing to order right now" | the email also said "7 days after you run out"; the shelf is drawn down at the normal rate. **Update 28 Nov:** the dates exist. The Brain has held the fleet dry dock schedule since 17-19 Nov (Dry Dock Schedule, rec8aWcLybQ00uMVc): Quest 1-25 Nov 2026, Athens (Elefsis); 22 dry docks 2026-2027. The email does not read it. Not built: Miguel's call |

Lessons kept:
- A month that jumps above the months before it is either stock that left
  the ship (now netted when another ship accepted it) or a count problem.
  Code can only fix the first.
- October's figure is ours (`computed`); Ray's October export never came.
  His export nets everything OBP knows; ours nets only what the receiver
  wrote down.

Miguel's reply to Ray, sent 16 Nov: Infinity 7 and Mariner 6 (2 went to
Enchantment) corrected; recount all toner and paper on Pursuit, TN619C and
TN619M first, and correct OBP; send the October export; and a handover rule:
"Every Printer Specialist handover ends with a full toner and paper count in
OBP, done by both specialists before the outgoing one leaves." The dry-dock
request was dropped from the sent version. No reply seen by 28 Nov.

## 6c. Jonathan Alonzo's check of the 23 Nov 2026 email (six ships, 25 Nov)

Miguel forwarded the email: "Plz spot heck 10 of these". Jonathan, Inventory
Operations Officer, checked six ships line by line (due date, arrival, on
board, monthly use, next delivery). Original: Brain cabinet file
recMUx5oo55U0nC2i.

| Ship | Jonathan | What the data says |
|---|---|---|
| Pursuit, Onward, Quest, Vision | all correct | nothing to change |
| Journey | "November 30 in CIMS, MLS shows November 23" | **he was right.** Ray's current MLS has BWS 23 Nov for the 15 Feb Montevideo loading (PO JRHOPO09413). Ours is the 16 Sep copy: the 27 Oct send was refused, fixed in #57, never resent. Same cause: Onward's next two loadings are missing (due 15 Jan 2027 for Barcelona 12 Mar; due 1 Feb for Athens 24 Apr) |
| Legend | "due date of November 29 is incorrect. In OBP, the due date is November 26" | **right on the fact.** OBP's alert says DUE 11/26 for RLE261220006 (§4.17); Legend's Ordering Schedule file on file says ORDER DUE DATE 29 Nov. HON shows the same container with CT 26 Nov (`ctBy` = due − 3), equal to OBP's due. Not a fleet offset: Vision's schedule (25 Nov) matches OBP. Asked of Ray which holds. **Miguel, 1 Dec: 29 Nov stands.** OBP's 26 Nov is the CT date (due − 3; `must_be_in_ct_by`), not a second due date |
| Azamara, all | "orders must be placed 1 month prior to the due date" | **a source exists; this row first said none did.** The crew training curriculum (Brain cabinet recNE9AqeSCwTSUTG) teaches "Put your order on OBP one month before the BWS date, so shoreside can review it", from the inventory KB (Nov 2025), marked "Ray to confirm the one-month lead is current". BWS = the deadline to reach the warehouse; one month earlier = when to place the order for review. **Miguel, 28 Nov: "Until Ray confirms it, the email keeps the BWS date as the deadline."** If Ray confirms the lead, the email warns Azamara a month late and needs a "put on OBP by" date. No code change yet (Brain recuPV4gFWj5G0HcS) |

Found while checking, fixed in PR #67 (§4.18): on Ray's real workbook the
parser took the first sheet's header for every sheet, so every order read
"no PO", 2023 drafts became rows, cancelled loadings became containers and
month-text rows were dropped without a word. Sending the file before #67
would have written those rows.

Miguel's emails, sent 28 Nov. To Jonathan: both dates were wrong on our side;
"Keep sending these every Monday." To Ray: send the current "Azamara MLS
2025.xlsx" to azamara@cims.work; put a date on the five MLS rows that hold a
month (Journey Venice "November", Portsmouth and Edinburgh "January"; Onward
Barcelona Jun "October", Rome "January"); which Legend date is right; is the
1-month rule his.

Lessons kept:
- A due date the email prints comes from one file. When a second source
  (OBP's alert, a newer MLS) disagrees, the email is wrong until the file on
  file is replaced. The night check's `mail_route` critical has said the MLS
  is stale since October; nobody acted on it until a person caught a date.
- A parser test built from a hand-made table proves nothing about the
  sender's real file. Build the fixture from his layout.
- "No record" means the Brain, the cabinet and the KB were all searched.
  The review of 28 Nov searched the Brain's records and the code, not the
  inventory KB or the training material, and told Miguel the 1-month rule
  had no source. It had one.

## 6d. Jonathan Alonzo's check of the 30 Nov 2026 email (five ships, 1 Dec)

Miguel forwarded the email on 30 Nov: "Pick 5 of them and spot check them."
Jonathan answered on 1 Dec, line by line: due date, arrival, on board,
monthly use, next delivery and quantity.

| Ship | Jonathan | What the data says |
|---|---|---|
| Quest | due 28 Dec, arrives 18 Dec, on board, usage: all correct | nothing to change |
| Journey 8.5x11, card stock | due 5 Jan, arrives 10 Mar, 14 and 7 on board, 15 and 3 a month, next delivery 5 Dec / 15 Feb: all correct | nothing to change |
| Journey TN619Y | "7 boxes of yellow toner arriving [15 Feb] is incorrect ... 3 boxes on December 5, 2026 and the correct quantity on February 15, 2027 is 4 boxes" | **the total was right, the sentence was wrong.** The line summed two landings under "by" the last date. Each landing is now named (1 Dec). |
| Vision TN634K | due 7 Dec, arrives 13 Jan, 1 on board, 5 a month, next delivery 16 Dec: all correct | nothing to change |

Lesson kept: a reader takes "N more arriving by <date>" as one delivery on
that date. When the figure is a sum, print the parts.

## 6e. Jonathan Alonzo's check of the 7 Dec 2026 email (six ships, 7 Dec)

The first send with the Azamara ON OBP BY date (§2, PR #71) and the named
landings (PR #70). Jonathan, same day: "Reviewed all 6 ships and their due
dates. Azamara Ships: Now reflecting the correct order date (set to 1 month
before the due date). Discrepancy Count: Only 1 ship has an incorrect date."

| Ship | Jonathan | What the data says |
|---|---|---|
| Azamara, all | on-OBP date "set to 1 month before the due date": correct | the rule is live and read as intended |
| Pursuit | "Due Date (November 18, 2026) and BWS Date (Fri, December 18, 2026) … the MLS record … lists the correct BWS date as December 19, 2026"; arrival 31 Mar and quantity on board correct | **a one-day difference between two versions of Ray's own file.** Our row (PRHOPO09485, Busan, loading 31 Mar, po_state raised) is from the MLS Ray resent on 28 Nov, written by the ingest at 22:22 UTC that day (sheet "2026", 155 rows; §4.18). The MLS Jonathan reads says 19 Dec, so the workbook has moved since, or he reads a later version. On-OBP date 18 Nov vs 19 Nov. Nothing to code: Ray resends, the ingest replaces the set |

Lesson kept: the MLS is a living sheet. The 28 Nov load ended the 16 Sep
staleness that put Journey a week out on 23 Nov; a day's drift a week later
says the file needs re-sending on a cadence, not once. The §6c line "ours is
the 16 Sep copy" was true on 25 Nov and false from 28 Nov 22:22.

## 6f. Jonathan Alonzo's check of the 14 Dec 2026 email (seven ships, 14 Dec)

Jonathan, 14 Dec: "Reviewed all 7 ships and their due dates. Discrepancy
Count: Only 1 ship has an incorrect date." He attached a screenshot of the
MLS rows he reads.

| Ship | Jonathan | What the data says |
|---|---|---|
| Pursuit | "Due Date (November 18, 2026) and BWS Date (Fri, December 18, 2026) … the MLS record … lists the correct BWS date as December 9, 2026"; arrival 31 Mar and quantity on board correct | **Jonathan is right and our copy is stale.** Ray's live workbook (his OneDrive, "Azamara MLS 2025.xlsx", sheet "2026", read 15 Dec) has PRHOPO09485 Busan BWS **12/9/2026**, loading 3/31/2027. The copy he emailed on 23 Nov and the one written on 28 Nov 22:22 both had 18 Dec (Excel serial 46374). Every other Azamara row from November on matches the live file (24 rows compared); this is the only change. No MLS email has reached the ingest since 28 Nov (ingest_log). |

What it cost: with the real date the order's BWS passed on 9 Dec and the
on-OBP date on 9 Nov. The 14 Dec email still treated it as open and told
Pursuit to "Put it on today" for TN619M magenta (10), TN619C cyan (10) and
the WX-103 waste box (3), five days after the warehouse cut-off. Ray has to
check whether those lines were added to PRHOPO09485 and how the shortfall
travels (Pursuit's waste box runs out about 13 Jan; the next order after
Busan loads 12 May).

What we learned: **the MLS is a live file that Ray edits in place, not a
monthly publication.** Ray said it on 28 Nov ("this helps in case schedules
are moved to earlier delivery without notice"), and here it moved nine days
earlier with no email. The emailed copy goes stale silently, and the night
check only complains after 40 days of silence. A dated copy cannot keep up
with a live file; the feed has to follow the file (a flow that mails it to
azamara@cims.work whenever it is saved), or the email has to say how old its
copy is. The 7 Dec "19 Dec" cannot be explained now: either the cell moved
twice or it was misread; the 9 Dec value is what the live file holds.

Built 15 Dec (Miguel: "Add MLS date line"): the fleet email's header line now
ends "Azamara MLS received Sat 28 Nov (16 days ago)" (or "no Azamara MLS on
file"), and every email's footer says "Azamara ships use the BWS date on Ray's
MLS, as last sent to us on <date> (<age>)". It does not fix a stale copy; it
makes one visible to Jonathan and Ray every Monday. The fix is still the feed.

## 6g. Jonathan Alonzo's check of the 28 Dec 2026 email (six ships, 28 Dec)

Jonathan, 28 Dec: "Azamara Ships: No issues found. Discrepancy Count: 1 ship
has an incorrect monthly consumption reading." Eclipse TN619M magenta: OBP
says November 11, the email said "23 last month". His root cause: "The system
read Celebrity Eclipse's ending inventory from November (23) as its monthly
consumption."

| Ship | Jonathan | What the data says |
|---|---|---|
| Eclipse TN619M (A3VX330 / 99PRD67087) | OBP six months: Jun 13, Jul 14, Aug 12, Sep 14, Oct 14, Nov 11 | **His number is right, his cause is not.** The 23 is our own count, 14 on 1 Nov + 32 received 10 Nov (PO150023CCI 13, PO159375CCI 19) - 23 on 1 Dec = 23. That it equals the 1 Dec count is chance. OBP put 12 of those toners in **October**: the 1 Nov load of our October figure (`weekly_obp_consumption`, source `computed`) has Additions 12, usage 14. The order export now dates every one of them 10 Nov. Our counts read October 2 and November 23; OBP reads 14 and 11. Same 25 over the two months, split differently. |

Why it reached the email: Ray's November export was never loaded, so "last
month" was our own count, and the plan takes the higher of last month and
the 3-month average (23 against 13). With OBP's 11 the plan is 13 a month.
By the email's own rule ("8 used in 10 days + 3 spare") that is about 10
toners still aboard when the 29 Jan order lands, against 7 needed: **nothing
to add**, not 11. The cost is 11 magenta toners ordered too many, not a ship
running out.

The night check warned. `usage_export` has been critical since 8 Dec ("Ray's
November usage export from OBP is not loaded") and was mailed to Miguel on
23 Dec. October's export never came either. Two months in a row the
monthly step had no owner.

Fleet-wide check, 28 Dec: for every item, the October receipts on file at
the 1 Nov load against the receipts the current counts carry. Eclipse TN619M
is the only one that differs. Corrected (two-month total from the counts
less the October figure on file) it gives 11, OBP's figure exactly.

Not coded, on purpose. It is one item. It leaves "last month" on 4 Jan,
when December becomes last month. It stays in the 3-month average, where
October and November together are right (2 + 23 = 14 + 11). A rule for it
would only fire when Ray's export is missing **and** OBP has re-dated a
receipt across the month end. The fix is to load the export every month.
If it recurs with the export loaded, code the correction then.

What we learned:
1. Jonathan quotes OBP's figure. Check his number against OBP, and his cause
   against our data. They are separate claims, and here only one held.
2. A warning that goes to one inbox and has no owner does not get acted on.
   The usage export needs a named person and a date (proposed: Jonathan, who
   already reads OBP's six-month consumption, sends the three brand files on
   the first working day of each month).

Built 28 Dec (Miguel: "call use usage@cims.work .. wire it all"; owner
"keep both"): Jonathan sends the three brand files to `usage@cims.work` on the
first working day of the month, Ray is the backup. The Worker loads them on
arrival with the same guards as the hand tool, finds the month from the counts,
and logs any refusal for the night check. The routing rule for the address is
Miguel's step in the Cloudflare dashboard (README).

## 7. How to work with Ray (standing rules, learned the hard way)

- Nothing goes to Ray that our own data can answer (Brain recZfDnmkCrqfODd3).
- Quote him verbatim; a paraphrase inverted a design question once.
- Show both inputs behind a number; the Infinity "6 vs 11" argument ended the
  moment the inputs were printed.
- A correction he has not taken after two emails goes into the Monday line,
  not a third email.
- Measure his method on real data before building it; the sample workbook
  (26 rows, Y/N) got a clear answer in a day.

## 8. Where this lives in the Brain (Airtable base app2OLcIjn8LgYWW9)

Audited 15 Oct by asking the Brain eight questions another app would ask.
Five came back right, Explorer misrouted, Quest's December dates were absent,
and the toner buffer came back as the HON spec's "+3 USA / +4 international"
with the greater-of usage rule, asserted as fact. Written the same day:

| Subject | Record | Holds |
|---|---|---|
| master (linked to Ray, OBP, Azamara, Quest, Explorer, Legend, Silhouette, MLS) | recgdbUC2oXqQD3Nl | the 21 rules with Ray's words verbatim and the WHY of each; §3–§7 of this file |
| Ray Guerra | recos9rpgrWV2vKIo | usage = last month (12 Oct), zero → average |
| Ray Guerra | recaGgsFr06d19lkW | his 15 Oct answers, verbatim: HON on last month only; +3 home, +4 long-haul, which order carries it, why; supersedes recHQ7zBmxgex5JU4 |
| HON App | recEIkmG8f2bUtmlx | the two HON rules Ray changed, how HON must read `weekly_ordering_rules`, not built yet; supersedes rec5oo0n9yYhLNV8O |
| CIMS Inventory Ordering Logic | recqc78LiXJVT7q9C | every rule in force on 16 Oct, Azamara flat +3 and why, which app runs what |
| Azamara | rec1SHsMoq28vNZoY | the flat +3 toner spare, why, and that Ray has not re-confirmed it |
| Master Loading Schedule (MLS) | recclKCEU98iyK6ey | the loading port sets the spare; port spellings; where to add a new port |
| CIMS Inventory Reporting | recb4DTsdbDHjoYZW | the +4 the 7 Sep records waited for is built (PR #46) |
| Ray Guerra | recA7ZeRI6XXhmk7f | his 14 Oct evening reply, as a log |
| Ray Guerra | rec9FKkMs0RASmUgZ, recLgXfvZjZTvxcNp | 13 Oct marks; Quest and Explorer answers |
| OBP | reczif0KBkKahwxUp | September export, the 49 sheet codes |
| OBP | recg5ns8T9RAGYj0G | usage excludes transfers out; "Nov start" = October to date; lost rows |
| Azamara | recWvxaA9Chii3qlu | lean by design (why), toner tolerance 0 days, the 25 Sep par table, paper tolerance still open |
| Azamara | recfxNc6RGme0dtvM | 22 Oct: floor-model toner plans on six months; Ray's words, why, the formula, the replays. Supersedes recE26GAvkxgfOsbk (19 Oct spot check, archived) |
| Azamara Quest | recY1rlEU9cVTInyV | December dates, ETA = due date, Ray's update |
| Azamara Quest | reckf7iZlrCvHgXrc | the 11 lines read 18 Dec (19 Oct) |
| Azamara Quest | recvgLzaIhBHDVtUZ | 19 Oct: okay until its December–January USA calls; the two risks he names (OBP not updated daily, C4070 down) |
| Azamara Onward | recTCdb4khMZPl5Mw | 19 Oct: waste box, TN-328C, TN-328M need an order; the "Oct-26" column already received (log) |
| Azamara Onward | recCrhMSkmYHf9d9i | 22 Oct: his month columns are deliveries beside the day's count, not added to it (log) |
| CIMS Inventory Ordering Logic | recvtmYPtdlApfYnT | 22 Oct: the usage rules in force, floor-model on six months |
| HON App | recrEauAhYMMZJtBj | 22 Oct: the floor-model item for HON (log) |
| CIMS Brain | reckcPfpDyAI632St | how a session writes to the Brain so the next one finds it (log, 19 Oct) |
| CIMS Inventory Reporting | rechmpDFj9dZc4rnz | the session handoff, READ FIRST; aliases "weekly orders email", "weekly_orders_email" route here (19 Oct) |
| Azamara Pursuit | recuSBO6AOyVhi3Ok | 19 Oct: TNP75 needs an order; TN324BK okay only at 2 a month (log) |
| Legend of the Seas | recJj6S7PV15K9mip | 19 Oct: okay, paper alignment starts 22 Oct (log) |
| Explorer of the Seas | recKGZhsIIfAE56a0 | the 12 waste boxes with Hellmann |
| Legend of the Seas | rec0HBisVxVVkIxN2 | October paper, transfers received, why not a new emergency |
| Celebrity Silhouette | recRwSUI7xXaDDc6g | radiant white: three figures, with IT |
| Grandeur of the Seas, Celebrity Millennium | recBoCAtqmZydti1P, rec02Gc19laa6jEfF | lost rows in the statistic |

Rule for the next session: when Ray teaches something, write it on the
SUBJECT it is about (the ship, OBP, Azamara), in his words, with the why, and
add the record to this table and to §8 of the master record. A fact that only
lives in a log on Ray's record is not found when a ship is asked about.
