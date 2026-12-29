import type { StaffRow } from "@/lib/types";
import { payFeed, payScope } from "@/lib/pay-scope";
import { requireUser } from "@/lib/session";
import { csvResponse } from "@/lib/services/csv";
import { getCommissionV2 } from "@/lib/live/commission-feed";
import { shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  // The pay file is for finance and the owner. Everyone else with a right to pay reads the page.
  const pay = await payScope(await requireUser());
  if (!pay?.file) return new Response("Not allowed", { status: 403 });
  const url = new URL(request.url);
  const type = url.searchParams.get("type") === "managers" ? "managers" : "staff";

  const requested = url.searchParams.get("shop") || "";
  const chosen = requested && requested !== "all" ? shopByCode(requested) : undefined;
  if (chosen && !pay.shops.includes(chosen.code)) return new Response("Not allowed", { status: 403 });

  const feed = payFeed(await getCommissionV2(), pay);
  const visible = (code: string) => !chosen || code === chosen.code;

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
