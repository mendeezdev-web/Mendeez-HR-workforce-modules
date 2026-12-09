import { MAINT_CATEGORIES } from "@/lib/constants";
import { requireModule } from "@/lib/access";
import { csvResponse } from "@/lib/services/csv";
import { getRetailVisits } from "@/lib/live/retail-visits";
import { shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await requireModule("retail");
  const shop = shopByCode(new URL(request.url).searchParams.get("shop") || "")?.code || "";
  const data = await getRetailVisits();
  const rows = data.defects
    .filter((row) => row.status !== "closed" && (MAINT_CATEGORIES as readonly string[]).includes(row.category) && (!shop || row.code === shop))
    .map((row) => [row.shop, row.station, row.category, row.severity, row.text, row.opened, row.seen, row.status]);
  const header = ["shop", "where", "type", "severity", "problem", "first_seen", "seen_count", "status"];
  const name = `mendeez-maintenance-${data.today}${shop ? "-" + shop.slice(-3) : ""}.csv`;
  return csvResponse([header, ...rows], name);
}
