// The photo check and the scores, as pure functions. Ported from finance-dashboard/api/_lib/pwalk_defs.js and
// api/pwalk/walk.js. The prompt and the station wording come from defs-data.ts (generated from the old file).
import { DEFS } from "@/lib/photo-walk/defs-data";
import { KEY_STATIONS, OPTIONAL_STATIONS, dueByFor, stationDef } from "@/lib/photo-walk/defs";

export const SYSTEM_PROMPT: string = DEFS.SYSTEM_PROMPT;
export const DEFECT_CATEGORIES: string[] = [...DEFS.DEFECT_CATEGORIES];
export const RED_AFTER_SEEN: number = DEFS.RED_AFTER_SEEN;
export const DUP_BITS: number = DEFS.DUP_BITS;
const QUIET_STATIONS: string[] = [...DEFS.QUIET_STATIONS];

export type Verdict = {
  subject_ok: boolean;
  subject_seen: string;
  usable: boolean;
  live: boolean;
  scores: { cleanliness: number | null; lighting: number | null; presentation: number | null; order: number | null };
  issues: { severity: "critical" | "high" | "medium" | "low"; category: string | null; text: string }[];
  rechecks: { n: number; present: boolean | null }[];
  text_read: string;
  faces: boolean;
  vs_reference: "better" | "same" | "worse" | null;
  changes: string[];
  confidence: number | null;
  notes: string;
};

/** The prompt for one station. Image 1 is today's picture; image 2, when given, is the shop's reference picture. */
export function rubricFor(key: string, date: string, profile: string, referenceDate: string | null, rechecks: string[]): string {
  const s = stationDef(key, profile);
  if (!s) return "";
  const quiet = QUIET_STATIONS.includes(key) ? " Report only issues of medium severity or worse at this station; leave out cosmetic remarks." : "";
  const rc = rechecks.length
    ? " EARLIER FINDINGS to re-check at this station: " + rechecks.map((t, i) => `[${i + 1}] ${String(t).slice(0, 120)}`).join("; ") + '. Answer each in "rechecks".'
    : "";
  const ref = referenceDate
    ? ` Image 2 is this shop's reference picture of the same station from ${referenceDate}: compare today (image 1) with it.`
    : "";
  return `Station: ${s.label}. Expected framing: ${s.hint} Check: ${s.rubric}${quiet} Today is ${date || ""} (Pakistan).${ref}${rc} Answer with the JSON object only.`;
}

const clampScore = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(5, Math.max(1, Math.round(n))) : null;
};

/** The model's JSON answer, read leniently. Null when there is no readable object in the text. */
export function parseVerdict(text: string | null | undefined): Verdict | null {
  if (!text) return null;
  const s = String(text);
  const a = s.indexOf("{");
  const b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(s.slice(a, b + 1));
  } catch {
    return null;
  }
  if (!j || typeof j !== "object") return null;
  const sc = (j.scores && typeof j.scores === "object" ? j.scores : {}) as Record<string, unknown>;
  const sev = (x: unknown) => {
    const v = String(x || "").toLowerCase();
    return (["critical", "high", "medium", "low"].includes(v) ? v : "medium") as Verdict["issues"][number]["severity"];
  };
  const issues = (Array.isArray(j.issues) ? j.issues : []).slice(0, 4).map((x) => {
    const o = (x || {}) as Record<string, unknown>;
    const cat = String(o.category || "").toLowerCase();
    return { severity: sev(o.severity), category: DEFECT_CATEGORIES.includes(cat) ? cat : null, text: String(o.text || "").slice(0, 120) };
  }).filter((x) => x.text);
  const rechecks = (Array.isArray(j.rechecks) ? j.rechecks : []).slice(0, 6).map((x) => {
    const o = (x || {}) as Record<string, unknown>;
    return { n: Number(o.n), present: o.present === true ? true : o.present === false ? false : null };
  }).filter((x) => Number.isInteger(x.n) && x.n > 0);
  const vs = String(j.vs_reference || "").toLowerCase();
  return {
    subject_ok: j.subject_ok === true,
    subject_seen: String(j.subject_seen || "").slice(0, 80),
    usable: j.usable !== false,
    live: j.live !== false,
    scores: { cleanliness: clampScore(sc.cleanliness), lighting: clampScore(sc.lighting), presentation: clampScore(sc.presentation), order: clampScore(sc.order) },
    issues,
    rechecks,
    text_read: String(j.text_read || "").slice(0, 120),
    faces: j.faces === true,
    vs_reference: ["better", "same", "worse"].includes(vs) ? (vs as Verdict["vs_reference"]) : null,
    changes: (Array.isArray(j.changes) ? j.changes : []).slice(0, 3).map((x) => String(x || "").slice(0, 100)).filter(Boolean),
    confidence: Number.isFinite(Number(j.confidence)) ? Math.min(1, Math.max(0, Number(j.confidence))) : null,
    notes: String(j.notes || "").slice(0, 200),
  };
}

/** Accept or retake. A duplicate, a wrong subject, an unusable or a non-live photo asks for a retake. No verdict = accept and flag. */
export function needsRetake(verdict: Verdict | null, dup: boolean): string | null {
  if (dup) return "This looks like the same picture as an earlier day. Take a fresh one.";
  if (!verdict) return null;
  if (!verdict.subject_ok) {
    return `This does not look like the station${verdict.subject_seen ? " (it shows: " + verdict.subject_seen + ")" : ""}. Point at it and shoot again.`;
  }
  if (!verdict.usable) return "Too dark or blurred to judge. Hold still and shoot again.";
  if (!verdict.live) return "This looks like a picture of a screen or a photo, not the place itself. Shoot the real thing.";
  return null;
}

/** The average of the four scores, 1-5 turned into 20-100. */
export function stationScore(verdict: Verdict | null): number | null {
  if (!verdict) return null;
  const v = Object.values(verdict.scores).filter((x): x is number => x != null);
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 20) : null;
}

export type ScoreStation = { key: string; status: string; forced?: boolean; attempts?: { dup?: unknown }[]; final?: { verdict?: Verdict | null; source?: string } | null };
export type ScoreWalk = {
  date: string;
  finished_at?: string;
  plan: string[];
  stations: Record<string, ScoreStation>;
  gps?: { flag?: string };
  resumes?: { gps?: { flag?: string } }[];
  remarks?: { opening?: { on_time?: boolean | null } } | null;
};

/** Condition (what the pictures showed) and compliance (on time, on site, nothing skipped) are separate scores. */
export function scoreWalk(walk: ScoreWalk) {
  const stations = Object.values(walk.stations || {});
  const done = stations.filter((s) => s.status === "done");
  const scored = done.map((s) => stationScore(s.final?.verdict ?? null)).filter((x): x is number => x != null);
  const condition = scored.length ? Math.round(scored.reduce((a, b) => a + b, 0) / scored.length) : null;
  const flags: string[] = [];
  const fin = walk.finished_at || "";
  if (fin && fin.slice(11, 16) > dueByFor(walk.date || fin)) flags.push("late");
  if (walk.remarks?.opening?.on_time === false) flags.push("opened_late");
  const g = walk.gps || {};
  if (g.flag === "missing") flags.push("gps_missing");
  else if (g.flag === "grey") flags.push("off_site_grey");
  else if (g.flag === "far") flags.push("off_site");
  else if (g.flag === "far_provisional") flags.push("far_from_unconfirmed_pin");
  const offResumes = (walk.resumes || []).filter((r) => r.gps && (r.gps.flag === "grey" || r.gps.flag === "far")).length;
  if (offResumes) flags.push(`resumed_off_site:${offResumes}`);
  const forced = done.filter((s) => s.forced).length;
  if (forced) flags.push(`forced_accept:${forced}`);
  const dups = stations.filter((s) => (s.attempts || []).some((a) => !!a.dup)).length;
  if (dups) flags.push(`duplicate_photo:${dups}`);
  const skipped = stations.filter((s) => s.status === "skipped" && !KEY_STATIONS.includes(s.key) && !OPTIONAL_STATIONS.includes(s.key)).length;
  if (skipped) flags.push(`skipped:${skipped}`);
  const skippedKey = stations.filter((s) => s.status === "skipped" && KEY_STATIONS.includes(s.key)).length;
  if (skippedKey) flags.push(`skipped_key:${skippedKey}`);
  const noAi = done.filter((s) => s.final && !s.final.verdict).length;
  if (noAi) flags.push(`unanalysed:${noAi}`);

  let compliance = 100;
  for (const f of flags) {
    if (f === "late" || f === "off_site") compliance -= 25;
    else if (f === "gps_missing" || f === "off_site_grey" || f === "far_from_unconfirmed_pin") compliance -= 15;
    else if (f === "opened_late") compliance -= 10;
    else if (f.startsWith("skipped_key")) compliance -= 20 * Math.min(2, Number(f.split(":")[1] || 1));
    else if (f.startsWith("forced_accept") || f.startsWith("duplicate_photo") || f.startsWith("skipped")) compliance -= 10 * Math.min(3, Number(f.split(":")[1] || 1));
  }
  const issues = done.flatMap((s) => (s.final?.verdict?.issues || []).map((i) => ({ station: s.key, ...i })));
  return {
    condition,
    compliance: Math.max(0, compliance),
    flags,
    stations_done: done.length,
    stations_planned: (walk.plan || []).length,
    issues,
    critical: issues.filter((i) => i.severity === "critical").length,
  };
}

// ---- defect matching -----------------------------------------------------------------------------------------------------

const words = (s: string) => new Set(String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w.length > 3));

/** The same problem at the same station, by the longer words two texts share. */
export function similar(a: string, b: string): boolean {
  const A = words(a);
  const B = words(b);
  if (!A.size || !B.size) return false;
  if (A.size < 2 || B.size < 2) return A.size === B.size && [...A].every((w) => B.has(w));
  let n = 0;
  for (const w of A) if (B.has(w)) n++;
  return n / Math.min(A.size, B.size) >= 0.6;
}

export const norm = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** A defect category from the text, unless one was given. */
export function categorise(text: string, given?: string | null): string {
  if (DEFECT_CATEGORIES.includes(String(given || ""))) return String(given);
  const t = String(text || "").toLowerCase();
  if (/\b(pos|till|cctv|camera|monitor|screen|printer|card machine|date\/time|no.?signal|barcode scanner)\b/.test(t)) return "it_pos";
  if (/\b(exit|extinguisher|fire|blocked|obstruct\w*|hazard\w*|precarious\w*|safety|wires? hanging|cables? hanging)\b/.test(t)) return "safety";
  if (/\b(soap|tissue|dirty|dust\w*|clean\w*|stain\w*|rubbish|trash|litter|bin\b|smell\w*|cobweb\w*|mop|grime|overflow\w*)\b/.test(t)) return "cleaning";
  if (/\b(broken|damage\w*|crack\w*|hole|leak\w*|bulb|light\w* (?:not|off|out|missing)|ac\b|a\/c|air.?con\w*|not working|fault\w*|loose|shutter|door|lock|paint|peel\w*|flicker\w*|tap|flush|missing (?:hook|stool|mirror|tile)|torn|ripped)\b/.test(t)) return "maintenance";
  if (/\b(stock|carton\w*|shelf|shelves|sizes?|hanger\w*|rack\w*|folded|stack\w*|label\w*|gaps?|empty)\b/.test(t)) return "stock";
  if (/\b(uniform|staff|phone|personal|food|cups?|eating|drink\w*)\b/.test(t)) return "staff";
  return "other";
}

/** An issue that is about the photo, not the place. Such an issue never becomes a defect. */
export function photoComplaint(t: string): boolean {
  return /\b(photos?|picture (of|shows|is|was|appears)|images?|shot|camera|angle|glare|blurry|blurred|resolution|framing|not (clearly )?visible in|cannot (be )?(verify|read|see|confirm)|unable to (verify|read|see|confirm))\b/i.test(String(t || ""));
}

/** Bits that differ between two 16-character picture fingerprints, or null when either is malformed. */
export function hamming(a: string, b: string): number | null {
  const x = String(a || "").toLowerCase();
  const y = String(b || "").toLowerCase();
  if (!/^[0-9a-f]{16}$/.test(x) || !/^[0-9a-f]{16}$/.test(y)) return null;
  let d = 0;
  for (let i = 0; i < 16; i++) {
    let v = parseInt(x[i], 16) ^ parseInt(y[i], 16);
    while (v) {
      d += v & 1;
      v >>= 1;
    }
  }
  return d;
}

// ---- the manager's finish remarks ------------------------------------------------------------------------------------------

export type Remarks = {
  opening: { on_time: boolean | null; time: string | null; note: string };
  pos: { ok: boolean | null; note: string };
  deposit: { status: "sealed" | "not_sealed" | "no_deposit" | null; note: string };
  staff: { present: number | null; rostered: number | null; note: string };
  replenishment: { ok: boolean | null; note: string };
  nontrading: { ok: boolean | null; note: string };
};

const yn = (v: unknown): boolean | null => (v === true || v === "yes" || v === "true" ? true : v === false || v === "no" || v === "false" ? false : null);
const txt = (v: unknown, n: number) => String(v == null ? "" : v).trim().slice(0, n);

export function cleanRemarks(r: unknown): Remarks | null {
  if (!r || typeof r !== "object") return null;
  const o = (r as Record<string, Record<string, unknown>>);
  const get = (k: string) => (o[k] || {}) as Record<string, unknown>;
  const time = /^\d{2}:\d{2}$/.test(String(get("opening").time || "")) ? String(get("opening").time) : null;
  const dep = ["sealed", "not_sealed", "no_deposit"].includes(String(get("deposit").status || "")) ? (String(get("deposit").status) as Remarks["deposit"]["status"]) : null;
  const count = (v: unknown) => {
    const x = Number(v);
    return v !== null && v !== "" && Number.isInteger(x) && x >= 0 && x <= 50 ? x : null;
  };
  return {
    opening: { on_time: yn(get("opening").on_time), time, note: txt(get("opening").note, 120) },
    pos: { ok: yn(get("pos").ok), note: txt(get("pos").note, 160) },
    deposit: { status: dep, note: txt(get("deposit").note, 160) },
    staff: { present: count(get("staff").present), rostered: count(get("staff").rostered), note: txt(get("staff").note, 120) },
    replenishment: { ok: yn(get("replenishment").ok), note: txt(get("replenishment").note, 160) },
    nontrading: { ok: yn(get("nontrading").ok), note: txt(get("nontrading").note, 160) },
  };
}

/** Each "no" on the remarks becomes a finding for the defect book, so it is chased like a photo problem. */
export function remarkFindings(r: Remarks | null): { severity: "high" | "medium"; category: string; text: string }[] {
  if (!r) return [];
  const out: { severity: "high" | "medium"; category: string; text: string }[] = [];
  if (r.pos.ok === false) out.push({ severity: "high", category: "it_pos", text: ("POS / internet problem: " + (r.pos.note || "reported on the walk")).slice(0, 160) });
  if (r.deposit.status === "not_sealed") out.push({ severity: "high", category: "other", text: ("Bank deposit not ready or not sealed" + (r.deposit.note ? ": " + r.deposit.note : "")).slice(0, 160) });
  if (r.replenishment.ok === false) out.push({ severity: "medium", category: "stock", text: ("Replenishment pending" + (r.replenishment.note ? ": " + r.replenishment.note : "")).slice(0, 160) });
  if (r.nontrading.ok === false) out.push({ severity: "medium", category: "other", text: ("Non-trading items missing" + (r.nontrading.note ? ": " + r.nontrading.note : "")).slice(0, 160) });
  return out;
}
