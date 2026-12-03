import { requireModule } from "@/lib/access";
import { REQUEST_CATEGORIES, getRetailRequests, requestMatch, requestPlaces } from "@/lib/live/retail-requests";

export const dynamic = "force-dynamic";

function cell(value: string | number) {
  let text = String(value ?? "");
  if (/^[=+\-@\t]/.test(text) && typeof value !== "number") text = "'" + text;
  return `"${text.replaceAll('"', '""')}"`;
}

export async function GET(request: Request) {
  await requireModule("retail");
  const url = new URL(request.url);
  const data = getRetailRequests(url.searchParams.get("all") === "1");
  const shop = requestPlaces().some((place) => place.code === url.searchParams.get("shop")) ? String(url.searchParams.get("shop")) : "";
  const cat = REQUEST_CATEGORIES[String(url.searchParams.get("cat") || "")] ? String(url.searchParams.get("cat")) : "";
  const src = url.searchParams.get("src") === "shop" || url.searchParams.get("src") === "walk" ? String(url.searchParams.get("src")) : "";
  const status = String(url.searchParams.get("status") || "");
  const q = String(url.searchParams.get("q") || "").slice(0, 80);
  const rows = data.rows.filter((row) => requestMatch(row, { status, shop, cat, src, q }));
  const header = ["id", "shop", "source", "category", "item", "qty", "priority", "status", "overdue", "opened", "assigned_to", "due", "closed", "vendor", "estimate", "cost", "reason"];
  const lines = [header.join(",")].concat(rows.map((row) => [
    row.id, row.shop, row.source === "walk" ? "Daily walk" : "Shop", row.categoryLabel, row.item, row.qty ?? "", row.priority, row.statusLabel,
    row.overdue ? "yes" : "", row.opened, row.assignee, row.due, row.closed, row.vendor, row.estimate ?? "", row.cost ?? "", row.reject,
  ].map(cell).join(",")));
  return new Response("\uFEFF" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="shop-requests-${data.today}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
