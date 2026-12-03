# Vision, night check of 3 Dec 2026: "none on board" judged against the wrong day

Written for the next session that touches `src/lib/quantity.js`. Nothing in the
code was changed by the session that wrote this. Brain: `recw98xLktO70t4le`
(Night Check), `recsTeZgL2zDkdjBb` (Vision), `reccImcgDsraSJRML` (this Worker).

## What happened

The 3 Dec night check raised two criticals:

- `Vision loading 2026-12-02: toner ordered for cyan, magenta but not black - none on board - the press stops when the first of those runs out`
- `Vision loading 2027-01-13: toner ordered for cyan, magenta, yellow but not black - none on board - the press stops when the first of those runs out`

Jonathan Alonzo (Inventory Operations Officer) replied to Miguel the same day:

> Vision loading (2026-12-02): Correct. No black toner is placed, and none is on board.
> Vision loading (2027-01-13): Correct. No black toner is placed.
> Vision loading (2027-01-13): Incorrect. : Showing "none on board"
> Reason: Black toners will be received on 2026-12-16 (14 boxes) and 2027-01-02 (2 boxes) and that quantity will cover the entire month of January 2027.

He is right on all three. The 13 Jan critical was false.

## The rows, as OBP exported them

In transit, Vision, toner lines only (`intransititems.csv`, SharePoint
Inventory Reporting/Exports, written 2026-12-03 05:00 UTC):

| order | lands | cyan | magenta | yellow | black |
|---|---|---|---|---|---|
| 6507 | 2026-12-02 | 4 | 4 | | |
| 6657 | 2026-12-16 | 2 | 2 | 2 | 14 |
| 6810 | 2026-12-16 | | 3 | 3 | 4 |
| 6605 | 2027-01-02 | 10 | 14 | 13 | 2 |
| 6729 | 2027-01-13 | 4 | 1 | 1 | |
| 6606 | 2027-01-31 | 7 | 8 | 7 | 6 |

On hand, TN634K black (`99PRD67089`): 1 on the 1 Dec month-end snapshot, 0 on
the 2 Dec snapshot the night check read, 1 on the 3 Dec export (row updated
12/02/26 9:59 AM, OBP clock; no receipt line for it, cause not established).
Other colours on 2 Dec: cyan 4, magenta 3, yellow 5. Black use: 5 in November,
4 average of three months.

So on 13 Jan about 14 to 16 black are aboard: 1 + 18 on 16 Dec + 2 on 2 Jan,
less about 5 a month.

## Why the check said it

`quantityFindings` reads the order lines as the in-transit rows whose landing
date EQUALS the loading date, and the shelf as the latest inventory snapshot.
`analyseOrder` then calls a colour missing from the order critical when
`on_hand <= 0`. It never reads an in-transit line landing BEFORE the loading it
judges, so today's empty shelf is applied to a loading six weeks away.

Reproduced by running `analyseOrder` on the rows above with
`on_hand = { black: 0, cyan: 4, magenta: 3, yellow: 5 }`: both sentences come
back word for word. With `black: 1` both findings disappear.

This is the September fault again. Navigator held magenta 2 with 35 in transit
and was called "none on board" (Brain `recz7dI6qZ1Kdu7As`). The 22 Sep rewrite
moved the test to on-hand and left inbound stock out.

## Three things a session must not conclude from this

1. **The alert going quiet is not a fix.** On-hand went back to 1 on 2 Dec, so
   the next night drops both criticals with no change to the code. `stocked`
   (`on_hand > 0`) raises nothing, whatever the runway: one cartridge at five a
   month is about six days.
2. **The 2 Dec critical was real.** Nothing black landed on or before 2 Dec and
   the shelf read 0. The Monday 30 Nov email had already told the ship and
   Onboard Support: "More is coming on Wed 16 Dec first. But you will have none
   for 9 days before that."
3. **The reviewer's figures are checked like the system's.** 16 Dec carries 18
   black, not 14 (order 6810, PO VIPSCOMM0010, placed by Ray on 25 Nov, adds
   4). And OBP showed 1 on board by the time he wrote "none".

## The rule that matches all three verdicts (not built)

A colour missing from an order is critical only when `on_hand <= 0` AND no
in-transit line of that colour lands on or before the loading date.

- 2 Dec loading: nothing black lands by 2 Dec. Critical. Jonathan: correct.
- 13 Jan loading: 18 land 16 Dec, 2 land 2 Jan. Not critical. Jonathan: "none
  on board" is wrong.

The inbound-stock reading already exists in this Worker: `email.js` prints
"More is coming on …" from the runway's arrivals. The night check should read
that, not grow a second definition.

**The test to write with the fix:** the table above as the fixture, three
assertions (2 Dec critical; 13 Jan not critical; 13 Jan critical again when the
16 Dec and 2 Jan black lines are removed), each proved by putting the fault
back. Not added here, because a test of a rule that is not built fails, and a
push to `main` deploys.

## One more example for an open question with Ray

`docs/RAY-LOGIC.md` already holds: our print-shop toner quantity is one cycle
+ 3 "ignoring stock aboard at landing", Freedom and Spectrum marked down by
Ray, open. Vision is a third case. Monday 30 Nov said "Add 6 to the order due
Mon 7 Dec" (lands 13 Jan: 3 used in 18 days + 3 spare, nothing on that order).
The ship placed none, and the January order review left it at none with about
14 aboard that day. Night check: critical. Monday email: add 6. Reviewer: zero.
One line, three answers. The base of the toner quantity is still Ray's to say.

## Also seen

- **OBP and CrunchTime can disagree on one order.** Order 6605 (2 Jan) carried
  black 9 on the 1 Dec month-end snapshot and 2 on the 3 Dec export (re-stamped
  12/01/26 9:54 PM, the January review). CrunchTime order 1104CUS771629 was
  picklisted on 23 Nov at 9, every other line equal (Brain
  `recWnCxdrgxYCXN5o`). An edit in OBP does not reach a picklisted CrunchTime
  order. Whether it was amended is not known.
- **`README.md` still says colour completeness is "self-evident from the order
  lines".** It is not: it needs the shelf (17 Sep) and the inbound lines (this).
- **Reading the data with no D1 access.** The Cloudflare connector was signed
  out. The same figures came from `https://hon.cims.work/api/prefill?ship=Vision`
  (`engine.items[].onHand`, `inboundLots`) and `/api/ingest/log`, and the feed
  itself from SharePoint site OnboardPrintAdmin, Inventory Reporting/Exports
  and /Snapshots (CSV, read in pages of 1,000 lines). The CSVs attached to the
  "OBP nightly CSV" mail are binary to the Microsoft 365 connector.
