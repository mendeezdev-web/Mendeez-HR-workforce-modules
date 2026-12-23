import { FRESH_MS_1_MIN, MISSED_REASONS, REASON_DAYS } from "@/lib/constants";
import type { CountCard, CountDay, CountRemark, DayFile, OutletAuditCard, OutletAuditCfg } from "@/lib/types";
import { getSelfAuditCards } from "@/lib/live/self-audit-feed";
import { monthKey, roundKey, selfAuditConfig, selfAuditDoc, warmSelfAudit } from "@/lib/records/self-audit";
import { shopByCode } from "@/lib/shops";
import { addDays, pktToday } from "@/lib/services/dates";

let cache: { at: number; cfg: OutletAuditCfg } | null = null;

function weekday(date: string) {
  const day = new Date(date + "T00:00:00Z").getUTCDay();
  return day === 0 ? 7 : day;
}

function config(): OutletAuditCfg {
  if (cache && Date.now() - cache.at < FRESH_MS_1_MIN) return cache.cfg;
  const file = selfAuditConfig();
  const working = Array.isArray(file.working_days) ? file.working_days.map(Number).filter((day) => day >= 1 && day <= 7) : [];
  const cfg = {
    start: typeof file.start_date === "string" ? file.start_date : "2026-10-05",
    cards: Number(file.cards_per_day) || 25,
    deadline: typeof file.deadline === "string" ? file.deadline : "16:00",
    friday: typeof file.deadline_friday === "string" ? file.deadline_friday : "20:00",
    unresolved: Number(file.unresolved_after_days) || 7,
    working: working.length ? working : [1, 2, 3, 4, 5],
    holidays: Array.isArray(file.holidays) ? file.holidays.map(String) : [],
  };
  cache = { at: Date.now(), cfg };
  return cfg;
}

function workingDay(date: string, cfg: OutletAuditCfg) {
  return date >= cfg.start && cfg.working.includes(weekday(date)) && !cfg.holidays.includes(date);
}

function dayStatus(day: DayFile | null, date: string, today: string) {
  if (!day) return date < today ? "missed" : "pending";
  if (day.status === "closed") return day.on_time ? "on_time" : "late";
  if (day.status === "explain") return "explain";
  if (day.status === "recount") return "recount";
  if (day.submitted_at) return date < today ? "incomplete" : "submitted";
  return date < today ? "missed" : day.started_at ? "counting" : "pending";
}

/** The statuses of a past count day that need a reason from the shop: missed, finished late, or never finished. */
export function needsReasonStatus(status: string, date: string, today: string) {
  if (status === "missed" || status === "late" || status === "incomplete") return true;
  return date < today && (status === "explain" || status === "recount");
}

function shownRemark(r: CountRemark | undefined) {
  return r ? { reason: String(r.reason || ""), note: String(r.note || ""), by: String(r.by_name || r.by || "") } : null;
}

/** The list of reasons a shop picks from, and whether a day is a count day: for the save action. */
export async function reasonRules() {
  await warmSelfAudit([]);
  const cfg = config();
  const listed = selfAuditConfig().missed_reasons;
  const reasons = Array.isArray(listed) && listed.length ? listed.map(String) : MISSED_REASONS;
  return { reasons, isCountDay: (date: string) => workingDay(date, cfg), statusOf: (day: DayFile | null, date: string, today: string) => dayStatus(day, date, today) };
}

function revealed(final: string) {
  return final !== "pending_recount" && final !== "recount_off";
}

async function bookOf(code: string) {
  const file = await getSelfAuditCards(code);
  const list = Array.isArray(file?.cards) ? file.cards : [];
  const cards = new Map<string, OutletAuditCard>();
  for (const row of list) {
    const id = String(row.id || "");
    if (!id) continue;
    cards.set(id, {
      design: String(row.design || ""),
      desc: String(row.desc || ""),
      colour: String(row.colour || ""),
      category: String(row.category || ""),
      price: Number(row.price) || 0,
      img: typeof row.img === "string" && row.img ? row.img : null,
    });
  }
  return cards;
}

function cardsOf(day: DayFile, book: Map<string, OutletAuditCard>): CountCard[] {
  const plan = Array.isArray(day.plan) ? day.plan as Record<string, unknown>[] : [];
  const counts = (day.counts || {}) as Record<string, { n?: number }>;
  const results = (day.results || {}) as Record<string, Record<string, unknown>>;
  return plan.map((entry) => {
    const id = String(entry.id || "");
    const card = book.get(id);
    const [designId, colourId] = id.split("|");
    const result = results[id];
    const final = String(result?.final || "");
    const show = !!result && revealed(final);
    // A recounted card shows the recount: the first count is no longer what is on the shelf.
    const last = (result?.recount || result) as Record<string, unknown> | undefined;
    const sizes = show && Array.isArray(last?.sizes)
      ? (last.sizes as { size?: string; counted?: number; expected?: number }[])
          .filter((size) => size.counted !== size.expected)
          .map((size) => `${size.size}: counted ${size.counted}, book ${size.expected}`)
          .join(", ")
      : "";
    const diff = show ? Number(last?.diff) || 0 : null;
    const price = card?.price || 0;
    return {
      id,
      design: card?.design || designId || id,
      desc: card?.desc || "",
      colour: card?.colour || colourId || "",
      category: card?.category || "",
      img: card?.img || null,
      counted: show && result.recount ? Number(last?.counted) || 0 : counts[id] ? Number(counts[id].n) || 0 : null,
      expected: show ? Number(last?.expected) || 0 : null,
      diff,
      status: result ? (show ? (final === "found_on_recount" || final === "mix_up" ? final : String(last?.status || "")) : "waiting") : counts[id] ? "counted" : "pending",
      sizes,
      tag: show && price && diff != null ? Math.round(diff * price) : null,
    };
  });
}

export async function getOutletAudit(code: string, rawDate?: string) {
  const shop = shopByCode(code);
  const today = pktToday();
  const month = today.slice(0, 7);
  const from = addDays(today, -REASON_DAYS);
  const lastMonth = from.slice(0, 7);
  await warmSelfAudit([roundKey(code), monthKey(code, month), monthKey(code, lastMonth)]);
  const cfg = config();
  const file = selfAuditDoc(monthKey(code, month));
  const days = (file?.days || {}) as Record<string, DayFile>;
  const remarks = (file?.remarks || {}) as Record<string, CountRemark>;
  const saved = Object.keys(days).sort();
  const asked = /^\d{4}-\d{2}-\d{2}$/.test(String(rawDate || "")) ? String(rawDate) : "";
  const date = asked && asked <= today && days[asked] ? asked : saved.filter((day) => day <= today).at(-1) || today;
  const day = days[date] || null;
  const book = day ? await bookOf(code) : new Map<string, OutletAuditCard>();
  const cards = day ? cardsOf(day, book) : [];
  const first = month + "-01" < cfg.start ? cfg.start : month + "-01";
  const monthDays: CountDay[] = [];
  for (let cursor = first; cursor <= today; cursor = addDays(cursor, 1)) {
    if (!workingDay(cursor, cfg)) continue;
    const row = days[cursor] || null;
    const results = row ? Object.values((row.results || {}) as Record<string, { status?: string }>) : [];
    const matched = results.filter((result) => ["match", "tolerance", "size_mix"].includes(String(result.status || ""))).length;
    monthDays.push({
      date: cursor,
      status: dayStatus(row, cursor, today),
      planned: row && Array.isArray(row.plan) ? row.plan.length : 0,
      matched,
      submitted: row?.submitted_at ? String(row.submitted_at).slice(11, 16) : "",
      remark: shownRemark(remarks[cursor]),
      needsReason: false,
    });
  }
  for (const row of monthDays) row.needsReason = row.date < today && !row.remark && needsReasonStatus(row.status, row.date, today);
  // the days of the last two weeks that still need a reason, last month's tail included
  const needsReason: { date: string; status: string }[] = [];
  const older = lastMonth === month ? null : selfAuditDoc(monthKey(code, lastMonth));
  for (let cursor = from < cfg.start ? cfg.start : from; cursor < today; cursor = addDays(cursor, 1)) {
    if (!workingDay(cursor, cfg)) continue;
    const doc = cursor.slice(0, 7) === month ? file : older;
    const status = dayStatus(((doc?.days || {}) as Record<string, DayFile>)[cursor] || null, cursor, today);
    if (needsReasonStatus(status, cursor, today) && !((doc?.remarks || {}) as Record<string, CountRemark>)[cursor]) needsReason.push({ date: cursor, status });
  }
  const listed = selfAuditConfig().missed_reasons;
  const todayDay = days[today] || null;
  const past = monthDays.filter((row) => row.date < today || row.status === "on_time" || row.status === "late");
  const onTime = past.filter((row) => row.status === "on_time").length;
  const closed = monthDays.filter((row) => row.status === "on_time" || row.status === "late");
  const counted = closed.reduce((sum, row) => sum + row.planned, 0);
  const matched = closed.reduce((sum, row) => sum + row.matched, 0);
  const roundFile = selfAuditDoc(roundKey(code));
  const rounds = Array.isArray(roundFile?.rounds) ? roundFile.rounds as Record<string, unknown>[] : Object.values((roundFile?.rounds || {}) as Record<string, Record<string, unknown>>);
  const round = [...rounds].reverse().find((row) => !row.completed) || rounds.at(-1) || null;
  const order = Array.isArray(round?.order) ? round.order.map(String) : [];
  const done = order.filter((id) => (round?.counted as Record<string, unknown> | undefined)?.[id]).length;
  const areas = Array.isArray(round?.block_order) ? round.block_order.map(String) : [];
  const areasDone = areas.filter((key) => (round?.blocks_done as Record<string, unknown> | undefined)?.[key]).length;
  const hidden = cards.filter((card) => card.expected == null).length;
  return {
    code,
    name: shop?.name || code,
    today,
    date,
    workingToday: workingDay(today, cfg),
    deadline: weekday(today) === 5 ? cfg.friday : cfg.deadline,
    cardsPerDay: cfg.cards,
    unresolved: cfg.unresolved,
    // No month file means no count has been saved in this app this month yet (counts typed in the finance dashboard
    // after the import are not copied here).
    error: file ? "" : "No count is saved in this dashboard for this shop this month yet.",
    status: day ? dayStatus(day, date, today) : workingDay(date, cfg) ? (date < today ? "missed" : "pending") : "rest",
    cards,
    hidden,
    monthDays,
    needsReason,
    missedReasons: Array.isArray(listed) && listed.length ? listed.map(String) : MISSED_REASONS,
    // today, before it is missed: the shop can say now that it cannot count
    todayOpen: workingDay(today, cfg) && !todayDay?.submitted_at,
    todayRemark: shownRemark(remarks[today]),
    onTime,
    late: past.filter((row) => row.status === "late").length,
    missed: past.filter((row) => row.status === "missed").length,
    explain: monthDays.filter((row) => row.status === "explain" || row.status === "recount").length,
    due: past.length,
    compliance: past.length ? Math.round((onTime / past.length) * 100) : null,
    accuracy: counted ? Math.round((matched / counted) * 100) : null,
    round: round ? { no: Number(round.no) || 0, pct: areas.length ? Math.round((areasDone / areas.length) * 100) : order.length ? Math.round((done / order.length) * 100) : 0, counted: done, of: order.length, done: !!round.completed } : null,
  };
}
