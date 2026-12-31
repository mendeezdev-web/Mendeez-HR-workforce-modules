import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TargetsDoc } from "@/lib/types";

// The two proofs asked for: a target saved by the retail head changes neither the commission feed nor the promotion on
// the 1st, and a tech login cannot approve. The real actions and the real commission feed run against an in-memory
// targets document and made-up sales. Nothing here reaches Supabase or GTech.

const SHOP = "00100010001";
const ATA = "ata@mendeez.com";
const TECH = "techmaster@mendeez.com";
const RETAIL = "retail-head@example.com";

const s = vi.hoisted(() => ({ me: "", docs: {} as Record<string, { value: unknown; updated_at: string }>, writes: 0 }));

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock("@/lib/access", () => ({
  requireModule: async () => s.me,
  requireFinanceWrite: async () => s.me,
  canOpen: (email: string, id: string) => id !== "ceo" || email !== "retail-head@example.com",
  person: (email: string) => ({ role: email === "retail-head@example.com" ? "retail" : "techmaster" }),
  shopLock: () => "",
}));
vi.mock("@/lib/session", () => ({ requireUser: async () => s.me }));
vi.mock("@/lib/access-shops", () => ({ scopedCodes: async () => null, canSeeShop: async () => true }));
vi.mock("@/lib/live/app-config", () => ({
  readAppConfig: async (key: string) => (s.docs[key] ? structuredClone(s.docs[key].value) : null),
  readAppConfigRow: async (key: string) => (s.docs[key] ? { ...structuredClone(s.docs[key]), updated_by: null } : null),
  writeAppConfigIf: async (key: string, value: unknown, _by: string, seen: string | null) => {
    if ((s.docs[key]?.updated_at ?? null) !== seen) return false;
    s.writes++;
    s.docs[key] = { value: structuredClone(value), updated_at: `v${s.writes}` };
    return true;
  },
}));
vi.mock("@/lib/live/config-history", () => ({ recordConfigChange: async () => true }));
vi.mock("@/lib/services/cache", () => ({ cached: (_k: string, _t: number, fn: () => unknown) => fn(), invalidate: () => {}, invalidatePrefix: () => {} }));
vi.mock("@/lib/live/retail-roster", () => ({ forgetRoster: () => {} }));
vi.mock("@/lib/live/outlet", () => ({ clearOutlet: () => {} }));
vi.mock("@/lib/live/projection-live", () => ({ getLiveProjection: async () => null }));
vi.mock("@/lib/live/retail-people-feed", () => ({ getRetailPeople: async () => ({ people: [] }) }));
vi.mock("@/lib/records/roster", () => ({ listRosterMonths: async () => ({ "2026-12": { shops: { "00100010001": { manager: null, staff: ["x"] } } } }) }));
vi.mock("@/lib/api/gtech", () => ({
  getPool: async () => ({}),
  gtechBatch: async () => [[{ code: "x", net: 950_000, bills: 100, units: 200 }], [], [], [], [{ loc: "00100010001", net: 950_000 }]],
}));

const { saveMonthTargets } = await import("./month-targets");
const { saveOutletTarget } = await import("./outlets");
const { saveBoardPlan } = await import("./board-plan");
const { approvePlan, approveSetMonth, decideProposal } = await import("./ceo-targets");
const { getCommissionV2 } = await import("@/lib/live/commission-feed");
const { planPromotion } = await import("@/lib/cron/promote-month");
const { proposalPrint } = await import("@/lib/projection/plan");

const month = (target: number, more: Record<string, unknown> = {}) => ({
  status: "active",
  approved: true,
  approved_by: ATA,
  retail: { total: target, stores: [{ code: SHOP, name: "DHA", target, staff_count: 1, staff: [{ code: "x", name: "X", t100: target }] }] },
  ecom: { target: 500 },
  ...more,
});
const targets = () => s.docs.targets.value as TargetsDoc;
const run = async (action: (f: FormData) => Promise<unknown>, fields: Record<string, string>) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return action(form).then(() => "", (e: Error) => e.message);
};
// what the pay feed says, without the time it was read
const pay = async () => ({ ...(await getCommissionV2()), generated: "" });
const promotion = () => planPromotion(targets() as never, "2027-01", "2027-01-01 00:10");

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-29T07:00:00Z"), toFake: ["Date"] });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  s.me = RETAIL;
  s.writes = 0;
  s.docs = {
    targets: {
      updated_at: "v0",
      value: {
        store_map: { [SHOP]: "DHA" },
        commission_v2: { base_tiers: [{ min_achievement_pct: 90, amount: 5000 }, { min_achievement_pct: 100, amount: 9000 }], manager: { size_bands: [] }, cash_reward: { slabs: [] } },
        months: { "2026-12": month(1_000_000) },
      },
    },
  };
});

describe("a target saved by the retail head", () => {
  it("changes neither the commission feed nor the promotion on the 1st", async () => {
    const before = await pay();
    expect(before.staff.find((p) => p.code === "x")).toMatchObject({ target: 1_000_000, head_office: 5000 });
    const months = structuredClone(targets().months);
    const promoted = promotion();

    // lower targets would pay more at once: 950,000 sold against 900,000 is the top rung
    expect(await run(saveMonthTargets, { month: "2026-12", [`store.${SHOP}`]: "900000", ecom: "400", note: "Slow month" })).toContain("ok=proposed");
    expect(await run(saveMonthTargets, { month: "2027-01", [`store.${SHOP}`]: "800000", note: "January" })).toContain("ok=proposed");
    expect(await run(saveOutletTarget, { shop: SHOP, month: "2026-12", target: "850000", note: "Road works" })).toContain("ok=proposed");

    expect(targets().months).toEqual(months);
    expect(await pay()).toEqual(before);
    expect(promotion()).toEqual(promoted);
    expect(promoted.action).toBe("none");
    expect(targets().proposed!["2026-12"]).toMatchObject({ by: RETAIL, reason: "Road works", stores: { [SHOP]: { target: 850_000 } }, ecom: { target: 400 } });
  });

  it("needs a reason", async () => {
    expect(await run(saveMonthTargets, { month: "2026-12", [`store.${SHOP}`]: "900000" })).toContain("e=reason");
    expect(await run(saveOutletTarget, { shop: SHOP, month: "2026-12", target: "900000", note: "  " })).toContain("e=reason");
    expect(s.writes).toBe(0);
  });

  it("counts once Ata approves exactly the numbers Ata saw", async () => {
    await run(saveMonthTargets, { month: "2026-12", [`store.${SHOP}`]: "900000", note: "Slow month" });
    const seen = proposalPrint(targets().proposed!["2026-12"]);
    s.me = ATA;
    expect(await run(decideProposal, { period: "2026-12", answer: "approve", seen: `${SHOP}:1|ecom:` })).toContain("e=changed");
    expect((await pay()).staff[0].head_office).toBe(5000);
    expect(await run(decideProposal, { period: "2026-12", answer: "approve", seen })).toContain("ok=2026-12");
    expect((await pay()).staff[0]).toMatchObject({ target: 900_000, head_office: 9000 });
    expect(targets().months!["2026-12"]).toMatchObject({ approved: true, approved_by: ATA });
    expect(targets().proposed).toEqual({});
  });
});

describe("the company total Shoaib enters", () => {
  it("changes no target, no pay and nothing the job on the 1st does", async () => {
    s.me = "finance1@mendeez.com";
    const [doc, paid, promoted] = [structuredClone(targets()), await pay(), promotion()];
    expect(await run(saveBoardPlan, { seen: "", "total.2026-12": "90000000", "total.2027-01": "80000000" })).toContain("ok=1");
    expect(targets()).toEqual(doc);
    expect(await pay()).toEqual(paid);
    expect(promotion()).toEqual(promoted);
  });
});

describe("a tech login", () => {
  it("cannot approve, on any of the screens", async () => {
    await run(saveMonthTargets, { month: "2027-01", [`store.${SHOP}`]: "800000", note: "January" });
    const seen = proposalPrint(targets().proposed!["2027-01"]);
    (targets().months as Record<string, unknown>)["2027-02"] = month(700_000, { status: "proposed", approved: false, set_by: RETAIL });
    const months = structuredClone(targets().months);
    const writes = s.writes;
    s.me = TECH;
    expect(await run(decideProposal, { period: "2027-01", answer: "approve", seen })).toContain("e=not-ata");
    expect(await run(decideProposal, { period: "2027-01", answer: "no", seen })).toContain("e=not-ata");
    expect(await run(approveSetMonth, { period: "2027-02", total: "700000" })).toContain("e=not-ata");
    expect(await run(approvePlan, { period: "2027-01", tier: "rec" })).toContain("e=not-ata");
    expect(s.writes).toBe(writes);
    // its own typed numbers wait for Ata like anybody else's
    expect(await run(saveOutletTarget, { shop: SHOP, month: "2026-12", target: "1", note: "test" })).toContain("ok=proposed");
    expect(await run(saveMonthTargets, { month: "2026-12", [`store.${SHOP}`]: "2", note: "test" })).toContain("ok=proposed");
    expect(targets().months).toEqual(months);
  });
});

describe("Ata", () => {
  it("sets a target at once, and one shop typed on My Outlet does not approve a whole month", async () => {
    s.me = ATA;
    expect(await run(saveOutletTarget, { shop: SHOP, month: "2026-12", target: "900000" })).not.toContain("e=");
    expect((await pay()).staff[0].target).toBe(900_000);
    expect(await run(saveOutletTarget, { shop: SHOP, month: "2027-01", target: "900000" })).toContain("e=whole");
    expect(targets().months!["2027-01"]).toBeUndefined();
  });
});

describe("a month that starts without an approval", () => {
  it("shows its own sales with the target pending and pays nothing against a target", async () => {
    vi.setSystemTime(new Date("2027-01-10T07:00:00Z"));
    const feed = await pay();
    expect(feed).toMatchObject({ month: "2027-01", target_pending: true, totals: { head_office: 0, manager_pay: 0 } });
    expect(feed.staff.find((p) => p.code === "x")).toMatchObject({ target: 0, net: 950_000, head_office: 0 });
  });
});
