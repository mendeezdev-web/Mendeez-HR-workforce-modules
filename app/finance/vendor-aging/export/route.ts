import { requireModule } from "@/lib/access";
import { getVendorAgingData } from "@/lib/live/vendor-aging";
import { sheetResponse } from "@/lib/services/xlsx";
import { AGING_BUCKETS, agingReport } from "@/lib/vendor-aging";
import { agingParams } from "../params";

export const dynamic = "force-dynamic";

// Vendor balances are finance data: only the finance module may download them.
export async function GET(req: Request) {
  await requireModule("finance");
  const u = new URL(req.url);
  const { asOf, vendor } = agingParams(u.searchParams.get("asof"), u.searchParams.get("vendor"));
  const report = agingReport(await getVendorAgingData(), asOf, vendor);
  return sheetResponse([
    ["Vendor Code", "Vendor Name", "Status", "Total Payable", ...AGING_BUCKETS, "Of 120+: no bill (opening or other)"],
    ...report.rows.map((r) => [r.code, r.name, r.inactive ? "inactive" : "active", r.payable, ...r.buckets, r.unallocated]),
    ["", "Grand total", "", report.total, ...report.buckets, report.unallocated],
  ], `vendor-aging-${asOf}${vendor ? "-" + vendor : ""}`, u.searchParams.get("format"));
}
