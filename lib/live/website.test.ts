import { beforeEach, describe, expect, it, vi } from "vitest";

// Ata's choice for a sold-out product, with the store, the stock and the settings in memory.
const docs = vi.hoisted(() => new Map<string, { value: unknown; updated_at: string }>());
const s = vi.hoisted(() => ({ triage: null as unknown, race: false, asked: [] as string[] }));
vi.mock("@/lib/services/cache", () => ({ cached: (_k: string, _t: number, fn: () => unknown) => fn() }));
vi.mock("@/lib/live/catalog-triage", () => ({ getCatalogTriage: async () => s.triage }));
vi.mock("@/lib/live/config-history", () => ({ recordConfigChange: async () => true }));
vi.mock("@/lib/live/app-config", () => ({
  readAppConfigRow: async (key: string) => docs.get(key) ?? null,
  writeAppConfigIf: async (key: string, value: unknown) => {
    if (s.race) return false;
    docs.set(key, { value, updated_at: "v2" });
    return true;
  },
}));
const page = (nodes: unknown[]) => ({ pageInfo: { hasNextPage: false, endCursor: null }, nodes });
vi.mock("@/lib/api/shopify", () => ({
  shopifyGraph: async (query: string, v?: { a?: string | null; i?: string[] }) => {
    s.asked.push(query);
    if (query.includes("menus(")) return { menus: { nodes: [{ handle: "new-header-menu", items: [{ type: "PAGE", resourceId: "p" }, { type: "COLLECTION", resourceId: "c1", items: [{ type: "COLLECTION", resourceId: "c2" }] }] }, { handle: "main-menu", items: [{ type: "COLLECTION", resourceId: "old" }] }] } };
    if (query.includes("on Collection")) return { nodes: v!.i!.map((id) => ({ handle: `col-${id}`, title: id, sortOrder: "MANUAL", updatedAt: "2026-12-30T00:00:00Z", productsCount: { count: 5 } })) };
    if (query.includes("inventory_total")) return { products: page([{ collections: { nodes: [{ handle: "col-c2" }] } }]) };
    if (query.includes("urlRedirects")) {
      if (!v?.a) return { urlRedirects: { pageInfo: { hasNextPage: true, endCursor: "2" }, nodes: ["x1", "x2", "x3"].map((h) => ({ path: `/products/${h}`, target: `/collections/mens-pants?sold=${h}` })) } };
      return { urlRedirects: page([{ path: "/products/Has-Link", target: "/collections/sale" }]) };
    }
    if (query.includes("productByHandle")) return { p0: { productType: "Pants" }, p1: { productType: "Pants" }, p2: { productType: "Pants" } };
    if (query.includes("on Product")) return { nodes: v!.i!.map((id) => ({ id, collections: { nodes: [] } })) };
    throw new Error(`not expected: ${query}`);
  },
}));

import { WEBSITE_PICKS_KEY } from "@/lib/constants";
import { menuCategories, savePick, soldOutLinks } from "@/lib/live/website";

const ATA = "ata@mendeez.com";
const p = (handle: string, cat: string, created = "2025-01-01") => ({ id: `id-${handle}`, title: handle, handle, cat, created });

beforeEach(() => {
  docs.clear();
  s.race = false;
  s.asked = [];
  s.triage = { refreshed_at: "2026-12-31 10:00", sold_out: [p("has-link", "Pants"), p("old-pants", "Pants"), p("old-belt", "Belts"), p("brand-new", "Pants", new Date().toISOString().slice(0, 10))] };
});

describe("the sold-out list", () => {
  it("leaves out what has a link and what is new, and puts the ones to choose first", async () => {
    const d = await soldOutLinks();
    expect(d.rows.map((r) => [r.handle, r.target, r.from])).toEqual([["old-belt", "", ""], ["old-pants", "mens-pants", "rule"]]);
    expect([d.fresh, d.linked, d.links]).toEqual([1, 1, 3]);
    expect(d.targets).toEqual(["col-c1", "col-c2", "mens-pants"]);
  });
  it("shows nothing rather than a guess when the stock cannot be read", async () => {
    s.triage = null;
    await expect(soldOutLinks()).rejects.toThrow("GTech");
  });
  it("only reads the store", async () => {
    await soldOutLinks();
    expect(s.asked.filter((q) => /mutation/i.test(q))).toEqual([]);
  });
});

it("the categories come from the menus in use, with the sold-out products still showing", async () => {
  expect((await menuCategories()).map((c) => [c.handle, c.showing])).toEqual([["col-c1", 0], ["col-c2", 1]]);
});

describe("Ata's choice", () => {
  const saved = () => docs.get(WEBSITE_PICKS_KEY)?.value;
  it("is kept and shown, beside the earlier ones", async () => {
    docs.set(WEBSITE_PICKS_KEY, { value: { "old-pants": "col-c2" }, updated_at: "v1" });
    expect(await savePick(ATA, "old-belt", "col-c1")).toBe("");
    expect(saved()).toEqual({ "old-pants": "col-c2", "old-belt": "col-c1" });
    expect((await soldOutLinks()).rows.map((r) => [r.target, r.from])).toEqual([["col-c1", "ata"], ["col-c2", "ata"]]);
  });
  it("is refused for anybody else, an unknown product, an unknown page, and a save at the same moment", async () => {
    expect(await savePick("techmaster@mendeez.com", "old-belt", "col-c1")).toContain("Only Ata");
    expect(await savePick(ATA, "has-link", "col-c1")).toContain("not on the list");
    expect(await savePick(ATA, "old-belt", "https://evil.example")).toContain("from the list");
    s.race = true;
    expect(await savePick(ATA, "old-belt", "col-c1")).toContain("same moment");
    expect(saved()).toBeUndefined();
  });
});
