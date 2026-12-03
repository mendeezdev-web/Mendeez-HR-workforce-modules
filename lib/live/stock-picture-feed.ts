import { getPool, gtechBatch } from "@/lib/api/gtech";
import { readAppConfig } from "@/lib/live/app-config";
import { getCatSales } from "@/lib/live/cat-sales-feed";
import { getDiscountAssignments, getDiscountLive } from "@/lib/live/discount-feed";
import { getPlanningPlan } from "@/lib/live/planning-plan-feed";
import { getStockExplorer } from "@/lib/live/stock-explorer-feed";

/**
 * The stock picture - the port of finance-dashboard/tools/build_stock_picture.mjs, which read a dozen
 * generated JSON files and wrote data/stock_picture.json. Here every input is built live:
 *
 *   stock_explorer  -> getStockExplorer()      what we own, everywhere, at cost
 *   cat_sales       -> getCatSales()           monthly sell rate per category
 *   open orders     -> getPlanningPlan()       in-line production at design level
 *   discount live   -> getDiscountLive()       which offers the till is running (the "tried" test)
 *   discount locked -> getDiscountAssignments() the B2G1 set we recommended
 *   buy policy / PO confirmations / MOQ -> authored config in Supabase (app_config)
 *
 * It answers: what we own that can be sold, by category, against what we need; the three classes of
 * stock (sellable / exhausted / never for sale); the open-order pipeline; the lost-sales headline;
 * the flow, the forecast back-test and the supplier map.
 *
 * Carries cost. Planning/admin only.
 */

const FRESH_MS = 10 * 60_000;
const SELL = new Set(["retail", "central", "ecom"]);

type Raw = Record<string, unknown>;

type Num = number;

export type StockPicture = {
  generated: string;
  policy_updated: string | null;
  cover_policy: Record<string, number>;
  winter_rule: string;
  note: string;
  summary: Raw;
  buckets: Record<string, { units: Num; cost: Num }>;
  categories: Raw[];
  exhausted: { rule: Raw; totals: Record<string, Raw>; list: Raw[]; comeback: Raw[] };
  pipeline: Raw;
  flow: Raw;
  cohort: Raw | null;
  accuracy: Raw;
  supplier_map: Raw;
  data_gaps: Raw[];
};

type Pack = { at: number; picture: StockPicture };
let cache: Pack | null = null;

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function whole(value: unknown) {
  return Math.round(num(value));
}

function dec1(value: unknown) {
  return Math.round(num(value) * 10) / 10;
}

function pct(part: number, base: number) {
  return base > 0 ? Math.round((part / base) * 1000) / 10 : null;
}

function bias(forecast: number, actual: number) {
  return actual > 0 ? Math.round(((forecast - actual) / actual) * 1000) / 10 : null;
}

function stamp() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " ");
}

function nextMonth(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
}

function monthKeys(count: number) {
  const now = new Date(Date.now() + 5 * 3600 * 1000);
  const keys: string[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    keys.push(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  }
  return keys;
}

async function build(): Promise<StockPicture> {
  const policy = (await readAppConfig<Raw>("buy_policy")) || {};
  const confirmationFile = (await readAppConfig<Raw>("po_confirmations")) || { confirmations: {} };
  const moqFile = (await readAppConfig<Raw>("moq_reference")) || { moqs: [] };
  // no monthly history job exists yet, so the measured-month history is empty
  const historyFile: Raw = { months: [] };

  const basics = new Set((policy.basics_categories as unknown[] || []).map((x) => String(x)));
  const accessories = new Set((policy.accessory_categories as unknown[] || []).map((x) => String(x)));
  const perfume = new Set((policy.perfume_categories as unknown[] || ["Perfume"]).map((x) => String(x)));
  const winter = new Set((policy.winter_categories as unknown[] || []).map((x) => String(x).toLowerCase()));
  // No invented cover months. When buy_policy has no cover_months (or a class has no entry), need/order stay null for that class.
  const cover = (policy.cover_months as Record<string, number>) || {};
  const classOf = (cat: string) => (winter.has(cat.toLowerCase())
    ? "winter"
    : basics.has(cat) ? "basics" : perfume.has(cat) ? "perfume" : accessories.has(cat) ? "accessories" : "fashion");

  const [explorer, catSales, plan, live, assignments, sets] = await Promise.all([
    getStockExplorer(),
    getCatSales(),
    getPlanningPlan(),
    getDiscountLive(),
    getDiscountAssignments(),
    (async () => {
      await getPool();
      return gtechBatch(
        `SELECT LTRIM(RTRIM(ISNULL(m.CategoryName,'?'))) cat, LTRIM(RTRIM(ISNULL(m.Sizes,''))) sz, CAST(SUM(s.Qty) AS int) u
FROM (SELECT BillDate, Barcode, Qty FROM SalesBI UNION ALL SELECT BookingDate, SKU, Qty FROM tbl_oe_orders WHERE BookingDate IS NOT NULL) s
JOIN MasterData m ON m.Barcode = s.Barcode
WHERE s.BillDate >= DATEADD(MONTH,-12,CAST(GETDATE() AS DATE))
  AND ISNULL(m.NotforSale,0)=0 AND ISNULL(m.CategoryName,'') NOT IN ('Hanger','Papper Bags')
  AND LTRIM(RTRIM(ISNULL(m.BrandName,''))) NOT IN ('Jevele','TWH','Jewele (UAE)','Zoto','ZipZaa')
GROUP BY LTRIM(RTRIM(ISNULL(m.CategoryName,'?'))), LTRIM(RTRIM(ISNULL(m.Sizes,'')));

SELECT CONVERT(char(7), rm.RecDate, 126) ym, CAST(SUM(rd.Qty) AS int) units, CAST(SUM(rd.Qty*ISNULL(m.PrimeCost,0)) AS bigint) cost
FROM tblReceiveFinishMst rm JOIN tblReceiveFinishDtl rd ON rd.RecNo = rm.RecNo
LEFT JOIN (SELECT DesignNo, MAX(ISNULL(PrimeCost,0)) PrimeCost FROM MasterData GROUP BY DesignNo) m ON m.DesignNo = rd.DesignNo
WHERE rm.ReceiveType = 'Receive' AND rm.RecDate >= DATEADD(MONTH,-14,CAST(GETDATE() AS DATE))
GROUP BY CONVERT(char(7), rm.RecDate, 126);

SELECT CONVERT(char(7), s.BillDate, 126) ym, CAST(SUM(s.Qty) AS int) units, CAST(SUM(s.Qty*ISNULL(m.PrimeCost,0)) AS bigint) cost,
  CAST(SUM(CASE WHEN s.SaleChannel = 'retail' THEN s.Qty ELSE 0 END) AS int) retail_units,
  CAST(SUM(CASE WHEN s.SaleChannel = 'ecom' THEN s.Qty ELSE 0 END) AS int) ecom_units
FROM (SELECT BillDate, Barcode, Qty, 'retail' SaleChannel FROM SalesBI UNION ALL SELECT BookingDate, SKU, Qty, 'ecom' FROM tbl_oe_orders WHERE BookingDate IS NOT NULL) s
JOIN MasterData m ON m.Barcode = s.Barcode
WHERE s.BillDate >= DATEADD(MONTH,-14,CAST(GETDATE() AS DATE))
  AND ISNULL(m.NotforSale,0)=0 AND ISNULL(m.CategoryName,'') NOT IN ('Hanger','Papper Bags')
  AND LTRIM(RTRIM(ISNULL(m.BrandName,''))) NOT IN ('Jevele','TWH','Jewele (UAE)','Zoto','ZipZaa')
GROUP BY CONVERT(char(7), s.BillDate, 126);

SELECT CONVERT(char(7), BookingDate, 126) ym, COUNT(DISTINCT order_id) orders
FROM tbl_oe_orders WHERE BookingDate IS NOT NULL AND BookingDate >= DATEADD(MONTH,-14,CAST(GETDATE() AS DATE))
GROUP BY CONVERT(char(7), BookingDate, 126);`,
        240_000,
      );
    })(),
  ]);

  const index = new Map<string, number>();
  explorer.cols.forEach((name, i) => index.set(name, i));
  const at = (name: string) => index.get(name) ?? -1;
  const dims = explorer.dims;
  const designDims = dims.design || [];
  const descDims = dims.design_desc || designDims;
  const catDims = dims.cat || [];
  const locDims = dims.loc_code || [];
  const locTypes = dims.loc_type || [];
  const itemDims = dims.item || [];

  // ---- buckets, categories and design roll-up
  type CatAcc = { cat: string; cls: string; units: number; cost: number; central: number; shops: number; ecom: number; new45: number; designs: Set<string> };
  type DesignAcc = { design: string; desc: string; cat: string; units: number; cost: number; s90: number; age: number; central: number; shops: number; ecom: number; shopS90: number };
  const buckets: Record<string, { units: number; cost: number }> = {};
  const cats = new Map<string, CatAcc>();
  const designs = new Map<string, DesignAcc>();
  const bump = (bucket: string, units: number, cost: number) => {
    const found = buckets[bucket] || { units: 0, cost: 0 };
    found.units += units;
    found.cost += cost;
    buckets[bucket] = found;
  };

  for (const line of explorer.rows) {
    const qty = num(line[at("qty")]);
    if (qty <= 0) continue;
    const cost = num(line[at("cost")]) * qty;
    const locType = locTypes[num(line[at("loc")])] || "other";
    const sellable = num(line[at("sellable")]) === 1;
    const bGrade = num(line[at("bgrade")]) === 1;
    const cat = String(catDims[num(line[at("cat")])] || "?").trim();
    const dn = String(designDims[num(line[at("design")])] || "").trim();
    const bucket = !sellable
      ? "packaging"
      : locType === "defect" ? "defect_bin"
        : bGrade ? "b_grade"
          : locType === "consignment" ? "consignment"
            : locType === "allocated" ? "samples"
              : locType === "other" ? "unnamed"
                : SELL.has(locType) ? "SELLABLE" : "other";
    bump(bucket, qty, cost);
    if (bucket !== "SELLABLE") continue;

    const row = cats.get(cat) || { cat, cls: classOf(cat), units: 0, cost: 0, central: 0, shops: 0, ecom: 0, new45: 0, designs: new Set<string>() };
    row.units += qty;
    row.cost += cost;
    row.designs.add(dn);
    if (locType === "central") row.central += qty;
    else if (locType === "ecom") row.ecom += qty;
    else row.shops += qty;
    const age = num(line[at("age")]);
    if (age >= 0 && age <= 45) row.new45 += qty;
    cats.set(cat, row);

    const d = designs.get(dn) || {
      design: dn,
      desc: String(descDims[num(line[at("design")])] || itemDims[num(line[at("item")])] || ""),
      cat,
      units: 0,
      cost: 0,
      s90: 0,
      age: -1,
      central: 0,
      shops: 0,
      ecom: 0,
      shopS90: 0,
    };
    d.units += qty;
    d.cost += cost;
    d.s90 += num(line[at("s90")]);
    d.age = Math.max(d.age, age);
    if (locType === "central") d.central += qty;
    else if (locType === "ecom") d.ecom += qty;
    else {
      d.shops += qty;
      d.shopS90 += num(line[at("s90")]);
    }
    designs.set(dn, d);
  }
  // network-dead designs: sold-out barcodes still carry last-90-day sales in the file
  for (const line of explorer.rows) {
    const locType = locTypes[num(line[at("loc")])] || "other";
    if (!SELL.has(locType) || num(line[at("sellable")]) !== 1 || num(line[at("bgrade")]) === 1 || num(line[at("qty")]) > 0) continue;
    const dn = String(designDims[num(line[at("design")])] || "").trim();
    const found = designs.get(dn);
    if (found) found.s90 += num(line[at("s90")]);
  }

  let deadUnits = 0;
  let deadCost = 0;
  let deadDesigns = 0;
  const deadByCat = new Map<string, number>();
  for (const d of designs.values()) {
    if (d.units > 0 && d.s90 === 0) {
      deadUnits += d.units;
      deadCost += d.cost;
      deadDesigns += 1;
      deadByCat.set(d.cat, (deadByCat.get(d.cat) || 0) + d.units);
    }
  }

  // ---- open orders: in-line production, grouped by PO x design
  const grace = num(policy.unconfirmed_order_grace_days) || 30;
  const graceProd = num(policy.unconfirmed_production_grace_days) || 120;
  const confirmations = (confirmationFile.confirmations as Record<string, Raw>) || {};
  type OoCat = { on_order: number; in_production: number; pos: Set<string>; suppliers: Set<string>; oldest: number; confirmed: number };
  const ooCat = new Map<string, OoCat>();
  const ooSup = new Map<string, { supplier: string; remaining: number; pos: Set<string> }>();
  let ooTotal = 0;
  let ooUnconfirmed = 0;
  let ooProd = 0;
  for (const line of plan.in_line_production) {
    const confirmation = confirmations[line.po_no] || null;
    const status = confirmation ? String(confirmation.status || "unconfirmed") : "unconfirmed";
    let remaining = line.remaining;
    if (status === "cancelled" || status === "closed") remaining = 0;
    else if (status === "reduced" && confirmation?.qty_remaining != null) remaining = Math.min(remaining, num(confirmation.qty_remaining));
    const counted = status === "cancelled" || status === "closed"
      ? false
      : !(status === "unconfirmed" && line.age_days > graceProd);
    if (!counted && status === "unconfirmed") ooUnconfirmed += remaining;
    if (!counted) continue;
    ooTotal += remaining;
    ooProd += remaining;
    const key = line.category || "?";
    const found = ooCat.get(key) || { on_order: 0, in_production: 0, pos: new Set<string>(), suppliers: new Set<string>(), oldest: 0, confirmed: 0 };
    found.on_order += remaining;
    found.in_production += remaining;
    found.pos.add(line.po_no);
    found.suppliers.add(line.supplier);
    found.oldest = Math.max(found.oldest, line.age_days);
    if (status === "coming" || status === "reduced") found.confirmed += remaining;
    ooCat.set(key, found);

    const supName = line.supplier || "?";
    const sup = ooSup.get(supName) || { supplier: supName, remaining: 0, pos: new Set<string>() };
    sup.remaining += remaining;
    sup.pos.add(line.po_no);
    ooSup.set(supName, sup);
  }

  // ---- MOQ and lead time
  const moqCat = new Map<string, { moq: number; note: string; design: string }>();
  for (const raw of (moqFile.moqs as Raw[]) || []) {
    const key = String(raw.category || "").trim();
    const moq = num(raw.moq);
    const current = moqCat.get(key);
    if (!current || moq > current.moq) moqCat.set(key, { moq, note: String(raw.notes || ""), design: String(raw.design_desc || "") });
  }
  const leadConfig = (policy.lead_time_weeks as Record<string, number>) || { default: 12 };
  const leadWeeks = (suppliers: Set<string> | string[]) => {
    const list = [...suppliers].map((name) => {
      const match = Object.keys(leadConfig).find((key) => key !== "default" && String(name || "").toLowerCase().startsWith(key.toLowerCase()));
      return match ? leadConfig[match] : leadConfig.default;
    });
    return list.length ? Math.max(...list) : leadConfig.default;
  };

  // ---- size curves
  const [mixRows, receiptRows, salesRows, shopRows] = sets as Raw[][];
  const curveTotals = new Map<string, Map<string, number>>();
  for (const raw of mixRows || []) {
    const cat = String(raw.cat || "?").trim();
    const size = String(raw.sz || "").trim() || "Not set";
    const found = curveTotals.get(cat) || new Map<string, number>();
    found.set(size, (found.get(size) || 0) + whole(raw.u));
    curveTotals.set(cat, found);
  }
  const curves = new Map<string, { size: string; share: number }[]>();
  for (const [cat, sizes] of curveTotals) {
    const total = [...sizes.values()].reduce((sum, v) => sum + v, 0);
    if (total <= 0) continue;
    curves.set(cat, [...sizes.entries()]
      .map(([size, units]) => ({ size, share: Math.round((units / total) * 1000) / 10 }))
      .sort((a, b) => b.share - a.share)
      .slice(0, 8));
  }

  // ---- categories
  const sales = new Map<string, (typeof catSales.categories)[number]>();
  for (const row of catSales.categories) sales.set(row.cat.trim(), row);
  const seasonSales = (row: (typeof catSales.categories)[number] | undefined) => (row ? row.retail.u365 + row.ecom.u365 : 0);

  const lostMonths = plan.lost.months;
  const completeMonths = Object.keys(lostMonths).filter((ym) => {
    const [y, m] = ym.split("-").map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const now = new Date(Date.now() + 5 * 3600 * 1000);
    return ym < now.toISOString().slice(0, 7) || now.getUTCDate() >= lastDay - 1;
  });
  const lastMonth = completeMonths.sort().slice(-1)[0] || Object.keys(lostMonths).sort().slice(-1)[0] || null;
  const lostLast = lastMonth ? lostMonths[lastMonth] : null;
  const lostCatWindow = new Map<string, number>();
  for (const month of Object.values(lostMonths)) for (const row of month.by_cat) lostCatWindow.set(row.cat, (lostCatWindow.get(row.cat) || 0) + row.units);

  const categories = [...cats.values()].map((c) => {
    const s = sales.get(c.cat) || undefined;
    const perMoRetail = s ? Math.round(s.retail.u90 / 3) : 0;
    const perMoEcom = s ? Math.round(s.ecom.u90 / 3) : 0;
    const perMo = perMoRetail + perMoEcom;
    const perMo30 = s ? s.retail.u30 + s.ecom.u30 : 0;
    const perMo12 = s ? Math.round(seasonSales(s) / 12) : 0;
    const oo = ooCat.get(c.cat) || { on_order: 0, in_production: 0, pos: new Set<string>(), suppliers: new Set<string>(), oldest: 0, confirmed: 0 };
    const leadMo = Math.round((leadWeeks(oo.suppliers) / 4.33) * 10) / 10;
    const policyMonths = c.cls === "winter" ? null : (cover[c.cls] ?? null);
    const season = seasonSales(s);
    const need = c.cls === "winter" ? season : policyMonths == null ? null : perMo * policyMonths;
    const needLead = c.cls === "winter" ? season : policyMonths == null ? null : Math.round(perMo * (policyMonths + leadMo));
    const avail = c.units + oo.on_order;
    const toOrder = needLead == null ? null : Math.max(0, needLead - avail);
    const coverNow = perMo > 0 ? Math.round((c.units / perMo) * 10) / 10 : null;
    const coverAfter = perMo > 0 ? Math.round((avail / perMo) * 10) / 10 : null;
    const status = c.cls === "winter"
      ? (avail < season ? "BUY" : avail > season * 1.5 ? "OVER" : "HOLD")
      : policyMonths == null ? "NO POLICY"
      : (toOrder ?? 0) > 0 ? "BUY" : coverAfter != null && coverAfter > (policyMonths + leadMo) * 2 ? "OVER" : "HOLD";
    const urgency = c.cls === "winter" ? (avail < season ? -1 : 1) : coverNow == null ? 99 : Math.round((coverNow - leadMo) * 10) / 10;
    const mq = moqCat.get(c.cat) || { moq: 0, note: "", design: "" };
    const lastMonthLost = lostLast ? (lostLast.by_cat.find((row) => row.cat === c.cat)?.units || 0) : 0;
    return {
      cat: c.cat,
      cls: c.cls,
      designs: c.designs.size,
      units: c.units,
      cost: Math.round(c.cost),
      cost_each: c.units ? Math.round(c.cost / c.units) : 0,
      central: c.central,
      shops: c.shops,
      ecom: c.ecom,
      new45: c.new45,
      dead_units: deadByCat.get(c.cat) || 0,
      per_mo: perMo,
      per_mo_retail: perMoRetail,
      per_mo_ecom: perMoEcom,
      per_mo_30: perMo30,
      per_mo_12m: perMo12,
      season_sales: season,
      months: s ? s.months : {},
      policy_months: policyMonths,
      lead_mo: leadMo,
      need,
      need_with_lead: needLead,
      gap: need == null ? null : c.units - need,
      cover_now: coverNow,
      cover_after: coverAfter,
      on_order: oo.on_order,
      in_production: oo.in_production,
      on_order_confirmed: oo.confirmed,
      on_order_pos: oo.pos.size,
      suppliers: [...oo.suppliers],
      oldest_po_days: oo.oldest,
      to_order: toOrder,
      status,
      urgency,
      moq: mq.moq,
      moq_note: mq.note,
      lost_units_window: Math.round(lostCatWindow.get(c.cat) || 0),
      lost_units_last_month: Math.round(lastMonthLost),
      curve: curves.get(c.cat) || [],
    };
  }).sort((a, b) => b.units - a.units);

  // ---- exhausted candidates
  const exr = (policy.exhausted as Raw) || {};
  const rule = {
    min_units: num(exr.min_units) || 10,
    min_age_days: num(exr.min_age_days) || 180,
    max_rate_per_month: exr.max_rate_per_month != null ? num(exr.max_rate_per_month) : 3,
    min_cover_months: exr.min_cover_months != null ? num(exr.min_cover_months) : 24,
    require_tried: exr.require_tried !== false,
    exclude_winter: exr.exclude_winter !== false,
    basics_need_unmet_check: exr.basics_need_unmet_check === true,
    comeback_rate_per_month: num(exr.comeback_rate_per_month) || 10,
    comeback_months: num(exr.comeback_months) || 2,
  };
  const onOffer = new Set(Object.keys(live.offers).map((key) => key.trim()));
  const wasB = new Set(assignments.b2g1.map((key) => key.trim()));
  const exhausted: Raw[] = [];
  const totals: Record<string, Raw> = {
    firm: { designs: 0, units: 0, cost: 0 },
    basics_check: { designs: 0, units: 0, cost: 0 },
    winter_excluded: { designs: 0, units: 0 },
    confirmed: { designs: 0, units: 0, cost: 0 },
  };
  for (const d of designs.values()) {
    if (d.units < rule.min_units) continue;
    const rate = d.s90 / 3;
    const cov = rate > 0 ? d.units / rate : Infinity;
    const tried = onOffer.has(d.design) || wasB.has(d.design);
    const stale = d.age >= rule.min_age_days && (rate <= rule.max_rate_per_month || cov >= rule.min_cover_months);
    if (!stale) continue;
    if (rule.require_tried && !tried) continue;
    const cls = classOf(d.cat);
    const group = cls === "winter" ? "winter_excluded" : cls === "basics" ? "basics_check" : "firm";
    const row = {
      design: d.design,
      desc: d.desc,
      cat: d.cat,
      cls,
      group,
      units: d.units,
      cost: Math.round(d.cost),
      rate: dec1(rate),
      cover: cov === Infinity ? null : Math.round(cov),
      age: d.age,
      central: d.central,
      shops: d.shops,
      ecom: d.ecom,
      never_floor: d.shops === 0 && d.shopS90 === 0,
      status: "proposed",
      channel: null,
      decided_at: null,
    };
    exhausted.push(row);
    const bucket = totals[group];
    bucket.designs = num(bucket.designs) + 1;
    bucket.units = num(bucket.units) + d.units;
    if (bucket.cost != null) bucket.cost = num(bucket.cost) + d.cost;
  }
  exhausted.sort((a, b) => num(b.cost) - num(a.cost));

  // ---- totals
  const sell = buckets.SELLABLE || { units: 0, cost: 0 };
  const perMo = categories.reduce((sum, row) => sum + num(row.per_mo), 0);
  const needTotal = categories.reduce((sum, row) => sum + num(row.need), 0);
  const excess = categories.filter((row) => num(row.gap) > 0).reduce((sum, row) => sum + num(row.gap), 0);
  const short = categories.filter((row) => num(row.gap) < 0).reduce((sum, row) => sum + -num(row.gap), 0);
  const confirmedUnits = num(totals.confirmed.units);
  const confirmedCost = num(totals.confirmed.cost);

  // ---- flow: received vs sold at cost, closing reconstructed back from today
  const currentMonth = explorer.generated.slice(0, 7);
  const flowByMonth = new Map<string, { received_units: number; received_cost: number; sold_units: number; sold_cost: number; sold_retail_units: number; sold_ecom_units: number }>();
  for (const raw of receiptRows || []) {
    const ym = String(raw.ym || "").trim();
    if (!ym) continue;
    const found = flowByMonth.get(ym) || { received_units: 0, received_cost: 0, sold_units: 0, sold_cost: 0, sold_retail_units: 0, sold_ecom_units: 0 };
    found.received_units += whole(raw.units);
    found.received_cost += whole(raw.cost);
    flowByMonth.set(ym, found);
  }
  for (const raw of salesRows || []) {
    const ym = String(raw.ym || "").trim();
    if (!ym) continue;
    const found = flowByMonth.get(ym) || { received_units: 0, received_cost: 0, sold_units: 0, sold_cost: 0, sold_retail_units: 0, sold_ecom_units: 0 };
    found.sold_units += whole(raw.units);
    found.sold_cost += whole(raw.cost);
    found.sold_retail_units += whole(raw.retail_units);
    found.sold_ecom_units += whole(raw.ecom_units);
    flowByMonth.set(ym, found);
  }
  const measured = new Map<string, Raw>();
  for (const row of (historyFile.months as Raw[]) || []) {
    const month = String(row.month || "");
    if (month && month !== currentMonth) measured.set(month, row);
  }
  const flowRows = monthKeys(13)
    .filter((ym) => ym <= currentMonth)
    .slice(-13)
    .map((ym) => {
      const found = flowByMonth.get(ym) || { received_units: 0, received_cost: 0, sold_units: 0, sold_cost: 0, sold_retail_units: 0, sold_ecom_units: 0 };
      return {
        month: ym,
        received_units: found.received_units,
        received_cost: found.received_cost,
        sold_units: found.sold_units,
        sold_cost: found.sold_cost,
        sold_net: 0,
        sold_retail_units: found.sold_retail_units,
        sold_other_units: 0,
        sold_ecom_units: found.sold_ecom_units,
      };
    });
  let unitWalk = sell.units;
  let costWalk = sell.cost;
  const flowFull: Raw[] = [];
  for (let i = flowRows.length - 1; i >= 0; i -= 1) {
    const row: Raw = { ...flowRows[i] };
    const seen = measured.get(String(row.month));
    if (seen) {
      unitWalk = num(seen.sellable_units);
      costWalk = num(seen.sellable_cost);
      row.closing_basis = "measured";
    } else {
      row.closing_basis = row.month === currentMonth ? "today" : "reconstructed";
    }
    row.closing_units = unitWalk;
    row.closing_cost = Math.round(costWalk);
    row.opening_units = unitWalk - num(row.received_units) + num(row.sold_units);
    row.opening_cost = Math.round(costWalk - num(row.received_cost) + num(row.sold_cost));
    unitWalk = num(row.opening_units);
    costWalk = num(row.opening_cost);
    flowFull.unshift(row);
  }
  const done = flowFull.filter((row) => String(row.month) < currentMonth).slice(-3);
  const total = (key: string) => done.reduce((sum, row) => sum + num(row[key]), 0);
  const flow = {
    months: flowFull,
    last3: done.length
      ? {
        months: done.map((row) => String(row.month)),
        received_units: total("received_units"),
        sold_units: total("sold_units"),
        net_units: total("received_units") - total("sold_units"),
        received_cost: total("received_cost"),
        sold_cost: total("sold_cost"),
        net_cost: total("received_cost") - total("sold_cost"),
      }
      : null,
    generated: null,
    note:
      "received = supplier receipts (A-grade, our brands) at prime cost; sold = every selling location (the shops, shops that have since closed, outlet) + online at prime cost; closing is reconstructed backwards from today (adjustments, write-offs and defect transfers are not in it) until measured month-ends take over.",
  };

  // ---- data gaps: GTech's online-orders table went quiet while Shopify kept selling
  const shopOrders = new Map<string, number>();
  for (const raw of shopRows || []) {
    const ym = String(raw.ym || "").trim();
    if (ym) shopOrders.set(ym, whole(raw.orders));
  }
  const gaps = flowFull
    .filter((row) => String(row.month) < currentMonth && (shopOrders.get(String(row.month)) || 0) >= 500 && num(row.sold_ecom_units) < 0.3 * (shopOrders.get(String(row.month)) || 0))
    .map((row) => ({
      month: String(row.month),
      gtech_online_units: whole(row.sold_ecom_units),
      shopify_orders: shopOrders.get(String(row.month)) || 0,
    }));
  const dataGaps = gaps.length
    ? [{
      what: "online sales missing from GTech",
      source: "tbl_oe_orders vs Shopify monthly orders",
      months: gaps,
      effect:
        "sold is understated in these months, so the reconstructed closing stock before them is too LOW by roughly those units; the 12-month season total used for winter lines counts shop sales only for these months (online winter demand is missing); the 90-day rate is unaffected.",
    }]
    : [];
  if (flowFull.length) (flow as Raw).gap_months = gaps.map((row) => row.month);

  // ---- forecast accuracy back-test: forecast = mean of the previous 3 calendar months
  const monthsAll = [...new Set([...sales.values()].flatMap((row) => Object.keys(row.months || {})))].sort();
  const testable = monthsAll.filter((ym) => ym < currentMonth).slice(1);
  const byClass = new Map<string, { abs: number; act: number; fc: number; n: number }>();
  const byMonth = new Map<string, { month: string; actual: number; forecast: number; abs: number }>();
  const byCat = new Map<string, { cat: string; cls: string; abs: number; act: number; fc: number }>();
  let absErr = 0;
  let sumAct = 0;
  let sumFc = 0;
  for (const row of categories) {
    const s = sales.get(String(row.cat));
    if (!s) continue;
    const months = s.months || {};
    for (let i = 3; i < testable.length; i += 1) {
      const month = testable[i];
      const forecast = ((months[testable[i - 1]] || 0) + (months[testable[i - 2]] || 0) + (months[testable[i - 3]] || 0)) / 3;
      const actual = months[month] || 0;
      const error = Math.abs(actual - forecast);
      absErr += error;
      sumAct += actual;
      sumFc += forecast;
      const cls = String(row.cls);
      const cb = byClass.get(cls) || { abs: 0, act: 0, fc: 0, n: 0 };
      cb.abs += error;
      cb.act += actual;
      cb.fc += forecast;
      cb.n += 1;
      byClass.set(cls, cb);
      const mb = byMonth.get(month) || { month, actual: 0, forecast: 0, abs: 0 };
      mb.actual += actual;
      mb.forecast += forecast;
      mb.abs += error;
      byMonth.set(month, mb);
      const ce = byCat.get(String(row.cat)) || { cat: String(row.cat), cls, abs: 0, act: 0, fc: 0 };
      ce.abs += error;
      ce.act += actual;
      ce.fc += forecast;
      byCat.set(String(row.cat), ce);
    }
  }
  const nonWinter = [...byClass.entries()].filter(([key]) => key !== "winter").map(([, value]) => value);
  const nwAbs = nonWinter.reduce((sum, value) => sum + value.abs, 0);
  const nwAct = nonWinter.reduce((sum, value) => sum + value.act, 0);
  const nwFc = nonWinter.reduce((sum, value) => sum + value.fc, 0);
  const totalByMonth = new Map<string, number>();
  for (const s of sales.values()) for (const [month, units] of Object.entries(s.months || {})) totalByMonth.set(month, (totalByMonth.get(month) || 0) + units);
  const catRows = [...byCat.values()]
    .filter((row) => row.act >= 300 && row.cls !== "winter")
    .map((row) => ({ cat: row.cat, cls: row.cls, wape_pct: pct(row.abs, row.act), bias_pct: bias(row.fc, row.act), actual_per_mo: Math.round(row.act / Math.max(1, testable.length - 3)) }));
  const winterRow = byClass.get("winter");
  const historyMonths = ((historyFile.months as Raw[]) || []).filter((row) => String(row.month) !== currentMonth);
  const accuracy = {
    method:
      "For every category and complete month, forecast = average of the previous 3 calendar months (the 90-day rate the Buy table uses). Error % = sum of |actual - forecast| across categories / sum of actual. Bias % = (forecast - actual) / actual: positive = we over-forecast. Network % = the same on the network total.",
    months_tested: testable.slice(3),
    wape_pct: pct(nwAbs, nwAct),
    bias_pct: bias(nwFc, nwAct),
    all_classes_wape_pct: pct(absErr, sumAct),
    winter_note: `Winter lines are bought on one season of sales, not the 3-month rate; the 3-month rate would have been ${winterRow ? pct(winterRow.abs, winterRow.act) : "?"}% wrong on them, which is why the season rule exists.`,
    by_class: Object.fromEntries([...byClass.entries()].map(([key, value]) => [key, { wape_pct: pct(value.abs, value.act), bias_pct: bias(value.fc, value.act), points: value.n }])),
    by_month: [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month)).map((row) => ({
      month: row.month,
      actual: Math.round(row.actual),
      forecast: Math.round(row.forecast),
      err_pct: pct(row.abs, row.actual),
      network_err_pct: pct(Math.abs(row.actual - row.forecast), row.actual),
    })),
    worst: catRows.slice().sort((a, b) => num(b.wape_pct) - num(a.wape_pct)).slice(0, 6),
    best: catRows.slice().sort((a, b) => num(a.wape_pct) - num(b.wape_pct)).slice(0, 6),
    live: historyMonths
      .concat([{ month: currentMonth, as_of: explorer.generated.slice(0, 10), per_mo: perMo }])
      .map((row) => {
        const month = String(row.month);
        const forMonth = nextMonth(month);
        const doneMonth = forMonth < currentMonth && totalByMonth.has(forMonth);
        const actual = doneMonth ? totalByMonth.get(forMonth) || 0 : null;
        return {
          forecast_made: row.as_of || null,
          for_month: forMonth,
          forecast: num(row.per_mo),
          actual,
          err_pct: actual != null ? pct(Math.abs(actual - num(row.per_mo)), actual) : null,
        };
      }),
  };

  // ---- supplier map
  type SupAcc = { supplier: string; received_window: number; on_order: number; in_production: number; on_order_unanswered: number; cats: Map<string, { cat: string; received: number; on_order: number; last_receipt: string }> };
  const supplierMap = new Map<string, SupAcc>();
  const catStatus = new Map<string, (typeof categories)[number]>();
  for (const row of categories) catStatus.set(String(row.cat), row);
  const supEntry = (supplier: string) => {
    let found = supplierMap.get(supplier);
    if (!found) {
      found = { supplier, received_window: 0, on_order: 0, in_production: 0, on_order_unanswered: 0, cats: new Map() };
      supplierMap.set(supplier, found);
    }
    return found;
  };
  const catEntry = (sup: SupAcc, cat: string) => {
    let found = sup.cats.get(cat);
    if (!found) {
      found = { cat, received: 0, on_order: 0, last_receipt: "" };
      sup.cats.set(cat, found);
    }
    return found;
  };
  const receivedByCat = new Map<string, Map<string, number>>();
  for (const raw of plan.supplier_categories) {
    const sup = raw.supplier || "?";
    const cat = raw.category || "?";
    if (!catStatus.has(cat)) continue;
    const entry = supEntry(sup);
    const line = catEntry(entry, cat);
    line.received += raw.qty;
    entry.received_window += raw.qty;
    if (raw.last_receipt > line.last_receipt) line.last_receipt = raw.last_receipt;
    const bucket = receivedByCat.get(cat) || new Map<string, number>();
    bucket.set(sup, (bucket.get(sup) || 0) + raw.qty);
    receivedByCat.set(cat, bucket);
  }
  for (const line of plan.in_line_production) {
    const confirmation = confirmations[line.po_no] || null;
    const status = confirmation ? String(confirmation.status || "unconfirmed") : "unconfirmed";
    if (status === "cancelled" || status === "closed") continue;
    let remaining = line.remaining;
    if (status === "reduced" && confirmation?.qty_remaining != null) remaining = Math.min(remaining, num(confirmation.qty_remaining));
    const sup = line.supplier || "?";
    const cat = line.category || "?";
    if (!catStatus.has(cat)) continue;
    const entry = supEntry(sup);
    const found = catEntry(entry, cat);
    found.on_order += remaining;
    entry.on_order += remaining;
    entry.in_production += remaining;
    if (status === "unconfirmed" && line.age_days > graceProd) entry.on_order_unanswered += remaining;
  }
  const primaryByCat: Record<string, string> = {};
  for (const [cat, sups] of receivedByCat) {
    const best = [...sups.entries()].filter(([sup]) => sup !== "?").sort((a, b) => b[1] - a[1])[0];
    if (best) primaryByCat[cat] = best[0];
  }
  for (const row of categories) {
    const cat = String(row.cat);
    if (!primaryByCat[cat] && Array.isArray(row.suppliers) && row.suppliers.length) primaryByCat[cat] = [...(row.suppliers as string[])].sort()[0];
  }
  const supplierMapOut = {
    window_days: plan.window_days,
    primary_by_cat: primaryByCat,
    suppliers: [...supplierMap.values()].map((entry) => ({
      supplier: entry.supplier,
      received_window: entry.received_window,
      on_order: entry.on_order,
      in_production: entry.in_production,
      on_order_unanswered: entry.on_order_unanswered,
      lead_weeks: leadWeeks([entry.supplier]),
      categories: [...entry.cats.values()]
        .map((cat) => ({
          ...cat,
          primary: primaryByCat[cat.cat] === entry.supplier,
          status: catStatus.get(cat.cat)?.status ?? null,
          to_order: catStatus.get(cat.cat)?.to_order ?? 0,
        }))
        .sort((a, b) => b.received - a.received),
      buy_lines: [...entry.cats.values()].filter((cat) => primaryByCat[cat.cat] === entry.supplier && catStatus.get(cat.cat)?.status === "BUY").length,
    })).sort((a, b) => (b.received_window + b.on_order) - (a.received_window + a.on_order)),
  };

  const picture: StockPicture = {
    generated: explorer.generated,
    policy_updated: policy.updated_at ? String(policy.updated_at) : null,
    cover_policy: cover,
    winter_rule: String(policy.winter_rule || "season_sales"),
    note:
      "Sellable = sellable flag, not B-grade, at the 9 shops + central + e-commerce. Need per category = monthly sell rate (90-day, shops + online) x the class cover policy; winter lines = one season (12 months) of sales. Exhausted = the won't-sell class the rule proposes; confirmed designs leave the sellable headline. Carries cost: planning/admin only.",
    summary: {
      sellable_units: sell.units,
      sellable_cost: Math.round(sell.cost),
      sellable_ex_confirmed_units: sell.units - confirmedUnits,
      sellable_ex_confirmed_cost: Math.round(sell.cost - confirmedCost),
      per_mo: perMo,
      per_mo_retail: categories.reduce((sum, row) => sum + num(row.per_mo_retail), 0),
      per_mo_ecom: categories.reduce((sum, row) => sum + num(row.per_mo_ecom), 0),
      cover_mo: perMo ? Math.round((sell.units / perMo) * 10) / 10 : null,
      need_units: needTotal,
      excess_units: excess,
      short_units: short,
      dead_units: deadUnits,
      dead_cost: Math.round(deadCost),
      dead_designs: deadDesigns,
      on_order_units: ooTotal,
      in_production_units: ooProd,
      on_order_unconfirmed_old_units: ooUnconfirmed,
      on_order_months: perMo ? Math.round((ooTotal / perMo) * 10) / 10 : null,
      lost_last_month: lostLast ? { month: lastMonth, units: lostLast.units, value: null, fixable_units: null } : null,
      lost_fixable_pct: plan.lost.fixable_share_pct,
      buy: categories.filter((row) => row.status === "BUY").length,
      hold: categories.filter((row) => row.status === "HOLD").length,
      over: categories.filter((row) => row.status === "OVER").length,
      flow_3m: flow.last3,
      forecast_error_pct: accuracy.wape_pct,
      forecast_bias_pct: accuracy.bias_pct,
      closed_cohort: null,
    },
    buckets,
    categories,
    exhausted: { rule, totals, list: exhausted.slice(0, 400), comeback: [] },
    pipeline: {
      total_remaining: ooTotal,
      unconfirmed_old_units: ooUnconfirmed,
      by_supplier: [...ooSup.values()]
        .map((entry) => ({ supplier: entry.supplier, remaining: entry.remaining, pos: entry.pos.size }))
        .sort((a, b) => b.remaining - a.remaining),
      generated: plan.generated,
    },
    flow,
    cohort: null,
    accuracy,
    supplier_map: supplierMapOut,
    data_gaps: dataGaps,
  };
  return picture;
}

export async function getStockPicture(): Promise<StockPicture> {
  if (!cache || Date.now() - cache.at >= FRESH_MS) cache = { at: Date.now(), picture: await build() };
  return cache.picture;
}
