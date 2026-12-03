import type { CreativeCandidate, CreativePlan, CreativeDesignStock } from "@/lib/live/creative-plan";
import { readAppConfig } from "@/lib/live/app-config";
import { clearFallback, markFallback } from "@/lib/live/fallback-state";
import {
  getDiscountLive,
  getStockExplorer,
  loadMetaTree,
  loadNewArrivals,
  loadShopifyImages,
  metaTokenSet,
  type ImageIndex,
  type MetaTree,
  type NewArrival,
} from "@/lib/live/creative-feed-sources";
import type { StockExplorer } from "@/lib/live/stock-explorer-feed";

// Port of finance-dashboard/tools/build_creative_plan.mjs. The rules, thresholds, formulas, mix and caps below
// are copied from that builder (RULES block, lines 22-62). Inputs come from the live readers in
// creative-feed-sources.ts instead of the stock engine's JSON files. Units and public prices only.

const FACTORY = "00100020001";
const NONSELL_CAT = /^(hanger|papper bags|paper bags|shopping bags|packaging)$/i;
const ONE_SIZE = /^(pcs|pc|pair|pairs|mix|free|free size|os|one size|std|standard|\(n\)|n\/a|-)?$/i;
const SZ: Record<string, number> = { XXS: 0, XS: 1, S: 2, M: 3, L: 4, XL: 5, XXL: 6, "2XL": 7, XXXL: 8, "3XL": 9 };
const SIGNALS = ["clear_it", "ride_it", "new_arrival", "category_push"] as const;
const META_OFF_NOTE =
  "Meta data is off until META_ACCESS_TOKEN is set: ad sets, ad-need jobs, went-live data and campaign dates are not shown.";

// ---- rules (copied from the builder) ----------------------------------------------------------------
const MIX: Record<string, number> = { ad_need: 0.4286, new_arrival: 0.1905, ride_it: 0.0477, clear_it: 0.0477, story: 0.2858 };
const AD_NEED = {
  min_adset_spend_7d: 8000,
  one_ad_share: 0.7,
  min_live_ads: 3,
  fatigue_freq: 2.5,
  max_per_adset: 2,
  category_pace_pct: 80,
  max_categories: 3,
  moment_days: 10,
  cooldown_days: 14,
};
const FORMATS: Record<string, string[]> = {
  clear_it: ["grid post", "carousel ad"],
  ride_it: ["reel", "grid post"],
  new_arrival: ["reel", "grid post"],
  category_push: ["carousel ad", "grid post"],
  refresh_it: ["reel", "static ad", "carousel ad"],
  push_it: ["carousel ad", "grid post", "reel"],
  flight_prep: ["reel", "carousel ad", "static ad"],
};
const CHANNELS: Record<string, string> = {
  clear_it: "IG + FB organic, then Meta ad via agency",
  ride_it: "IG + FB organic (reel first)",
  new_arrival: "IG + FB post. Usman can pick it up as an ad",
  category_push: "Meta ad via agency + grid row",
  refresh_it: "Meta ad via agency",
  push_it: "Meta ad via agency + grid row",
  flight_prep: "Meta ad via agency",
};
const FORMULAS: Record<string, string> = {
  clear_it:
    "offer depth (50%=50, 60%=60, 70%=70, B2G1=33) x customer-available units (online + shops) scaled to the biggest pile; +10 if also on the staff bonus list",
  ride_it: "units sold in 30 days x depth left (units left / units sold), needs 40+ units left and 20+ sold in 30 days",
  new_arrival:
    "first sold in the last 45 days AND online in three or more sizes: 100 at day 0 falling to 40 at day 45. Not online yet = not a post (a customer cannot buy it); those wait on the shoot list.",
  ad_need:
    "read from the live ad sets, last 7 days, biggest spend first: one ad taking 70%+ of an ad set (make two new versions), an ad set with no video (make one), fewer than 3 live ads (fill it), an ad shown 2.5+ times to the same people (refresh it); a category under 80% of its sales pace with stock (a video of its best seller); a sale or event inside 10 days (the offer creatives)",
  story:
    "one a day: new arrivals first, then best sellers with stock, then offers. Online, in three or more sizes, with a photo. Links to the product page.",
  category_push:
    "the category's months of cover (units / 30-day sales) capped at 40 months, applied to its top designs by units",
  refresh_it:
    "winning ad creatives from the account -> make MORE of the strong ones (scaling / high click-through, video first) and refresh the tiring ones (fatigue flag). From the ad account; no ad numbers enter the feed.",
  push_it:
    "the e-com cockpit's priority categories to move now -> their best in-stock sellers get ad + organic creative",
  flight_prep:
    "the next calendar moment within 21 days -> prep the hero looks + offer before the ads need them",
  shoot: "no product image anywhere: units x offer depth (a 50% design with 700 units beats a full-price one)",
};

export const RULES = {
  week_jobs: 21,
  mix: MIX,
  ad_need: AD_NEED,
  // organic posts and stories are for what a customer can buy online today, in season; accessories that do not sell are left out
  organic_skip_categories: "keychain|belt|wallet|ring|glasses|bracelet|chain|pendant|gift|sticker",
  winter_only: "hoodie|sweat|jacket|sweater|beanie|upper",
  summer_only: "shorts|tank",
  max_share_one_category: 0.35, // no more than 35% of a week's jobs from one category
  no_repeat_days: 10, // a design does not get a second job within 10 days
  hero_days: 30,
  ride_it_min_units: 40,
  ride_it_min_s30: 20,
  low_stock_units: 10, // a job whose design drops under this is flagged on the page
  new_days: 45,
  formats: FORMATS,
  channels: CHANNELS,
  formulas: FORMULAS,
};

// ---- types ------------------------------------------------------------------------------------------
type Signals = Record<"clear_it" | "ride_it" | "new_arrival" | "category_push" | "shoot", number>;
type Shop = { name: string; units: number };

// one design, as the builder shapes it (the feed's designs record carries these fields)
type Design = {
  design: string;
  desc: string;
  cat: string;
  dept: string;
  units: number;
  online: number;
  shops_units: number;
  factory: number;
  shops: Shop[];
  sizes_online: string[];
  sizes_shops: string[];
  colours: number;
  colours_list: string[];
  s30: number;
  s90: number;
  ticket: number;
  now_price: number;
  offer: string;
  offer_depth: number;
  bonus_pct: number;
  stage: "new" | null;
  age_days: number | null;
  first_sale: string | null;
  images: string[];
  has_image: boolean;
  url: string | null;
  signals: Signals;
  one_size: boolean;
  limited_sizes: boolean;
  best_signal: string;
  score: number;
};

type Acc = {
  design: string;
  desc: string;
  cat: string;
  dept: string;
  units: number;
  online: number;
  shops_units: number;
  factory: number;
  shops: Record<string, number>;
  sizes_online: Set<string>;
  sizes_shops: Set<string>;
  colours: Set<string>;
  colour_units: Record<string, number>;
  s30: number;
  s90: number;
  ticket: number;
  images: Set<string>;
  handle?: string;
};

// a candidate as built here; cast to CreativeCandidate[] at the end (the feed type has no `image`)
type Cand = Record<string, unknown> & { id: string; signal: string; score: number; design: string | null; desc: string; cat: string | null };

type CategoryTargetsFeed = {
  categories?: { category: string; gtech_cat?: string; target?: number; pace_pct?: number | null; stock_flag?: string }[];
};
type CalendarFeed = { annual_moments?: { date: string; label?: string; end?: string | null; offer?: string | null; cancelled?: boolean }[] };

export type FeedInputs = {
  stock: StockExplorer;
  offers: Record<string, { offer?: string | null }>;
  newArrivals: Record<string, NewArrival>;
  images: ImageIndex;
  shopNames: Record<string, string>;
  bountyPct: Record<string, number>;
  meta: MetaTree | null;
  categoryTargets: CategoryTargetsFeed | null;
  calendar: CalendarFeed | null;
  note: string;
  now: Date;
};

// ---- helpers ----------------------------------------------------------------------------------------
const num = (v: unknown) => {
  const x = Number(v);
  return isFinite(x) ? x : 0;
};
const money = (n: number) => n.toLocaleString("en-US");
const depthOf = (offer: string) => {
  const m = String(offer || "").match(/^(\d+)%/);
  if (m) return +m[1];
  if (/b2g1/i.test(offer || "")) return 33;
  return 0;
};
const sizeRank = (s: string) => {
  const k = String(s || "").toUpperCase().split("/")[0];
  if (SZ[k] != null) return SZ[k];
  const n = parseInt(k, 10);
  return isNaN(n) ? 900 : 100 + n;
};
// "V-Neck H/S-25", "V-Neck H/S-24" and "Trunks PO3-26N" are the same silhouette family; the week must not repeat one
const baseName = (desc: string) => {
  let s = String(desc || "").replace(/\((CH|BL|GR|NEW)\)/gi, " ").trim();
  for (let i = 0; i < 4; i++) s = s.replace(/[\s-]*(PO\s?\d+\w*|\d{2}[A-Z]?)$/i, "").trim();
  return (s || String(desc || "")).toUpperCase();
};
const isBGrade = (design: string, item: string, desc: string) =>
  /\d+B$/.test(String(design || "")) || /-B$/i.test(String(item || "")) || /-B$/i.test(String(desc || ""));
// REJECTS: rejected jerseys and reject codes are never a creative candidate or a shoot
const isReject = (design: string, item: string, desc: string) =>
  /reject|-rej\b|\brej\b|rejection/i.test(String(design || "") + " " + String(item || "") + " " + String(desc || ""));

// ---- the builder -------------------------------------------------------------------------------------
export function buildCreativePlanFeed(input: FeedInputs): CreativePlan {
  const se = input.stock;
  const metaOn = input.meta !== null;
  const pktNow = () => new Date(input.now.getTime() + 5 * 3600e3);
  const stamp = pktNow().toISOString().replace("T", " ").slice(0, 16);
  const ix: Record<string, number> = Object.fromEntries(se.cols.map((k, i) => [k, i]));
  const d = se.dims;
  const at = (r: (string | number)[], key: string) => num(r[ix[key]]);
  const imgBy: Record<string, string> = { ...input.images.by_sku, ...input.images.by_barcode };

  // one record per sellable design
  const D: Record<string, Acc> = {};
  for (const r of se.rows) {
    const qty = num(r[ix.qty]);
    if (qty <= 0) continue;
    if (r[ix.sellable] !== 1 || r[ix.bgrade] === 1) continue;
    const design = d.design[at(r, "design")];
    const cat = d.cat[at(r, "cat")];
    const item = d.item[at(r, "item")];
    const desc = d.design_desc[at(r, "design")];
    if (isReject(design, item, desc)) continue;
    if (isBGrade(design, item, desc) || NONSELL_CAT.test(cat || "")) continue;
    const loc = d.loc_code[at(r, "loc")];
    const type = d.loc_type[at(r, "loc")];
    const size = d.size[at(r, "size")];
    const colour = d.colour[at(r, "colour")];
    const o: Acc =
      D[design] ||
      (D[design] = {
        design,
        desc: desc || item,
        cat,
        dept: d.dept[at(r, "dept")],
        units: 0,
        online: 0,
        shops_units: 0,
        factory: 0,
        shops: {},
        sizes_online: new Set(),
        sizes_shops: new Set(),
        colours: new Set(),
        colour_units: {},
        s30: 0,
        s90: 0,
        ticket: 0,
        images: new Set(),
      });
    o.units += qty;
    o.s30 += num(r[ix.s30]);
    o.s90 += num(r[ix.s90]);
    o.colours.add(colour);
    if (type === "ecom" || type === "retail") o.colour_units[colour] = (o.colour_units[colour] || 0) + qty; // colours a customer can buy
    if (num(r[ix.price]) > o.ticket) o.ticket = num(r[ix.price]);
    if (type === "ecom") {
      o.online += qty;
      o.sizes_online.add(size);
    } else if (type === "retail") {
      o.shops_units += qty;
      o.sizes_shops.add(size);
      const nm = input.shopNames[loc] || d.loc_name[at(r, "loc")] || loc;
      o.shops[nm] = (o.shops[nm] || 0) + qty;
    } else if (type === "central" && loc === FACTORY) o.factory += qty;
    const barcode = String(r[ix.barcode]);
    const u = imgBy[barcode];
    if (u && o.images.size < 6) o.images.add(u);
    const hd = input.images.barcode_product[barcode];
    if (hd && !o.handle) o.handle = hd;
  }

  const designs: Design[] = Object.values(D).map((o): Design => {
    const offer = input.offers[o.design] ? String(input.offers[o.design].offer || "") : "";
    const depth = depthOf(offer);
    const pct = num(input.bountyPct[o.design]);
    const now_price = depth && depth !== 33 ? Math.round(o.ticket * (1 - depth / 100)) : o.ticket;
    const na = input.newArrivals[o.design];
    return {
      design: o.design,
      desc: o.desc,
      cat: o.cat,
      dept: o.dept,
      units: o.units,
      online: o.online,
      shops_units: o.shops_units,
      factory: o.factory,
      shops: Object.entries(o.shops)
        .sort((a, b) => b[1] - a[1])
        .map(([name, units]) => ({ name, units })),
      sizes_online: [...o.sizes_online].sort((a, b) => sizeRank(a) - sizeRank(b)),
      sizes_shops: [...o.sizes_shops].sort((a, b) => sizeRank(a) - sizeRank(b)),
      colours: o.colours.size,
      colours_list: Object.entries(o.colour_units)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([c]) => c),
      s30: o.s30,
      s90: o.s90,
      ticket: o.ticket,
      now_price,
      offer,
      offer_depth: depth,
      bonus_pct: pct,
      stage: na ? "new" : null,
      age_days: na ? na.age_days : null,
      first_sale: na ? na.first_sale : null,
      images: [...o.images],
      has_image: o.images.size > 0,
      url: o.handle ? "https://mendeez.com/products/" + o.handle : null,
      signals: { clear_it: 0, ride_it: 0, new_arrival: 0, category_push: 0, shoot: 0 },
      one_size: false,
      limited_sizes: false,
      best_signal: "",
      score: 0,
    };
  });

  // ---- signal scores ----
  const custAvail = (x: Design) => x.online + x.shops_units;
  const monthNow = pktNow().getUTCMonth() + 1;
  const isWinter = monthNow >= 11 || monthNow <= 2;
  const isSummer = monthNow >= 4 && monthNow <= 9;
  const reSkip = new RegExp(RULES.organic_skip_categories, "i");
  const reWin = new RegExp(RULES.winter_only, "i");
  const reSum = new RegExp(RULES.summer_only, "i");
  const postable = (x: Design) =>
    !reSkip.test(x.cat || "") && !(isWinter && reSum.test(x.cat || "")) && !(isSummer && reWin.test(x.cat || ""));
  const maxPile = Math.max(1, ...designs.filter((x) => x.offer_depth || x.bonus_pct).map(custAvail));

  const catStat: Record<string, { units: number; s30: number; designs: number; cover_months: number }> = {};
  for (const x of designs) {
    const c = catStat[x.cat] || (catStat[x.cat] = { units: 0, s30: 0, designs: 0, cover_months: 0 });
    c.units += x.units;
    c.s30 += x.s30;
    c.designs++;
  }
  for (const c of Object.values(catStat)) c.cover_months = c.s30 > 0 ? c.units / c.s30 : 99;
  const catRank: Record<string, string[]> = {};
  for (const cat of Object.keys(catStat))
    catRank[cat] = designs
      .filter((x) => x.cat === cat && custAvail(x) > 0)
      .sort((a, b) => b.units - a.units)
      .slice(0, 3)
      .map((x) => x.design);
  const maxCatUnits = Math.max(1, ...Object.values(catStat).map((c) => c.units));

  for (const x of designs) {
    const s = x.signals;
    s.clear_it =
      (x.offer_depth || x.bonus_pct) && custAvail(x) > 0
        ? Math.min(100, Math.round((x.offer_depth || 20) * (custAvail(x) / maxPile) * 1.4 + (x.bonus_pct ? 10 : 0)))
        : 0;
    s.ride_it =
      x.units >= RULES.ride_it_min_units && x.s30 >= RULES.ride_it_min_s30
        ? Math.min(100, Math.round(Math.log10(1 + x.s30) * 30 + Math.min(40, (x.units / x.s30) * 8)))
        : 0;
    s.new_arrival =
      x.stage === "new" && x.online > 0 ? Math.min(100, Math.round(100 - ((x.age_days || 0) / RULES.new_days) * 60)) : 0;
    // category push: a category we hold a LOT of that is also slow, only where customers can buy it and it does sell
    const cs = catStat[x.cat] || { cover_months: 0, units: 0, s30: 0 };
    const unitShare = cs.units / maxCatUnits;
    s.category_push =
      catRank[x.cat] && catRank[x.cat].includes(x.design) && cs.units >= 500 && cs.s30 >= 5 && custAvail(x) > 0
        ? Math.min(100, Math.round(60 * unitShare + 40 * Math.min(1, cs.cover_months / 24)))
        : 0;
    if (custAvail(x) === 0) {
      s.clear_it = 0;
      s.ride_it = 0;
      s.category_push = 0;
    }
    // a broken size run is not a creative subject: customers who see the post cannot buy their size
    const szAll = new Set([...x.sizes_online, ...x.sizes_shops]);
    x.one_size = szAll.size > 0 && [...szAll].every((sz) => ONE_SIZE.test(String(sz).trim()));
    x.limited_sizes = !x.one_size && szAll.size > 0 && szAll.size < 3;
    if (x.limited_sizes) {
      s.clear_it = 0;
      s.ride_it = 0;
      s.category_push = 0;
      s.new_arrival = 0;
    }
    if (!postable(x)) {
      s.clear_it = 0;
      s.ride_it = 0;
      s.category_push = 0;
      s.new_arrival = 0;
    }
    s.shoot = !x.has_image ? Math.min(100, Math.round(Math.log10(1 + x.units) * 25 + (x.offer_depth || 0) * 0.6)) : 0;
    const best = [...SIGNALS].sort((a, b) => s[b] - s[a])[0];
    x.best_signal = best;
    x.score = s[best];
  }

  // ---- candidate jobs ----
  const message = (x: Design, sig: string) => {
    const where =
      (x.online > 0 ? "online" : "") +
      (x.online > 0 && x.shops.length ? " and " : "") +
      (x.shops.length
        ? x.shops.length >= 8
          ? "in every Mendeez shop"
          : "at " + x.shops.slice(0, 3).map((s) => s.name).join(", ")
        : "");
    const sizes = [...new Set([...x.sizes_online, ...x.sizes_shops])].sort((a, b) => sizeRank(a) - sizeRank(b));
    const price =
      x.offer_depth && x.offer_depth !== 33
        ? `was PKR ${money(x.ticket)}, now PKR ${money(x.now_price)}`
        : x.offer
          ? `${x.offer} on PKR ${money(x.ticket)}`
          : `PKR ${money(x.ticket)}`;
    const lead =
      sig === "clear_it"
        ? `${x.offer ? x.offer + (x.offer_depth === 33 ? "" : " off") : "Staff pick"}: ${x.desc}`
        : sig === "ride_it"
          ? `Selling fast: ${x.desc}`
          : sig === "new_arrival"
            ? `New in: ${x.desc}`
            : `${x.cat} week: ${x.desc}`;
    return `${lead} · ${price} · sizes ${sizes.join(" ")} · ${where}`;
  };
  const why = (x: Design, sig: string) => {
    const cs = catStat[x.cat] || { cover_months: 0, units: 0, designs: 0 };
    if (sig === "clear_it")
      return `${money(x.units)} units (${x.online} online, ${x.shops_units} in shops) at ${x.offer || "full price"}${x.bonus_pct ? ", shops earn " + x.bonus_pct + "% pushing it" : ""} · sold ${x.s30} in 30 days`;
    if (sig === "ride_it")
      return `sold ${x.s30} in 30 days, ${money(x.units)} still in stock (${(x.units / Math.max(1, x.s30)).toFixed(1)} months at this pace)`;
    if (sig === "new_arrival")
      return `first sold ${x.age_days} days ago · ${x.units} units, ${x.online} online${x.has_image ? "" : " · NO PRODUCT IMAGE"}. Posts of new arrivals are what Usman picks up for ads.`;
    return `${x.cat}: ${money(cs.units)} units across ${cs.designs} designs, ${cs.cover_months >= 99 ? "no sales" : cs.cover_months.toFixed(1) + " months of cover"}`;
  };
  const sizesOf = (x: Design) => [...new Set([...x.sizes_online, ...x.sizes_shops])].sort((a, b) => sizeRank(a) - sizeRank(b)).join(" ");
  const whereOf = (x: Design) =>
    x.online > 0 && x.shops.length >= 8
      ? "online and in every Mendeez shop"
      : x.online > 0
        ? "online" + (x.shops.length ? " and at " + x.shops.slice(0, 2).map((s) => s.name).join(", ") : "")
        : "at " + x.shops.slice(0, 3).map((s) => s.name).join(", ");
  const priceOf = (x: Design) =>
    x.offer_depth && x.offer_depth !== 33
      ? `PKR ${money(x.now_price)} (was ${money(x.ticket)})`
      : x.offer
        ? `${x.offer} on PKR ${money(x.ticket)}`
        : `PKR ${money(x.ticket)}`;
  const brief = (x: Design, sig: string, format: string) => {
    const cols = x.colours_list.length ? x.colours_list.join(", ") : "the colours in stock";
    const hero = x.colours_list[0] || "the hero colour";
    const angle =
      sig === "clear_it"
        ? x.offer_depth === 33
          ? "Deal-led: buy 2 get 1 free - show three pieces together so the deal is obvious without reading"
          : `Price-led: the ${x.offer} off is the hero - the was/now must be readable in one glance`
        : sig === "ride_it"
          ? `Social proof: ${x.s30} sold in the last 30 days - show it worn and moving in real light, "our best-seller right now"`
          : sig === "new_arrival"
            ? "First look: new-drop energy - fit, fabric and details; no discount language"
            : `Range shot: the ${x.cat} wall - ${cols} side by side, then one hero close-up`;
    const shots =
      format === "reel"
        ? `15 s, 3 scenes: (1) ${hero} worn, walking or turning, (2) fabric and stitch close-up, (3) all colours in a row with the price card`
        : format === "story"
          ? `2 frames: (1) ${hero} on model with the price sticker, (2) sizes in stock + "DM or tap to order"`
          : format === "carousel ad"
            ? `4 cards: (1) ${hero} worn, (2) flat lay of ${cols}, (3) detail shot, (4) price + where to buy`
            : format === "static ad"
              ? `1 image: ${hero} on model, clean background, offer text large, logo small`
              : `1 grid image: ${hero} on model or flat lay in brand colours; keep the price in the caption, not on the image`;
    const caption = `${x.desc} - ${priceOf(x)} - sizes ${sizesOf(x)} - ${whereOf(x)}`;
    const cta = x.online > 0 ? "Shop online (link in bio) or visit your nearest Mendeez" : `Visit ${x.shops[0] ? x.shops[0].name : "your nearest Mendeez"}`;
    return { angle, shots, caption, cta, colours: x.colours_list };
  };

  const candidates: Cand[] = [];
  for (const sig of SIGNALS) {
    const ranked = designs
      .filter((x) => x.signals[sig] > 0)
      .sort((a, b) => b.signals[sig] - a.signals[sig] || b.units - a.units)
      .slice(0, 40);
    ranked.forEach((x, i) => {
      const format = FORMATS[sig][i % FORMATS[sig].length]; // vary the format down the ranking: not twelve reels
      candidates.push({
        id: `${sig}:${x.design}`,
        signal: sig,
        rank: i + 1,
        score: x.signals[sig],
        design: x.design,
        desc: x.desc,
        cat: x.cat,
        item_base: baseName(x.desc),
        format,
        format_options: FORMATS[sig],
        channel: CHANNELS[sig],
        colours: x.colours_list,
        message: message(x, sig),
        why: why(x, sig),
        brief: brief(x, sig, format),
        needs_shoot: !x.has_image,
        image: x.images[0] || null,
      });
    });
  }

  // ---- WHAT THE ADS NEED: needs Meta. Without the token none of this runs and ad_sets stays {} ----
  const adSets: NonNullable<CreativePlan["ad_sets"]> = {};
  const advertised = new Set<string>();
  if (metaOn && input.meta) {
    const slug = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 44);
    const todayYmd = pktNow().toISOString().slice(0, 10);
    const isVideoName = (n: string) => /video|reel|hook|ugc|motion|gif/i.test(String(n || ""));
    const GENERIC = new Set(["trouser", "trousers", "pant", "pants", "shirt", "shirts", "tee", "tees", "polo", "polos", "jogger", "joggers", "shorts", "short", "hoodie", "hoodies", "sweatshirt", "sweatshirts", "jacket", "jackets", "fit", "pack", "set"]);
    const STOPW = new Set(["all", "image", "images", "video", "videos", "hook", "think", "the", "and", "new", "ads", "ad", "copy", "group", "ig", "fb", "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec", "for", "with", "mendeez"]);
    const wordsOf = (s: string) =>
      String(s || "")
        .toLowerCase()
        .replace(/[^a-z ]+/g, " ")
        .split(/\s+/)
        .filter((w) => w.length > 2 && !STOPW.has(w))
        .map((w) => w.replace(/s$/, ""));
    // the product an ad is about: a design a customer can buy today whose name shares a DISTINCTIVE word with the ad name
    const designIndex = designs
      .filter((x) => custAvail(x) > 0 && !x.limited_sizes)
      .map((x) => ({ x, w: wordsOf(baseName(x.desc)) }))
      .filter((e) => e.w.length);
    const matchDesign = (name: string): Design | null => {
      const aw = new Set(wordsOf(name));
      let best: Design | null = null;
      let bs = 0;
      for (const e of designIndex) {
        const hit = e.w.filter((t) => aw.has(t));
        if (!hit.length || !hit.some((t) => !GENERIC.has(t))) continue;
        const sc = hit.length / e.w.length;
        if (sc < 0.5) continue;
        if (sc > bs || (best && sc === bs && e.x.s30 > best.s30)) {
          best = e.x;
          bs = sc;
        }
      }
      return best;
    };
    const prodName = (adName: string) => {
      const p =
        String(adName || "")
          .split(/\s*[-|]\s+/)[0]
          .replace(/\s+(image|video|v\d+|copy.*)$/i, "")
          .replace(/[-\s]+$/, "")
          .trim() || String(adName || "");
      return /^\d{3,5}$/.test(p) ? "the Rs " + Number(p).toLocaleString("en-US") + " offer" : p;
    };
    const isCatalogAd = (n: string) => /catalog|\bdpa\b|dynamic/i.test(String(n || ""));
    const adBrief = (kind: string, product: string, x: Design | null, refAd: string | null) => ({
      angle: refAd
        ? `Keep what works in "${refAd}" (the product, the offer, the opening line) and change ONE thing: the first two seconds, the model shot or the background.`
        : "Lead with the product worn, then the reason to buy it now.",
      shots:
        kind === "video"
          ? "9:16, 10 to 15 seconds: a hook in the first 2 seconds, the product worn and moving, a fabric close-up, the price card at the end. Also export 4:5."
          : "One 4:5 and one 9:16: product on model, clean background, price or offer readable at a glance, logo small.",
      caption: x ? `${x.desc} - ${priceOf(x)} - sizes ${sizesOf(x)}` : product,
      cta: "Shop now",
      colours: x ? x.colours_list : [],
    });

    const needs: {
      adset: { id: string; name: string; campaign: string };
      ref_ad: string;
      spend: number;
      x: Design | null;
      product: string;
      offer_text: string | null;
      nums: Record<string, number>;
      kind: string;
      k: number;
      why: string;
    }[] = [];
    for (const c of input.meta) {
      for (const s of c.adsets) {
        const live = s.ads.filter((a) => a.status === "ACTIVE" && a.metrics && num(a.metrics.spend) > 0);
        adSets[s.id] = {
          name: s.name,
          campaign: c.campaign.name || "",
          campaign_since: c.campaign.since,
          campaign_until: c.campaign.until,
          adset_end: s.end,
          ads: live.map((a) => ({ id: a.id, name: a.name, spend_7d: Math.round(num(a.metrics.spend)), roas: num(a.metrics.roas), ctr: num(a.metrics.ctr) })),
        };
        for (const a of live) {
          const m = matchDesign(a.name);
          if (m) advertised.add(m.design);
        }
        const sp = live.reduce((t, a) => t + num(a.metrics.spend), 0);
        if (sp < AD_NEED.min_adset_spend_7d || !live.length) continue;
        const top = live.slice().sort((a, b) => num(b.metrics.spend) - num(a.metrics.spend))[0];
        const share = num(top.metrics.spend) / sp;
        const vids = live.filter((a) => isVideoName(a.name)).length;
        if (isCatalogAd(top.name)) continue;
        const product = prodName(top.name);
        const x = matchDesign(top.name) || matchDesign(s.name);
        const flat = String(top.name || "").match(/^\s*(\d{3,5})\s*[-|]\s*(?:image|video|carousel|static)\b/i);
        const base = {
          adset: { id: s.id, name: s.name, campaign: c.campaign.name || "" },
          ref_ad: top.name,
          spend: sp,
          x,
          product,
          offer_text: !x && flat ? "Flat Rs " + Number(flat[1]).toLocaleString("en-US") : null,
          nums: {
            spend_7d: Math.round(sp),
            live_ads: live.length,
            videos: vids,
            top_share_pct: Math.round(share * 100),
            top_roas: num(top.metrics.roas),
            top_ctr: num(top.metrics.ctr),
            top_freq: num(top.metrics.freq),
          },
        };
        const where = `ad set "${s.name}" (${c.campaign.name || ""})`;
        const pieces: [string, string][] = [];
        if (share >= AD_NEED.one_ad_share) {
          const why = `"${top.name}" takes ${Math.round(share * 100)}% of the Rs ${Math.round(sp).toLocaleString("en-US")} this ad set spent in 7 days (ROAS ${num(top.metrics.roas).toFixed(2)}, click rate ${num(top.metrics.ctr).toFixed(1)}%). If it tires, nothing is behind it.`;
          const topKind = vids === 0 || !isVideoName(top.name) ? "video" : "image";
          const otherKind = vids === 0 || !isVideoName(top.name) ? "image" : "video";
          pieces.push([topKind, why], [otherKind, why]);
        } else if (vids === 0)
          pieces.push(["video", `No video is running in this ad set (Rs ${Math.round(sp).toLocaleString("en-US")} in 7 days on ${live.length} image ad${live.length === 1 ? "" : "s"}).`]);
        if (!pieces.length && live.length < AD_NEED.min_live_ads)
          pieces.push(["image", `Only ${live.length} ad${live.length === 1 ? " is" : "s are"} live in this ad set (Rs ${Math.round(sp).toLocaleString("en-US")} in 7 days). It needs at least ${AD_NEED.min_live_ads}.`]);
        const tired = live.find((a) => num(a.metrics.freq) >= AD_NEED.fatigue_freq && num(a.metrics.spend) / sp >= 0.3);
        if (tired && !pieces.length)
          pieces.push([isVideoName(tired.name) ? "video" : "image", `"${tired.name}" has been shown ${num(tired.metrics.freq).toFixed(1)} times to the same people this week. It needs a fresh version.`]);
        pieces.slice(0, AD_NEED.max_per_adset).forEach((p, k) => needs.push({ ...base, kind: p[0], k, why: p[1] + ` For ${where}.` }));
      }
    }

    const maxNeed = Math.max(1, ...needs.map((nd) => nd.spend));
    for (const nd of needs) {
      const x = nd.x;
      candidates.push({
        id: `ad_need:${nd.adset.id}:${nd.kind}${nd.k}`,
        signal: "ad_need",
        rank: 0,
        score: 60 + Math.min(38, Math.round((38 * nd.spend) / maxNeed)) - nd.k,
        design: x ? x.design : null,
        desc: `New ${nd.kind} ad: ${nd.product}`,
        title: `New ${nd.kind} ad: ${nd.product}`,
        cat: x ? x.cat : "Ads",
        item_base: null,
        format: nd.kind === "video" ? "video ad" : "static ad",
        format_options: ["video ad", "static ad", "carousel ad"],
        channel: "Meta ad, through Usman",
        colours: x ? x.colours_list : [],
        message: `Make a new ${nd.kind} of ${nd.product} for the ads. It must look different from "${nd.ref_ad}", not a resize of it.`,
        why: nd.why,
        brief: adBrief(nd.kind, nd.product, x, nd.ref_ad),
        adset: nd.adset,
        ref_ad: nd.ref_ad,
        ad_numbers: nd.nums,
        offer_text: nd.offer_text || null,
        needs_shoot: false,
        image: x ? x.images[0] || null : null,
      });
    }

    // a category behind its sales pace with stock to sell: its best in-stock seller gets a video
    const behind = (input.categoryTargets?.categories || [])
      .filter((c) => num(c.target) > 0 && c.pace_pct != null && num(c.pace_pct) < AD_NEED.category_pace_pct && c.stock_flag !== "out")
      .sort((a, b) => num(a.pace_pct) - num(b.pace_pct))
      .slice(0, AD_NEED.max_categories);
    behind.forEach((c, i) => {
      const pool = designs
        .filter((x) => x.cat === c.gtech_cat && x.online > 0 && !x.limited_sizes && x.has_image)
        .sort((a, b) => b.s30 - a.s30);
      const x = pool.find((p) => !advertised.has(p.design)) || pool[0];
      if (!x) return;
      candidates.push({
        id: `ad_need:cat-${slug(c.category)}:video0`,
        signal: "ad_need",
        rank: 0,
        score: 78 - i * 3,
        design: x.design,
        desc: `New video ad: ${x.desc}`,
        title: `New video ad: ${c.category} (${x.desc})`,
        cat: x.cat,
        item_base: null,
        format: "video ad",
        format_options: ["video ad", "static ad", "carousel ad"],
        channel: "Meta ad, through Usman",
        colours: x.colours_list,
        message: `${c.category} needs a fresh ad. Make a video of ${x.desc}, its best seller in stock (${x.s30} sold in 30 days).`,
        why: `${c.category} is at ${Math.round(num(c.pace_pct))}% of its sales pace this month, with stock to sell${advertised.has(x.design) ? "" : ", and no live ad is about this product"}.`,
        brief: adBrief("video", x.desc, x, null),
        adset: null,
        ref_ad: null,
        ad_numbers: { category: c.category, pace_pct: Math.round(num(c.pace_pct)) },
        needs_shoot: false,
        image: x.images[0] || null,
      });
    });

    // a sale or event inside 10 days: the offer creatives, before the day
    const soon = (input.calendar?.annual_moments || [])
      .filter((m) => m.date >= todayYmd && !m.cancelled)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
    if (soon) {
      const dd = Math.round((Date.parse(soon.date + "T00:00:00Z") - Date.parse(todayYmd + "T00:00:00Z")) / 86400e3);
      const label = String(soon.label || "").replace(/\s*\(.*$/, "").trim() || String(soon.label || "");
      if (dd <= AD_NEED.moment_days) {
        const kinds: [string, string][] = [["video", "One video"], ["image", "One offer image"], ["image", "One image of the hero products"]];
        kinds.forEach((p, k) =>
          candidates.push({
            id: `ad_need:moment-${soon.date}:${p[0]}${k}`,
            signal: "ad_need",
            rank: 0,
            score: 97 - k,
            design: null,
            desc: `${label}: ${p[1].toLowerCase()}`,
            title: `${label}: ${p[1].toLowerCase()}`,
            cat: "Campaign",
            item_base: null,
            format: p[0] === "video" ? "video ad" : "static ad",
            format_options: ["video ad", "static ad", "carousel ad"],
            channel: "Meta ad, through Usman + IG and FB",
            colours: [],
            message: `${p[1]} for ${label} (${soon.date}). Confirm the exact offer and prices with Ata before you design it.`,
            why: `${label} starts in ${dd} day${dd === 1 ? "" : "s"}. The ads need the creative the day before.`,
            brief: {
              angle: `${label}: the offer is the hero. One message, one price point, readable in a second.`,
              shots: p[0] === "video" ? "9:16, 10 seconds: the offer in the first frame, three hero products, the end date." : "4:5 and 9:16: the offer large, the end date, logo small.",
              caption: label,
              cta: "Shop the sale",
              colours: [],
            },
            adset: null,
            ref_ad: null,
            ad_numbers: { moment: soon.date, days_out: dd },
            campaign_dates: { name: label, from: soon.date, to: soon.end || null },
            offer_text: soon.offer ? String(soon.offer).slice(0, 160) : null,
            offer_pending: !soon.offer,
            due_by: soon.date,
            needs_shoot: false,
            image: null,
          }),
        );
      }
    }
  }

  // ---- A STORY A DAY: no Meta needed ----
  const storyPool: { x: Design; sc: number }[] = [];
  for (const x of designs) {
    if (x.online <= 0 || x.limited_sizes || !x.has_image || !postable(x)) continue;
    const sc =
      x.signals.new_arrival > 0
        ? 60 + x.signals.new_arrival * 0.4
        : x.signals.ride_it > 0
          ? 30 + x.signals.ride_it * 0.4
          : x.signals.clear_it > 0
            ? x.signals.clear_it * 0.4
            : 0;
    if (sc > 0) storyPool.push({ x, sc });
  }
  storyPool.sort((a, b) => b.sc - a.sc);
  const storyBase = new Set<string>();
  for (const e of storyPool) {
    const x = e.x;
    const bn = baseName(x.desc);
    if (storyBase.has(bn)) continue;
    storyBase.add(bn);
    if (storyBase.size > 14) break;
    const lead = x.signals.new_arrival > 0 ? "New in" : x.signals.ride_it > 0 ? "Selling fast" : x.offer || "On offer";
    candidates.push({
      id: `story:${x.design}`,
      signal: "story",
      rank: storyBase.size,
      score: Math.round(e.sc),
      design: x.design,
      desc: x.desc,
      cat: x.cat,
      item_base: bn,
      format: "story",
      format_options: ["story"],
      channel: "IG + FB story",
      colours: x.colours_list,
      message: `${lead}: ${x.desc} · ${priceOf(x)} · sizes ${sizesOf(x)}`,
      why:
        x.signals.new_arrival > 0
          ? `first sold ${x.age_days} days ago, ${x.online} online`
          : x.signals.ride_it > 0
            ? `sold ${x.s30} in 30 days, ${money(x.units)} in stock`
            : `${money(x.units)} units at ${x.offer}`,
      brief: {
        angle: `${lead}. One product, one reason, one tap to buy.`,
        shots: `3 frames: (1) ${x.colours_list[0] || "the hero colour"} on model with the price sticker, (2) the sizes in stock, (3) a close-up with the link sticker.`,
        caption: `${x.desc} - ${priceOf(x)}`,
        cta: x.url ? `Link sticker to ${x.url}` : "Link sticker to the product page",
        colours: x.colours_list,
      },
      url: x.url || null,
      needs_shoot: false,
      image: x.images[0] || null,
    });
  }

  candidates.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const shoot_list = designs
    .filter((x) => !x.has_image)
    .sort((a, b) => b.signals.shoot - a.signals.shoot)
    .slice(0, 150)
    .map((x) => ({
      design: x.design,
      desc: x.desc,
      cat: x.cat,
      units: x.units,
      online: x.online,
      offer: x.offer || null,
      bonus_pct: x.bonus_pct,
      score: x.signals.shoot,
      colours: x.colours,
    }));

  const categories = Object.entries(catStat)
    .map(([cat, c]) => ({
      cat,
      units: c.units,
      s30: c.s30,
      designs: c.designs,
      cover_months: c.cover_months >= 99 ? null : +c.cover_months.toFixed(1),
    }))
    .sort((a, b) => b.units - a.units);

  const out = {
    generated: stamp,
    stock_as_of: se.generated || "",
    images_synced: input.images.synced_at || "",
    note: input.note,
    rules: RULES,
    totals: {
      designs: designs.length,
      with_image: designs.filter((x) => x.has_image).length,
      without_image: designs.filter((x) => !x.has_image).length,
      on_offer: designs.filter((x) => x.offer).length,
      new_arrivals: designs.filter((x) => x.stage === "new").length,
      candidates: candidates.length,
    },
    categories,
    candidates: candidates as unknown as CreativeCandidate[],
    shoot_list,
    ad_sets: adSets,
    not_online_new: designs
      .filter((x) => x.stage === "new" && x.online === 0)
      .map((x) => ({ design: x.design, desc: x.desc, cat: x.cat, units: x.units }))
      .slice(0, 30),
    // the feed type declares designs[x].images as a count; the feed has always carried the image URL list
    designs: Object.fromEntries(designs.map((x) => [x.design, x])) as unknown as Record<string, CreativeDesignStock>,
  };
  const txt = JSON.stringify(out);
  if (/"cost"|"prime"|"margin"|"revenue"|value_cost|value_retail/.test(txt))
    throw new Error("refusing to build: a cost or revenue field slipped into the creative feed");
  return out as unknown as CreativePlan;
}

// ---- the live build ----------------------------------------------------------------------------------
/**
 * Builds the whole feed from live reads: GTech (stock, prices, promo offers, new arrivals), Shopify (every product
 * photo) and, only when META_ACCESS_TOKEN is set, Meta. Throws if GTech or Shopify fails; Meta failures only
 * switch Meta off for this build and say so in the note.
 */
export async function buildLiveCreativePlan(): Promise<CreativePlan> {
  const now = new Date();
  // the editable inputs come from app_config. A missing row is never replaced by zeros or an old file:
  // the part of the feed that needs it is left out and the page says so (see `missing` below)
  const [stock, discount, newArrivals, images, shops, bounty, categoryTargets, calendar] = await Promise.all([
    getStockExplorer(),
    getDiscountLive(),
    loadNewArrivals(),
    loadShopifyImages(),
    readAppConfig<{ names?: Record<string, string> }>("shop_capacity"),
    readAppConfig<{ designs?: Record<string, { pct?: number }> }>("bounty_plan"),
    readAppConfig<CategoryTargetsFeed>("category_targets"),
    readAppConfig<CalendarFeed>("calendar"),
  ]);

  let meta: MetaTree | null = null;
  let metaNote = META_OFF_NOTE;
  if (metaTokenSet()) {
    try {
      meta = await loadMetaTree();
      metaNote = "Meta: ad sets and last-7-day ads are live.";
    } catch (e) {
      const reason = e instanceof Error ? e.message : "unknown error";
      metaNote = `Meta data is off this build (${reason.slice(0, 160)}). Ad sets, ad-need jobs, went-live data and campaign dates are not shown.`;
    }
  }

  const bountyPct: Record<string, number> = {};
  for (const [dn, v] of Object.entries(bounty?.designs || {})) bountyPct[dn] = num(v?.pct);

  // what is missing is named on the page; the sections that need it are left out, not filled with zeros
  const missing: string[] = [];
  if (!shops) missing.push("shop capacity (shop names come from GTech instead)");
  if (!bounty) missing.push("bounty plan (old-stock bounty percentages are not applied)");
  if (meta && !categoryTargets) missing.push("category targets (category video ad jobs are not shown)");
  if (meta && !calendar) missing.push("calendar (sale and event ad jobs are not shown)");
  if (missing.length) markFallback("creative-plan", `Creative inputs are not saved in the app yet: ${missing.join("; ")}.`);
  else clearFallback("creative-plan");
  const inputNote = missing.length ? ` Not saved in the app yet: ${missing.join("; ")}.` : "";

  const imageNote =
    images.variants_truncated > 0 ? ` ${images.variants_truncated} Shopify products had more than 100 variants; their extra barcodes have no photo link here.` : "";
  const note =
    `Creative engine feed, built LIVE at ${new Date(now.getTime() + 5 * 3600e3).toISOString().slice(0, 16).replace("T", " ")} PKT ` +
    `from Shopify (product photos, ${images.products} products) and GTech (stock, prices, promo offers, new arrivals). ` +
    `Units and PUBLIC prices only - never cost, margin or revenue. ${metaNote}${imageNote}${inputNote}`;

  return buildCreativePlanFeed({
    stock,
    offers: discount.offers,
    newArrivals,
    images,
    shopNames: shops?.names || {},
    bountyPct,
    meta,
    categoryTargets: meta ? categoryTargets : null,
    calendar: meta ? calendar : null,
    note,
    now,
  });
}
