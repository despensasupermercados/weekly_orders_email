// TONER MOVED TO ANOTHER SHIP IS NOT USAGE.
//
// Our usage arithmetic is Begin + Additions - End. OBP's own figure also
// subtracts what the ship sent to another ship (RAY-LOGIC.md 4.2; Ray, 14 Oct
// 2026: "most of the above is related to transfers, which the other ship
// accepts the order on OBP"). Until 16 Nov 2026 we treated that as something
// only Ray's export could see. It is in our own data: the RECEIVING ship
// accepts the transfer as an order line, and the crew writes the sender in its
// PO number or vendor invoice - "transfer from infinity", "transferred from
// beyond", "transfer from celebrity edge", "return from quest".
//
// Why it matters. Ray's spot check of the 16 Nov email: "Infinity TN619C CYAN
// TONER ... Incorrect consumption. Ship uses between 7-8 toners". We had
// planned on 11 for October. Eclipse accepted 4 cyan on 14 Oct, "transfer from
// infinity". 11 - 4 = 7, his number. The 4 went to Eclipse; Infinity did not
// print them.
//
// Measured before it was built, against Ray's September export (OBP's figure,
// which already nets transfers): 6 rows where OBP's usage differs from
// Begin + Additions - End. This rule explains 4 of them to the unit (Ascent
// 8.5x11, Brilliance 11x17 and 8.5x11, Constellation 11x17: 10 each). The other
// 2 are Silhouette and Millennium radiant, OBP faults with IT (4.11), not
// transfers. It flagged no row where OBP's figure equals the arithmetic.
//
// How a line is read. There are TWO FORMS on file, booked under opposite ships.
//
// (A) BOOKED UNDER THE RECEIVER. The line's ship accepted it and the note names
// another ship: "transfer from infinity" on Eclipse's line. That other ship
// sent it; its arithmetic less the quantity is its usage. Ships are the names
// in `par`, named as whole words ("from celebrity <ship>", "from azamara
// <ship>" too).
//
// (B) BOOKED UNDER THE SENDER (seen from 11 Nov 2026). The note names the
// line's OWN ship - "Transfer from Liberty" on Liberty's line - and the PO is
// a manual order raised by another ship: LEMANUAL6809, LE = Legend. Until
// 8 Dec 2026 this file read such a line as "names its own receiver, nobody's".
// That was wrong. The counts show which way the stock moved, on all three
// lines with counts on file: Liberty's waste box 6 -> 4 and Legend's 1 -> 3 the
// day the line was booked (25-26 Nov, 2 units); Rhapsody's black toner 5 -> 4
// and Vision's 0 -> 1 (1-3 Dec); Symphony down 1 and Independence up 1 on two
// parts (30 Nov - 1 Dec). The line also sits in the SENDER's receipts
// (consumption_snapshot, November: Liberty 2, Symphony 1 and 1), so the
// arithmetic overstates the sender twice, once for a receipt that never
// arrived and once for the stock that left: Liberty's November waste box read
// 8 + 2 - 4 = 6, it used 8 - 2 - 4 = 2. The receiver's count rose with no
// receipt, so its arithmetic is short by the quantity: Legend read 7 - 2 = 5,
// it used 7 + 2 - 2 = 7. A form-B line therefore takes 2 x qty off the sender
// and adds qty back to the receiver (a negative row below).
// The receiver is the PO's two-letter code, from the codes MEASURED on
// schedule_order's voyage references (characters 2-3: RLE261220006 -> LE ->
// Legend; cims-hon's shipCodes.js uses the same measure), and only a code that
// belongs to exactly one ship. A code alone is not a transfer: Wonder's
// QNMANUAL005 and Pursuit's JRMANUAL003 are supplier orders with a vendor
// invoice number and no "from". A manual PO carrying the line's own code, or
// a code not measured, is not read as form B.
//
// The month is the month the line was accepted, the only date on file.

import { CSV_ORDERS } from './obpSource.js';

export const TRANSFER_COLS = ['ship', 'part_number', 'received_date', 'accepted_qty', 'po_number', 'vendor_invoice', 'snapshot_date'];

// Lower case, punctuation to spaces, padded, so " from infinity " matches
// "transfer from Infinity." and "TRANSFER FROM INFINITY/ECLIPSE" alike.
const note = (expr) => {
  let s = `LOWER(${expr})`;
  for (const ch of [',', '.', '/', '-', '(', ')', ':', ';', '#']) s = `REPLACE(${s}, '${ch}', ' ')`;
  return `' ' || ${s} || ' '`;
};

// The note names `ship` (a SQL expression) as the sender.
const names = (ship) => `(o.note LIKE '% from ' || LOWER(${ship}) || ' %'
             OR o.note LIKE '% from celebrity ' || LOWER(${ship}) || ' %'
             OR o.note LIKE '% from azamara ' || LOWER(${ship}) || ' %')`;

// Two-letter ship codes measured on the schedule's voyage references, kept only
// where a code belongs to one ship. 8 Dec 2026: 43 codes, every one unique,
// and the 25 that cims-hon's shipCodes.js holds agree.
export const SHIP_CODES_SQL = `SELECT UPPER(substr(voyage, 2, 2)) code, MIN(ship) ship
            FROM schedule_order
           WHERE voyage GLOB '[A-Z][A-Z][A-Z][0-9][0-9][0-9][0-9][0-9][0-9]*'
           GROUP BY UPPER(substr(voyage, 2, 2))
          HAVING COUNT(DISTINCT ship) = 1`;

// One row per ship, part and month: { ship, part_number, month, qty }, qty
// being what to take off that ship's arithmetic (negative for a form-B
// receiver). `fromExpr` is a SQL expression for the earliest received_date to
// read ('YYYY-MM' or 'YYYY-MM-DD'; ISO strings compare in order).
// `codes: false` when schedule_order has no voyage column: form B cannot be
// read, only form A is netted, and the caller says so.
export function transfersOutSql(fromExpr, { codes = true } = {}) {
  const lines = `(SELECT ship, part_number, received_date, accepted_qty, po_number,
                     ${note("COALESCE(po_number, '') || ' ' || COALESCE(vendor_invoice, '')")} note
                FROM ${CSV_ORDERS}
               WHERE snapshot_date = (SELECT MAX(snapshot_date) FROM ${CSV_ORDERS})
                 AND received_date >= ${fromExpr}
                 AND (LOWER(po_number) LIKE '%from%' OR LOWER(vendor_invoice) LIKE '%from%'))`;
  const formA = `
        SELECT s.ship, o.part_number, substr(o.received_date, 1, 7) month, o.accepted_qty qty
          FROM ${lines} o
          JOIN (SELECT DISTINCT ship FROM par WHERE ship IS NOT NULL AND ship <> '') s
            ON LOWER(o.ship) <> LOWER(s.ship) AND ${names('s.ship')}`;
  const formB = `
        SELECT o.ship sender, k.ship receiver, o.part_number, substr(o.received_date, 1, 7) month, o.accepted_qty qty
          FROM ${lines} o
          JOIN (${SHIP_CODES_SQL}) k
            ON k.code = UPPER(substr(o.po_number, 1, 2)) AND LOWER(k.ship) <> LOWER(o.ship)
         WHERE UPPER(o.po_number) LIKE '__MANUAL%' AND ${names('o.ship')}`;
  const parts = codes
    ? `${formA}
        UNION ALL SELECT sender, part_number, month, 2 * qty FROM (${formB})
        UNION ALL SELECT receiver, part_number, month, -qty FROM (${formB})`
    : formA;
  return `
      SELECT ship, part_number, month, SUM(qty) qty FROM (${parts}
      ) GROUP BY ship, part_number, month`;
}

// The same shape with no rows, for a database that has no order lines on file.
export const NO_TRANSFERS_SQL = `SELECT NULL ship, NULL part_number, NULL month, 0 qty WHERE 0`;
