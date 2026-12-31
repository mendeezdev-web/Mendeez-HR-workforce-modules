import { describe, expect, it } from "vitest";
import { collectionOf, learn, orderPlan, productOf, suggestTarget } from "@/lib/website";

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
  const p = (handle: string, stock: number, live = true) => ({ handle, title: handle, stock, live });
  it("puts sold-out products last and moves nothing else", () => {
    const plan = orderPlan([p("a", 3), p("gone", 0), p("off", 5, false), p("b", 1), p("end", 0)]);
    expect(plan.now.map((x) => x.handle)).toEqual(["a", "gone", "b", "end"]);
    expect(plan.next.map((x) => x.handle)).toEqual(["a", "b", "gone", "end"]);
    expect(plan.move.map((x) => [x.handle, x.place])).toEqual([["gone", 2]]);
    expect(plan.hidden).toBe(1);
  });
  it("has nothing to move when all is sold out, or the category is empty", () => {
    expect(orderPlan([p("a", 0), p("b", 0)]).move).toEqual([]);
    expect(orderPlan([])).toEqual({ now: [], next: [], move: [], hidden: 0 });
  });
});
