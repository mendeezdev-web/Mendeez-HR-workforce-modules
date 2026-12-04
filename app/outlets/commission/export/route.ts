import { requireModule, shopLock } from "@/lib/access";
import { csvResponse } from "@/lib/services/csv";
import { getCommissionV2 } from "@/lib/live/commission-feed";
import { shopByCode } from "@/lib/shops";
import { inScope } from "@/lib/access-scope";
import { scopeFor } from "@/lib/access-shops";

export const dynamic = "force-dynamic";

type StaffRow = {
  name: string; store: string; store_code: string; target: number; net: number; achievement: number | null;
  base: number; bounty: number; head_office: number; till_cash: number; proj_achievement: number | null; off_roster?: boolean;
};

export async function GET(request: Request) {
  const who = await requireModule("outlets");
  const url = new URL(request.url);
  const type = url.searchParams.get("type") === "managers" ? "managers" : "staff";

  // Only the shops this person may see. A shop login gets its own shop; a regional manager gets their territory.
  const reach = await scopeFor(who);
  const requested = url.searchParams.get("shop") || "";
  const chosen = requested && requested !== "all" ? shopByCode(requested) : undefined;
  if (chosen && !inScope(reach, chosen.code)) return new Response("Not allowed", { status: 403 });

  const feed = await getCommissionV2();
  const visible = (code: string) => inScope(reach, code) && (!chosen || code === chosen.code);

  let rows: unknown[][];
  let name: string;
  if (type === "managers") {
    const managers = (feed.managers || []).filter((row) => visible(row.store_code));
    rows = [
      ["Manager", "Shop", "Shop code", "Shop target", "Shop sales", "Achieved %", "Band", "Manager reward"],
      ...managers.map((row) => [row.name, row.store, row.store_code, row.shop_target, row.shop_net, row.shop_achievement, row.band, row.manager_pay]),
    ];
    name = "managers";
  } else {
    const staff = ((feed.staff || []) as unknown as StaffRow[]).filter((row) => visible(row.store_code));
    rows = [
      ["Salesperson", "Shop", "Shop code", "Target", "Sales", "Achieved %", "Base reward", "Old-stock bounty", "Head-office reward", "Till cash", "Month-end pace %", "Off roster"],
      ...staff.map((row) => [row.name, row.store, row.store_code, row.target, row.net, row.achievement, row.base, row.bounty, row.head_office, row.till_cash, row.proj_achievement, row.off_roster ? "yes" : "no"]),
    ];
    name = "salespeople";
  }

  const stamp = feed.month || "current";
  const scope = chosen ? chosen.code : "all-shops";
  return csvResponse(rows, `commission-${name}-${scope}-${stamp}.csv`);
}
