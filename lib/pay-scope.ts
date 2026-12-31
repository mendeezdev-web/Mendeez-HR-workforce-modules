// Who sees commission pay, and for which shops: the one rule behind the commission page, its file and RM pay
// (signed off 2026-12-29). Everything a page or a file shows goes through payFeed, so a refused row never leaves the server.
import { PAY_ALL_ROLES, PAY_FILE_ROLES, SHOPS } from "@/lib/constants";
import type { CommissionFeed, PayScope } from "@/lib/types";
import { person } from "@/lib/access";
import { scopeFor } from "@/lib/access-shops";
import { holdsPower, isCeoApprover } from "@/lib/powers";

const everyShop = () => SHOPS.map((s) => s.code as string);

/** null = this login sees no pay at all. */
export async function payScope(email: string): Promise<PayScope | null> {
  const me = person(email);
  if (!me || !me.active) return null;
  // a shop login sees its own shop; a head-office role that happens to be locked to a shop does not
  if (me.shop) return me.role === "outlet" ? { all: false, shops: [me.shop], regions: [], file: false } : null;
  if (PAY_ALL_ROLES.has(me.role) || isCeoApprover(email)) {
    return { all: true, shops: everyShop(), regions: "all", file: PAY_FILE_ROLES.has(me.role) || isCeoApprover(email) };
  }
  // reads everyone's pay on the page, never the file
  if (holdsPower(email, "pay_viewer")) return { all: true, shops: everyShop(), regions: "all", file: false };
  if (me.role === "regional_manager" || me.role === "area_manager") {
    const scope = await scopeFor(email);
    const shops = scope.all ? everyShop() : scope.shops;
    // a regional manager without a known territory sees nothing; an area manager never sees the regional managers' pay
    if (!shops.length) return null;
    return { all: false, shops, regions: me.role === "regional_manager" && me.territory ? [me.territory] : [], file: false };
  }
  return null;
}

/** The pay feed cut to what this scope may see. The company totals go with the rows: they are only kept for everyone's pay. */
export function payFeed(feed: CommissionFeed, scope: PayScope): CommissionFeed {
  if (scope.all) return feed;
  const mine = new Set(scope.shops);
  const pick = <T,>(map: Record<string, T> | null | undefined, has: (key: string) => boolean) => Object.fromEntries(Object.entries(map || {}).filter(([key]) => has(key)));
  const staff = (feed.staff || []).filter((r) => mine.has(r.store_code));
  const managers = (feed.managers || []).filter((r) => mine.has(r.store_code));
  const add = (values: unknown[]) => values.reduce<number>((t, v) => t + (Number(v) || 0), 0);
  return {
    ...feed,
    staff,
    managers,
    roster_warnings: (feed.roster_warnings || []).filter((r) => mine.has(r.shop_code)),
    regions: feed.regions ? pick(feed.regions, (key) => scope.regions === "all" || scope.regions.includes(key)) : null,
    shop_nets: pick(feed.shop_nets, (key) => mine.has(key)),
    shop_targets: pick(feed.shop_targets, (key) => mine.has(key)),
    totals: {
      head_office: add(staff.map((r) => r.head_office)),
      bounty: add(staff.map((r) => r.bounty)),
      manager_pay: add(managers.map((r) => r.manager_pay)),
      till_cash: add(staff.map((r) => r.till_cash)),
      staff: staff.length,
      managers: managers.length,
    },
  };
}
