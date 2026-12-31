import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { escalationItems, type EscalationInput } from "@/lib/finance/escalations";

const base: EscalationInput = { threshold: 50000, shops: [], gift: [], air: [], escalated: [], today: "2026-12-17" };

describe("escalationItems", () => {
  it("lists only items above the amount, biggest first", () => {
    const r = escalationItems({
      ...base,
      shops: [{ code: "1", name: "Ocean", unbanked: 80000, days: 2, oldest: "2026-12-12" }, { code: "2", name: "Atrium", unbanked: 50000, days: 1, oldest: "2026-12-14" }],
      gift: [{ month: "2026-10", open: 120000, age: 47 }, { month: "2026-12", open: 900000, age: -5 }],
      air: [{ issue: "AIR-1", from: "WH", to: "Ocean", cost: 70000, age: 20, flag: "stuck" }, { issue: "AIR-2", from: "WH", to: "Atrium", cost: 90000, age: 6, flag: "watch" }],
    });
    expect(r.items.map((x) => x.key)).toEqual(["gift:2026-10", "unbanked:1:2026-12-12", "air:AIR-1"]);
    expect(r.unread).toEqual([]);
  });
  it("says which source could not be read instead of showing none", () => {
    expect(escalationItems({ ...base, shops: null, air: null }).unread).toEqual(["shop cash", "transfers in the air"]);
  });
  it("shows cards escalated by a person for 14 days, one per card, the newest", () => {
    const e = (at: string, card = "card", by = "Shoaib") => ({ at, by, card, title: "Cash not banked", value: "5 shops" });
    const r = escalationItems({ ...base, escalated: [e("2026-12-01T10:00:00Z"), e("2026-12-10T10:00:00Z"), e("2026-11-20T10:00:00Z", "voids")] });
    expect(r.items).toHaveLength(1);
    expect(r.items[0].detail).toMatch(/2026-12-10/);
  });
  it("links every kind of item to a page that exists", () => {
    const { items } = escalationItems({
      ...base,
      shops: [{ code: "1", name: "Ocean", unbanked: 80000, days: 2, oldest: "2026-12-12" }],
      gift: [{ month: "2026-10", open: 120000, age: 47 }],
      air: [{ issue: "AIR-1", from: "WH", to: "Ocean", cost: 70000, age: 20, flag: "stuck" }],
      escalated: [{ at: "2026-12-10T10:00:00Z", by: "Shoaib", card: "card", title: "Cash not banked", value: "5 shops" }],
    });
    expect(items).toHaveLength(4);
    for (const { href } of items) expect(existsSync(`app${href.split(/[?#]/)[0]}/page.tsx`), href).toBe(true);
  });
});
