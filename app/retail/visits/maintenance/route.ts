import { MAINT_CATEGORIES } from "@/lib/constants";
import { requireModule } from "@/lib/access";
import { scopedCodes } from "@/lib/access-shops";
import { csvResponse } from "@/lib/services/csv";
import { getRetailVisits } from "@/lib/live/retail-visits";
import { shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const email = await requireModule("retail");
  const within = await scopedCodes(email);
  const shop = shopByCode(new URL(request.url).searchParams.get("shop") || "")?.code || "";
  if (shop && within && !within.includes(shop)) return new Response("This shop is outside your territory.", { status: 403 });
  const data = await getRetailVisits();
  const rows = data.defects
    .filter((row) => row.status !== "closed" && (MAINT_CATEGORIES as readonly string[]).includes(row.category) && (!shop || row.code === shop) && (!within || within.includes(row.code)))
    .map((row) => [row.shop, row.station, row.category, row.severity, row.text, row.opened, row.seen, row.status]);
  const header = ["shop", "where", "type", "severity", "problem", "first_seen", "seen_count", "status"];
  const name = `mendeez-maintenance-${data.today}${shop ? "-" + shop.slice(-3) : ""}.csv`;
  return csvResponse([header, ...rows], name);
}
