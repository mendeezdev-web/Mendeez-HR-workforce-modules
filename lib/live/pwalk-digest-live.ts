// The photo-walk digest, built when the page asks for it instead of written by a 17:00 job. Server-only.
// Any day can be built: the walks are read for that day, the head-office visits for the 90 days before it. The defect
// book has no history, so a past day's defect counts are today's book measured against that day.
import { PWALK_DIGEST_LIVE_TTL_S } from "@/lib/constants";
import type { Digest, WalkDoc } from "@/lib/types";
import { dbSelect } from "@/lib/api/db";
import { buildDigest } from "@/lib/cron/pwalk-digest";
import { allDefects } from "@/lib/records/photo-defects";
import { pktStamp } from "@/lib/records/photo-walk";
import { cached } from "@/lib/services/cache";

function daysBefore(date: string, n: number): string {
  return new Date(Date.parse(date + "T00:00:00Z") - n * 864e5).toISOString().slice(0, 10);
}

async function build(date: string): Promise<Digest> {
  const weekAgo = daysBefore(date, 7);
  const ninetyAgo = daysBefore(date, 90);
  const [walks, visits, defects] = await Promise.all([
    dbSelect<{ doc: WalkDoc }>("app_photo_walks", `select=doc&id=like.PW-*&walk_date=gte.${weekAgo}&walk_date=lte.${date}&order=id.asc`),
    dbSelect<{ doc: WalkDoc }>("app_photo_walks", `select=doc&id=like.PWA-*&walk_date=gte.${ninetyAgo}&walk_date=lte.${date}&order=id.asc`),
    allDefects(),
  ]);
  return buildDigest(date, [...walks, ...visits].map((r) => r.doc), defects, pktStamp(new Date()));
}

/** The digest for one day (YYYY-MM-DD), cached for two minutes so a walk finished a moment ago shows up soon. */
export function getLiveDigest(date: string): Promise<Digest> {
  return cached(`feed:pwalk-digest:${date}`, PWALK_DIGEST_LIVE_TTL_S, () => build(date));
}
