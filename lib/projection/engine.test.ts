import { describe, expect, it } from "vitest";
import type { ProjectionInput } from "@/lib/types";
import { addDays, buildProjection, eidCalendar } from "./engine";

const DOLMEN = "00100010023";
const OCEAN = "00100010003";
const CLOSED = "00100010024";

// A flat history: every day from 1 April 2025 to asOf, one row per shop. Flat means the projection is easy to know.
function input(asOf: string, perDay: Record<string, number> = { [DOLMEN]: 1000, [OCEAN]: 500 }): ProjectionInput {
  const shopDay: ProjectionInput["shopDay"] = [];
  for (let d = "2025-04-01"; d <= asOf; d = addDays(d, 1)) {
    for (const [loc, s] of Object.entries(perDay)) shopDay.push({ d, loc, s, ret: 0, u: 10, rtu: 0 });
    shopDay.push({ d, loc: CLOSED, s: 99999, ret: 0, u: 1, rtu: 0 });
  }
  return {
    asOf,
    generated: "2026-12-15 09:00",
    storeMap: { [DOLMEN]: "Dolmen Mall", [OCEAN]: "Ocean Mall", [CLOSED]: "Bahadurabad" },
    targetMonths: {},
    shopDay,
    stock: null,
    ecomDaily: [],
    ecomMonthly: null,
    progress: null,
    scenarios: [],
    log: { note: "test", snapshots: {} },
  };
}

describe("Eid calendar", () => {
  const cal = eidCalendar();
  it("places the 2027 Eid-ul-Fitr shopping fortnight and the shut days", () => {
    expect(cal["2027-03-09"]).toBe("fitr_peak");
    expect(cal["2027-02-23"]).toBe("fitr_peak");
    expect(cal["2027-03-10"]).toBe("fitr_eid");
    expect(cal["2027-03-12"]).toBe("fitr_eid");
    expect(cal["2027-03-13"]).toBeUndefined();
  });
  it("places the Ramadan trough and Eid-ul-Adha", () => {
    expect(cal["2027-02-08"]).toBe("ramadan_trough");
    expect(cal["2027-05-17"]).toBe("adha_eid");
    expect(cal["2026-03-21"]).toBe("fitr_eid");
  });
});

describe("buildProjection", () => {
  it("projects a flat shop at its daily rate times the days in the month, with no Eid in January", () => {
    const { out } = buildProjection(input("2026-12-04"));
    const network = out.network as { months: Record<string, { rec: number; low: number; high: number }> };
    const jan = network.months["2027-01"];
    // Dolmen 1000 a day + Ocean 500 a day, 31 days.
    expect(jan.rec).toBeCloseTo(46500, -2);
    expect(jan.low).toBeLessThan(jan.rec);
    expect(jan.high).toBeGreaterThan(jan.rec);
  });

  it("leaves out the closed shop", () => {
    const { out } = buildProjection(input("2026-12-04"));
    const codes = (out.stores as { code: string }[]).map((s) => s.code);
    expect(codes).not.toContain(CLOSED);
    expect(codes.sort()).toEqual([DOLMEN, OCEAN].sort());
  });

  it("runs from the month after the last complete month to the June 2027 horizon", () => {
    // 4 December: November is the last complete month, so the projection starts with December (as the old tool did).
    const { out } = buildProjection(input("2026-12-04"));
    const months = Object.keys((out.network as { months: object }).months);
    expect(months[0]).toBe("2026-12");
    expect(months[months.length - 1]).toBe("2027-06");
  });

  it("does not freeze before the 15th", () => {
    const { out, log } = buildProjection(input("2026-12-04"));
    expect(log.snapshots["2027-01"]).toBeUndefined();
    expect(out.frozen_now).toBe(false);
  });

  it("freezes next month on the 15th, and the proposal then uses the frozen numbers", () => {
    const { out, log } = buildProjection(input("2026-12-15"));
    const snap = log.snapshots["2027-01"];
    expect(snap).toBeDefined();
    expect(snap.taken_on).toBe("2026-12-15");
    expect(snap.network.rec).toBeCloseTo(46500, -2);
    expect(out.frozen_now).toBe(true);
    const proposal = out.proposal as { month: string; frozen: boolean; tiers: { rec: { network: number } } };
    expect(proposal.month).toBe("2027-01");
    expect(proposal.frozen).toBe(true);
    expect(proposal.tiers.rec.network).toBeCloseTo(46500, -2);
  });

  it("keeps an existing frozen snapshot and does not overwrite it", () => {
    const first = buildProjection(input("2026-12-15")).log;
    first.snapshots["2027-01"].network.rec = 1;
    const again = buildProjection({ ...input("2026-12-20"), log: first }).log;
    expect(again.snapshots["2027-01"].network.rec).toBe(1);
    expect(again.snapshots["2027-01"].taken_on).toBe("2026-12-15");
  });

  it("returns no e-com projection when there is too little history", () => {
    const { out } = buildProjection(input("2026-12-04"));
    expect(out.ecom).toBeNull();
  });
});
