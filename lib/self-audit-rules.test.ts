import { describe, expect, it } from "vitest";
import type { Book, Counts, Day, RoundDoc, SelfAuditCard } from "@/lib/types";
import * as R from "@/lib/self-audit-rules";

const rules = R.rulesFrom({ start_date: "2026-10-05", cards_per_day: 25, tolerance: { min_system: 20, pieces: 1 }, deadline: "16:00", deadline_friday: "20:00" });

function card(design: string, colour: string, category: string, sizes: [string, number][], cost = 100): SelfAuditCard {
  const total = sizes.reduce((a, [, q]) => a + q, 0);
  return {
    id: `${design}|${colour}`, design, desc: design + " desc", category, item: "", colour, img: null, cost, price: 1000, b: false,
    sizes: sizes.map(([bc, qty], i) => ({ bc, size: ["S", "M", "L"][i] || "X", qty, adj: 0 })), total, s30: 0, s90: 0,
  };
}

const cards = [
  card("D1", "BLK", "Shirts", [["111", 2], ["112", 3]]),
  card("D1", "WHT", "Shirts", [["113", 4]]),
  card("D2", "NVY", "Trousers", [["121", 5]]),
];

function book() {
  return R.makeBook({ generated: "2026-12-04 09:00", cards, sold_today: {}, out_today: {}, in_today: {} });
}

function openDay(b: Book, store = "001") {
  const doc: RoundDoc = { store, rounds: [], variances: [], next_var: 1, found_history: {} };
  const built = R.buildPlan({ store, date: "2026-12-04", cards: b, doc, rules, arrivals: new Set() });
  const day: Day = {
    date: "2026-12-04", store, status: "open", code: built.code, round_no: built.round_no, created_at: "", created_by: "",
    started_at: null, submitted_at: null, closed_at: null, by: null, by_name: null, plan: built.plan, block: built.block,
    counts: {}, results: {}, pending: [], unexplained: [], stock_generated: null, on_time: null, time_min: null,
  };
  return { doc, day };
}

describe("self-audit plan", () => {
  it("plans every card of the shop on the first day, each once", () => {
    const { day } = openDay(book());
    const ids = day.plan.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.sort()).toEqual(cards.map((c) => c.id).sort());
  });

  it("is the same for the same shop and day (no reshuffle on reload)", () => {
    const a = openDay(book()).day.plan.map((p) => p.id);
    const b = openDay(book()).day.plan.map((p) => p.id);
    expect(a).toEqual(b);
  });
});

describe("self-audit submit", () => {
  const who = { email: "shop@x", name: "Shop" };

  it("closes the day when every card matches", () => {
    const b = book();
    const { doc, day } = openDay(b);
    const counts: Counts = {};
    for (const p of day.plan) {
      const c = b.byId[p.id];
      counts[p.id] = { n: c.total, sizes: p.sizes_required ? Object.fromEntries(c.sizes.map((s) => [s.bc, s.qty])) : null };
    }
    const out = R.applySubmit(day, counts, b, rules, "2026-12-04 10:00:00", who);
    expect(out.ok).toBe(true);
    expect(day.status).toBe("closed");
    expect(day.on_time).toBe(true);
    if (out.ok) R.applyQueue(doc, day, out.counted, out.varUpdates, rules);
    expect(Object.keys(R.currentRound(doc)?.counted || {}).length).toBe(cards.length);
  });

  it("sends a card that is off to a recount and keeps the day open for it", () => {
    const b = book();
    const { day } = openDay(b);
    const counts: Counts = {};
    for (const p of day.plan) {
      const c = b.byId[p.id];
      const off = c.id === "D2|NVY";
      counts[p.id] = { n: off ? c.total + 10 : c.total, sizes: p.sizes_required ? Object.fromEntries(c.sizes.map((s) => [s.bc, s.qty])) : null };
    }
    const out = R.applySubmit(day, counts, b, rules, "2026-12-04 10:00:00", who);
    expect(out.ok).toBe(true);
    expect(day.status).toBe("recount");
    expect(day.pending).toEqual(["D2|NVY"]);
  });

  it("refuses a submit with a card left empty and says how many", () => {
    const b = book();
    const { day } = openDay(b);
    const out = R.applySubmit(day, {}, b, rules, "2026-12-04 10:00:00", who);
    expect(out).toEqual({ ok: false, code: "missing", left: day.plan.length });
    expect(day.status).toBe("open");
  });

  it("recount closes the day once the off card matches by size", () => {
    const b = book();
    const { day } = openDay(b);
    const counts: Counts = {};
    for (const p of day.plan) {
      const c = b.byId[p.id];
      const off = c.id === "D2|NVY";
      counts[p.id] = { n: off ? c.total + 10 : c.total, sizes: p.sizes_required ? Object.fromEntries(c.sizes.map((s) => [s.bc, s.qty])) : null };
    }
    R.applySubmit(day, counts, b, rules, "2026-12-04 10:00:00", who);
    const sizes = Object.fromEntries(b.byId["D2|NVY"].sizes.map((s) => [s.bc, s.qty]));
    const out = R.applyRecount(day, { "D2|NVY": { n: null, sizes } }, b, rules, "2026-12-04 10:30:00");
    expect(out.ok).toBe(true);
    expect(day.status).toBe("closed");
    expect(day.results["D2|NVY"].final).toBe("found_on_recount");
  });
});
