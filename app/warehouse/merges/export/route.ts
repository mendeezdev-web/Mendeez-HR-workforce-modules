import { requireModule } from "@/lib/access";
import { getWarehouseMerges } from "@/lib/live/warehouse-merges";

export const dynamic = "force-dynamic";

function cell(value: string | number) {
  let text = String(value ?? "");
  if (/^[=+\-@\t]/.test(text) && typeof value !== "number") text = "'" + text;
  return `"${text.replaceAll('"', '""')}"`;
}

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
  const lines = [header.join(",")].concat(data.rows.map((row) => [
    row.fromCode, row.from, row.toCode, row.to, row.design, row.barcode, row.category, row.units,
    row.kind === "replenish" ? "Fill a short shop" : row.kind === "destock" ? "Clear stuck stock" : "",
  ].map(cell).join(",")));
  return new Response("\uFEFF" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="mendeez-transfers-${day}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
