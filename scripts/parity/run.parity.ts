// Feed parity: the old app's feed files (finance-dashboard/data, read from its origin/main) against mendeez-live's live
// feeds, for the same days. Run with `npm run parity`. Read-only on both sides: the old repository is fetched, never
// checked out, and nothing is written to Supabase. The full report goes to .parity/ (gitignored: it holds sales and
// staff pay figures); a one-line summary per comparison is printed.
//
// Old feeds are refreshed at different hours, so only complete days (yesterday and before) are compared, and each
// comparison says which snapshot it used. Set PARITY_OLD_DIR to point at another checkout, PARITY_NO_FETCH=1 to skip the fetch.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { it } from "vitest";
import { compareTable, compareValues, isClean, parityReport, sumBy, type Row, type TableResult } from "@/lib/parity/compare";

const ROOT = path.resolve(__dirname, "..", "..");
const OLD = process.env.PARITY_OLD_DIR || path.resolve(ROOT, "..", "finance-dashboard");

type Result = TableResult | { name: string; error: string };
type Json = Record<string, unknown>;

function oldFile(name: string): Json {
  const text = execFileSync("git", ["-C", OLD, "show", `origin/main:data/${name}.json`], { maxBuffer: 256 * 1024 * 1024, encoding: "utf8" });
  return JSON.parse(text) as Json;
}

const arr = (v: unknown) => (Array.isArray(v) ? (v as Row[]) : []);
const pktToday = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);

async function section(results: Result[], name: string, fn: () => Promise<TableResult | TableResult[]>) {
  try {
    const out = await fn();
    results.push(...(Array.isArray(out) ? out : [out]));
  } catch (e) {
    results.push({ name, error: e instanceof Error ? e.message.slice(0, 200) : String(e) });
  }
}

it("feed parity", async () => {
  process.loadEnvFile(path.join(ROOT, ".env.local"));
  if (!process.env.PARITY_NO_FETCH) execFileSync("git", ["-C", OLD, "fetch", "-q", "origin"]);
  const oldCommit = execFileSync("git", ["-C", OLD, "log", "-1", "--format=%h %ci", "origin/main"], { encoding: "utf8" }).trim();
  const today = pktToday();
  const results: Result[] = [];

  // 1. Retail daily: shop days and staff days.
  await section(results, "Retail daily", async () => {
    const old = oldFile("retail_daily");
    const { getRetailDaily } = await import("@/lib/live/retail-daily");
    const live = await getRetailDaily();
    const liveFrom = live.shop_day[0]?.d ?? today;
    const keep = (r: Row) => String(r.d) < today && String(r.d) >= liveFrom;
    const note = `Old snapshot ${old.generated}. Days ${liveFrom} to yesterday (today is partial in both).`;
    return [
      compareTable("Retail daily: shop days", arr(old.shop_day).filter(keep), (live.shop_day as unknown as Row[]).filter(keep), (r) => `${r.d} ${r.loc}`, ["b", "u", "s", "disc", "ret", "rtb", "rtu", "nc", "rc", "cap"], { note }),
      compareTable("Retail daily: staff days", arr(old.staff_day).filter(keep), (live.staff_day as unknown as Row[]).filter(keep), (r) => `${r.d} ${r.sp} ${r.loc}`, ["b", "u", "s", "disc", "ret", "cap"], { note }),
    ];
  });

  // 2. E-com, Shopify placed orders per day.
  await section(results, "E-com daily (Shopify)", async () => {
    const old = oldFile("ecom_report");
    const { getEcomDaily } = await import("@/lib/live/ecom-report-snapshot");
    const live = await getEcomDaily();
    if (!live) throw new Error("the Shopify pull did not answer");
    const oldRows = arr(old.daily);
    const from = String(oldRows[0]?.d ?? "");
    const keep = (r: Row) => String(r.d) < today && String(r.d) >= from;
    return compareTable("E-com daily (Shopify placed orders)", oldRows.filter(keep), (live.daily as unknown as Row[]).filter(keep), (r) => String(r.d), ["orders", "revenue"], {
      tolerance: 1,
      note: `Old snapshot ${old.refreshed_at}. Revenue within Rs 1 counts as equal (rounding). An order cancelled after the old snapshot shows as a difference.`,
    });
  });

  // 3. Target progress (retail and GTech e-com month to date, per shop).
  await section(results, "Target progress", async () => {
    const old = oldFile("target_progress");
    const { getTargetProgress } = await import("@/lib/live/target-progress");
    const live = await getTargetProgress();
    const oe = (old.ecom ?? {}) as Json;
    const oc = (old.commission ?? {}) as Json;
    const note = `Old snapshot ${old.generated}; both count full days through yesterday.`;
    return [
      compareValues(
        "Target progress: headline",
        {
          month: [old.month as string, live.month],
          days_elapsed: [old.days_elapsed as number, live.days_elapsed],
          retail_target: [old.retail_target as number, live.retail_target],
          retail_mtd: [old.retail_mtd as number, live.retail_mtd],
          retail_proj: [old.retail_proj as number, live.retail_proj],
          ecom_target: [oe.target as number, live.ecom.target],
          ecom_mtd: [oe.mtd as number, live.ecom.mtd],
          ecom_orders_mtd: [oe.orders_mtd as number, live.ecom.orders_mtd],
          ecom_proj: [oe.proj as number, live.ecom.proj],
          bonus_mtd: [oc.bonus_mtd as number, live.commission.bonus_mtd],
          payout_mtd: [oc.payout_mtd as number, live.commission.payout_mtd],
          payout_proj: [oc.payout_proj as number, live.commission.payout_proj],
        },
        { note },
      ),
      compareTable("Target progress: shops", arr(old.stores), live.stores as unknown as Row[], (r) => String(r.code), ["target", "mtd", "bills", "units", "proj"], { note }),
    ];
  });

  // 4. Commission (staff, managers, regions, totals).
  await section(results, "Commission", async () => {
    const old = oldFile("commission_v2");
    const { getCommissionV2 } = await import("@/lib/live/commission-feed");
    const live = await getCommissionV2();
    const note = `Old snapshot ${old.generated}, month ${old.month}; mendeez-live month ${live.month}. Rows are keyed by staff code and shop code.`;
    const regions = (src: unknown) => Object.entries((src ?? {}) as Record<string, Json>).map(([id, r]) => ({ id, ...r }));
    const ot = (old.totals ?? {}) as Json;
    return [
      compareValues("Commission: totals", Object.fromEntries(["head_office", "bounty", "manager_pay", "till_cash", "staff", "managers"].map((f) => [f, [ot[f] as number, (live.totals as Json)[f] as number]])), { note }),
      compareTable("Commission: staff", arr(old.staff), live.staff as unknown as Row[], (r) => `${r.code} @ ${r.store_code}`, ["target", "net", "bills", "achievement", "base", "accelerator", "bounty", "head_office", "till_cash", "proj_achievement"], { note, tolerance: 0.05 }),
      compareTable("Commission: managers", arr(old.managers), live.managers as unknown as Row[], (r) => `${r.code} @ ${r.store_code}`, ["source", "band", "shop_net", "shop_target", "shop_achievement", "manager_pay"], { note, tolerance: 0.05 }),
      compareTable("Commission: regions", regions(old.regions), regions(live.regions), (r) => String(r.id), ["net", "target", "achievement", "shops_at_gate", "gate_met", "tier_reached", "pays"], { note, tolerance: 0.05 }),
    ];
  });

  // 5. Finance sales by shop: the old per-day rows summed over each period, against the live period table.
  await section(results, "Finance sales", async () => {
    const old = oldFile("finance_daily");
    const { getFinanceSales } = await import("@/lib/live/finance-sales");
    const out: TableResult[] = [];
    for (const key of ["last7", "last30", "lm"] as const) {
      const live = await getFinanceSales(key);
      const { start, end } = live.period;
      const days = arr(old.by_store_day).filter((r) => String(r.d) >= start && String(r.d) <= end);
      const oldRows = sumBy(days, (r) => String(r.loc), ["s", "b", "u", "c"]).map((r) => ({ loc: r.__key, sales: r.s, bills: r.b, units: r.u, cogs: r.c }));
      const newRows = live.stores.map((s) => ({ loc: s.location, sales: s.sales, bills: s.bills, units: s.units, cogs: s.cogs }));
      out.push(compareTable(`Finance sales by shop: ${key} (${start} to ${end})`, oldRows, newRows, (r) => String(r.loc), ["sales", "bills", "units", "cogs"], {
        tolerance: 1,
        note: `Old snapshot ${old.refreshed_at} (per-day rows summed). Bills are summed per day on the old side, so a bill rung across two days would count twice there. GTech dates e-com orders by entry, so e-com orders keyed in after the old run for earlier days show here as a difference; settled months should match exactly.`,
      }));
    }
    return out;
  });

  // 6. GiftKarte bills by month.
  await section(results, "GiftKarte", async () => {
    const old = oldFile("giftkarte");
    const { getGiftkarte } = await import("@/lib/live/finance-giftkarte");
    const live = await getGiftkarte();
    return compareTable("GiftKarte by month", arr(old.months), live.months as unknown as Row[], (r) => String(r.month), ["bills", "net_pkr", "gift_pkr"], { note: `Old snapshot ${old.refreshed_at}, since ${old.since}.` });
  });

  // 7. Cash reconciliation, 30 days per shop.
  await section(results, "Cash reconciliation", async () => {
    const old = oldFile("cash_recon");
    const { getCashRecon } = await import("@/lib/live/finance-cash-recon");
    const live = await getCashRecon();
    return compareTable("Cash reconciliation by shop (30 days)", arr(old.stores), live.shops as unknown as Row[], (r) => String(r.code), ["cash_collected", "deposited", "to_ho", "to_agency", "expenses", "banked", "unbanked", "float_now", "days_reported", "last_day", "flag"], {
      tolerance: 1,
      note: `Old snapshot ${old.refreshed_at}, window ${old.window_days} days; mendeez-live window ${live.window_days} days. mendeez-live also counts a sheet filed today, which the old morning run could not see yet, so a shop that filed today shows as a difference.`,
    });
  });

  const stamp = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 16).replace(/[:T]/g, "-");
  const title = `Feed parity, ${stamp.slice(0, 10)} ${stamp.slice(11).replace("-", ":")} PKT (old app ${oldCommit})`;
  const report = parityReport(title, results);
  const dir = path.join(ROOT, ".parity");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `report-${stamp}.md`);
  fs.writeFileSync(file, report);
  for (const r of results) {
    if ("error" in r) console.log(`PARITY  ✗ ${r.name}: could not run (${r.error})`);
    else console.log(`PARITY  ${isClean(r) ? "✓" : "⚠"} ${r.name}: ${r.matched}/${r.common} rows match, ${r.diffs.length} differences, ${r.onlyOld.length} only old, ${r.onlyNew.length} only new`);
  }
  console.log(`PARITY  report: ${file}`);
});
