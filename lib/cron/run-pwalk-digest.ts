import { RUN_PWALK_DIGEST_KEY } from "@/lib/constants";
import type { Digest, WalkDoc } from "@/lib/types";
import { dbSelect } from "@/lib/api/db";
import { notify } from "@/lib/cron/notify";
import { buildDigest } from "@/lib/cron/pwalk-digest";
import { readAppConfig, writeAppConfig } from "@/lib/live/app-config";
import { allDefects } from "@/lib/records/photo-defects";
import { pktStamp } from "@/lib/records/photo-walk";
import { pktToday } from "@/lib/services/dates";

// Builds today's digest from the walks and the defect book, keeps the last 30 days for the board, and pushes the line.
export async function runPwalkDigest(date: string = pktToday(), now: Date = new Date()): Promise<{ digest: Digest; pushed: boolean }> {
  const weekAgo = new Date(Date.parse(date + "T00:00:00Z") - 7 * 864e5).toISOString().slice(0, 10);
  // The shops' own walks for the last week (PW-…), and head office's visits for 90 days, so the last visit can be found.
  const ninetyAgo = new Date(Date.parse(date + "T00:00:00Z") - 90 * 864e5).toISOString().slice(0, 10);
  const walks = await dbSelect<{ doc: WalkDoc }>("app_photo_walks", `select=doc&id=like.PW-*&walk_date=gte.${weekAgo}&walk_date=lte.${date}&order=id.asc`);
  const visits = await dbSelect<{ doc: WalkDoc }>("app_photo_walks", `select=doc&id=like.PWA-*&walk_date=gte.${ninetyAgo}&walk_date=lte.${date}&order=id.asc`);
  const defects = await allDefects();
  const digest = buildDigest(date, [...walks, ...visits].map((r) => r.doc), defects, pktStamp(now));

  const prev = (await readAppConfig<{ latest: Digest | null; history: Digest[] }>(RUN_PWALK_DIGEST_KEY)) ?? { latest: null, history: [] };
  const history = [digest, ...prev.history.filter((h) => h.date !== date)].slice(0, 30);
  await writeAppConfig(RUN_PWALK_DIGEST_KEY, { latest: digest, history }, "cron:pwalk-digest");

  const urgent = digest.summary.critical > 0 || digest.summary.ai_unread > 0;
  const pushed = await notify(`Photo walks ${date} · 17:00`, digest.line, {
    priority: urgent ? "high" : "default",
    tags: urgent ? "rotating_light" : "camera",
    url: "/outlets/digest",
  });
  return { digest, pushed };
}
