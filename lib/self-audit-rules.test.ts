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

// ---- the reason step: a card still off after its recount (ported from the finance dashboard) ----

describe("self-audit reason for a card still off", () => {
  const who = { email: "shop@x", name: "Shop" };
  const withReasons = R.rulesFrom({
    start_date: "2026-10-05", cards_per_day: 25, tolerance: { min_system: 20, pieces: 1 }, deadline: "16:00", deadline_friday: "20:00",
    reasons: [{ key: "theft", label: "Suspected theft" }, { key: "miscount", label: "Counted wrong earlier" }],
  });
  const OFF = "D2|NVY";

  /** A day whose D2|NVY card is 3 pieces short on the count and still 3 short on the size recount. */
  function stillOff() {
    const b = book();
    const { doc, day } = openDay(b);
    const counts: Counts = {};
    for (const p of day.plan) {
      const c = b.byId[p.id];
      counts[p.id] = { n: c.id === OFF ? c.total - 3 : c.total, sizes: p.sizes_required ? Object.fromEntries(c.sizes.map((s) => [s.bc, s.qty])) : null };
    }
    R.applySubmit(day, counts, b, withReasons, "2026-12-04 10:00:00", who);
    const sizes = Object.fromEntries(b.byId[OFF].sizes.map((s) => [s.bc, s.qty - 3]));
    R.applyRecount(day, { [OFF]: { n: null, sizes } }, b, withReasons, "2026-12-04 10:30:00");
    return { b, doc, day };
  }

  it("leaves the day waiting for a reason, not closed", () => {
    const { day } = stillOff();
    expect(day.status).toBe("explain");
    expect(day.unexplained).toEqual([OFF]);
    expect(day.closed_at).toBeNull();
  });

  it("refuses a reason that is not on the list, a missing photo, and a card that is not waiting", () => {
    const { day } = stillOff();
    expect(R.explainRefusal(day, OFF, "made-up", true, withReasons)).toBe("explain-reason");
    expect(R.explainRefusal(day, OFF, "theft", false, withReasons)).toBe("explain-photo");
    expect(R.explainRefusal(day, "D1|BLK", "theft", true, withReasons)).toBe("explain-card");
    expect(R.explainRefusal(day, OFF, "theft", true, withReasons)).toBe("");
  });

  it("asks for the recount first while the card is still pending", () => {
    const b = book();
    const { day } = openDay(b);
    const counts: Counts = {};
    for (const p of day.plan) {
      const c = b.byId[p.id];
      counts[p.id] = { n: c.id === OFF ? c.total - 3 : c.total, sizes: p.sizes_required ? Object.fromEntries(c.sizes.map((s) => [s.bc, s.qty])) : null };
    }
    R.applySubmit(day, counts, b, withReasons, "2026-12-04 10:00:00", who);
    expect(R.explainRefusal(day, OFF, "theft", true, withReasons)).toBe("explain-recount");
  });

  it("opens a variance with the shortage, the reason and the photo, and closes the day", () => {
    const { b, doc, day } = stillOff();
    const out = R.applyExplain(day, doc, { id: OFF, reason: "theft", note: "two shelves checked", photo: "CS-00100010001-1765000000000" }, b, withReasons, "2026-12-04 11:00:00", who);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.variance).toMatchObject({
      id: "AUD-001-20261204-1", store: "001", date: "2026-12-04", card: OFF, design: "D2", colour: "NVY", kind: "short", expected: 5, counted: 2, diff: -3,
      reason: "theft", reason_label: "Suspected theft", note: "two shelves checked", photo: "CS-00100010001-1765000000000", status: "open", by: "shop@x",
    });
    expect(doc.variances).toHaveLength(1);
    expect(doc.next_var).toBe(2);
    expect(day.results[OFF].var_id).toBe("AUD-001-20261204-1");
    expect(day.unexplained).toEqual([]);
    expect(day.status).toBe("closed");
    expect(day.closed_at).toBe("2026-12-04 11:00:00");
  });

  it("does not open a second variance when the day's save failed and the reason is sent again", () => {
    const { b, doc, day } = stillOff();
    const before = JSON.parse(JSON.stringify(day)) as Day;
    R.applyExplain(day, doc, { id: OFF, reason: "theft", note: "", photo: "CS-1" }, b, withReasons, "2026-12-04 11:00:00", who);
    // the round book was saved, the day was not: the same request arrives again against the old day
    const again = R.applyExplain(before, doc, { id: OFF, reason: "theft", note: "", photo: "CS-2" }, b, withReasons, "2026-12-04 11:01:00", who);
    expect(again.ok).toBe(true);
    expect(doc.variances).toHaveLength(1);
    expect(doc.next_var).toBe(2);
    expect(before.status).toBe("closed");
    expect(before.results[OFF].var_id).toBe("AUD-001-20261204-1");
  });

  it("closes an open variance once GTech posts an adjustment for the card, and not before", () => {
    const { b, doc, day } = stillOff();
    R.applyExplain(day, doc, { id: OFF, reason: "theft", note: "", photo: "CS-1" }, b, withReasons, "2026-12-04 11:00:00", who);
    expect(R.resolveAdjusted(doc, b, "2026-12-05", "2026-12-05 09:00:00")).toBe(0);
    expect(doc.variances[0].status).toBe("open");

    const adjusted = book();
    adjusted.byId[OFF].sizes[0].adj = -3;
    expect(R.resolveAdjusted(doc, adjusted, "2026-12-06", "2026-12-06 09:00:00")).toBe(1);
    expect(doc.variances[0]).toMatchObject({ status: "adjusted", closed_at: "2026-12-06 09:00:00", closed_how: "GTech adjustment -3 S seen 2026-12-06" });
    // a closed variance is left alone
    expect(R.resolveAdjusted(doc, adjusted, "2026-12-07", "2026-12-07 09:00:00")).toBe(0);
  });
});
