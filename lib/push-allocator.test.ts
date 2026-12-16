import { describe, expect, it } from "vitest";
import { FACTORY } from "@/lib/constants";
import type { Capacity, Model, StockExplorer } from "@/lib/types";
import { allocate, allocateRed, buildModel, isOneSize, sizeRank } from "@/lib/push-allocator";

const SHOP_A = "00100010023"; // biggest shop, first in SHOP_ORDER
const SHOP_B = "00100010003";

const CAP: Capacity = {
  names: { [SHOP_A]: "Shop A", [SHOP_B]: "Shop B" },
  working_ceiling: { [SHOP_A]: 4000, [SHOP_B]: 3700 },
  physical_max: { [SHOP_A]: 4500, [SHOP_B]: 3700 },
};

// A small Factory: D1 in Blue and Black (S, M, L each), D2 in Blue (S, M). Shop A sells Shirts (D3, not discounted).
function explorer(): StockExplorer {
  const cols = ["loc", "design", "cat", "colour", "size", "item", "qty", "age", "s30", "s90", "bgrade", "sellable", "barcode"];
  const dims = {
    loc_code: [FACTORY, SHOP_A, SHOP_B],
    loc_name: ["Factory", "Shop A", "Shop B"],
    loc_type: ["central", "retail", "retail"],
    loc_city: ["", "", ""],
    design: ["D1", "D2", "D3", "D4", "D5"],
    design_desc: ["Shirt one", "Shirt two", "Plain", "Shirt four", "Shirt five"],
    cat: ["Shirts"],
    dept: ["Men"],
    cobrand: [""],
    colour: ["Blue", "Black"],
    size: ["S", "M", "L"],
    item: ["SH"],
    season: [""],
  };
  const rows: (string | number)[][] = [];
  const add = (loc: number, design: number, colour: number, size: number, qty: number, age: number, s90: number, bc: string) =>
    rows.push([loc, design, 0, colour, size, 0, qty, age, Math.round(s90 / 3), s90, 0, 1, bc]);
  for (const [colour, cb] of [[0, "B"], [1, "K"]] as const) {
    ["S", "M", "L"].forEach((sz, si) => add(0, 0, colour, si, 10, 200, 0, `D1${cb}${sz}`));
  }
  ["S", "M"].forEach((sz, si) => add(0, 1, 0, si, 6, 200, 0, `D2B${sz}`));
  // two more discounted designs, so the pool holds enough distinct designs for a shop's number
  ["S", "M", "L"].forEach((sz, si) => add(0, 3, 0, si, 10, 200, 0, `D4B${sz}`));
  ["S", "M", "L"].forEach((sz, si) => add(0, 4, 1, si, 10, 200, 0, `D5K${sz}`));
  // shop A holds a little of D3 and has sold Shirts in every size (a size nobody sells is never sent)
  add(1, 2, 0, 0, 1, 30, 10, "D3AS");
  add(1, 2, 0, 1, 2, 30, 30, "D3AM");
  add(1, 2, 0, 2, 1, 30, 10, "D3AL");
  return {
    generated: "2026-12-01 10:00",
    scope: "",
    note: "",
    cols,
    dims,
    totals: { rows: rows.length, units: 0, value_cost: 0, value_retail: 0, locations: 3, designs: 3, skipped_no_master: 0, skipped_units: 0, unnamed_locations: [] },
    rows,
  } as unknown as StockExplorer;
}

function model(): Model {
  return buildModel(explorer(), { D1: "", D2: "", D4: "", D5: "" }, { D1: 5, D2: 3, D4: 5, D5: 3 }, { [SHOP_A]: 0, [SHOP_B]: 0 }, CAP);
}

describe("allocate (clearance push)", () => {
  it("sends a shop about its number, in complete size runs, and never more than the Factory holds", () => {
    const out = allocate(model(), { [SHOP_A]: 12 }, { tol: 0.1, pools: { rn: false, b5: true, b3: true, sale: false, b2g1: false } });
    const shop = out.shops.find((s) => s.code === SHOP_A)!;
    expect(shop.allocated).toBeGreaterThanOrEqual(shop.lo);
    expect(shop.allocated).toBeLessThanOrEqual(shop.hi);
    expect(out.totals.units).toBe(shop.allocated);
    // every line is a bonus line from the pool, and the units per barcode never exceed what the Factory held
    const perBc: Record<string, number> = {};
    for (const l of out.lines) {
      expect(l.pct).toBeGreaterThan(0);
      perBc[l.barcode] = (perBc[l.barcode] || 0) + l.units;
    }
    // the largest Factory holding for any single barcode in this fixture is 10
    for (const u of Object.values(perBc)) expect(u).toBeLessThanOrEqual(10);
  });

  it("gives a colour its sizes together, never a single size on its own", () => {
    const out = allocate(model(), { [SHOP_A]: 12 }, { tol: 0.1, pools: { rn: false, b5: true, b3: true, sale: false, b2g1: false } });
    const byColour: Record<string, Set<string>> = {};
    for (const l of out.lines) (byColour[`${l.design}|${l.colour}`] ||= new Set()).add(l.size);
    for (const sizes of Object.values(byColour)) expect(sizes.size).toBeGreaterThanOrEqual(2);
  });

  it("stops a shop at its physical maximum", () => {
    const tight: Capacity = { ...CAP, physical_max: { ...CAP.physical_max, [SHOP_A]: 4 } };
    const m = buildModel(explorer(), { D1: "", D2: "" }, { D1: 5, D2: 3 }, { [SHOP_A]: 0, [SHOP_B]: 0 }, tight);
    const out = allocate(m, { [SHOP_A]: 30 }, { tol: 0.1, pools: { rn: false, b5: true, b3: true, sale: false, b2g1: false } });
    const shop = out.shops.find((s) => s.code === SHOP_A)!;
    expect(shop.allocated).toBeLessThanOrEqual(4);
    expect(["capped", "over-max", "ok"]).toContain(shop.status);
  });

  it("sends nothing from a pool that is not ticked", () => {
    const out = allocate(model(), { [SHOP_A]: 12 }, { tol: 0.1, pools: { rn: false, b5: false, b3: false, sale: false, b2g1: false } });
    expect(out.lines).toHaveLength(0);
  });
});

describe("allocateRed (Red November tables)", () => {
  it("fills only red-table designs, in size runs, up to the shop's number", () => {
    const m = buildModel(explorer(), { D1: "Red Rs 4990", D2: "" }, { D1: 0 }, { [SHOP_A]: 0, [SHOP_B]: 0 }, CAP);
    const out = allocateRed(m, { [SHOP_B]: 9 });
    const shop = out.shops.find((s) => s.code === SHOP_B)!;
    expect(shop.allocated).toBeLessThanOrEqual(9);
    expect(out.lines.every((l) => l.offer.startsWith("Red"))).toBe(true);
    expect(out.lines.every((l) => l.design === "D1")).toBe(true);
  });
});

describe("size helpers", () => {
  it("orders sizes from small to large and waists after letters", () => {
    expect(sizeRank("S")).toBeLessThan(sizeRank("M"));
    expect(sizeRank("XL")).toBeLessThan(sizeRank("30"));
    expect(sizeRank("30")).toBeLessThan(sizeRank("32"));
  });

  it("recognises a one-size item", () => {
    expect(isOneSize(["Free"])).toBe(true);
    expect(isOneSize(["S", "M"])).toBe(false);
  });
});
