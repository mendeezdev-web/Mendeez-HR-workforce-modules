// The photo-walk digest for head office: who walked, who did not, who was late, condition and compliance per shop,
// critical issues, open defects, and the pictures the AI could not read. Pure: the cron reads the walks and defects and
// pushes the line. Port of finance-dashboard/api/cron/pwalk-digest.js. Not ported: the ASM visit lines (ASM walks are not
// in the new app yet) and the self-audit compliance strip (its records are still in the old app).
import { RED_SEEN, RULE_DAYS, SHOPS } from "@/lib/constants";
import type { Defect, Digest, DigestShop, WalkDoc } from "@/lib/types";
import { dueByFor } from "@/lib/photo-walk/defs";
import { scoreWalk } from "@/lib/photo-walk/verdict";

const shortName = (n: string) => n.replace("The Warehouse (Badar)", "Badar").replace(/ Mall.*$/, "").replace(" Cricket Stadium", "").replace(" Cantt", "");
const daysBack = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") - n * 864e5).toISOString().slice(0, 10);

/** `walks` is every walk from the week before `date` through `date`; `defects` is the whole defect book. */
export function buildDigest(date: string, walks: WalkDoc[], defects: Defect[], at: string): Digest {
  const byKey = new Map<string, WalkDoc>();
  for (const w of walks) byKey.set(`${w.store}|${w.date}${w.role === "asm" ? "|asm" : ""}`, w);
  // Head office's visits, for the last visit and the seven-day rule.
  const visitsDone = walks.filter((w) => w.role === "asm" && w.status === "done");
  const ageDays = (d: Defect) => Math.round((Date.parse(date + "T00:00:00Z") - Date.parse(String(d.date || d.opened_at || date).slice(0, 10) + "T00:00:00Z")) / 864e5);

  const shops: DigestShop[] = SHOPS.map(({ code, name }) => {
    const w = byKey.get(`${code}|${date}`) || null;
    const a = byKey.get(`${code}|${date}|asm`) || null;
    const lastVisit = visitsDone.filter((v) => v.store === code && v.date <= date).map((v) => v.date).sort().pop() || null;
    const weekAgo = daysBack(date, RULE_DAYS - 1);
    const sc = w ? scoreWalk(w) : null;
    const open = defects.filter((d) => d.store === code && d.status !== "closed");
    const critical = w
      ? Object.values(w.stations || {}).flatMap((s) => (s.final?.verdict?.issues || []).filter((i) => i.severity === "critical").map((i) => `${s.key}: ${i.text}`))
      : [];
    const rem = w?.remarks;
    return {
      code,
      name,
      status: w ? w.status : "none",
      started_at: w ? w.started_at : null,
      finished_at: w?.finished_at || null,
      pics_done: w ? (w.plan || []).filter((k) => w.stations?.[k]?.status === "done" || w.stations?.[k]?.status === "skipped").length : 0,
      pics_total: w ? (w.plan || []).length : 0,
      late: !!(w?.finished_at && w.finished_at.slice(11, 16) > dueByFor(date)),
      condition: sc ? sc.condition : null,
      compliance: sc ? sc.compliance : null,
      remarks: rem
        ? {
            opened_late: rem.opening.on_time === false,
            pos_issue: rem.pos.ok === false,
            deposit_not_sealed: rem.deposit.status === "not_sealed",
            staff_present: rem.staff.present,
          }
        : null,
      flags: sc ? sc.flags : [],
      critical,
      issues: sc ? sc.issues.length : 0,
      open_defects: open.length,
      red_defects: open.filter((d) => (d.seen_count || 0) >= RED_SEEN).length,
      defects_over_7d: open.filter((d) => ageDays(d) >= RULE_DAYS).length,
      evidence_waiting: open.filter((d) => d.status === "evidence").length,
      asm_walk: a ? (a.status === "done" ? "done" : "open") : "none",
      asm_visited_today: !!a && a.status === "done",
      last_visit: lastVisit,
      visit_due: !lastVisit || lastVisit < weekAgo,
    };
  });

  // The AI stopped reading pictures for nine days in October with nobody noticing; a picture it could not analyse is accepted
  // so the shop is never stuck, so say so first in the line.
  const ai = { photos: 0, unread: 0, reason: null as string | null };
  for (const w of walks.filter((x) => x.date === date)) {
    for (const st of Object.values(w.stations || {})) {
      const f = st.final;
      if (!f) continue;
      ai.photos++;
      if (!f.verdict && f.ai_error) {
        ai.unread++;
        ai.reason = ai.reason || (/limit|credit/i.test(f.ai_error) ? "AI spend limit or credit" : "AI error");
      }
    }
  }

  const walked = shops.filter((s) => s.status === "done");
  const open = shops.filter((s) => s.status === "open");
  const none = shops.filter((s) => s.status === "none");
  const late = shops.filter((s) => s.late);
  const summary: Digest["summary"] = {
    walked: walked.length,
    in_progress: open.length,
    not_walked: none.length,
    late: late.length,
    critical: shops.reduce((n, s) => n + s.critical.length, 0),
    open_defects: shops.reduce((n, s) => n + s.open_defects, 0),
    ai_photos: ai.photos,
    ai_unread: ai.unread,
    ai_reason: ai.reason,
    red_defects: shops.reduce((n, s) => n + s.red_defects, 0),
    defects_over_7d: shops.reduce((n, s) => n + s.defects_over_7d, 0),
    evidence_waiting: shops.reduce((n, s) => n + s.evidence_waiting, 0),
    asm_visited: shops.filter((s) => s.asm_visited_today).map((s) => shortName(s.name)),
    visit_due: shops.filter((s) => s.visit_due).map((s) => shortName(s.name)),
  };
  const names = (list: DigestShop[]) => list.map((s) => shortName(s.name)).join(", ");
  const parts: string[] = [];
  if (ai.unread) parts.push(`⚠ PICTURES NOT ANALYSED: ${ai.unread} of ${ai.photos} (${ai.reason} - check the Gemini account)`);
  parts.push(`${walked.length} of ${shops.length} walked`);
  if (open.length) parts.push(`${open.length} in progress (${names(open)})`);
  if (none.length) parts.push(`not started: ${names(none)}`);
  if (late.length) parts.push(`late: ${names(late)}`);
  const opened = shops.filter((s) => s.remarks?.opened_late);
  if (opened.length) parts.push(`opened late: ${names(opened)}`);
  const deposit = shops.filter((s) => s.remarks?.deposit_not_sealed);
  if (deposit.length) parts.push(`DEPOSIT NOT SEALED: ${names(deposit)}`);
  const pos = shops.filter((s) => s.remarks?.pos_issue);
  if (pos.length) parts.push(`POS/internet issue: ${names(pos)}`);
  if (summary.critical) parts.push(`CRITICAL: ${shops.filter((s) => s.critical.length).map((s) => `${s.name} (${s.critical.join("; ")})`).join(" | ")}`);
  if (walked.length) parts.push(`condition ${walked.map((s) => `${shortName(s.name)} ${s.condition == null ? "—" : s.condition + "%"}`).join(", ")}`);
  parts.push(`ASM visit today: ${summary.asm_visited.length ? summary.asm_visited.join(", ") : "nobody"}`);
  if (summary.visit_due.length) {
    parts.push(`not visited in ${RULE_DAYS} days: ${summary.visit_due.length === shops.length ? "every shop" : summary.visit_due.join(", ")}`);
  }
  if (summary.evidence_waiting) parts.push(`${summary.evidence_waiting} fixed on photo, waiting for head office to close`);
  if (summary.defects_over_7d) parts.push(`${summary.defects_over_7d} defects older than ${RULE_DAYS} days`);
  if (summary.red_defects) parts.push(`${summary.red_defects} seen still-there ${RED_SEEN}+ times`);

  return { date, at, shops, summary, line: parts.join(" · ") };
}
