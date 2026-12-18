// The shop's daily count, read and written in Supabase. Server-only.
//
// loadCountDay() reads the config, the shop's round book and this month's days fresh (no cache), and the live stock
// feed. The first time a working day is seen, it builds that day's plan and saves it, as the finance dashboard did.
// The plan is frozen at that moment; the system numbers are read again at submit time.
import { SELF_AUDIT_CONFIG_KEY } from "@/lib/constants";
import type { Book, CountRow, CountView, Day, Loaded, MonthDoc, PlanEntry, RoundDoc, Who } from "@/lib/types";
import { getOutletInventoryFeed } from "@/lib/live/outlet-inventory-feed";
import { getSelfAuditCards } from "@/lib/live/self-audit-feed";
import { readAppConfig } from "@/lib/live/app-config";
import { monthKey, readSelfAuditDoc, roundKey, saveSelfAuditDoc } from "@/lib/records/self-audit";
import { pktToday } from "@/lib/services/dates";
import * as R from "@/lib/self-audit-rules";

async function loadAll(store: string): Promise<Loaded> {
  const today = pktToday();
  const monthYm = today.slice(0, 7);
  const [config, feed, round, month] = await Promise.all([
    readAppConfig<Record<string, unknown>>(SELF_AUDIT_CONFIG_KEY, { fresh: true }),
    getSelfAuditCards(store),
    readSelfAuditDoc(roundKey(store)),
    readSelfAuditDoc(monthKey(store, monthYm)),
  ]);
  const r = (round as RoundDoc | null) ?? null;
  const roundDoc: RoundDoc = {
    store,
    rounds: r?.rounds || [],
    variances: r?.variances || [],
    next_var: r?.next_var || 1,
    found_history: r?.found_history || {},
  };
  const m = (month as MonthDoc | null) ?? null;
  // remarks (the reasons for missed and late days) ride along, so saving a count never drops them
  const monthDoc: MonthDoc = { store, month: monthYm, days: m?.days || {}, ...(m?.remarks ? { remarks: m.remarks } : {}) };
  return {
    store,
    today,
    monthYm,
    rules: R.rulesFrom(config || {}),
    book: feed ? R.makeBook(feed) : null,
    round: roundDoc,
    month: monthDoc,
    roundBefore: JSON.stringify(roundDoc),
    monthBefore: JSON.stringify(monthDoc),
  };
}

/** Designs that reached this shop within `days` of their first transfer receipt (the new-arrival check). */
async function arrivalsFor(store: string, days: number) {
  const inventory = await getOutletInventoryFeed();
  const set = new Set<string>();
  for (const row of inventory.items[store] || []) {
    if (row.arr !== null && row.arr !== undefined && Number(row.arr) <= days) set.add(String(row.d || "").trim());
  }
  return set;
}

/** Makes the reconciliation the finance dashboard made before a new plan: a day submitted in this round whose cards
 *  or area never reached the round queue (a second write that failed) is counted into the queue now. */
function reconcile(L: Loaded) {
  const cur = R.currentRound(L.round);
  if (!cur) return;
  for (const [d, dd] of Object.entries(L.month.days)) {
    if (d < cur.started || !dd.submitted_at) continue;
    for (const p of dd.plan) if (!cur.counted[p.id] && dd.results[p.id]) cur.counted[p.id] = d;
    if (cur.blocks_done && dd.block && dd.round_no === cur.no && cur.blocks && cur.blocks[dd.block.key] && !cur.blocks_done[dd.block.key]) {
      cur.blocks_done[dd.block.key] = d;
    }
  }
}

/** Loads the shop's state for today and opens today's day when it is a working day and has none yet. */
export async function loadCountDay(store: string, who: Who): Promise<{ error: string } | { L: Loaded; book: Book; day: Day }> {
  const L = await loadAll(store);
  if (!L.book) return { error: "nofeed" };
  if (!R.isWorkingDay(L.today, L.rules)) return { error: "rest" };
  const book = L.book;
  // A variance whose stock was corrected in GTech since it was opened is closed here, as the finance dashboard did
  // each time the shop's count was opened. A failed save is retried at the next visit.
  if (R.resolveAdjusted(L.round, book, L.today, R.pktStamp())) await saveCountRound(L, store);
  let day = L.month.days[L.today] || null;
  if (!day) {
    reconcile(L);
    const arrivals = await arrivalsFor(store, L.rules.new_arrival_days);
    const built = R.buildPlan({ store, date: L.today, cards: book, doc: L.round, rules: L.rules, arrivals });
    day = {
      date: L.today,
      store,
      status: "open",
      code: built.code,
      round_no: built.round_no,
      created_at: R.pktStamp(),
      created_by: who.email,
      started_at: null,
      submitted_at: null,
      closed_at: null,
      by: null,
      by_name: null,
      plan: built.plan,
      block: built.block,
      counts: {},
      results: {},
      pending: [],
      unexplained: [],
      stock_generated: null,
      on_time: null,
      time_min: null,
    };
    L.month.days[L.today] = day;
    await saveCountDay(L, store);
    await saveCountRound(L, store);
  }
  return { L, book, day };
}

/** Saves this month's days. Skips the write when nothing changed. */
export async function saveCountDay(L: Loaded, store: string) {
  if (JSON.stringify(L.month) === L.monthBefore) return;
  await saveSelfAuditDoc(monthKey(store, L.monthYm), store, L.monthYm, L.month as unknown as Record<string, unknown>);
  L.monthBefore = JSON.stringify(L.month);
}

/** Saves the shop's round book (the queue, the variances). Skips the write when nothing changed. */
export async function saveCountRound(L: Loaded, store: string) {
  if (JSON.stringify(L.round) === L.roundBefore) return;
  await saveSelfAuditDoc(roundKey(store), store, null, L.round as unknown as Record<string, unknown>);
  L.roundBefore = JSON.stringify(L.round);
}

/** What the count page needs: the rows to type in now, and the day's status. Opens today if needed. */
export async function countView(store: string, who: Who): Promise<CountView> {
  const got = await loadCountDay(store, who);
  const today = pktToday();
  const base = { store, date: today, deadline: "", startedAt: null, submittedAt: null, onTime: null, code: null, area: null, unexplained: 0, explain: [], reasons: [] };
  if ("error" in got) {
    return { ...base, workingToday: got.error !== "rest", status: got.error, rows: [] };
  }
  const { L, book, day } = got;
  const rowFor = (p: PlanEntry): CountRow => {
    const c = book.byId[p.id];
    return {
      id: p.id,
      design: c?.design || p.id.split("|")[0],
      desc: c?.desc || "",
      colour: c?.colour || p.id.split("|")[1] || "",
      img: c?.img || null,
      sizesRequired: p.sizes_required,
      sizes: p.sizes,
    };
  };
  const rows = day.status === "open" ? day.plan.map(rowFor) : day.status === "recount" ? day.plan.filter((p) => day.pending.includes(p.id)).map(rowFor) : [];
  return {
    store,
    date: day.date,
    workingToday: true,
    status: day.status,
    rows,
    code: day.code,
    area: day.block ? day.block.label : null,
    deadline: R.deadlineFor(day.date, L.rules),
    startedAt: day.started_at,
    submittedAt: day.submitted_at,
    onTime: day.on_time,
    unexplained: day.unexplained.length,
    explain: day.status === "explain" ? day.plan.filter((p) => day.unexplained.includes(p.id)).map(rowFor) : [],
    reasons: L.rules.reasons,
  };
}
