// The CEO's escalation list. Reads the sources the finance control cards already use (all cached feeds), so it adds no load.
import { pktToday } from "@/lib/services/dates";
import { escalationItems } from "@/lib/finance/escalations";
import { giftkarteRows } from "@/lib/finance/giftkarte";
import { getCashAlerts } from "@/lib/live/outlet-cash";
import { readFinanceControls } from "@/lib/live/finance-controls-config";
import { getGiftkarte } from "@/lib/live/finance-giftkarte";
import { getAirCosts, getWarehouseAir } from "@/lib/live/warehouse-air";
import { listGiftkarteSettlements } from "@/lib/records/giftkarte";
import { readControlReviews } from "@/lib/records/control-reviews";

const settle = <T,>(p: Promise<T>) => p.then((v) => v, () => null);

export async function getEscalations() {
  const today = pktToday();
  const [{ controls }, cash, gk, settlements, air, airCosts, reviews] = await Promise.all([
    readFinanceControls(),
    settle(getCashAlerts()),
    settle(getGiftkarte()),
    settle(listGiftkarteSettlements()),
    settle(getWarehouseAir({})),
    settle(getAirCosts()),
    settle(readControlReviews()),
  ]);
  const gift = gk && settlements ? giftkarteRows(gk.months, settlements.map((s) => s.doc), today, controls.giftkarte).rows.map((r) => ({ month: r.month, open: r.open, age: r.age })) : null;
  const result = escalationItems({
    threshold: controls.escalation_pkr,
    shops: cash ? cash.map((a) => ({ code: a.code, name: a.name, unbanked: a.deposit?.amount || 0, days: a.deposit?.days || 0, oldest: a.deposit?.oldest || "" })) : null,
    gift,
    air: air && !air.error && airCosts ? air.rows.map((r) => ({ issue: r.issue, from: r.from, to: r.to, cost: airCosts.get(r.issue) || 0, age: r.age, flag: r.flag })) : null,
    escalated: (reviews?.doc.escalations ?? []).map((e) => ({ at: e.at, by: e.by_name || e.by, card: e.card, title: e.title, value: e.value, note: e.note })),
    today,
  });
  return { ...result, threshold: controls.escalation_pkr, cashAlerts: cash };
}
