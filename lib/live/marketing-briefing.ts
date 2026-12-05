// The morning briefing, written on demand. The first view of a day writes it and stores it under that date in app_config
// (marketing_briefings, the last 14 days). Later views read the stored text. "Write it again" overwrites that day.
import { anthropicConfigured, anthropicText } from "@/lib/api/anthropic";
import { getMeta, metaConfigured } from "@/lib/api/meta";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { getMarketingPulse } from "@/lib/live/marketing-pulse";
import { BRIEFING_PROMPT } from "@/lib/marketing/briefing-prompt";
import { buildContext, keepLatest, type BriefingDoc, type BriefingEntry, type MetaSnapshot } from "@/lib/marketing/briefing-rules";

export const BRIEFING_KEY = "marketing_briefings";

export async function readBriefingDays(): Promise<BriefingDoc["days"]> {
  const row = await readAppConfigRow<BriefingDoc>(BRIEFING_KEY);
  return row?.value?.days ?? {};
}

async function metaSnapshot(): Promise<MetaSnapshot> {
  if (!metaConfigured()) return null;
  try {
    const meta = await getMeta();
    return {
      period: "last 7 days",
      campaigns: meta.week.campaigns.map((c) => ({ name: c.name, status: c.status, spend: c.spend, purchases: c.purchases, roas: c.roas })),
    };
  } catch {
    return null;
  }
}

/** Writes the briefing for `today` from live data. Throws missing-key, no-orders, or the Anthropic error. */
export async function writeBriefing(today: string): Promise<BriefingEntry> {
  if (!anthropicConfigured()) throw new Error("missing-key");
  const pulse = await getMarketingPulse(today);
  if (!pulse) throw new Error("no-orders");
  const context = buildContext(today, pulse, await metaSnapshot());
  const text = await anthropicText(BRIEFING_PROMPT, "CONTEXT\n" + JSON.stringify(context), 2000);
  return {
    generated_at: new Date().toISOString(),
    text,
    numbers: { yesterday_revenue: Math.round(pulse.yesterday.revenue), yesterday_orders: pulse.yesterday.orders, day_vs_7d_pct: pulse.deltaPct },
  };
}

/** Stores one day, keeping the newest 14. Retries on a concurrent save, so two views cannot lose each other's day. */
async function saveDay(today: string, entry: BriefingEntry): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await readAppConfigRow<BriefingDoc>(BRIEFING_KEY);
    const current = row?.value?.days ?? {};
    const next = keepLatest({ days: { ...current, [today]: entry } });
    if (await writeAppConfigIf<BriefingDoc>(BRIEFING_KEY, next, "marketing-briefing", row?.updated_at ?? null)) return;
  }
  throw new Error("changed");
}

/** The stored briefing for `today`, or a new one written now. `regenerate` writes it again even when one is stored. */
export async function briefingFor(today: string, opts: { regenerate?: boolean } = {}): Promise<BriefingEntry> {
  if (!opts.regenerate) {
    const stored = (await readBriefingDays())[today];
    if (stored) return stored;
  }
  const entry = await writeBriefing(today);
  await saveDay(today, entry);
  return entry;
}
