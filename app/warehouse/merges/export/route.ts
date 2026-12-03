import { requireModule } from "@/lib/access";
import { csvResponse } from "@/lib/services/csv";
import { getWarehouseMerges } from "@/lib/live/warehouse-merges";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await requireModule("warehouse");
  const url = new URL(request.url);
  const data = await getWarehouseMerges({
    kind: url.searchParams.get("kind") || "",
    from: url.searchParams.get("from") || "",
    to: url.searchParams.get("to") || "",
    q: url.searchParams.get("q") || "",
  });
  const day = data.refreshed.slice(0, 10) || "list";
  const header = ["From code", "From", "To code", "To", "Design", "Barcode", "Category", "Move", "Why"];
  const rows = data.rows.map((row) => [
    row.fromCode, row.from, row.toCode, row.to, row.design, row.barcode, row.category, row.units,
    row.kind === "replenish" ? "Fill a short shop" : row.kind === "destock" ? "Clear stuck stock" : "",
  ]);
  return csvResponse([header, ...rows], `mendeez-transfers-${day}.csv`);
}
