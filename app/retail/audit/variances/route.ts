import { requireModule } from "@/lib/access";
import { csvResponse } from "@/lib/services/csv";
import { getRetailAudit, getRetailAuditShop } from "@/lib/live/retail-audit";
import { shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await requireModule("retail");
  const url = new URL(request.url);
  const data = await getRetailAudit(url.searchParams.get("month") || "");
  const shop = shopByCode(url.searchParams.get("shop") || "")?.code || "";
  const detail = shop ? await getRetailAuditShop(data.month, shop) : null;
  const header = ["id", "shop", "date", "design", "description", "colour", "category", "kind", "system", "counted", "diff", "recount_diff", "pieces", "tag_value", "reason", "note", "status", "closed_how", "opened_by"];
  const rows = (detail?.variances || []).map((row) => [
    row.id, detail?.name || "", row.date, row.design, row.desc, row.colour, row.category, row.kind,
    row.expected, row.counted, row.diff, row.recountDiff ?? "", Math.abs(row.recountDiff ?? row.diff),
    row.tag ?? "", row.reason, row.note, row.status, row.closedHow, row.name,
  ]);
  const name = `stock-audit-${(detail?.name || "shops").replace(/[^\w]+/g, "-")}-${data.month}.csv`;
  return csvResponse([header, ...rows], name);
}
