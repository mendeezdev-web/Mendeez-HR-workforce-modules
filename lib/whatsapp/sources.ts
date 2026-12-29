// The alerts nobody presses a button for: single items over the escalation amount, for Ata, and the daily verdict on
// the ad campaigns, for the agency's group. Both read what their own screens already show. Each matter is one message,
// however often the job runs.
import type { AdsDailyFile, WaQueued } from "@/lib/types";
import type { EscalationItem } from "@/lib/finance/escalations";
import { getEscalations } from "@/lib/live/escalations";
import { buildAdsDaily } from "@/lib/live/meta-ads-daily";
import { loadMetaCore } from "@/lib/live/meta-campaigns";
import { queueWhatsApp } from "@/lib/whatsapp/outbox";

const BY = "cron:whatsapp-alerts";

/** Only the calls that ask for something: a campaign that is fine or too small to judge is left out. */
const ACT = ["PAUSE", "FIX", "NEW CREATIVE", "SCALE", "WATCH"];

export function moneyAlert(item: EscalationItem, threshold: number): { key: string; body: string } | null {
  // a card escalated by hand has no amount of its own; it stays on the CEO page
  if (item.amount === null) return null;
  return { key: item.key, body: `Over Rs ${threshold.toLocaleString("en-US")}: ${item.title}\n${item.detail}` };
}

/** Campaign names, the call and its reason. No sales totals, profit or margin: the group is outside the company. */
export function adVerdict(file: AdsDailyFile): { key: string; body: string } | null {
  if (!file.data_date) return null;
  const calls = (file.campaigns ?? []).filter((c) => ACT.includes(c.label ?? ""));
  const lines = calls.slice(0, 15).map((c) => `${c.label}: ${c.name}. ${c.reason ?? ""}`);
  if (calls.length > lines.length) lines.push(`And ${calls.length - lines.length} more on the Ads performance page.`);
  return { key: file.data_date, body: `Ad verdicts for ${file.data_date}\n${lines.length ? lines.join("\n") : "No campaign needs a change today."}` };
}

/** Writes both kinds to the outbox. A source that cannot be read is named in `unread`, and the next run tries it again. */
export async function queueAlerts(): Promise<{ money: WaQueued[]; ads: WaQueued | null; unread: string[] }> {
  const unread: string[] = [];
  const money: WaQueued[] = [];
  try {
    const list = await getEscalations();
    unread.push(...list.unread);
    for (const item of list.items) {
      const alert = moneyAlert(item, list.threshold);
      if (alert) money.push(await queueWhatsApp({ type: "money_alert", ...alert, by: BY }));
    }
  } catch {
    unread.push("items over the amount");
  }
  const core = await loadMetaCore().catch(() => null);
  const verdict = core ? adVerdict(buildAdsDaily(core)) : null;
  if (!verdict) unread.push("ad campaigns");
  return { money, ads: verdict ? await queueWhatsApp({ type: "ad_verdict", ...verdict, by: BY }) : null, unread };
}
