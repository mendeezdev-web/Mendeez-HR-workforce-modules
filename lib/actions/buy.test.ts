import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PoDraftsDoc } from "@/lib/types";

// The open-to-buy as a limit, through the real actions, with the settings documents in memory: who may do what, two
// people saving at once, and that Ata's private amount reaches nobody else.

const h = vi.hoisted(() => ({ me: "", store: new Map<string, { value: unknown; updated_at: string }>(), history: [] as string[], down: "", together: 0 }));
const ATA = "ata@mendeez.com";
const PLANNER = "planner@example.com";
const TECH = "techmaster@mendeez.com";
const READER = "reader@example.com";
const AMOUNT = 234_567;

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`to ${decodeURIComponent(url)}`);
  },
}));
vi.mock("@/lib/session", () => ({ requireUser: async () => h.me }));
vi.mock("@/lib/access-store", () => ({
  usersSnapshot: () => [[ATA, "techmaster"], [PLANNER, "manager"], ["planner2@example.com", "manager"], [TECH, "techmaster"], [READER, "head_read"]].map(([email, role]) => ({ email, full_name: email.split("@")[0], role, shop_code: null, active: true })),
  refreshAccess: async () => {},
  isSignInAllowed: () => true,
}));
vi.mock("@/lib/live/config-history", () => ({ recordConfigChange: async (e: { key: string }) => h.history.push(e.key) > 0 }));
vi.mock("@/lib/live/planning-buy", () => ({
  getBuyRow: async (category: string) => ({ category, cls: "fashion", lead: 1, policy: 1, perMonth: 100, seasonSales: 0, pieces: 0, onOrder: 0, moq: 0, curve: [], costEach: 1000 }),
}));
vi.mock("@/lib/live/app-config", () => {
  let n = 0;
  let waiting: (() => void)[] = [];
  return {
    readAppConfigRow: async (key: string) => {
      if (h.down === key) throw new Error("read failed");
      const row = structuredClone(h.store.get(key) ?? null);
      // two saves that both read before either writes
      if (h.together && key === "po_drafts") {
        await new Promise<void>((go) => {
          waiting.push(go);
          if (waiting.length === h.together) {
            waiting.forEach((f) => f());
            waiting = [];
          }
        });
      }
      return row;
    },
    writeAppConfigIf: async (key: string, value: unknown, _by: string, seen: string | null) => {
      if ((h.store.get(key)?.updated_at ?? null) !== seen) return false;
      h.store.set(key, { value: structuredClone(value), updated_at: String(++n) });
      return true;
    },
  };
});

const act = await import("@/lib/actions/buy");
const { buyAsksForAta, getBuyDesk } = await import("@/lib/live/buy-limits");
const { BuyDrafts } = await import("@/app/planning/_buy-builder");
const { BuyAsks } = await import("@/app/ceo/_buy-asks");
const { pktToday } = await import("@/lib/services/dates");
const { CONFIG_KEYS } = await import("@/lib/constants");

const as = (me: string, fn: (f: FormData) => Promise<unknown>, fields: Record<string, string>) => {
  h.me = me;
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return fn(f).then(() => "returned", (e: Error) => e.message);
};
/** every piece costs Rs 1,000 */
const add = (me: string, cat: string, pcs: number, reason = "", supplier = "Mill A") => as(me, act.addBuyLine, { cat, pcs: String(pcs), supplier, reason });
const drafts = () => (h.store.get("po_drafts")?.value as PoDraftsDoc | undefined)?.drafts ?? [];
const committed = () => drafts().reduce((a, d) => a + d.cost, 0);
const ceiling = (amount: number | null, month = pktToday().slice(0, 7)) => h.store.set("buy_policy", { value: { open_to_buy_pkr: amount, open_to_buy_month: month }, updated_at: "p" });
const page = async (email: string) => renderToStaticMarkup(BuyDrafts({ desk: await getBuyDesk(email), email, keep: {}, canWrite: true, flag: {} }));

beforeEach(() => {
  h.store.clear();
  h.history.length = 0;
  Object.assign(h, { down: "", together: 0 });
  vi.stubEnv("LOGIN_EMAIL", "owner@example.com");
  ceiling(1_000_000);
});

describe("the open-to-buy on the server", () => {
  it("saves up to the ceiling, refuses above it, and asks Ata when a reason is written", async () => {
    expect(await add(PLANNER, "Shirts", 1000)).toContain("ok=Mill A");
    expect(await add(PLANNER, "Polos", 1)).toContain("e=over");
    expect(await add(PLANNER, "Polos", 1, "Eid stock is late")).toContain("ok=asked");
    expect(committed()).toBe(1_000_000);
    const { list } = await buyAsksForAta();
    const ceo = async (me: string) => renderToStaticMarkup(await BuyAsks({ email: me }));
    expect(await ceo(ATA)).toMatch(/Buying orders for your approval \(1\).*Reason: Eid stock is late.*Rs 1,000 over the open-to-buy of Rs 1,000,000/);
    expect(await ceo(TECH)).toBe("");
    const decide = (me: string) => as(me, act.decideBuyAsk, { id: list[0].ask.id, decision: "approved", seen: list[0].effect!.print });
    expect(await decide(PLANNER)).toContain("/planning?view=buy&e=ata");
    expect(await decide(TECH)).toContain("e=ata");
    expect(committed()).toBe(1_000_000);
    expect(await decide(ATA)).toContain("/ceo?buy=approved");
    expect(committed()).toBe(1_001_000);
    expect((await buyAsksForAta()).list).toEqual([]);
  });
  it("two people saving at once do not both slip under it", async () => {
    await add(PLANNER, "Shirts", 400);
    h.together = 2;
    const f = (cat: string, supplier: string) => {
      const form = new FormData();
      for (const [k, v] of Object.entries({ cat, pcs: "600", supplier })) form.set(k, v);
      return act.addBuyLine(form).then(() => "", (e: Error) => e.message);
    };
    const got = await Promise.all([f("Polos", "Mill B"), f("Caps", "Mill C")]);
    h.together = 0;
    expect(got.filter((r) => r.includes("ok="))).toHaveLength(1);
    expect(got.filter((r) => r.includes("e=changed"))).toHaveLength(1);
    expect(committed()).toBe(1_000_000);
    expect(await add("planner2@example.com", "Caps", 600, "", "Mill C")).toContain("e=over");
  });
  it("no ceiling for this month: no limit, and the page says so", async () => {
    ceiling(5, "2026-01");
    expect(await add(PLANNER, "Shirts", 9000)).toContain("ok=Mill A");
    const html = await page(PLANNER);
    expect(html).toContain("so there is no buying limit now");
    expect(html).toContain("was for January 2026");
    ceiling(5);
    expect(await page(PLANNER)).not.toContain("no buying limit");
  });
  it("a limit that cannot be read saves nothing", async () => {
    for (const key of ["buy_policy", "buy_send_limit"]) {
      h.down = key;
      expect(await add(PLANNER, "Shirts", 1)).toContain("e=save");
      await expect(getBuyDesk(PLANNER)).rejects.toThrow();
    }
    expect(drafts()).toEqual([]);
  });
  it("a role that only looks is refused everywhere", async () => {
    for (const fn of [act.addBuyLine, act.askSendBuy, act.withdrawBuyAsk, act.decideBuyAsk, act.setSendLimit, act.setBuyStatus]) expect(await as(READER, fn, { cat: "Shirts" })).toContain("/read-only");
    expect(h.store.has("po_drafts")).toBe(false);
  });
});

describe("Ata's private amount", () => {
  it("is set by Ata only, recorded, and is not on the settings page", async () => {
    for (const me of [PLANNER, TECH]) expect(await as(me, act.setSendLimit, { amount: "1" })).toContain("e=policy");
    expect(await as(ATA, act.setSendLimit, { amount: "ten" })).toContain("e=amount");
    expect(h.store.has("buy_send_limit")).toBe(false);
    expect(await as(ATA, act.setSendLimit, { amount: "234,567" })).toContain("ok=send-limit");
    expect(h.store.get("buy_send_limit")?.value).toEqual({ amount: AMOUNT });
    expect(await as(ATA, act.setSendLimit, { amount: "" })).toContain("ok=send-limit");
    expect(h.store.get("buy_send_limit")?.value).toEqual({ amount: null });
    expect(h.history).toEqual(["buy_send_limit", "buy_send_limit"]);
    expect(CONFIG_KEYS.map((c) => c.key as string)).not.toContain("buy_send_limit");
  });
  it("other people see that an order needs Ata, never the amount", async () => {
    await as(ATA, act.setSendLimit, { amount: String(AMOUNT) });
    await add(PLANNER, "Shirts", 300);
    const FIGURE = /234,?567/;
    for (const me of [PLANNER, TECH, READER]) {
      const desk = await getBuyDesk(me);
      expect("sendLimit" in desk).toBe(false);
      expect(JSON.stringify(desk) + (await page(me))).not.toMatch(FIGURE);
      expect(await page(me)).toContain("Needs Ata");
    }
    const refused = await as(PLANNER, act.setBuyStatus, { id: "PD-0001", status: "sent" });
    expect(refused).toContain("e=needs-ata");
    expect(refused).not.toMatch(FIGURE);
    expect(await as(PLANNER, act.askSendBuy, { id: "PD-0001", reason: "Eid stock is late" })).toContain("ok=asked");
    expect(JSON.stringify(h.store.get("po_drafts"))).not.toMatch(FIGURE);
    expect(await page(ATA)).toMatch(FIGURE);
    const { list } = await buyAsksForAta();
    await as(ATA, act.decideBuyAsk, { id: list[0].ask.id, decision: "approved", seen: list[0].effect!.print });
    expect(await as(PLANNER, act.setBuyStatus, { id: "PD-0001", status: "sent" })).toContain("ok=PD-0001 sent");
  });
});
