import { REQUEST_CATEGORIES } from "@/lib/constants";
import { requireModule } from "@/lib/access";
import { csvResponse } from "@/lib/services/csv";
import { getRetailRequests, requestMatch, requestPlaces } from "@/lib/live/retail-requests";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await requireModule("retail");
  const url = new URL(request.url);
  const data = await getRetailRequests(url.searchParams.get("all") === "1");
  const shop = requestPlaces().some((place) => place.code === url.searchParams.get("shop")) ? String(url.searchParams.get("shop")) : "";
  const cat = REQUEST_CATEGORIES[String(url.searchParams.get("cat") || "")] ? String(url.searchParams.get("cat")) : "";
  const src = url.searchParams.get("src") === "shop" || url.searchParams.get("src") === "walk" ? String(url.searchParams.get("src")) : "";
  const status = String(url.searchParams.get("status") || "");
  const q = String(url.searchParams.get("q") || "").slice(0, 80);
  const rows = data.rows.filter((row) => requestMatch(row, { status, shop, cat, src, q }));
  const header = ["id", "shop", "source", "category", "item", "qty", "priority", "status", "overdue", "opened", "assigned_to", "due", "closed", "vendor", "estimate", "cost", "reason"];
  const body = rows.map((row) => [
    row.id, row.shop, row.source === "walk" ? "Daily walk" : "Shop", row.categoryLabel, row.item, row.qty ?? "", row.priority, row.statusLabel,
    row.overdue ? "yes" : "", row.opened, row.assignee, row.due, row.closed, row.vendor, row.estimate ?? "", row.cost ?? "", row.reject,
  ]);
  return csvResponse([header, ...body], `shop-requests-${data.today}.csv`);
}
