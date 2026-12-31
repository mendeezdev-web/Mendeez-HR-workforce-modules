// The projection job: compute the one projection from the live feeds and save it. On or after the 15th the first run
// also freezes next month into the log (inside the engine). The 15th push sends the stored proposal to the CEO's phone.
import type { ProjectionDoc, ProjectionLog } from "@/lib/types";
import { notify } from "@/lib/cron/notify";
import { readAppConfig, writeAppConfig } from "@/lib/live/app-config";
import { gatherProjectionInput } from "@/lib/live/projection-inputs";
import { buildProjection } from "@/lib/projection/engine";
import { fifteenthPush } from "@/lib/projection/push";

function pktStamp(): string {
  return new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
}

export async function runProjection({ dryRun }: { dryRun: boolean }) {
  const input = await gatherProjectionInput(pktStamp());
  const { out, log } = buildProjection(input);
  const proposal = out.proposal as { month?: string } | null;
  const network = out.network as { months: Record<string, { rec: number }> };
  const nextRec = proposal?.month ? network.months[proposal.month]?.rec ?? null : null;

  if (!dryRun) {
    await writeAppConfig("projection", out, "cron:projection");
    // Only write the log when the 15th froze something: it is a record, and a no-op write would be noise.
    if (out.frozen_now) await writeAppConfig<ProjectionLog>("projection_log", log, "cron:projection");
  }
  return {
    as_of: out.as_of as string,
    month: proposal?.month ?? null,
    network_rec: nextRec,
    frozen_now: out.frozen_now as boolean,
    saved: !dryRun,
  };
}

/** Sends the stored proposal to the CEO's phone. Silent (pushed: false) when NTFY_TOPIC is not set. */
export async function sendFifteenthPush(): Promise<{ pushed: boolean; reason?: string; month?: string }> {
  const doc = await readAppConfig<ProjectionDoc>("projection");
  if (!doc) return { pushed: false, reason: "no projection stored yet" };
  const msg = fifteenthPush(doc);
  if (!msg) return { pushed: false, reason: "no proposal in the stored projection" };
  const pushed = await notify(msg.title, msg.body, { priority: "high", tags: "dart", url: "/ceo/targets" });
  return { pushed, month: doc.proposal?.label };
}
