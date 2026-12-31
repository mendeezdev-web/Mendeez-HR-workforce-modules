import { beforeEach, describe, expect, it, vi } from "vitest";

// The daily run end to end, with made-up feeds, a made-up GitHub and an in-memory table with the unique key of migration
// 0031. No real service is called.
type Row = Record<string, unknown> & { line_key: string };
const table: Row[] = [];
const state = { dbError: "", files: {} as Record<string, unknown>, github: 200 };
const queued: { type: string; key: string; body: string }[] = [];
const asked: { url: string; method: string; auth: string }[] = [];

const AT = "2026-12-29 06:45";
const DAY = "2026-12-28";
const OCEAN = "00100010003";
const feed = { till: 100_000 };

vi.mock("@/lib/services/cache", async (real) => ({ ...(await real<object>()), rebuildFeeds: (_ms: number, read: () => unknown) => read() }));
vi.mock("@/lib/live/finance-today", () => ({ getFinanceToday: async () => ({ generated: AT, daily: [{ d: DAY, ch: "retail", bills: 1, sales: 100_000 }, { d: DAY, ch: "ecom", bills: 1, sales: 50_000 }] }) }));
vi.mock("@/lib/live/retail-daily", () => ({ getRetailDaily: async () => ({ generated: AT, shop_day: [{ d: DAY, loc: OCEAN, s: 100_000, ret: 0 }] }) }));
vi.mock("@/lib/live/shop-cash-feed", () => ({ getShopCash: async () => ({ generated: AT, shops: [{ code: OCEAN, days: [{ d: DAY, pos: { net: feed.till } }] }] }) }));
const down = async () => {
  throw new Error("GTech is down");
};
vi.mock("@/lib/live/commission-feed", () => ({ getCommissionV2: down }));
vi.mock("@/lib/live/finance-giftkarte", () => ({ getGiftkarte: down }));
vi.mock("@/lib/live/finance-sales", () => ({ getFinanceSales: down }));
vi.mock("@/lib/live/planning-reports-feed", () => ({ getDailySalesFeed: down }));
vi.mock("@/lib/live/target-progress", () => ({ getTargetProgress: down }));
vi.mock("@/lib/whatsapp/outbox", () => ({
  queueWhatsApp: async (m: { type: string; key: string; body: string }) => {
    if (queued.some((x) => x.type === m.type && x.key === m.key)) return "repeat";
    queued.push(m);
    return "preview";
  },
}));
vi.mock("@/lib/api/db", () => {
  class DbError extends Error {}
  return {
    DbError,
    dbSelect: async () => table,
    dbInsertIgnore: async (_t: string, rows: Row[], key: string) => {
      if (state.dbError) throw new DbError(state.dbError);
      expect(key).toBe("line_key");
      const fresh = rows.filter((r) => !table.some((x) => x.line_key === r.line_key));
      table.push(...fresh);
      return fresh;
    },
  };
});

const { runTieOut } = await import("@/lib/cron/tie-out");
const { GET } = await import("@/app/api/cron/tie-out/route");
const call = (path = "", secret = "s3cret") => GET(new Request(`https://x.test/api/cron/tie-out${path}`, { headers: { authorization: `Bearer ${secret}` } }));

beforeEach(() => {
  table.length = queued.length = asked.length = 0;
  feed.till = 100_000;
  state.dbError = "";
  state.github = 200;
  state.files = {
    "retail_daily.json": { generated: "2026-12-29 06:02", loc_names: {}, shop_day: [{ d: DAY, loc: OCEAN, s: 100_000, ret: 0 }] },
    "ecom_summary.json": { refreshed_at: "2026-12-29 06:03", daily: [{ d: DAY, revenue: 50_000 }] },
    "finance_daily.json": { refreshed_at: "2026-12-29 06:01", by_store_day: [{ d: DAY, loc: OCEAN, s: 100_000 }, { d: DAY, loc: "00100010019", s: 50_000 }] },
  };
  vi.useFakeTimers({ now: new Date("2026-12-29T01:45:00Z"), toFake: ["Date"] });
  vi.stubEnv("CRON_SECRET", "s3cret");
  vi.stubEnv("OLD_DASHBOARD_READ_TOKEN", "read-only-key");
  vi.stubEnv("GITHUB_PAT", "the-other-key");
  vi.stubEnv("GITHUB_REPO", "owner/old");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    asked.push({ url, method: init.method ?? "GET", auth: (init.headers as Record<string, string>).Authorization });
    if (state.github !== 200) return new Response("no", { status: state.github });
    const file = state.files[url.split("/data/")[1].split("?")[0]];
    return file ? new Response(JSON.stringify(file)) : new Response("", { status: 404 });
  });
});

describe("the daily run", () => {
  it("stores yesterday, every figure the same", async () => {
    const r = await runTieOut();
    expect(r).toMatchObject({ day: DAY, checks: { ok: 2, red: 0, amber: 0, skipped: 10 }, old: { state: "stored", added: 6, same: 6, different: 0, not_compared: 0 } });
    expect(table.every((l) => l.day === DAY)).toBe(true);
  });
  it("running twice the same day adds nothing and sends nothing twice", async () => {
    feed.till = 109_000;
    const first = await runTieOut();
    expect(first.messages).toEqual(["preview", "preview"]);
    const again = await runTieOut();
    expect(again.messages).toEqual(["repeat", "repeat"]);
    expect(again.old.added).toBe(0);
    expect(table).toHaveLength(6);
    expect(queued.map((q) => q.key)).toEqual(["2026-12-29:retail_y_rd_sc", "2026-12-29:retail_m_rd_sc"]);
    expect(queued[0].body).toContain("Retail screens Rs 100,000, Shop tills Rs 109,000: Rs 9,000 apart");
  });
  it("a second run that finds other figures keeps both findings", async () => {
    (state.files["ecom_summary.json"] as { daily: { revenue: number }[] }).daily[0].revenue = 40_000;
    await runTieOut();
    (state.files["ecom_summary.json"] as { daily: { revenue: number }[] }).daily[0].revenue = 50_000;
    expect((await runTieOut()).old.added).toBe(2);
    expect(table.filter((l) => l.item === "online_day").map((l) => [l.status, l.difference])).toEqual([["different", 10_000], ["same", 0]]);
  });
  it("only reads the old repository, with the read-only key", async () => {
    await runTieOut();
    expect(asked).toHaveLength(3);
    for (const a of asked) expect(a).toMatchObject({ method: "GET", auth: "Bearer read-only-key" });
  });
  it("reads with the key of the import screens while there is no read-only key", async () => {
    vi.stubEnv("OLD_DASHBOARD_READ_TOKEN", "");
    expect((await runTieOut()).old).toMatchObject({ state: "stored", same: 6 });
    for (const a of asked) expect(a).toMatchObject({ method: "GET", auth: "Bearer the-other-key" });
  });
  it.each([[404, "is not there"], [401, "GitHub refused the token in OLD_DASHBOARD_READ_TOKEN"]])("GitHub answers %i: the day is stored as not compared", async (status, why) => {
    state.github = status;
    const r = await runTieOut();
    expect(r.old).toMatchObject({ state: "stored", same: 0, not_compared: 6 });
    expect(table[0].why).toContain(why);
  });
  it("a dry run stores and queues nothing", async () => {
    feed.till = 109_000;
    const r = await runTieOut({ dryRun: true });
    expect(r).toMatchObject({ checks: { red: 2 }, messages: [], old: { state: "dry_run", same: 6 } });
    expect([table.length, queued.length]).toEqual([0, 0]);
  });
});

describe("the route", () => {
  it("refuses a call without the secret", async () => {
    expect((await call("", "wrong")).status).toBe(401);
    expect(asked).toHaveLength(0);
  });
  it("without any key it says what is missing and still runs the 12 checks", async () => {
    vi.stubEnv("OLD_DASHBOARD_READ_TOKEN", "");
    vi.stubEnv("GITHUB_PAT", "");
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, checks: { ok: 2 }, old: { state: "not_set_up", missing: ["GITHUB_PAT"] } });
    expect([asked.length, table.length]).toEqual([0, 0]);
  });
  it.each([['app_tieout_lines insert failed (404): {"code":"PGRST205"}', "no_table"], ["app_tieout_lines insert failed (500): x", "failed"]])("a comparison that was not stored is a failed run: %s", async (error, state_) => {
    state.dbError = error;
    const res = await call();
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ ok: false, old: { state: state_ } });
  });
});
