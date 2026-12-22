// Vendor aging, read side (rules: lib/vendor-aging.ts). Read-only GTech SQL.
//
// GTech has no per-vendor ledger this login can read: nearly every supplier posts to one Trade creditors account. A
// vendor's balance is therefore built from their own documents: the opening balance at 31 Dec 2022, plus posted
// purchase bills (PBD design, PBF fabric, PBP product, PID direct, PBS service), less payments and posted returns.
// PaidAmount already includes the withholding tax, so tax is not taken off again. Payments that are reversed or still
// waiting for signature do not count. Journal vouchers against a vendor cannot be seen.
// Checked against finance's creditor sheet of 9 Jun 2026: 17 of 30 vendors within Rs 1,000, 3 more within 10%.
import { gtechBatch } from "@/lib/api/gtech";
import { cached } from "@/lib/services/cache";
import type { VendorAgingData } from "@/lib/types";

const posted = (col: string) => `isnull(${col},'') <> ''`;
const day = (col: string) => `convert(char(10), ${col}, 23)`;

const SQL = `
SELECT Code code, Name name, InActive inactive FROM tblSupplier;
SELECT Code vendor, SUM(Amount) amount FROM tblSupplierOpeningInvoice GROUP BY Code;
SELECT Supplier vendor, BillNo no, ${day("InvoiceDate")} date, ${day("BillDate")} posted, NetAmount amount FROM tblPurBillDesignMst WHERE ${posted("voucherNo")}
UNION ALL SELECT Supplier, BillNo, ${day("InvoiceDate")}, ${day("BillDate")}, NetAmount FROM tblPurBillFabricMst WHERE ${posted("VoucherNo")}
UNION ALL SELECT Supplier, BillNo, ${day("InvoiceDate")}, ${day("BillDate")}, NetAmount FROM tblPurBillProductMst WHERE ${posted("VoucherNo")}
UNION ALL SELECT Supplier, BillNo, ${day("InvoiceDate")}, ${day("BillDate")}, NetAmount FROM tblPurBillServiceMst WHERE ${posted("VoucherNo")}
UNION ALL SELECT m.Supplier, m.BillNo, ${day("m.PartyBillDate")}, ${day("m.BillDate")}, SUM(d.Amount)
  FROM tblPurBillDirectMst m JOIN tblPurBillDirectDtl d ON d.BillNo = m.BillNo WHERE ${posted("m.VoucherNo")}
  GROUP BY m.Supplier, m.BillNo, m.PartyBillDate, m.BillDate;
SELECT Supplier vendor, ${day("EntryDate")} date, PaidAmount amount FROM tblPaymentVoucherMst WHERE isnull(Status,'') NOT IN ('Reverse','On Signing')
UNION ALL SELECT r.Supplier, ${day("r.RetDate")}, d.Amount FROM tblReturnFabricSupplierMst r JOIN tblReturnFabricSupplierDtl d ON d.RetNo = r.RetNo WHERE ${posted("r.VoucherNo")}
UNION ALL SELECT r.Supplier, ${day("r.RetDate")}, d.Amount FROM tblReturnProductSupplierMst r JOIN tblReturnProductSupplierDtl d ON d.RetNo = r.RetNo WHERE ${posted("r.VoucherNo")}
UNION ALL SELECT Supplier, ${day("BillDate")}, NetAmount FROM tblPurBillReturnDesignMst WHERE ${posted("VoucherNo")};
`;

async function build(): Promise<VendorAgingData> {
  const [vendors = [], openings = [], bills = [], credits = []] = await gtechBatch(SQL);
  const text = (v: unknown) => String(v ?? "").trim();
  return {
    vendors: vendors.map((r) => ({ code: text(r.code), name: text(r.name), inactive: Number(r.inactive) === 1 })),
    openings: openings.map((r) => ({ vendor: text(r.vendor), amount: Number(r.amount) || 0 })),
    bills: bills.map((r) => ({ vendor: text(r.vendor), no: text(r.no), date: text(r.date), posted: text(r.posted), amount: Number(r.amount) || 0 })),
    credits: credits.map((r) => ({ vendor: text(r.vendor), date: text(r.date), amount: Number(r.amount) || 0 })),
    generated: new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " "),
  };
}

export function getVendorAgingData(): Promise<VendorAgingData> {
  return cached("finance:vendor-aging", 300, build);
}
