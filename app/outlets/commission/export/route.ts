import type { StaffRow } from "@/lib/types";
import { requireModule, shopLock } from "@/lib/access";
import { csvResponse } from "@/lib/services/csv";
import { getCommissionV2 } from "@/lib/live/commission-feed";
import { shopByCode } from "@/lib/shops";
import { inScope } from "@/lib/access-scope";
import { scopeFor } from "@/lib/access-shops";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const who = await requireModule("outlets");
  // The pay file is for managers and head office. A shop login sees its own shop's table on the page, not a download.
  if (shopLock(who)) return new Response("Not allowed", { status: 403 });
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
    const managers = (feed.managers || []).filter((row) => visible(row.store_code)).sort((a, b) => (b.shop_net || 0) - (a.shop_net || 0));
    rows = [
      ["Manager", "Shop", "Shop code", "Shop target", "Shop sales", "Achieved %", "Band", "Manager reward"],
      ...managers.map((row) => [row.name, row.store, row.store_code, row.shop_target, row.shop_net, row.shop_achievement, row.band, row.manager_pay]),
    ];
    name = "managers";
  } else {
    const staff = ((feed.staff || []) as unknown as StaffRow[]).filter((row) => visible(row.store_code)).sort((a, b) => b.net - a.net);
    rows = [
      ["Salesperson", "Shop", "Shop code", "Target", "Sales", "Achieved %", "Projected sales", "Month-end pace %", "Base reward", "Old-stock bounty", "Head-office reward", "Till cash", "Off roster"],
      ...staff.map((row) => [row.name, row.store, row.store_code, row.target, row.net, row.achievement, row.proj_net ?? "", row.proj_achievement, row.base, row.bounty, row.head_office, row.till_cash, row.off_roster ? "yes" : "no"]),
    ];
    name = "salespeople";
  }

  const stamp = feed.month || "current";
  const scope = chosen ? chosen.code : "all-shops";
  return csvResponse(rows, `commission-${name}-${scope}-${stamp}.csv`);
}
