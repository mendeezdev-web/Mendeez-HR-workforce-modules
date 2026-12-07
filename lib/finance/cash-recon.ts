// Cash banking reconciliation: cash collected at the till against cash banked, per shop. Pure functions.
// Port of finance-dashboard/tools/refresh_cashrecon.ps1 (same definitions, same flags):
//   banked   = deposited in bank + transferred to head office + transferred to the agency
//   unbanked = collected - banked - shop expenses
//   flag     = low_volume under Rs 50,000 collected, investigate under 50% banked, watch under 80%, else ok
// A gap is cash not yet banked to reconcile against bank statements. It is not proof of loss.

export type CashReconRaw = {
  loc: unknown;
  name: unknown;
  cash_collected: unknown;
  deposited: unknown;
  to_ho: unknown;
  to_agency: unknown;
  expenses: unknown;
  days_reported: unknown;
  last_day: unknown;
  float_now: unknown;
};

export type CashReconFlag = "low_volume" | "investigate" | "watch" | "ok";

export type CashReconShop = {
  code: string;
  name: string;
  cash_collected: number;
  deposited: number;
  to_ho: number;
  to_agency: number;
  expenses: number;
  banked: number;
  unbanked: number;
  deposit_pct: number;
  float_now: number;
  days_reported: number;
  last_day: string;
  flag: CashReconFlag;
};

export type CashReconTotals = {
  cash_collected: number;
  banked: number;
  expenses: number;
  unbanked: number;
  deposit_pct: number;
  float_now: number;
  stores_reporting: number;
  stores_investigate: number;
};

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function one(n: number) {
  return Math.round(n * 10) / 10;
}

export function shapeCashRecon(raw: CashReconRaw[]): { shops: CashReconShop[]; totals: CashReconTotals } {
  const shops = raw.map((r) => {
    const collected = num(r.cash_collected);
    const deposited = num(r.deposited);
    const toHo = num(r.to_ho);
    const toAgency = num(r.to_agency);
    const expenses = num(r.expenses);
    const banked = deposited + toHo + toAgency;
    const depositPct = collected > 0 ? one((banked / collected) * 100) : 0;
    const flag: CashReconFlag = collected < 50000 ? "low_volume" : depositPct < 50 ? "investigate" : depositPct < 80 ? "watch" : "ok";
    const code = String(r.loc ?? "").trim();
    return {
      code,
      name: String(r.name ?? "").trim() || code,
      cash_collected: Math.round(collected),
      deposited: Math.round(deposited),
      to_ho: Math.round(toHo),
      to_agency: Math.round(toAgency),
      expenses: Math.round(expenses),
      banked: Math.round(banked),
      unbanked: Math.round(collected - banked - expenses),
      deposit_pct: depositPct,
      float_now: Math.round(num(r.float_now)),
      days_reported: Math.round(num(r.days_reported)),
      last_day: String(r.last_day ?? "").slice(0, 10),
      flag,
    };
  });
  shops.sort((a, b) => b.cash_collected - a.cash_collected);
  const sum = (pick: (s: CashReconShop) => number) => shops.reduce((t, s) => t + pick(s), 0);
  const collected = sum((s) => s.cash_collected);
  const banked = sum((s) => s.banked);
  return {
    shops,
    totals: {
      cash_collected: collected,
      banked,
      expenses: sum((s) => s.expenses),
      unbanked: sum((s) => s.unbanked),
      deposit_pct: collected > 0 ? one((banked / collected) * 100) : 0,
      float_now: sum((s) => s.float_now),
      stores_reporting: shops.length,
      stores_investigate: shops.filter((s) => s.flag === "investigate").length,
    },
  };
}
