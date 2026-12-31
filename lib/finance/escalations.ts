// What the CEO should look at without anyone sending him a message: any single item above the escalation amount
// (`escalation_pkr`, Rs 50,000 unless finance set another), and the control cards finance people escalated by hand.
// The old dashboard messaged Ata through Aisha every hour; here the items are shown on his own screen instead. Pure.

/** `key` names the matter, not the amount, so a WhatsApp alert goes once per matter: a shop's late cash is new again when its oldest day changes. */
export type EscalationItem = { key: string; kind: "unbanked" | "giftkarte" | "transfer" | "escalated"; title: string; amount: number | null; detail: string; href: string };

export type EscalationInput = {
  threshold: number;
  /** cash of earlier sales days with no deposit recorded in the dashboard, per shop */
  shops: { code: string; name: string; unbanked: number; days: number; oldest: string }[] | null;
  /** GiftKarte months already closed, with what is still open */
  gift: { month: string; open: number; age: number }[] | null;
  /** transfers in the air */
  air: { issue: string; from: string; to: string; cost: number; age: number; flag: string }[] | null;
  /** control cards escalated by a person */
  escalated: { at: string; by: string; card: string; title: string; value: string; note?: string }[];
  /** escalated cards older than this many days are left off (they were dealt with or are stale) */
  today: string;
  escalatedDays?: number;
};

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const rs = (n: number) => "Rs " + pkr.format(Math.round(n));

export function escalationItems(i: EscalationInput): { items: EscalationItem[]; unread: string[] } {
  const items: EscalationItem[] = [];
  const unread: string[] = [];
  if (!i.shops) unread.push("shop cash");
  else for (const s of i.shops) if (s.unbanked > i.threshold) items.push({ key: `unbanked:${s.code}:${s.oldest}`, kind: "unbanked", title: `${s.name}: cash not deposited`, amount: s.unbanked, detail: `${rs(s.unbanked)} from ${s.days} sales ${s.days === 1 ? "day" : "days"} with no deposit recorded, oldest ${s.oldest}`, href: `/outlets/cash?shop=${s.code}` });
  if (!i.gift) unread.push("GiftKarte");
  else for (const g of i.gift) if (g.age >= 0 && g.open > i.threshold) items.push({ key: `gift:${g.month}`, kind: "giftkarte", title: `GiftKarte ${g.month}: not matched to a payment`, amount: g.open, detail: `${rs(g.open)} redeemed, ${g.age} days after the month closed`, href: "/finance/working-capital#giftkarte" });
  if (!i.air) unread.push("transfers in the air");
  else for (const a of i.air) if (a.flag === "stuck" && a.cost > i.threshold) items.push({ key: `air:${a.issue}`, kind: "transfer", title: `Transfer ${a.issue} stuck: ${a.from} to ${a.to}`, amount: a.cost, detail: `${rs(a.cost)} at cost, in the air ${a.age} days`, href: "/warehouse/air" });
  const cutoff = new Date(Date.parse(i.today + "T00:00:00Z") - (i.escalatedDays ?? 14) * 864e5).toISOString().slice(0, 10);
  const seen = new Set<string>();
  for (const e of [...i.escalated].sort((a, b) => b.at.localeCompare(a.at))) {
    if (e.at.slice(0, 10) < cutoff || seen.has(e.card)) continue;
    seen.add(e.card);
    items.push({ key: `escalated:${e.card}:${e.at}`, kind: "escalated", title: e.title, amount: null, detail: `Escalated by ${e.by} on ${e.at.slice(0, 10)}: ${e.value}${e.note ? ` (${e.note})` : ""}`, href: "/finance/controls" });
  }
  // biggest money first, hand-escalated cards after
  items.sort((a, b) => (b.amount ?? -1) - (a.amount ?? -1));
  return { items, unread };
}
