// The finance control cards: one card per control, red first, each with its value, its rule and its owner.
// Port of finance-dashboard/lib/finance_v2.js controls(). Values come from live feeds; thresholds from the
// `finance_controls` config (lib/finance/controls-config.ts). A card whose source is not available, or not built on the
// new app yet, is grey and says why. Nothing is estimated. Pure functions.

import { DSR_AMBER_DAYS, DSR_RED_DAYS, STATUS_ORDER } from "@/lib/constants";
import type { ControlCard, ControlInputs, FinanceControls } from "@/lib/types";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const rs = (n: number) => "Rs " + pkr.format(Math.round(n));
const pct = (part: number, base: number) => (base > 0 ? Math.round((100 * part) / base) : null);

export function controlCards(input: ControlInputs, c: FinanceControls): ControlCard[] {
  const cards: ControlCard[] = [];

  // 1a daily sales reports the shops have not punched in GTech. It says nothing about the cash: that is the next card.
  {
    const d = input.dsr;
    const base = { key: "dsr", title: "DSR not entered in GTech", owner: "Shop managers, then Faraz", href: "/outlets/cash" };
    const rule = `amber from ${DSR_AMBER_DAYS} sales day without a Daily Sales Report, red from ${DSR_RED_DAYS}`;
    if (!d) cards.push({ ...base, status: "grey", value: "The shop cash book could not be read.", rule });
    else
      cards.push({
        ...base,
        rule,
        status: d.worst >= DSR_RED_DAYS ? "red" : d.worst >= DSR_AMBER_DAYS ? "amber" : "green",
        value: d.shops ? `${d.shops} ${d.shops === 1 ? "shop is" : "shops are"} behind, in days: ${d.names.join(", ")}` : "Every shop has entered its Daily Sales Report up to the last full day",
      });
  }

  // 1b cash collected but not deposited (deposits recorded in the dashboard, 30 days)
  {
    const t = input.cash;
    const base = { key: "unbanked", title: "Cash not deposited", owner: "Shop managers, then Waqar; Shoaib signs off", href: "/outlets/cash" };
    const rule = `red under ${c.unbanked.red_deposit_pct}% banked, amber under ${c.unbanked.amber_deposit_pct}%`;
    if (!t) cards.push({ ...base, status: "grey", value: "The shop cash book could not be read.", rule });
    else
      cards.push({
        ...base,
        rule,
        status: t.cash_collected <= 0 ? "grey" : t.deposit_pct < c.unbanked.red_deposit_pct ? "red" : t.deposit_pct < c.unbanked.amber_deposit_pct ? "amber" : "green",
        value: `${rs(t.float_now)} waiting in ${t.stores_reporting} ${t.stores_reporting === 1 ? "shop" : "shops"} · 30 days: ${rs(t.cash_collected)} to deposit, ${t.deposit_pct}% deposited, ${rs(t.unbanked)} not deposited (deposits recorded in the dashboard)`,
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

  // 7 purchase orders past their grace with no weekly answer (same count as Planning > Open orders)
  {
    const o = input.orders;
    const base = { key: "po", title: "Open purchase orders unanswered", owner: "Sufyan", href: "/planning/orders" };
    const rule = `amber at ${c.open_orders.amber_unanswered}, red at ${c.open_orders.red_unanswered}`;
    if (!o) cards.push({ ...base, status: "grey", value: "The open orders could not be read from GTech.", rule });
    else
      cards.push({
        ...base,
        rule,
        status: o.needAnswer >= c.open_orders.red_unanswered ? "red" : o.needAnswer >= c.open_orders.amber_unanswered ? "amber" : "green",
        value: `${o.needAnswer} purchase orders past their grace without a weekly answer · ${o.pos} open POs, ${pkr.format(o.remaining)} pieces`,
      });
  }

  // 8 daily stock count: shops under the on-time limit this month
  {
    const a = input.audit;
    const base = { key: "selfaudit", title: "Daily self audit", owner: "Faraz; Shoaib reviews variances", href: "/retail/audit" };
    const rule = `red under ${c.self_audit.red_on_time_pct}% on time, amber under ${c.self_audit.amber_on_time_pct}%`;
    if (!a || !a.length) cards.push({ ...base, status: "grey", value: "The stock count report could not be read.", rule });
    else {
      const judged = a.filter((s) => s.pct != null);
      const low = judged.filter((s) => (s.pct as number) < c.self_audit.amber_on_time_pct);
      const veryLow = judged.filter((s) => (s.pct as number) < c.self_audit.red_on_time_pct);
      const never = a.filter((s) => s.counted === 0 && s.pct != null);
      cards.push({
        ...base,
        rule,
        status: !judged.length ? "grey" : veryLow.length ? "red" : low.length ? "amber" : "green",
        value: `${low.length} of ${a.length} shops under ${c.self_audit.amber_on_time_pct}% on time this month${never.length ? "; never counted: " + never.map((s) => s.name).join(", ") : ""}`,
      });
    }
  }

  // 9 photo walk defects and head-office visits
  {
    const w = input.walk;
    const base = { key: "pwalk", title: "Photo walk defects and ASM visits", owner: "Faraz", href: "/outlets/walk" };
    const rule = `red when a defect is older than ${c.photo_walk.red_defects_over_days} days or a visit is overdue`;
    if (!w) cards.push({ ...base, status: "grey", value: "The photo walk digest could not be read.", rule });
    else
      cards.push({
        ...base,
        rule,
        status: w.over7 > 0 || w.visitDue.length ? "red" : w.open > 0 || w.notWalked > 0 ? "amber" : "green",
        value: `${w.open} open defects, ${w.red} red, ${w.over7} older than ${c.photo_walk.red_defects_over_days} days · ${w.notWalked} shops not walked · ASM visits due: ${w.visitDue.join(", ") || "none"}`,
      });
  }

  // 10 flagged till rewards paid with no verdict from the area manager or finance
  {
    const r = input.rewards;
    const base = { key: "rewards", title: "Flagged rewards awaiting a verdict", owner: "Faraz, then Shoaib", href: "/outlets/cash" };
    const rule = `amber at ${c.reward_reviews.amber_open} open, red at ${c.reward_reviews.red_open}`;
    if (!r) cards.push({ ...base, status: "grey", value: "The commission ledger or the cash book could not be read.", rule });
    else
      cards.push({
        ...base,
        rule,
        status: r.open >= c.reward_reviews.red_open ? "red" : r.open >= c.reward_reviews.amber_open ? "amber" : "green",
        value: `${r.open} flagged rewards paid without a review this month (${r.flagged} flagged in all)`,
      });
  }

  // 11 voided cash entries: a shop that voids a lot is worth a look
  {
    const v = input.voids;
    const base = { key: "voids", title: "Voided cash entries", owner: "Shoaib", href: "/outlets/cash" };
    const rule = `amber at ${c.voids.amber_per_shop} voids in a shop in a month, red at ${c.voids.red_per_shop}`;
    if (!v) cards.push({ ...base, status: "grey", value: "The cash book could not be read.", rule });
    else {
      const total = v.reduce((s, x) => s + x.count, 0);
      const worst = v.reduce((m, x) => Math.max(m, x.count), 0);
      const top = [...v].filter((x) => x.count > 0).sort((a, b) => b.count - a.count).slice(0, 3);
      const late = v.reduce((s, x) => s + x.late, 0);
      cards.push({
        ...base,
        rule,
        status: worst >= c.voids.red_per_shop ? "red" : worst >= c.voids.amber_per_shop ? "amber" : "green",
        value: `${total} entries voided this month (${rs(v.reduce((s, x) => s + x.amount, 0))})${late ? `, ${late} of them for an earlier month` : ""}${top.length ? " · most: " + top.map((x) => `${x.name} ${x.count}`).join(", ") : ""}`,
      });
    }
  }

  // 12 discount and return outliers (median and MAD rule, last 30 days)
  {
    const o = input.outliers;
    const base = { key: "outliers", title: "Discount and return outliers", owner: "Faraz, escalates to Shoaib", href: "/retail" };
    const rule = "amber on any outlier (median and MAD rule)";
    if (!o) cards.push({ ...base, status: "grey", value: "The exceptions could not be read from GTech.", rule });
    else
      cards.push({
        ...base,
        rule,
        status: o.discount + o.returns + o.shops ? "amber" : "green",
        value: `${o.discount} salesperson discount outlier(s), ${o.returns} return outlier(s), ${o.shops} shop return outlier(s) in ${o.days} days${o.names.length ? ": " + o.names.slice(0, 4).join(", ") : ""}`,
      });
  }

  // Not measured on the new app yet: say so instead of showing green.
  const notYet = (key: string, title: string, owner: string, href: string, why: string) =>
    cards.push({ key, title, status: "grey", value: why, rule: "not measured here yet", owner, href });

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
