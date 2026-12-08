import { DbError, dbDelete, dbInsert, dbSelect, dbUpsert, eq } from "@/lib/api/db";
import { invalidatePrefix } from "@/lib/services/cache";
import { getCreativePlan, type CreativeCandidate, type CreativePlan } from "@/lib/live/creative-plan";

// Creative engine weekly plans. Port of api/creative/jobs.js from the legacy app. The plan is stored in the app tables
// app_creative_* (supabase/migrations/0002_group_b.sql) instead of GitHub. Never holds cost, margin or revenue.
export const STATUSES = ["todo", "shot", "made", "posted", "skipped"] as const;
export const FORMATS = ["reel", "story", "grid post", "carousel ad", "static ad", "video ad", "other"] as const;
const LINK_HOSTS = /^(www\.)?(instagram\.com|facebook\.com|business\.facebook\.com|m\.facebook\.com|fb\.watch|threads\.net|tiktok\.com|youtube\.com|youtu\.be|drive\.google\.com|docs\.google\.com|canva\.com|dropbox\.com|wetransfer\.com|we\.tl)$/i;

export type JobStatus = (typeof STATUSES)[number];

export type CreativeJob = {
  id: string;
  week: string;
  source: string;
  candidate_id: string | null;
  signal: string;
  score: number | null;
  design: string | null;
  desc: string;
  title: string | null;
  cat: string | null;
  format: string;
  format_options?: string[];
  channel: string;
  message: string;
  why: string;
  needs_shoot: boolean;
  status: JobStatus;
  order: number;
  due: string | null;
  due_by?: string | null;
  item_base?: string | null;
  adset?: { id: string | null; name: string; campaign?: string } | null;
  offer_text?: string | null;
  ads_at_request?: string[] | null;
  links: string[];
  notes: { by: string; at: string; text: string }[];
  added_by: string;
  added_at: string;
  status_by?: string;
  status_at?: string;
  shot_at?: string;
  made_at?: string;
  posted_at?: string;
  edited_by?: string;
  edited_at?: string;
  dropped?: boolean;
};

export type LiveStock = {
  units: number;
  online: number;
  shops_units: number;
  ticket: number | null;
  now_price: number | null;
  offer: string | null;
  /** how many Shopify photos the design has */
  images: number;
  /** the first Shopify product photo, shown beside the job as in the legacy app; null when the design has none */
  image: string | null;
  out_of_stock: boolean;
  low_stock: boolean;
  missing: boolean;
};

export type WentLive = { name: string; spend_7d: number; roas: number | null; ctr: number | null };
export type WeekJob = CreativeJob & { live: LiveStock | null; went_live: WentLive[] | null };

type WeekDoc = { week: string; built_at?: string; built_from?: string | null; jobs: CreativeJob[] };
type Doc = {
  updated: string | null;
  settings: { brand_notes: string; week_jobs: number };
  weeks: Record<string, WeekDoc>;
};

export type WeekView = {
  week: string;
  jobs: WeekJob[];
  todayTop: WeekJob[];
  openCount: number;
  done: WeekJob[];
  settings: Doc["settings"];
  feed: CreativePlan;
  candidates: CreativeCandidate[];
  /** designs that have a shot, made or posted job in any week (drives the shoot list) */
  shotDesigns: string[];
};

// ---- dates (Pakistan time) -------------------------------------------------------------------------
const pktDate = () => new Date(Date.now() + 5 * 3600e3);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const pktNow = () => pktDate().toISOString().replace("T", " ").slice(0, 16);
const todayPkt = () => ymd(pktDate());
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
export function mondayOf(day: string) {
  const x = new Date(day + "T00:00:00Z");
  const back = (x.getUTCDay() + 6) % 7;
  x.setUTCDate(x.getUTCDate() - back);
  return ymd(x);
}
function addDays(s: string, n: number) {
  const x = new Date(s + "T00:00:00Z");
  x.setUTCDate(x.getUTCDate() + n);
  return ymd(x);
}
const clean = (s: unknown, n: number) =>
  String(s == null ? "" : s).replace(/<[^>]*>/g, " ").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

// ---- storage -------------------------------------------------------------------------------------
// The plan is read as one Doc (all weeks and jobs, the same shape the planner works on) and saved by writing only the
// rows that changed since the read. Every read and write throws on failure.
type SettingsRow = { id: number; brand_notes: string; week_jobs: number; updated_at: string };
type WeekRow = { week: string; built_at: string; built_from: string | null };
type JobRow = {
  id: string;
  seq: number;
  week: string;
  source: string;
  candidate_id: string | null;
  signal: string;
  score: number | null;
  design: string | null;
  description: string;
  title: string | null;
  cat: string | null;
  format: string;
  channel: string;
  message: string;
  why: string;
  needs_shoot: boolean;
  status: JobStatus;
  sort_order: number;
  due: string | null;
  due_by: string | null;
  item_base: string | null;
  adset_id: string | null;
  adset_name: string | null;
  adset_campaign: string | null;
  ads_at_request_taken: boolean;
  offer_text: string | null;
  dropped: boolean;
  status_by: string | null;
  status_at: string | null;
  shot_at: string | null;
  made_at: string | null;
  posted_at: string | null;
  edited_by: string | null;
  edited_at: string | null;
  added_by: string;
  added_at: string;
};
type LinkRow = { job_id: string; pos: number; url: string };
type NoteRow = { job_id: string; pos: number; by: string; at: string; note: string };
type AdRow = { job_id: string; pos: number; ad_id: string };
type FormatRow = { job_id: string; pos: number; format: string };

const JOB_CHILD_TABLES = ["app_creative_job_links", "app_creative_job_notes", "app_creative_job_ads", "app_creative_job_formats"] as const;
const PAGE = 1000;

// Pages through a table so a read is never silently cut at the API's row cap.
async function readAll<T>(table: string, order: string): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const page = await dbSelect<T>(table, `select=*&order=${order}&limit=${PAGE}&offset=${from}`);
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

function byJob<T extends { job_id: string }>(rows: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const list = map.get(r.job_id);
    if (list) list.push(r);
    else map.set(r.job_id, [r]);
  }
  return map;
}

function jobFromRow(r: JobRow, links: LinkRow[], notes: NoteRow[], ads: AdRow[], formats: FormatRow[]): CreativeJob {
  return {
    id: r.id,
    week: r.week,
    source: r.source,
    candidate_id: r.candidate_id,
    signal: r.signal,
    score: r.score,
    design: r.design,
    desc: r.description,
    title: r.title,
    cat: r.cat,
    format: r.format,
    format_options: formats.map((f) => f.format),
    channel: r.channel,
    message: r.message,
    why: r.why,
    needs_shoot: r.needs_shoot,
    status: r.status,
    order: r.sort_order,
    due: r.due,
    due_by: r.due_by,
    item_base: r.item_base,
    adset: r.adset_name === null ? null : { id: r.adset_id, name: r.adset_name, campaign: r.adset_campaign ?? undefined },
    ads_at_request: r.ads_at_request_taken ? ads.map((a) => a.ad_id) : null,
    offer_text: r.offer_text,
    links: links.map((l) => l.url),
    notes: notes.map((n) => ({ by: n.by, at: n.at, text: n.note })),
    added_by: r.added_by,
    added_at: r.added_at,
    status_by: r.status_by ?? undefined,
    status_at: r.status_at ?? undefined,
    shot_at: r.shot_at ?? undefined,
    made_at: r.made_at ?? undefined,
    posted_at: r.posted_at ?? undefined,
    edited_by: r.edited_by ?? undefined,
    edited_at: r.edited_at ?? undefined,
    dropped: r.dropped,
  };
}

function jobRow(j: CreativeJob) {
  return {
    id: j.id,
    week: j.week,
    source: j.source,
    candidate_id: j.candidate_id ?? null,
    signal: j.signal,
    score: j.score ?? null,
    design: j.design ?? null,
    description: j.desc,
    title: j.title ?? null,
    cat: j.cat ?? null,
    format: j.format,
    channel: j.channel,
    message: j.message,
    why: j.why,
    needs_shoot: j.needs_shoot,
    status: j.status,
    sort_order: j.order,
    due: j.due ?? null,
    due_by: j.due_by ?? null,
    item_base: j.item_base ?? null,
    adset_id: j.adset?.id ?? null,
    adset_name: j.adset ? j.adset.name : null,
    adset_campaign: j.adset?.campaign ?? null,
    ads_at_request_taken: Array.isArray(j.ads_at_request),
    offer_text: j.offer_text ?? null,
    dropped: !!j.dropped,
    status_by: j.status_by ?? null,
    status_at: j.status_at ?? null,
    shot_at: j.shot_at ?? null,
    made_at: j.made_at ?? null,
    posted_at: j.posted_at ?? null,
    edited_by: j.edited_by ?? null,
    edited_at: j.edited_at ?? null,
    added_by: j.added_by,
    added_at: j.added_at,
  };
}

async function loadDoc(): Promise<Doc> {
  // seven independent reads: run together, not one after another (each is a round trip to Supabase)
  const [[settings], weekRows, jobRows, linkRows, noteRows, adRows, formatRows] = await Promise.all([
    dbSelect<SettingsRow>("app_creative_settings", `select=*&id=${eq(1)}`),
    readAll<WeekRow>("app_creative_weeks", "week.asc"),
    readAll<JobRow>("app_creative_jobs", "seq.asc"),
    readAll<LinkRow>("app_creative_job_links", "job_id.asc,pos.asc"),
    readAll<NoteRow>("app_creative_job_notes", "job_id.asc,pos.asc"),
    readAll<AdRow>("app_creative_job_ads", "job_id.asc,pos.asc"),
    readAll<FormatRow>("app_creative_job_formats", "job_id.asc,pos.asc"),
  ]);
  if (!settings) throw new DbError("app_creative_settings has no row 1");
  const links = byJob(linkRows);
  const notes = byJob(noteRows);
  const ads = byJob(adRows);
  const formats = byJob(formatRows);

  const weeks: Record<string, WeekDoc> = {};
  for (const w of weekRows) weeks[w.week] = { week: w.week, built_at: w.built_at, built_from: w.built_from, jobs: [] };
  for (const r of jobRows) {
    const week = weeks[r.week];
    if (!week) throw new DbError(`creative job ${r.id} has no week row`);
    week.jobs.push(jobFromRow(r, links.get(r.id) ?? [], notes.get(r.id) ?? [], ads.get(r.id) ?? [], formats.get(r.id) ?? []));
  }
  return {
    updated: settings.updated_at || null,
    settings: { brand_notes: settings.brand_notes, week_jobs: settings.week_jobs },
    weeks,
  };
}

function weekState(w: WeekDoc): string {
  return JSON.stringify({ built_at: w.built_at ?? null, built_from: w.built_from ?? null });
}

function settingsState(doc: Doc): string {
  return JSON.stringify({ updated: doc.updated, settings: doc.settings });
}

type Snapshot = { settings: string; weeks: Map<string, string>; jobs: Map<string, string> };

// What was read, so a save writes only what changed.
function snapshot(doc: Doc): Snapshot {
  const weeks = new Map<string, string>();
  const jobs = new Map<string, string>();
  for (const w of Object.values(doc.weeks)) {
    weeks.set(w.week, weekState(w));
    for (const j of w.jobs) jobs.set(j.id, JSON.stringify(j));
  }
  return { settings: settingsState(doc), weeks, jobs };
}

async function insertChildren(jobs: CreativeJob[]) {
  const links: object[] = [];
  const notes: object[] = [];
  const ads: object[] = [];
  const formats: object[] = [];
  for (const j of jobs) {
    j.links.forEach((url, i) => links.push({ job_id: j.id, pos: i + 1, url }));
    j.notes.forEach((n, i) => notes.push({ job_id: j.id, pos: i + 1, by: n.by, at: n.at, note: n.text }));
    (j.ads_at_request ?? []).forEach((ad, i) => ads.push({ job_id: j.id, pos: i + 1, ad_id: ad }));
    (j.format_options ?? []).forEach((f, i) => formats.push({ job_id: j.id, pos: i + 1, format: f }));
  }
  if (links.length) await dbInsert("app_creative_job_links", links);
  if (notes.length) await dbInsert("app_creative_job_notes", notes);
  if (ads.length) await dbInsert("app_creative_job_ads", ads);
  if (formats.length) await dbInsert("app_creative_job_formats", formats);
}

// Writes what changed since the snapshot: weeks first (jobs reference them), then jobs, their child rows, then settings.
// Jobs are never removed from the plan, so nothing is deleted except the child rows of jobs that are being rewritten.
async function persist(before: Snapshot, doc: Doc) {
  const weekRows = Object.values(doc.weeks)
    .filter((w) => before.weeks.get(w.week) !== weekState(w))
    .map((w) => ({ week: w.week, built_at: w.built_at ?? "", built_from: w.built_from ?? null }));
  if (weekRows.length) await dbUpsert("app_creative_weeks", weekRows, "week");

  const changed = Object.values(doc.weeks)
    .flatMap((w) => w.jobs)
    .filter((j) => before.jobs.get(j.id) !== JSON.stringify(j));
  if (changed.length) {
    await dbUpsert("app_creative_jobs", changed.map(jobRow), "id");
    const existing = changed.filter((j) => before.jobs.has(j.id)).map((j) => j.id);
    if (existing.length) {
      const list = `in.(${existing.map((id) => `"${encodeURIComponent(id)}"`).join(",")})`;
      for (const table of JOB_CHILD_TABLES) await dbDelete(table, `job_id=${list}`);
    }
    await insertChildren(changed);
  }

  if (settingsState(doc) !== before.settings) {
    await dbUpsert(
      "app_creative_settings",
      [{ id: 1, brand_notes: doc.settings.brand_notes, week_jobs: doc.settings.week_jobs, updated_at: doc.updated ?? "" }],
      "id",
    );
  }
}

// The Done list and the shoot list read every week, so this stays a single history of the plan's changes.
async function recordHistory(by: string, what: string) {
  await dbInsert("app_creative_history", [{ by, at: pktNow(), what }]);
  // keep the newest 300, as the old file did
  const [cut] = await dbSelect<{ id: number }>("app_creative_history", "select=id&order=id.desc&limit=1&offset=300");
  if (cut) await dbDelete("app_creative_history", `id=lte.${cut.id}`);
}

// ---- planner -------------------------------------------------------------------------------------
function makeJob(c: CreativeCandidate, weekStart: string, seq: number, feed: CreativePlan): CreativeJob {
  const liveNow = c.adset?.id && feed.ad_sets?.[c.adset.id] ? (feed.ad_sets[c.adset.id].ads || []).map((a) => a.id) : null;
  return {
    id: `${weekStart}-${String(seq).padStart(2, "0")}`,
    week: weekStart,
    source: "engine",
    candidate_id: c.id,
    signal: c.signal,
    score: c.score,
    design: c.design,
    desc: c.desc,
    title: c.title ?? null,
    cat: c.cat ?? null,
    format: c.format ?? "grid post",
    format_options: c.format_options,
    channel: c.channel ?? "IG + FB organic",
    message: c.message ?? "",
    why: c.why ?? "",
    needs_shoot: !!c.needs_shoot,
    status: "todo",
    order: seq,
    due: null,
    due_by: c.due_by ?? null,
    item_base: c.item_base ?? null,
    adset: c.adset ?? null,
    ads_at_request: liveNow,
    offer_text: c.offer_text ?? null,
    links: [],
    notes: [],
    added_by: "engine",
    added_at: pktNow(),
  };
}

// candidates made or posted in the last cooldown days are not asked for again
function doneLately(doc: Doc, weekStart: string, days: number) {
  const out = new Set<string>();
  const from = addDays(weekStart, -days);
  for (const w of Object.values(doc.weeks)) {
    if (w.week < from) continue;
    for (const j of w.jobs) if (j.candidate_id && (j.status === "made" || j.status === "posted")) out.add(j.candidate_id);
  }
  return out;
}

function buildWeek(feed: CreativePlan, doc: Doc, weekStart: string, today: string): WeekDoc {
  const rules = feed.rules || ({} as CreativePlan["rules"]);
  const mix: Record<string, number> = rules.mix || { clear_it: 0.4, ride_it: 0.3, new_arrival: 0.2, category_push: 0.1 };
  const capShare = rules.max_share_one_category || 0.35;
  const noRepeat = rules.no_repeat_days || 10;
  const nRequested = Number(doc.settings.week_jobs) || rules.week_jobs || 21;

  // every design waits no_repeat_days before it is featured again
  const recent: Record<string, number> = {};
  for (const wk of Object.values(doc.weeks))
    for (const j of wk.jobs)
      if (j.design && j.status !== "skipped" && j.signal !== "ad_need" && j.signal !== "story")
        recent[j.design] = Math.max(recent[j.design] || 0, new Date((j.due || wk.week) + "T00:00:00Z").getTime());
  const start = new Date(weekStart + "T00:00:00Z").getTime();
  const tooRecent = (design: string) => !!recent[design] && (start - recent[design]) / 86400e3 < noRepeat;

  const firstDay = today > weekStart ? today : weekStart;
  const workDays = Math.max(1, Math.round((new Date(addDays(weekStart, 5) + "T00:00:00Z").getTime() - new Date(firstDay + "T00:00:00Z").getTime()) / 86400e3) + 1);
  const n = Math.max(3, Math.round(nRequested * Math.min(1, workDays / 6)));

  const lately = doneLately(doc, weekStart, rules.ad_need?.cooldown_days || 14);
  const quota: Record<string, number> = {};
  let assigned = 0;
  const sigs = Object.keys(mix);
  for (const s of sigs) {
    quota[s] = Math.floor(n * mix[s]);
    assigned += quota[s];
  }
  let i = 0;
  while (assigned < n && sigs.length) {
    quota[sigs[i % sigs.length]]++;
    assigned++;
    i++;
  }
  const catCap = Math.max(2, Math.floor(n * capShare));
  if (quota.story != null && quota.story > workDays) quota.story = workDays; // one story a day

  const jobs: CreativeJob[] = [];
  const catCount: Record<string, number> = {};
  const used = new Set<string>(), usedBase = new Set<string>(), taken = new Set<string>(), usedStory = new Set<string>();
  const cands = feed.candidates || [];

  const take = (sig: string | null, want: number) => {
    let got = 0;
    for (const c of cands) {
      if (got >= want) break;
      if (sig && c.signal !== sig) continue;
      if (taken.has(c.id) || lately.has(c.id)) continue;
      const adJob = c.signal === "ad_need";
      const story = c.signal === "story";
      if (!sig && story) continue; // a thin signal never borrows a story
      if (story) {
        if (usedStory.has(c.design)) continue;
      } else if (!adJob) {
        if (used.has(c.design) || tooRecent(c.design)) continue;
        if ((catCount[c.cat || ""] || 0) >= catCap) continue;
        if (c.item_base && usedBase.has(c.item_base)) continue; // one V-Neck H/S a week
      }
      taken.add(c.id);
      if (story) usedStory.add(c.design);
      else if (!adJob) {
        used.add(c.design);
        if (c.item_base) usedBase.add(c.item_base);
        catCount[c.cat || ""] = (catCount[c.cat || ""] || 0) + 1;
      }
      got++;
      jobs.push(makeJob(c, weekStart, jobs.length + 1, feed));
    }
    return got;
  };

  let short = 0;
  for (const s of sigs) short += quota[s] - take(s, quota[s]);
  if (short > 0) take(null, short); // a thin signal borrows from the best of the rest

  // due dates: from today (never overdue on Thursday) to Saturday, shoots first
  jobs.sort((a, b) => (b.needs_shoot ? 1 : 0) - (a.needs_shoot ? 1 : 0) || (b.score || 0) - (a.score || 0));
  const first = today > weekStart ? today : weekStart;
  const sat = addDays(weekStart, 5);
  const daysLeft = Math.max(1, Math.round((new Date(sat + "T00:00:00Z").getTime() - new Date(first + "T00:00:00Z").getTime()) / 86400e3) + 1);
  const work = jobs.filter((j) => j.signal !== "story");
  const stories = jobs.filter((j) => j.signal === "story");
  const perDayWork = Math.max(1, Math.ceil(work.length / daysLeft));
  work.forEach((j, k) => {
    j.due = addDays(first, Math.min(daysLeft - 1, Math.floor(k / perDayWork)));
    if (j.due_by) {
      const d1 = addDays(j.due_by, -1);
      if (d1 < j.due) j.due = d1 < first ? first : d1;
    }
  });
  stories.forEach((j, k) => {
    j.due = addDays(first, Math.min(daysLeft - 1, k));
  });
  jobs
    .sort((a, b) => (a.due || "").localeCompare(b.due || "") || (b.needs_shoot ? 1 : 0) - (a.needs_shoot ? 1 : 0) || (b.score || 0) - (a.score || 0))
    .forEach((j, k) => {
      j.order = k + 1;
    });
  return { week: weekStart, built_at: pktNow(), built_from: feed.generated, jobs };
}

// The ad list refills itself: when fewer ad jobs are open than the week's ad share, the next needs from the feed are
// added (at most 3 at a time, never more than the share + 3 in total). Skipped on Sundays, as in the legacy app.
function topUpAds(doc: Doc, ws: string, feed: CreativePlan, today: string): boolean {
  if (new Date(today + "T00:00:00Z").getUTCDay() === 0) return false;
  const wk = doc.weeks[ws];
  const rules = feed.rules || ({} as CreativePlan["rules"]);
  const adShare = Math.max(1, Math.floor((Number(doc.settings.week_jobs) || rules.week_jobs || 21) * ((rules.mix || {}).ad_need || 0.43)));
  const adJobs = wk.jobs.filter((j) => j.signal === "ad_need" && !j.dropped);
  const openAds = adJobs.filter((j) => j.status === "todo" || j.status === "shot").length;
  const room = Math.min(3, adShare - openAds, adShare + 3 - adJobs.length, 40 - wk.jobs.length);
  if (room <= 0) return false;
  const lately = doneLately(doc, ws, rules.ad_need?.cooldown_days || 14);
  const have = new Set(wk.jobs.map((j) => j.candidate_id).filter(Boolean));
  const adds = (feed.candidates || []).filter((c) => c.signal === "ad_need" && !have.has(c.id) && !lately.has(c.id)).slice(0, room);
  for (const c of adds) {
    const j = makeJob(c, ws, wk.jobs.length + 1, feed);
    j.id += "-" + Math.random().toString(36).slice(2, 5);
    j.due = c.due_by && addDays(c.due_by, -1) > today ? addDays(c.due_by, -1) : addDays(today, 1);
    j.added_by = "engine (top-up)";
    wk.jobs.push(j);
  }
  return adds.length > 0;
}

// ---- live stock ------------------------------------------------------------------------------------
function liveFor(job: CreativeJob, feed: CreativePlan): LiveStock | null {
  if (!job.design) return null;
  const x = feed.designs?.[job.design];
  const low = feed.rules?.low_stock_units || 10;
  if (!x) return { units: 0, online: 0, shops_units: 0, ticket: null, now_price: null, offer: null, images: 0, image: null, out_of_stock: true, low_stock: false, missing: true };
  const total = (x.online || 0) + (x.shops_units || 0);
  const photos = Array.isArray(x.images) ? x.images.filter((u) => typeof u === "string" && /^https:\/\//.test(u)) : [];
  return {
    units: x.units || 0,
    online: x.online || 0,
    shops_units: x.shops_units || 0,
    ticket: x.ticket ?? null,
    now_price: x.now_price ?? null,
    offer: x.offer ?? null,
    images: photos.length,
    image: photos[0] ?? null,
    out_of_stock: total === 0,
    low_stock: total > 0 && total < low,
    missing: false,
  };
}

// an ad job that is made or posted: the ads now live in its ad set that were not there when it was asked for
function wentLiveFor(job: CreativeJob, feed: CreativePlan): WentLive[] | null {
  if (!job.adset?.id || !Array.isArray(job.ads_at_request) || !["made", "posted"].includes(job.status)) return null;
  const before = new Set(job.ads_at_request);
  const now = feed.ad_sets?.[job.adset.id]?.ads || [];
  return now
    .filter((a) => !before.has(a.id))
    .map((a) => ({ name: a.name || a.id, spend_7d: a.spend_7d ?? 0, roas: a.roas ?? null, ctr: a.ctr ?? null }))
    .slice(0, 4);
}

// ---- reads -----------------------------------------------------------------------------------------
export async function getCreativeWeek(opts: { editor: boolean }): Promise<WeekView | null> {
  // the feed build and the plan read do not depend on each other
  const [feed, doc] = await Promise.all([getCreativePlan(), loadDoc()]);
  if (!feed) return null;
  const before = snapshot(doc);
  const today = todayPkt();
  const ws = mondayOf(today);
  let changed = false;
  if (!doc.weeks[ws] && (feed.candidates || []).length) {
    // materialise this week once; from then on it is edited, never regenerated under the team
    doc.weeks[ws] = buildWeek(feed, doc, ws, today);
    changed = true;
  } else if (doc.weeks[ws] && topUpAds(doc, ws, feed, today)) {
    changed = true;
  }
  if (changed) {
    doc.updated = pktNow();
    await persist(before, doc);
    invalidatePrefix("creative:");
  }
  const wk = doc.weeks[ws] || { week: ws, jobs: [] };
  const withLive = (j: CreativeJob): WeekJob => ({ ...j, live: liveFor(j, feed), went_live: wentLiveFor(j, feed) });
  const jobs = [...wk.jobs].sort((a, b) => a.order - b.order).map(withLive);
  const open = jobs.filter((j) => !["posted", "skipped"].includes(j.status) && !j.dropped);
  // the Done tab: posted jobs only, newest first (as the legacy app's done list)
  const done: WeekJob[] = [];
  for (const w of Object.values(doc.weeks)) for (const j of w.jobs) if (j.status === "posted") done.push(withLive(j));
  done.sort((a, b) => (b.posted_at || b.status_at || "").localeCompare(a.posted_at || a.status_at || ""));
  const candidates = opts.editor ? (feed.candidates || []).slice(0, 80) : [];
  const shotDesigns = [
    ...new Set(
      Object.values(doc.weeks)
        .flatMap((w) => w.jobs)
        .filter((j) => j.design && !j.dropped && ["shot", "made", "posted"].includes(j.status))
        .map((j) => j.design as string),
    ),
  ];
  return { week: ws, jobs, todayTop: open.slice(0, 3), openCount: open.length, done: done.slice(0, 60), settings: doc.settings, feed, candidates, shotDesigns };
}

// ---- writes ----------------------------------------------------------------------------------------
async function mutate<T>(by: string, what: string, fn: (doc: Doc, ws: string) => T): Promise<T> {
  const doc = await loadDoc();
  const before = snapshot(doc);
  const ws = mondayOf(todayPkt());
  if (!doc.weeks[ws]) doc.weeks[ws] = { week: ws, built_at: pktNow(), jobs: [] };
  const result = fn(doc, ws);
  doc.updated = pktNow();
  await persist(before, doc);
  await recordHistory(by, what);
  invalidatePrefix("creative:");
  return result;
}

function findJob(doc: Doc, id: string) {
  for (const w of Object.values(doc.weeks)) {
    const j = w.jobs.find((x) => x.id === id);
    if (j) return j;
  }
  return null;
}

export async function markJob(input: { id: string; status: string; link?: string; note?: string; by: string; admin: boolean }) {
  const status = String(input.status || "");
  if (!(STATUSES as readonly string[]).includes(status)) throw new Error(`status must be one of ${STATUSES.join(" / ")}`);
  const id = clean(input.id, 60);
  if (!id) throw new Error("Pick a job first");
  let link = clean(input.link, 300);
  if (link) {
    let u: URL;
    try {
      u = new URL(link);
    } catch {
      throw new Error("The link must be a full https address");
    }
    if (u.protocol !== "https:" || !LINK_HOSTS.test(u.hostname))
      throw new Error("The link must point to Instagram, Facebook, Threads, TikTok, YouTube, Google Drive, Canva, Dropbox or WeTransfer");
    link = u.toString();
  }
  const note = clean(input.note, 300);
  return mutate(input.by, `status ${id} ${status}`, (doc, ws) => {
    const j = findJob(doc, id);
    if (!j) throw new Error("That job is no longer in the plan");
    // the team may finish last week's job on Monday, but nothing older and never a future week
    if (!input.admin && (j.week < addDays(ws, -7) || j.week > ws)) throw new Error("Only this week's and last week's jobs can be marked");
    const at = pktNow();
    j.status = status as JobStatus;
    j.status_by = input.by;
    j.status_at = at;
    if (status === "posted") j.posted_at = at;
    if (status === "made") j.made_at = at;
    if (status === "shot") j.shot_at = at;
    if (link && (status === "made" || status === "posted")) j.links = [...j.links, link].slice(-5);
    if (note) j.notes = [...j.notes, { by: input.by, at, text: note }].slice(-10);
    return j;
  });
}

// The shoot list: one tap marks a design shot. Uses this week's open job for the design when there is one, otherwise adds
// a "Shoot <design>" job (as the legacy app did), then marks it shot. A design already shot, made or posted is not shot again.
export async function markDesignShot(input: { design: string; by: string }) {
  const design = clean(input.design, 40);
  if (!design) throw new Error("Pick a design first");
  return mutate(input.by, `shot ${design}`, (doc, ws) => {
    const already = Object.values(doc.weeks).some((w) =>
      w.jobs.some((j) => j.design === design && !j.dropped && ["shot", "made", "posted"].includes(j.status)),
    );
    if (already) throw new Error(`${design} is already marked shot`);
    const wk = doc.weeks[ws];
    const at = pktNow();
    let j: CreativeJob | undefined = wk.jobs.find((x) => x.design === design && !x.dropped && x.status !== "skipped");
    if (!j) {
      if (wk.jobs.length >= 40) throw new Error("This week already has 40 jobs");
      j = {
        id: `${ws}-${String(wk.jobs.length + 1).padStart(2, "0")}-${Math.random().toString(36).slice(2, 5)}`,
        week: ws,
        source: "creative",
        candidate_id: null,
        signal: "freestyle",
        score: null,
        design,
        desc: `Shoot ${design}`,
        title: `Shoot ${design}`,
        cat: null,
        format: "grid post",
        channel: "IG + FB organic",
        message: `Product photos for ${design} (no image on Shopify yet). Upload to Shopify after the shoot.`,
        why: `${input.by}'s shoot`,
        needs_shoot: false,
        status: "todo",
        order: wk.jobs.length + 1,
        due: todayPkt(),
        links: [],
        notes: [],
        added_by: input.by,
        added_at: pktNow(),
      };
      wk.jobs.push(j);
    }
    j.status = "shot";
    j.status_by = input.by;
    j.status_at = at;
    j.shot_at = at;
    return j;
  });
}

function checkFormat(raw: string | undefined, fallback: string) {
  const f = clean(raw, 20).toLowerCase() || fallback;
  if (!(FORMATS as readonly string[]).includes(f)) throw new Error(`Format must be one of ${FORMATS.join(", ")}`);
  return f;
}

function checkDue(raw: string | undefined) {
  const d = clean(raw, 10);
  if (!d) return null;
  const real = isDate(d) && !Number.isNaN(Date.parse(d + "T00:00:00Z")) && new Date(d + "T00:00:00Z").toISOString().slice(0, 10) === d;
  if (!real) throw new Error("Due must be a real date (YYYY-MM-DD)");
  return d;
}

export async function addFreestyle(input: { title: string; format?: string; channel?: string; message?: string; due?: string; by: string }) {
  const title = clean(input.title, 120);
  if (!title) throw new Error("Give the job a title");
  const format = checkFormat(input.format, "grid post");
  const due = checkDue(input.due);
  return mutate(input.by, `freestyle ${title}`, (doc, ws) => {
    const wk = doc.weeks[ws];
    if (wk.jobs.length >= 40) throw new Error("This week already has 40 jobs");
    const j: CreativeJob = {
      id: `${ws}-${String(wk.jobs.length + 1).padStart(2, "0")}-${Math.random().toString(36).slice(2, 5)}`,
      week: ws,
      source: "creative",
      candidate_id: null,
      signal: "freestyle",
      score: null,
      design: null,
      desc: title,
      title,
      cat: null,
      format,
      channel: clean(input.channel, 80) || "IG + FB organic",
      message: clean(input.message, 400),
      why: `${input.by}'s own idea`,
      needs_shoot: false,
      status: "todo",
      order: wk.jobs.length + 1,
      due,
      links: [],
      notes: [],
      added_by: input.by,
      added_at: pktNow(),
    };
    wk.jobs.push(j);
    return j;
  });
}

export async function addRequest(input: { title: string; format?: string; adset?: string; offer?: string; message?: string; due?: string; by: string }) {
  const title = clean(input.title, 120);
  if (!title) throw new Error("Give the ask a title");
  const format = checkFormat(input.format, "static ad");
  const due = checkDue(input.due);
  const today = todayPkt();
  return mutate(input.by, `request ${title}`, (doc, ws) => {
    const wk = doc.weeks[ws];
    if (wk.jobs.length >= 40) throw new Error("This week already has 40 jobs");
    const adset = clean(input.adset, 100);
    const j: CreativeJob = {
      id: `${ws}-R${String(wk.jobs.length + 1).padStart(2, "0")}-${Math.random().toString(36).slice(2, 5)}`,
      week: ws,
      source: "request",
      candidate_id: null,
      signal: "agency_request",
      score: 100,
      design: null,
      desc: title,
      title,
      cat: "Ads",
      format,
      channel: "Meta ad, through Usman",
      message: clean(input.message, 400),
      why: `asked for by ${input.by}`,
      needs_shoot: false,
      status: "todo",
      order: 0,
      due: due || addDays(today, 1),
      adset: adset ? { id: null, name: adset, campaign: "" } : null,
      offer_text: clean(input.offer, 160) || null,
      links: [],
      notes: [],
      added_by: input.by,
      added_at: pktNow(),
    };
    wk.jobs.push(j);
    return j;
  });
}

// ---- editor-only writes (Ata / the marketing lead) --------------------------------------------------
function requireEditor(editor: boolean) {
  if (!editor) throw new Error("Only Ata or the marketing lead can change the plan. You can mark jobs and add your own ideas");
}

export async function addFromEngine(input: { candidate_id: string; format?: string; channel?: string; message?: string; due?: string; by: string; editor: boolean }) {
  requireEditor(input.editor);
  const feed = await getCreativePlan();
  if (!feed) throw new Error("The creative feed is not built yet");
  const cand = (feed.candidates || []).find((c) => c.id === String(input.candidate_id));
  if (!cand) throw new Error("That candidate is not in the engine list any more");
  const format = checkFormat(input.format, "grid post");
  const due = checkDue(input.due);
  return mutate(input.by, `add ${cand.id}`, (doc, ws) => {
    const wk = doc.weeks[ws];
    if (wk.jobs.length >= 40) throw new Error("This week already has 40 jobs");
    if (wk.jobs.some((j) => j.candidate_id === cand.id && !j.dropped)) throw new Error("That candidate is already in this week's plan");
    const j = makeJob(cand, ws, wk.jobs.length + 1, feed);
    j.id += "-" + Math.random().toString(36).slice(2, 5);
    j.source = "editor";
    j.format = format;
    j.channel = clean(input.channel, 80) || cand.channel || "IG + FB organic";
    j.message = clean(input.message, 400) || cand.message || "";
    j.due = due;
    j.added_by = input.by;
    j.added_at = pktNow();
    wk.jobs.push(j);
    return j;
  });
}

export async function editJob(input: { id: string; order?: number; due?: string | null; format?: string; channel?: string; message?: string; drop?: boolean; by: string; editor: boolean }) {
  requireEditor(input.editor);
  const id = clean(input.id, 60);
  if (!id) throw new Error("Pick a job first");
  const patch: Partial<CreativeJob> = {};
  if (input.order !== undefined) {
    const o = Number(input.order);
    if (!Number.isInteger(o) || o < 1 || o > 200) throw new Error("Order must be a number from 1 to 200");
    patch.order = o;
  }
  if (input.due !== undefined) patch.due = input.due === null || input.due === "" ? null : checkDue(input.due);
  if (input.format !== undefined) patch.format = checkFormat(input.format, "grid post");
  if (input.channel !== undefined) patch.channel = clean(input.channel, 80);
  if (input.message !== undefined) patch.message = clean(input.message, 400);
  return mutate(input.by, `edit ${id}`, (doc) => {
    const j = findJob(doc, id);
    if (!j) throw new Error("That job is no longer in the plan");
    Object.assign(j, patch);
    if (input.drop !== undefined) {
      j.dropped = !!input.drop;
      if (input.drop) j.status = "skipped";
    }
    j.edited_by = input.by;
    j.edited_at = pktNow();
    return j;
  });
}

export async function saveSettings(input: { brand_notes?: string; week_jobs?: number; by: string; editor: boolean }) {
  requireEditor(input.editor);
  const patch: Partial<Doc["settings"]> = {};
  if (input.brand_notes !== undefined) patch.brand_notes = clean(input.brand_notes, 1500);
  if (input.week_jobs !== undefined) {
    const n = Number(input.week_jobs);
    if (!Number.isInteger(n) || n < 3 || n > 40) throw new Error("Jobs a week must be a number from 3 to 40");
    patch.week_jobs = n;
  }
  return mutate(input.by, "settings", (doc) => {
    doc.settings = { ...doc.settings, ...patch };
    return doc.settings;
  });
}
