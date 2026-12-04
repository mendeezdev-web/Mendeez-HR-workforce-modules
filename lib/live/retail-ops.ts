import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getShopCash, type ShopCashFeed } from "@/lib/live/shop-cash-feed";
import { listCashStores } from "@/lib/records/shop-cash";
import { keysFor, monthKey, selfAuditConfig, selfAuditDoc, warmSelfAudit } from "@/lib/records/self-audit";
import { SHOPS } from "@/lib/shops";
import { addDays } from "@/lib/services/dates";

/** authored state (config, walks, checklists) that lives in this repo, not a generated feed */
const ROOT = resolve(process.cwd(), "data");
const MAX_DAYS = 31;
const EXP_TOLERANCE = 100;

export const OPS_CHECKS = ["walk", "count", "dsr", "deposit", "card", "expenses", "rewards"] as const;
export type OpsCheck = (typeof OPS_CHECKS)[number];
export const OPS_LABEL: Record<OpsCheck, string> = {
  walk: "Daily walk",
  count: "Stock count",
  dsr: "Sales report",
  deposit: "Cash deposit",
  card: "Card settlement",
  expenses: "Expenses recorded",
  rewards: "Till rewards recorded",
};

type Mark = { st: "pass" | "late" | "fail" | "pending" | "na"; at?: string; note?: string };
type Score = { pct: number | null; got: number; due: number };
export type OpsDay = { date: string; checks: Record<OpsCheck, Mark>; score: Score };
export type OpsShop = {
  code: string;
  name: string;
  days: OpsDay[];
  week: number | null;
  month: number | null;
  range: number | null;
  byCheck: Record<OpsCheck, number | null>;
};
export type RetailOps = {
  today: string;
  from: string;
  to: string;
  custom: boolean;
  weekStart: string;
  feedTo: string;
  shops: OpsShop[];
  network: { week: number | null; month: number | null; range: number | null };
};

function pktNow() {
  const iso = new Date(Date.now() + 5 * 3600 * 1000).toISOString();
  return { today: iso.slice(0, 10), hm: iso.slice(11, 16) };
}

function isDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function isoDow(date: string) {
  const day = new Date(date + "T00:00:00Z").getUTCDay();
  return day === 0 ? 7 : day;
}

function read(file: string) {
  try {
    return JSON.parse(readFileSync(resolve(ROOT, file.replace(/^data[\\/]/, "")), "utf8").replace(/^\uFEFF/, "")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function money(value: unknown) {
  return Math.round(Number(value) || 0);
}

type Cfg = { start: string; deadline: string; friday: string; working: number[]; holidays: string[] };

function config(): Cfg {
  const file = selfAuditConfig();
  const working = Array.isArray(file.working_days) ? file.working_days.map(Number).filter((day) => day >= 1 && day <= 7) : [];
  return {
    start: typeof file.start_date === "string" ? file.start_date : "2026-10-05",
    deadline: typeof file.deadline === "string" ? file.deadline : "16:00",
    friday: typeof file.deadline_friday === "string" ? file.deadline_friday : "20:00",
    working: working.length ? working : [1, 2, 3, 4, 5],
    holidays: Array.isArray(file.holidays) ? file.holidays.map(String) : [],
  };
}

function workingDay(date: string, cfg: Cfg) {
  return date >= cfg.start && cfg.working.includes(isoDow(date)) && !cfg.holidays.includes(date);
}

function deadlineFor(date: string, cfg: Cfg) {
  return isoDow(date) === 5 && cfg.friday ? cfg.friday : cfg.deadline;
}

function walkDue(date: string) {
  return isoDow(date) === 5 ? "17:00" : "13:00";
}

function dayStatus(day: Record<string, unknown> | null, date: string, today: string) {
  if (!day) return date < today ? "missed" : "pending";
  if (day.status === "closed") return day.on_time ? "on_time" : "late";
  if (day.submitted_at) return date < today ? "incomplete" : day.on_time === false ? "late" : "submitted";
  return date < today ? "missed" : day.started_at ? "counting" : "pending";
}

function judgeWalk(walk: { status?: string; finished_at?: string } | null, date: string, today: string, now: string): Mark {
  if (walk && walk.status === "done" && walk.finished_at) {
    const at = String(walk.finished_at).slice(11, 16);
    return { st: String(walk.finished_at).slice(0, 10) > date || at > walkDue(date) ? "late" : "pass", at };
  }
  if (date < today) return { st: "fail", note: walk ? "Started, not finished" : "Not done" };
  if (now < walkDue(date)) return { st: "pending" };
  return { st: "fail", note: walk ? `Still open after ${walkDue(date)}` : `Not started by ${walkDue(date)}` };
}

function judgeCount(status: string, working: boolean, date: string, today: string, now: string, deadline: string): Mark {
  if (!working) return { st: "na" };
  if (status === "on_time") return { st: "pass" };
  if (status === "late") return { st: "late" };
  if (status === "submitted") return { st: "pass", note: "Submitted, recount still open" };
  if (date === today && now < deadline) return { st: "pending" };
  return { st: "fail", note: status === "incomplete" ? "Not finished" : "Not counted" };
}

type CashDay = { sales: number; notFiled: boolean; undeposited: boolean; cardSales: number; cardNotSettled: boolean; expensesGap: number | null; rewards: number; rewardsUnpaid: number };

function judgeCash(day: CashDay | null, date: string, today: string, golive: string | null): Record<Exclude<OpsCheck, "walk" | "count">, Mark> {
  const out = { dsr: { st: "na" } as Mark, deposit: { st: "na" } as Mark, card: { st: "na" } as Mark, expenses: { st: "na" } as Mark, rewards: { st: "na" } as Mark };
  if (!day) return out;
  if (date < today && day.sales > 0) out.dsr = day.notFiled ? { st: "fail", note: "Not filed" } : { st: "pass" };
  else if (date >= today && day.sales > 0) out.dsr = { st: "pending" };
  if (!golive || date <= golive) return out;
  if (date <= addDays(today, -2)) out.deposit = day.undeposited ? { st: "fail", note: "Takings not all deposited" } : { st: "pass" };
  else if (day.sales > 0) out.deposit = { st: "pending" };
  if (day.cardSales > 0) out.card = date < today ? (day.cardNotSettled ? { st: "fail", note: "Settlement not recorded" } : { st: "pass" }) : { st: "pending" };
  if (date < today && day.expensesGap != null) out.expenses = day.expensesGap < -EXP_TOLERANCE ? { st: "fail", note: "The sales report shows expenses that are not recorded" } : { st: "pass" };
  if (day.rewards > 0) out.rewards = date < today ? (day.rewardsUnpaid > 0 ? { st: "fail", note: "Earned, not recorded" } : { st: "pass" }) : { st: "pending" };
  return out;
}

const POINTS: Record<string, number> = { pass: 1, late: 0.5, fail: 0 };

function scoreOf(checks: Record<OpsCheck, Mark>): Score {
  let got = 0;
  let due = 0;
  for (const key of OPS_CHECKS) {
    const point = POINTS[checks[key].st];
    if (point != null) {
      got += point;
      due += 1;
    }
  }
  return due ? { pct: Math.round((got / due) * 100), got, due } : { pct: null, got: 0, due: 0 };
}

type Entry = { type: string; date: string; amount: number; category: string; purchaseDate: string; target: string; voided: boolean };

function entriesOf(file: Record<string, unknown> | null, code: string): Entry[] {
  const stores = (file?.stores || {}) as Record<string, { entries?: Record<string, unknown>[] }>;
  return (stores[code]?.entries || []).map((row) => {
    const details = (row.details || {}) as Record<string, unknown>;
    return {
      type: String(row.type || ""),
      date: String(row.date || ""),
      amount: money(row.amount),
      category: String(details.category || ""),
      purchaseDate: String(details.purchase_date || ""),
      target: String(details.target || ""),
      voided: !!row.void,
    };
  });
}

function feedShop(file: ShopCashFeed, code: string) {
  const shop = file.shops.find((row) => row.code === code);
  const days = new Map<string, { sales: number; cash: number; refund: number; card: number; filed: boolean; exp: number | null; settled: number; rewards: number }>();
  for (const row of shop?.days || []) {
    const terminals = row.dsr.terminals || [];
    days.set(row.d, {
      sales: row.pos.net,
      cash: row.pos.cash,
      refund: row.pos.refund_cash,
      card: row.pos.card,
      filed: row.dsr.filed,
      exp: row.dsr.filed ? row.dsr.exp ?? 0 : null,
      settled: terminals.reduce((sum, terminal) => sum + terminal.settle, 0),
      rewards: row.rewards.amt,
    });
  }
  return { to: file.to, days };
}

function cashDays(records: Record<string, unknown> | null, feedFile: ShopCashFeed, code: string, from: string, to: string) {
  const entries = entriesOf(records, code);
  const live = entries.filter((row) => !row.voided);
  const golive = live.filter((row) => row.type === "count").map((row) => row.date).sort()[0] || null;
  const rewardPaid = new Map<string, number>();
  for (const row of live) {
    if (row.type !== "expense" || row.category !== "reward") continue;
    const day = row.purchaseDate || row.date;
    rewardPaid.set(day, (rewardPaid.get(day) || 0) + row.amount);
  }
  const byDate = new Map<string, Entry[]>();
  for (const row of live) {
    const list = byDate.get(row.date) || [];
    list.push(row);
    byDate.set(row.date, list);
  }
  const feed = feedShop(feedFile, code);
  const days: Record<string, CashDay> = {};
  for (const [date, row] of feed.days) {
    if (date < from || date > to) continue;
    const list = byDate.get(date) || [];
    const sum = (type: string, target = "") => list.filter((item) => item.type === type && (!target || item.target === target)).reduce((total, item) => total + item.amount, 0);
    const topups = sum("petty_topup");
    const deposits = sum("deposit");
    const expected = row.cash - row.refund - topups;
    const settledHere = sum("card_settlement") + sum("correction", "card");
    const settled = settledHere > 0 ? settledHere : row.settled;
    const expTotal = sum("expense");
    days[date] = {
      sales: row.sales,
      notFiled: !row.filed && row.sales > 0,
      undeposited: !!golive && date > golive && expected - deposits > 0,
      cardSales: row.card,
      cardNotSettled: row.card > 0 && settled === 0,
      expensesGap: row.exp == null ? null : expTotal - row.exp,
      rewards: row.rewards,
      rewardsUnpaid: row.rewards - (rewardPaid.get(date) || 0),
    };
  }
  return { days, golive, feedTo: feed.to };
}

function monthsBetween(from: string, to: string) {
  const out: string[] = [];
  for (let month = from.slice(0, 7); month <= to.slice(0, 7); month = addDays(month + "-28", 5).slice(0, 7)) out.push(month);
  return out;
}

async function load(from: string, to: string, custom: boolean): Promise<RetailOps> {
  const { today, hm } = pktNow();
  await warmSelfAudit(keysFor(SHOPS.map((shop) => shop.code), monthsBetween(from, to)));
  const cfg = config();
  const records = await listCashStores().catch(() => null);
  const feedFile = await getShopCash();
  const walks: Record<string, { status?: string; finished_at?: string }> = {};
  for (const month of monthsBetween(from, to)) {
    const file = read(`data/app/photo_walks/${month}.json`);
    Object.assign(walks, (file?.walks || {}) as Record<string, { status?: string; finished_at?: string }>);
  }
  const dates: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) dates.push(day);
  const weekStart = addDays(today, -(isoDow(today) - 1));
  let feedTo = "";
  const shops: OpsShop[] = SHOPS.map((shop) => {
    const audit: Record<string, Record<string, unknown>> = {};
    for (const month of monthsBetween(from, to)) {
      const file = selfAuditDoc(monthKey(shop.code, month));
      Object.assign(audit, (file?.days || {}) as Record<string, Record<string, unknown>>);
    }
    const cash = cashDays(records, feedFile, shop.code, from, to);
    feedTo = cash.feedTo || feedTo;
    const days = dates.map((date) => {
      const cashDay = cash.days[date] || null;
      const checks: Record<OpsCheck, Mark> = {
        walk: judgeWalk(walks[`${shop.code}|${date}`] || null, date, today, hm),
        count: judgeCount(dayStatus(audit[date] || null, date, today), workingDay(date, cfg), date, today, hm, deadlineFor(date, cfg)),
        ...judgeCash(cashDay, date, today, cash.golive),
      };
      return { date, checks, score: scoreOf(checks) };
    });
    const agg = (list: OpsDay[]) => {
      let got = 0;
      let due = 0;
      for (const day of list) {
        got += day.score.got;
        due += day.score.due;
      }
      return due ? Math.round((got / due) * 100) : null;
    };
    const byCheck = {} as Record<OpsCheck, number | null>;
    for (const key of OPS_CHECKS) {
      let got = 0;
      let due = 0;
      for (const day of days) {
        const point = POINTS[day.checks[key].st];
        if (point != null) {
          got += point;
          due += 1;
        }
      }
      byCheck[key] = due ? Math.round((got / due) * 100) : null;
    }
    return {
      code: shop.code,
      name: shop.name,
      days,
      week: agg(days.filter((day) => day.date >= weekStart)),
      month: agg(days.filter((day) => day.date.slice(0, 7) === today.slice(0, 7))),
      range: agg(days),
      byCheck,
    };
  });
  const net = (key: "week" | "month" | "range") => {
    const values = shops.map((shop) => shop[key]).filter((value): value is number => value != null);
    return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
  };
  return { today, from, to, custom, weekStart, feedTo, shops, network: { week: net("week"), month: net("month"), range: net("range") } };
}

let held: { key: string; at: number; data: RetailOps } | null = null;

export function quickOps(today: string, key: string): [string, string] {
  if (key === "week") return [addDays(today, -(isoDow(today) - 1)), today];
  if (key === "month") return [today.slice(0, 8) + "01", today];
  if (key === "lastmonth") {
    const end = addDays(today.slice(0, 8) + "01", -1);
    return [end.slice(0, 8) + "01", end];
  }
  return [addDays(today, -13), today];
}

export function readOpsRange(query: { period?: string; from?: string; to?: string }) {
  const { today } = pktNow();
  const fallback = quickOps(today, "14");
  if (query.from || query.to) {
    const from = String(query.from || "");
    const rawTo = String(query.to || today);
    if ((query.from && !isDate(from)) || (query.to && !isDate(rawTo))) return { from, to: rawTo, custom: true, error: "Dates must look like 2026-10-01" };
    const to = rawTo > today ? today : rawTo;
    if (from > to) return { from, to, custom: true, error: "The start date must be on or before the end date" };
    const span = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
    if (span > MAX_DAYS) return { from, to, custom: true, error: `Pick at most ${MAX_DAYS} days (this is ${span})` };
    return { from, to, custom: true, error: "" };
  }
  if (query.period && query.period !== "14") {
    const [from, to] = quickOps(today, query.period);
    return { from, to, custom: true, error: "" };
  }
  return { from: fallback[0], to: fallback[1], custom: false, error: "" };
}

export async function getRetailOps(from: string, to: string, custom: boolean) {
  const key = `${from}|${to}|${custom}`;
  if (held && held.key === key && Date.now() - held.at < 60_000) return held.data;
  const data = await load(from, to, custom);
  held = { key, at: Date.now(), data };
  return data;
}

export const OPS_MAX_DAYS = MAX_DAYS;
