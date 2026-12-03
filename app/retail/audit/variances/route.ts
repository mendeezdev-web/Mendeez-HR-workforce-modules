import { requireModule } from "@/lib/access";
import { getRetailAudit, getRetailAuditShop } from "@/lib/live/retail-audit";
import { shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

function cell(value: string | number) {
  let text = String(value ?? "");
  if (/^[=+\-@]/.test(text)) text = "'" + text;
  return `"${text.replaceAll('"', '""')}"`;
}

export async function GET(request: Request) {
  await requireModule("retail");
  const url = new URL(request.url);
  const data = await getRetailAudit(url.searchParams.get("month") || "");
  const shop = shopByCode(url.searchParams.get("shop") || "")?.code || "";
  const detail = shop ? await getRetailAuditShop(data.month, shop) : null;
  const header = ["id", "shop", "date", "design", "description", "colour", "category", "kind", "system", "counted", "diff", "recount_diff", "pieces", "tag_value", "reason", "note", "status", "closed_how", "opened_by"];
  const rows = detail?.variances || [];
  const lines = [header.join(",")].concat(rows.map((row) => [
    row.id, detail?.name || "", row.date, row.design, row.desc, row.colour, row.category, row.kind,
    row.expected, row.counted, row.diff, row.recountDiff ?? "", Math.abs(row.recountDiff ?? row.diff),
    row.tag ?? "", row.reason, row.note, row.status, row.closedHow, row.name,
  ].map(cell).join(",")));
  const name = `stock-audit-${(detail?.name || "shops").replace(/[^\w]+/g, "-")}-${data.month}.csv`;
  return new Response("\uFEFF" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
