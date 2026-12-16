import { describe, expect, it } from "vitest";
import { SHOPS } from "@/lib/constants";
import type { Territories } from "@/lib/types";
import { inScope, shopScope } from "@/lib/access-scope";

// The regional split from the targets document: South has 4 shops, Central has 5 (9 in all).
const ALL = SHOPS.map((s) => s.code);
const TERRITORIES: Territories = {
  south: { label: "South", shops: ALL.slice(0, 4) },
  central: { label: "Central", shops: ALL.slice(4) },
};
const OUTLET = ALL[0];

describe("shopScope: who sees which outlets", () => {
  it("shows a shop-locked login its own shop only", () => {
    expect(shopScope({ role: "outlet", shop: OUTLET }, ALL, TERRITORIES)).toEqual({ all: false, shops: [OUTLET] });
  });

  it("shows an outlet role without a shop nothing", () => {
    expect(shopScope({ role: "outlet", shop: "" }, ALL, TERRITORIES)).toEqual({ all: false, shops: [] });
  });

  it("shows the area sales manager (ASM) every outlet", () => {
    const scope = shopScope({ role: "area_manager", shop: "" }, ALL, TERRITORIES);
    expect(scope.all).toBe(true);
    expect(ALL.every((code) => inScope(scope, code))).toBe(true);
  });

  it("shows a regional sales manager only their own territory", () => {
    const south = shopScope({ role: "regional_manager", shop: "", territory: "south" }, ALL, TERRITORIES);
    expect(south.shops).toEqual(ALL.slice(0, 4));
    expect(inScope(south, ALL[4])).toBe(false);
  });

  it("shows the two regional managers the whole network between them, with no overlap", () => {
    const south = shopScope({ role: "regional_manager", shop: "", territory: "south" }, ALL, TERRITORIES);
    const central = shopScope({ role: "regional_manager", shop: "", territory: "central" }, ALL, TERRITORIES);
    const overlap = south.shops.filter((code) => central.shops.includes(code));
    expect(overlap).toEqual([]);
    expect([...south.shops, ...central.shops].sort()).toEqual([...ALL].sort());
  });

  it("fails closed for a regional manager with no territory", () => {
    expect(shopScope({ role: "regional_manager", shop: "", territory: null }, ALL, TERRITORIES).shops).toEqual([]);
  });

  it("fails closed for a territory the config does not know", () => {
    expect(shopScope({ role: "regional_manager", shop: "", territory: "north" }, ALL, TERRITORIES).shops).toEqual([]);
  });

  it("fails closed when the territory config cannot be read", () => {
    expect(shopScope({ role: "regional_manager", shop: "", territory: "south" }, ALL, null).shops).toEqual([]);
  });

  it("drops a territory shop that is no longer a known outlet", () => {
    const stale: Territories = { south: { shops: [...ALL.slice(0, 3), "99999999999"] } };
    expect(shopScope({ role: "regional_manager", shop: "", territory: "south" }, ALL, stale).shops).toEqual(ALL.slice(0, 3));
  });
});
