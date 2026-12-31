import { describe, expect, it } from "vitest";
import type { WebsiteProduct } from "@/lib/types";
import { collectionOf, isOrdered, learn, movesTo, orderPlan, productOf, stockGroup, suggestTarget, wantedOrder } from "@/lib/website";

describe("where a sold-out product goes", () => {
  const many = (type: string, target: string, n: number) => Array.from({ length: n }, () => ({ type, target }));
  const learned = learn([...many("Pants", "mens-pants", 8), ...many("Pants", "mens-jogger-pants", 2), ...many("T-Shirts", "t-shirts", 45), ...many("T-Shirts", "polo-shirts", 35), ...many("Keychains", "keychains", 1), ...many("", "sale", 9)]);

  it("the page most links of its type use", () => expect(suggestTarget("Pants", [], learned)).toBe("mens-pants"));
  it("its own category first, when only one of the known pages holds it", () => {
    expect(suggestTarget("T-Shirts", ["polo-shirts", "sale"], learned)).toBe("polo-shirts");
    expect(suggestTarget("Pants", ["mens-jogger-pants"], learned)).toBe("mens-jogger-pants");
  });
  it("a person chooses when the links disagree, are too few, or there are none", () => {
    expect(suggestTarget("T-Shirts", [], learned)).toBe("");
    expect(suggestTarget("T-Shirts", ["polo-shirts", "t-shirts"], learned)).toBe("");
    expect(suggestTarget("Keychains", [], learned)).toBe("");
    expect(suggestTarget("Belts", ["belts-for-men"], learned)).toBe("");
    expect(suggestTarget("", ["sale"], learned)).toBe("");
  });
  it("reads the addresses of a link", () => {
    expect(collectionOf("/collections/mens-pants?sold=a-b")).toBe("mens-pants");
    expect(collectionOf("https://mendeez.com/collections/denim")).toBe("denim");
    expect(collectionOf("/pages/the-edit")).toBe("");
    expect([productOf("/products/Plain-Shirt"), productOf("/products/caf%C3%A9"), productOf("/products/bad%"), productOf("/collections/x")]).toEqual(["plain-shirt", "café", "bad%", ""]);
  });
});

describe("the order of a category", () => {
  const p = (handle: string, stock: number, more: Partial<WebsiteProduct> = {}): WebsiteProduct => ({ id: handle, handle, title: handle, stock, live: true, created: "2026-01-01T00:00:00Z", sizes: [5, 5], sold: 0, outlet: false, ...more });
  const next = (list: WebsiteProduct[]) => orderPlan(list).next.map((x) => x.handle);

  it("enough stock first, then few sizes left, then sold out", () => {
    expect(next([p("gone", 0, { sizes: [0, 5], sold: 9 }), p("two-sizes", 40, { sizes: [2, 5], sold: 9 }), p("good", 12, { sizes: [3, 5] })])).toEqual(["good", "two-sizes", "gone"]);
  });
  it("in a group what sold most online comes first, then the newest; a crossed price does not count", () => {
    const list = [p("old", 9), p("new", 9, { created: "2026-12-01T00:00:00Z" }), p("sold-1", 9, { sold: 1 }), p("sold-6", 9, { sold: 6 })];
    expect(next(list)).toEqual(["sold-6", "sold-1", "new", "old"]);
  });
  it("a factory outlet piece comes last in its group, however well it sells", () => {
    expect(next([p("fa", 9, { outlet: true, sold: 8 }), p("plain", 9), p("few", 9, { sizes: [1, 5], sold: 9 })])).toEqual(["plain", "fa", "few"]);
  });
  it("a product with one size goes by its pieces, one with two sizes needs both", () => {
    expect([stockGroup(p("a", 5, { sizes: [1, 1] })), stockGroup(p("b", 4, { sizes: [1, 1] })), stockGroup(p("c", 9, { sizes: [2, 2] })), stockGroup(p("d", 9, { sizes: [1, 2] }))]).toEqual([0, 1, 0, 1]);
  });
  it("counts what would move and what is hidden, and keeps the hidden ones behind in their own order", () => {
    const list = [p("off-1", 5, { live: false }), p("a", 9), p("gone", 0), p("b", 9), p("off-2", 5, { live: false })];
    const plan = orderPlan(list);
    expect(plan.now.map((x) => x.handle)).toEqual(["a", "gone", "b"]);
    expect(plan.move.map((x) => [x.handle, x.place])).toEqual([["gone", 2]]);
    expect([plan.hidden, plan.changed]).toEqual([2, 2]);
    expect(wantedOrder(list)).toEqual(["a", "b", "gone", "off-1", "off-2"]);
  });
  it("has nothing to do in an empty category", () => {
    expect(orderPlan([])).toEqual({ now: [], next: [], move: [], hidden: 0, changed: 0 });
  });
  it("leaves the pages with an order of their own, and what Shopify sorts, alone", () => {
    expect([{ handle: "mens-pants", manual: true }, { handle: "sale", manual: true }, { handle: "keychains", manual: false }].map(isOrdered)).toEqual([true, false, false]);
  });
  it("the moves, done one after the other, give the wanted order", () => {
    const from = Array.from({ length: 60 }, (_, i) => String(i));
    const to = [...from].sort((a, b) => ((Number(a) * 37) % 61) - ((Number(b) * 37) % 61));
    const list = [...from];
    for (const m of movesTo(from, to)) {
      list.splice(list.indexOf(m.id), 1);
      list.splice(Number(m.newPosition), 0, m.id);
    }
    expect(list).toEqual(to);
    expect(movesTo(to, to)).toEqual([]);
  });
});
