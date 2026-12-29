// The daily tie-out run (app/api/cron/tie-out): the 12 checks on feeds read again just now, a WhatsApp outbox message for
// each red one, and yesterday compared with the old dashboard. Running it again the same day is safe: the outbox takes one
// message per check per day, and a finding that is already stored is not added twice.
import { TIEOUT_FRESH_MS } from "@/lib/constants";
import type { TieStatus, WaQueued } from "@/lib/types";
import { compareOldNew } from "@/lib/finance/old-new";
import { addDays, pktToday } from "@/lib/finance/periods";
import { checkLine, runChecks } from "@/lib/finance/tie-out";
import { loadOldNew, loadTieInputs, oldReadMissing, storeTieoutLines, tieoutMissing } from "@/lib/live/tie-out";
import { rebuildFeeds } from "@/lib/services/cache";
import { queueWhatsApp } from "@/lib/whatsapp/outbox";

export type TieOutRun = {
  day: string;
  checks: Record<TieStatus, number>;
  red: string[];
  messages: WaQueued[];
  old: { state: "stored" | "dry_run" | "not_set_up" | "no_table" | "failed"; missing?: string[]; added?: number; same: number; different: number; counts: number; not_compared: number };
};

export async function runTieOut({ dryRun = false }: { dryRun?: boolean } = {}): Promise<TieOutRun> {
  const today = pktToday();
  const day = addDays(today, -1);
  const inputs = await rebuildFeeds(TIEOUT_FRESH_MS, loadTieInputs);
  const { checks } = runChecks(inputs, today);
  const of = (s: TieStatus) => checks.filter((c) => c.status === s);
  const red = of("red");

  const messages: WaQueued[] = [];
  if (!dryRun) {
    for (const c of red) {
      messages.push(await queueWhatsApp({ type: "tieout_red", key: `${today}:${c.id}`, body: `Two screens do not agree.\n${checkLine(c)}\nFinance > Tie-out has the full list.`, by: "cron:tie-out" }));
    }
  }

  const run: TieOutRun = {
    day,
    checks: { ok: of("ok").length, amber: of("amber").length, red: red.length, skipped: of("skipped").length },
    red: red.map(checkLine),
    messages,
    old: { state: "not_set_up", same: 0, different: 0, counts: 0, not_compared: 0 },
  };
  const missing = oldReadMissing();
  if (missing.length) return { ...run, old: { ...run.old, missing } };

  const { sides, names } = await loadOldNew(inputs);
  const lines = compareOldNew(day, sides, names);
  const count = (s: string) => lines.filter((l) => l.status === s).length;
  const found = { same: count("same"), different: count("different"), counts: lines.filter((l) => l.counts).length, not_compared: count("not_compared") };
  if (dryRun) return { ...run, old: { state: "dry_run", ...found } };
  try {
    const added = await storeTieoutLines(lines);
    return { ...run, old: { state: "stored", added: added.length, ...found } };
  } catch (e) {
    console.warn("[tie-out] the comparison was not stored:", e instanceof Error ? e.message : e);
    return { ...run, old: { state: tieoutMissing(e) ? "no_table" : "failed", ...found } };
  }
}
