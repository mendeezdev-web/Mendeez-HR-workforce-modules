import { requireModule } from "@/lib/access";
import { MAINT_CATEGORIES, getRetailVisits } from "@/lib/live/retail-visits";
import { shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

function cell(value: string | number) {
  let text = String(value ?? "");
  if (/^[=+\-@]/.test(text)) text = "'" + text;
  return `"${text.replaceAll('"', '""')}"`;
}

export async function GET(request: Request) {
  await requireModule("retail");
  const shop = shopByCode(new URL(request.url).searchParams.get("shop") || "")?.code || "";
  const data = await getRetailVisits();
  const rows = data.defects.filter((row) => row.status !== "closed" && (MAINT_CATEGORIES as readonly string[]).includes(row.category) && (!shop || row.code === shop));
  const header = ["shop", "where", "type", "severity", "problem", "first_seen", "seen_count", "status"];
  const lines = [header.join(",")].concat(rows.map((row) => [row.shop, row.station, row.category, row.severity, row.text, row.opened, row.seen, row.status].map(cell).join(",")));
  const name = `mendeez-maintenance-${data.today}${shop ? "-" + shop.slice(-3) : ""}.csv`;
  return new Response("\uFEFF" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
