import { describe, expect, it } from "vitest";
import { checkLine, runChecks, type TieInputs } from "@/lib/finance/tie-out";
import type { TieCheck } from "@/lib/types";

// The 12 checks on made-up feeds that agree, then with one figure moved at a time.
const TODAY = "2026-12-29";
const AT = "2026-12-29 06:45";
const OCEAN = "00100010003";
const DHA = "00100010001";

// Yesterday: Ocean 100,000 and DHA 50,000 in the shops, 5,000 of GiftKarte bills at Ocean, 200,000 online.
// The month: the 1st had the same again.
const DAYS = ["2026-12-01", "2026-12-28"];
const SHOP: Record<string, number> = { [OCEAN]: 100_000, [DHA]: 50_000 };

function feeds(): TieInputs {
  const stores = (times: number) => [
    ...Object.entries(SHOP).map(([location, sales]) => ({ location, channel: "retail", sales: (sales + (location === OCEAN ? 5_000 : 0)) * times })),
    { location: "00100010019", channel: "ecom", sales: 200_000 * times },
  ];
  return {
    today: { generated: AT, daily: DAYS.flatMap((d) => [{ d, ch: "retail", bills: 1, sales: 155_000 }, { d, ch: "ecom", bills: 1, sales: 200_000 }]) },
    planning: { generated: AT, rows: DAYS.map((date) => ({ date, units: 1, net_sales: 355_000, net_ecom: 200_000, discount_pkr: 0, discount_pct: 0 })) },
    retail: { generated: AT, shop_day: DAYS.flatMap((d) => Object.entries(SHOP).map(([loc, v]) => ({ d, loc, s: v + 1_000, ret: 1_000 }))) },
    till: { generated: AT, shops: Object.entries(SHOP).map(([code, net]) => ({ code, days: DAYS.map((d) => ({ d, pos: { net } })) })) },
    targets: { generated: AT, month: "2026-12", retail_mtd: 300_000, ecom: { mtd: 400_000 }, stores: Object.entries(SHOP).map(([code, v]) => ({ code, mtd: v * 2 })) },
    commission: { generated: AT, month: "2026-12", managers: Object.entries(SHOP).map(([store_code, v]) => ({ store_code, shop_net: v * 2 })) },
    salesDay: { generated: AT, period: { start: "2026-12-28", end: "2026-12-28" }, stores: stores(1) },
    salesMonth: { generated: AT, period: { start: "2026-12-01", end: "2026-12-28" }, stores: stores(2) },
    gift: { generated: AT, lines: DAYS.map((d) => ({ d, shop: OCEAN, net: 5_000 })) },
  } as unknown as TieInputs;
}
type Loose = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const run = (change?: (f: Loose) => void, today = TODAY) => {
  const f = feeds();
  change?.(f as Loose);
  return Object.fromEntries(runChecks(f, today).checks.map((c) => [c.id, c])) as Record<string, TieCheck>;
};
const not = (r: Record<string, TieCheck>, status: string) => Object.values(r).filter((c) => c.status === status).map((c) => c.id).sort();

/** For each check: a change to the feed on one side that only its own figure can show, and the feed whose loss skips it. */
const CASES: [id: string, move: (f: Loose) => void, lose: string][] = [
  ["retail_y_rd_sc", (f) => (f.till.shops[0].days[1].pos.net += 9_000), "till"],
  ["retail_m_rd_sc", (f) => (f.till.shops[0].days[0].pos.net += 9_000), "till"],
  ["retail_m_rd_tp", (f) => (f.targets.stores[0].mtd += 9_000), "targets"],
  ["retail_m_tp_cv", (f) => (f.commission.managers[0].shop_net += 9_000), "commission"],
  ["retail_y_pd_rd", (f) => (f.planning.rows[1].net_sales += 9_000), "planning"],
  ["retail_m_pd_rd", (f) => (f.planning.rows[0].net_sales += 9_000), "planning"],
  ["ecom_y_pd_ec", (f) => (f.planning.rows[1].net_ecom += 9_000), "planning"],
  ["ecom_m_pd_tp", (f) => (f.targets.ecom.mtd += 9_000), "targets"],
  ["all_y_fb_pd", (f) => (f.today.daily[2].sales += 9_000), "today"],
  ["all_m_fb_pd", (f) => (f.today.daily[0].sales += 9_000), "today"],
  ["all_y_fb_fd", (f) => (f.salesDay.stores[0].sales += 9_000), "salesDay"],
  ["retail_m_fd_rd", (f) => (f.salesMonth.stores[0].sales += 9_000), "salesMonth"],
];

describe("the 12 checks", () => {
  it("all agree on feeds that agree, GiftKarte bills added back", () => {
    const r = run();
    expect(Object.keys(r)).toHaveLength(12);
    expect(not(r, "ok")).toHaveLength(12);
    expect(r.retail_y_pd_rd).toMatchObject({ left: { value: 155_000 }, right: { value: 155_000 }, gift: 5_000, diff: 0 });
  });

  it.each(CASES)("%s: green, red, and skipped without its feed", (id, move, lose) => {
    expect(run()[id].status).toBe("ok");
    const red = run(move)[id];
    expect(red.status).toBe("red");
    expect(Math.abs(red.diff!)).toBe(9_000);
    const gone = run((f) => (f[lose] = null))[id];
    expect(gone).toMatchObject({ status: "skipped", diff: null });
    expect(gone.note).toContain("could not be read");
  });

  it("a difference on one feed is red only where that feed is compared", () => {
    expect(not(run((f) => (f.commission.managers[0].shop_net += 9_000)), "red")).toEqual(["retail_m_tp_cv"]);
  });
});

describe("the limit", () => {
  it("Rs 2,000 is inside, Rs 2,001 is not", () => {
    expect(run((f) => (f.commission.managers[1].shop_net += 2_000)).retail_m_tp_cv.status).toBe("ok");
    expect(run((f) => (f.commission.managers[1].shop_net += 2_001)).retail_m_tp_cv.status).toBe("red");
  });
  it("0.3% takes over on a large figure", () => {
    const big = (extra: number) => run((f) => { f.targets.ecom.mtd = 1_000_000; f.planning.rows[0].net_ecom = 800_000 - extra; f.planning.rows[0].net_sales = 955_000 - extra; });
    expect(big(2_900).ecom_m_pd_tp.status).toBe("ok");
    expect(big(3_100).ecom_m_pd_tp.status).toBe("red");
  });
  it("two shops that cancel out in the total are still red, and both are named", () => {
    const c = run((f) => { f.commission.managers[0].shop_net += 9_000; f.commission.managers[1].shop_net -= 9_000; }).retail_m_tp_cv;
    expect(c).toMatchObject({ status: "red", diff: 0 });
    expect(c.shops.map((s) => s.name).sort()).toEqual(["DHA Cricket Stadium", "Ocean Mall"]);
  });
  it("a shop one feed does not carry is left out, as in the old tool", () => {
    const c = run((f) => f.commission.managers.pop()).retail_m_tp_cv;
    expect(c).toMatchObject({ status: "ok", left: { value: 200_000 }, right: { value: 200_000 } });
  });
});

describe("GiftKarte bills", () => {
  it("without them planning and retail differ by exactly those bills", () => {
    const c = run((f) => (f.gift.lines = [])).retail_y_pd_rd;
    expect(c).toMatchObject({ status: "red", diff: 5_000, gift: 0 });
  });
  it("are added shop by shop, to the right shop", () => {
    const c = run((f) => f.gift.lines.forEach((l: Loose) => (l.shop = DHA))).retail_m_fd_rd;
    expect(c.status).toBe("red");
    expect(c.shops).toHaveLength(2);
  });
  it.each([["not read", (f: Loose) => (f.gift = null)], ["an older copy without bills", (f: Loose) => delete f.gift.lines], ["read yesterday", (f: Loose) => (f.gift.generated = "2026-12-28 23:50")]])("%s: the three checks that need them are skipped", (_n, change) => {
    expect(not(run(change), "skipped")).toEqual(["retail_m_fd_rd", "retail_m_pd_rd", "retail_y_pd_rd"]);
  });
});

describe("the same run", () => {
  const apart = (at: string) => run((f) => { f.commission.generated = at; f.commission.managers[0].shop_net += 9_000; }).retail_m_tp_cv;
  it("45 minutes apart is red, 46 is amber and says why", () => {
    expect(apart("2026-12-29 06:00").status).toBe("red");
    expect(apart("2026-12-29 05:59")).toMatchObject({ status: "amber" });
    expect(apart("2026-12-29 05:59").note).toContain("06:45 and 05:59");
  });
  it("feeds that agree stay green however far apart they were read", () => {
    expect(run((f) => (f.commission.generated = "2026-12-29 00:01")).retail_m_tp_cv.status).toBe("ok");
  });
  it("a feed read before midnight does not hold all of yesterday: skipped, not red", () => {
    const c = run((f) => (f.till.generated = "2026-12-28 23:58")).retail_y_rd_sc;
    expect(c).toMatchObject({ status: "skipped" });
    expect(c.note).toContain("before yesterday was over");
  });
});

describe("periods", () => {
  it("a day with no online order has no figure, so the online check is skipped", () => {
    const r = run((f) => (f.today.daily = f.today.daily.filter((x: Loose) => !(x.ch === "ecom" && x.d === "2026-12-28"))));
    expect(r.ecom_y_pd_ec.status).toBe("skipped");
  });
  it("on the 1st the targets are on the new month, so they are skipped", () => {
    const r = run((f) => {
      for (const k of Object.keys(f)) f[k].generated = "2027-01-01 06:45";
      f.targets.month = f.commission.month = "2027-01";
      f.salesMonth.period = { start: "2026-12-01", end: "2026-12-31" };
    }, "2027-01-01");
    expect(r.retail_m_rd_tp.status).toBe("skipped");
    expect(r.retail_m_tp_cv.status).toBe("skipped");
    expect(r.retail_m_fd_rd.status).toBe("ok");
  });
  it("a planning copy from before the split cannot be compared by channel", () => {
    const r = run((f) => f.planning.rows.forEach((x: Loose) => delete x.net_ecom));
    expect(not(r, "skipped")).toEqual(["ecom_m_pd_tp", "ecom_y_pd_ec", "retail_m_pd_rd", "retail_y_pd_rd"]);
    expect(r.all_y_fb_pd.status).toBe("ok");
  });
});

it("says both figures in plain words", () => {
  const c = run((f) => (f.till.shops[0].days[1].pos.net += 9_000)).retail_y_rd_sc;
  expect(checkLine(c)).toBe("Shops yesterday: retail screens and shop tills. Retail screens Rs 150,000, Shop tills Rs 159,000: Rs 9,000 apart. Largest gap: Ocean Mall, Rs 100,000 against Rs 109,000.");
});
