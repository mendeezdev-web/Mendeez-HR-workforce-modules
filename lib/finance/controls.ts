// The finance control cards: one card per control, red first, each with its value, its rule and its owner.
// Port of finance-dashboard/lib/finance_v2.js controls(). Values come from live feeds; thresholds from the
// `finance_controls` config (lib/finance/controls-config.ts). A card whose source is not available, or not built on the
// new app yet, is grey and says why. Nothing is estimated. Pure functions.

import type { FinanceControls } from "./controls-config";

export type CardStatus = "red" | "amber" | "green" | "grey";

export type ControlCard = {
  key: string;
  title: string;
  status: CardStatus;
  value: string;
  rule: string;
  owner: string;
  href: string;
};

export type ControlInputs = {
  cash: { cash_collected: number; banked: number; unbanked: number; deposit_pct: number; float_now: number; stores_reporting: number } | null;
  cardDays: { days: number; amount: number } | null;
  transfers: { count: number; pieces: number; oldest: number } | null;
  targets: {
    days_elapsed: number;
    retail_target: number;
    retail_mtd: number;
    retail_proj: number;
    ecom: { target: number; mtd: number; proj: number };
  } | null;
  giftkarte: { outstanding: number; recorded: number; openMonths: number; worst: "red" | "amber" | "open" | "none" } | null;
};

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const rs = (n: number) => "Rs " + pkr.format(Math.round(n));
const pct = (part: number, base: number) => (base > 0 ? Math.round((100 * part) / base) : null);

export const STATUS_ORDER: Record<CardStatus, number> = { red: 0, amber: 1, green: 2, grey: 3 };

export function controlCards(input: ControlInputs, c: FinanceControls): ControlCard[] {
  const cards: ControlCard[] = [];

  // 1 cash collected but not banked (daily sales reports, 30 days)
  {
    const t = input.cash;
    const base = { key: "unbanked", title: "Cash collected but not banked", owner: "Shop managers, then Waqar; Shoaib signs off", href: "/finance/recon" };
    const rule = `red under ${c.unbanked.red_deposit_pct}% banked, amber under ${c.unbanked.amber_deposit_pct}%`;
    if (!t) cards.push({ ...base, status: "grey", value: "The daily sales reports could not be read.", rule });
    else
      cards.push({
        ...base,
        rule,
        status: t.cash_collected <= 0 ? "grey" : t.deposit_pct < c.unbanked.red_deposit_pct ? "red" : t.deposit_pct < c.unbanked.amber_deposit_pct ? "amber" : "green",
        value: `${rs(t.float_now)} sitting in ${t.stores_reporting} shops · 30 days: ${rs(t.cash_collected)} collected, ${t.deposit_pct}% banked, ${rs(t.unbanked)} not banked`,
      });
  }

  // 2 card sales with no settlement
  {
    const d = input.cardDays;
    const base = { key: "card", title: "Card sales not settled", owner: "Shop managers; Shoaib ticks the bank", href: "/outlets/cash" };
    const rule = `amber at ${c.card_slips.amber_missing_days} shop-day, red at ${c.card_slips.red_missing_days}`;
    if (!d) cards.push({ ...base, status: "grey", value: "The shop cash feed could not be read.", rule });
    else
      cards.push({
        ...base,
        rule,
        status: d.days >= c.card_slips.red_missing_days ? "red" : d.days >= c.card_slips.amber_missing_days ? "amber" : "green",
        value: `${d.days} shop-days this month with card sales and no card settlement in the daily sales report (${rs(d.amount)} of card sales)`,
      });
  }

  // 3 transfers in the air
  {
    const t = input.transfers;
    const base = { key: "sti", title: "Transfers in the air", owner: "Sufyan and the receiving shop", href: "/warehouse/air" };
    const rule = `amber after ${c.transfers.amber_oldest_days} days, red after ${c.transfers.red_oldest_days}`;
    if (!t) cards.push({ ...base, status: "grey", value: "The transfers feed could not be read.", rule });
    else
      cards.push({
        ...base,
        rule,
        status: t.oldest > c.transfers.red_oldest_days ? "red" : t.oldest > c.transfers.amber_oldest_days ? "amber" : "green",
        value: `${t.count} transfers, ${pkr.format(t.pieces)} pieces issued and not received, oldest ${t.oldest} days`,
      });
  }

  // 4 month trajectory against target
  {
    const t = input.targets;
    const base = { key: "traj", title: "Month trajectory against target", owner: "Faraz and Sameer; escalation to Ata", href: "/outlets/commission" };
    const rule = `red under ${c.trajectory.red_pct}% of target, amber under ${c.trajectory.amber_pct}%, judged from day ${c.trajectory.from_day}`;
    if (!t) cards.push({ ...base, status: "grey", value: "The targets feed could not be read.", rule });
    else {
      const rp = pct(t.retail_proj, t.retail_target);
      const ep = pct(t.ecom.proj, t.ecom.target);
      const judged = t.days_elapsed >= c.trajectory.from_day;
      const worst = Math.min(rp ?? Infinity, ep ?? Infinity);
      cards.push({
        ...base,
        rule,
        status: !judged || worst === Infinity ? "grey" : worst < c.trajectory.red_pct ? "red" : worst < c.trajectory.amber_pct ? "amber" : "green",
        value:
          `Retail ${rs(t.retail_mtd)} of ${rs(t.retail_target)} after ${t.days_elapsed} days, heading for ${rs(t.retail_proj)}${rp != null ? ` (${rp}%)` : ""}` +
          ` · e-commerce ${rs(t.ecom.mtd)} of ${rs(t.ecom.target)}, heading for ${rs(t.ecom.proj)}${ep != null ? ` (${ep}%)` : ""}` +
          (judged ? "" : ` · judged from day ${c.trajectory.from_day}`),
      });
    }
  }

  // 5 GiftKarte receivable
  {
    const g = input.giftkarte;
    const base = { key: "giftkarte", title: "GiftKarte receivable", owner: "Shoaib records the statement and the payment", href: "/finance/working-capital#giftkarte" };
    const rule = `amber ${c.giftkarte.amber_days_after_month} days after the month, red after ${c.giftkarte.red_days_after_month}; red when the statement differs from the till`;
    if (!g) cards.push({ ...base, status: "grey", value: "The GiftKarte redemptions or settlements could not be read.", rule });
    else
      cards.push({
        ...base,
        rule,
        // Nothing recorded yet means unreconciled, not proven overdue: amber, as on the old screen.
        status: g.recorded === 0 ? (g.outstanding > 0 ? "amber" : "green") : g.worst === "red" ? "red" : g.worst === "amber" ? "amber" : "green",
        value: `${g.recorded ? "" : "No statement or payment recorded yet. "}${rs(g.outstanding)} redeemed and not matched to a payment across ${g.openMonths} closed month(s)`,
      });
  }

  // 6 policy conflicts (from the config until the policy system tracks them)
  {
    const p = c.policy_conflicts;
    cards.push({
      key: "policy",
      title: "Policy against system conflicts",
      status: p.open > 0 ? "amber" : "green",
      value: `${p.open} unresolved${p.items.length ? ": " + p.items.join("; ") : ""}`,
      rule: "any unresolved conflict stays amber until Ata rules",
      owner: "Shoaib and Ata",
      href: "/policy",
    });
  }

  // Not measured on the new app yet: say so instead of showing green.
  const notYet = (key: string, title: string, owner: string, href: string, why: string) =>
    cards.push({ key, title, status: "grey", value: why, rule: "not measured here yet", owner, href });
  notYet("rewards", "Flagged rewards awaiting a verdict", "Faraz, then Shoaib", "/outlets/cash", "The split-bill reward flags are not read on this screen yet.");
  notYet("voids", "Voided cash entries", "Shoaib", "/outlets/cash", "The void trail is not read on this screen yet.");
  notYet("selfaudit", "Daily self audit", "Faraz; Shoaib reviews variances", "/retail/audit", "On-time percentages per shop are not computed on this screen yet.");
  notYet("pwalk", "Photo walk defects and ASM visits", "Faraz", "/outlets/walk", "The photo walk digest is not built on the new app yet.");
  notYet("outliers", "Discount and return outliers", "Faraz, escalates to Shoaib", "/consultant", "The exceptions feed is not built on the new app yet.");
  notYet("po", "Open purchase orders unanswered", "Sufyan", "/planning", "The weekly PO answers are not counted on this screen yet.");

  return cards.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
}

/** Card sales without a settlement: shop-days in [from, to] with card sales at the till and nothing settled in the report. */
export function unsettledCardDays(
  shops: { days: { d: string; pos: { card: number }; dsr: { filed: boolean; terminals?: { settle: number }[] } }[] }[],
  from: string,
  to: string,
): { days: number; amount: number } {
  let days = 0;
  let amount = 0;
  for (const s of shops)
    for (const d of s.days) {
      if (d.d < from || d.d > to || !(d.pos.card > 0)) continue;
      const settled = (d.dsr.terminals ?? []).reduce((t, x) => t + (Number(x.settle) || 0), 0);
      if (settled > 0) continue;
      days += 1;
      amount += d.pos.card;
    }
  return { days, amount };
}
