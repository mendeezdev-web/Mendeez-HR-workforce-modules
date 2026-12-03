import { dbDelete, dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";

// Influencer CRM for the Marketing tab. Influencers and their posts are stored in the app tables app_influencers and
// app_influencer_posts (supabase/migrations/0002_group_b.sql). No legacy snapshot is read: with no rows the list is
// empty. The legacy dashboard keeps its own copy on GitHub; this app does not write there.

export const INFLUENCER_TYPES = ["human", "ai_persona"] as const;
export const POST_FORMATS = ["still", "reel", "video", "story", "carousel"] as const;

export type InfluencerRecord = {
  id: number;
  name: string;
  handle: string | null;
  type: string;
  niche: string | null;
  city: string | null;
  followers: number | null;
  fee_pkr: number | null;
  notes: string | null;
  active?: boolean;
  created_at?: string;
  created_by?: string;
  updated_at?: string;
  updated_by?: string;
};

export type PostRecord = {
  id: number;
  influencer_id: number;
  date: string;
  format: string;
  content_url?: string | null;
  topic: string | null;
  engagement: { likes?: number; comments?: number; saves?: number; shares?: number } | null;
  estimated_reach: number | null;
  notes?: string | null;
  created_at?: string;
  created_by?: string;
};

export type InfluencerDoc = {
  influencers: InfluencerRecord[];
  posts: PostRecord[];
};

// Raw form strings, as typed. Parsing happens here so the server action stays thin.
export type InfluencerInput = {
  name: string;
  handle: string;
  type: string;
  niche: string;
  city: string;
  followers: string;
  fee_pkr: string;
  notes: string;
};

export type PostInput = {
  date: string;
  format: string;
  content_url: string;
  topic: string;
  likes: string;
  comments: string;
  saves: string;
  shares: string;
  estimated_reach: string;
  notes: string;
};

type InfluencerRow = {
  id: number;
  name: string;
  handle: string | null;
  type: string;
  niche: string | null;
  city: string | null;
  followers: number | null;
  fee_pkr: number | null;
  notes: string | null;
  active: boolean;
  created_at: string;
  created_by: string;
  updated_at: string | null;
  updated_by: string | null;
};

type PostRow = {
  id: number;
  influencer_id: number;
  post_date: string;
  format: string;
  content_url: string | null;
  topic: string | null;
  likes: number;
  comments: number;
  saves: number;
  shares: number;
  estimated_reach: number | null;
  notes: string | null;
  created_at: string;
  created_by: string;
};

function influencerFromRow(r: InfluencerRow): InfluencerRecord {
  return {
    id: r.id,
    name: r.name,
    handle: r.handle,
    type: r.type,
    niche: r.niche,
    city: r.city,
    followers: r.followers,
    fee_pkr: r.fee_pkr,
    notes: r.notes,
    active: r.active,
    created_at: new Date(r.created_at).toISOString(),
    created_by: r.created_by,
    updated_at: r.updated_at ? new Date(r.updated_at).toISOString() : undefined,
    updated_by: r.updated_by ?? undefined,
  };
}

function postFromRow(r: PostRow): PostRecord {
  return {
    id: r.id,
    influencer_id: r.influencer_id,
    date: r.post_date,
    format: r.format,
    content_url: r.content_url,
    topic: r.topic,
    engagement: { likes: r.likes, comments: r.comments, saves: r.saves, shares: r.shares },
    estimated_reach: r.estimated_reach,
    notes: r.notes,
    created_at: new Date(r.created_at).toISOString(),
    created_by: r.created_by,
  };
}

const PAGE = 1000;

// Pages through a table so a read is never silently cut at the API's row cap.
async function readAll<T>(table: string): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const page = await dbSelect<T>(table, `select=*&order=id.asc&limit=${PAGE}&offset=${from}`);
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

async function findInfluencer(id: number): Promise<InfluencerRecord | null> {
  if (!Number.isInteger(id)) return null;
  const [row] = await dbSelect<InfluencerRow>("app_influencers", `select=*&id=${eq(id)}`);
  return row ? influencerFromRow(row) : null;
}

export async function loadInfluencers(): Promise<InfluencerDoc> {
  const [influencers, posts] = await Promise.all([readAll<InfluencerRow>("app_influencers"), readAll<PostRow>("app_influencer_posts")]);
  return { influencers: influencers.map(influencerFromRow), posts: posts.map(postFromRow) };
}

// Same split the legacy page used: inactive people are hidden, AI personas are shown first.
export function influencerLists(doc: InfluencerDoc) {
  const live = doc.influencers.filter((i) => i.active !== false);
  return {
    ai: live.filter((i) => i.type === "ai_persona"),
    human: live.filter((i) => i.type !== "ai_persona"),
  };
}

export function postsFor(doc: InfluencerDoc, id: number) {
  return doc.posts.filter((p) => p.influencer_id === id).sort((a, b) => b.date.localeCompare(a.date));
}

function clean(value: string, max: number): string | null {
  const t = value.trim().slice(0, max);
  return t ? t : null;
}

// Blank means null. Anything else must be a positive number; zero or junk is also null, as in the legacy API.
function positiveOrNull(value: string): number | null {
  if (!value.trim()) return null;
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function count(value: string): number {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export async function saveInfluencer(id: number | null, input: InfluencerInput, by: string) {
  const name = input.name.trim();
  if (!name) throw new Error("Name is required.");
  if (!(INFLUENCER_TYPES as readonly string[]).includes(input.type)) throw new Error("Type must be human or AI persona.");

  const fields = {
    name: name.slice(0, 120),
    handle: clean(input.handle, 80),
    type: input.type,
    niche: clean(input.niche, 120),
    city: clean(input.city, 80),
    followers: positiveOrNull(input.followers),
    fee_pkr: positiveOrNull(input.fee_pkr),
    notes: clean(input.notes, 1000),
  };

  const now = new Date().toISOString();
  if (id === null) {
    await dbInsert("app_influencers", [{ ...fields, active: true, created_at: now, created_by: by }]);
  } else {
    if (!(await findInfluencer(id))) throw new Error("Influencer not found.");
    const rows = await dbUpdate<InfluencerRow>("app_influencers", `id=${eq(id)}`, { ...fields, updated_at: now, updated_by: by });
    if (rows.length === 0) throw new Error("Influencer not found.");
  }
}

export async function deleteInfluencer(id: number) {
  if (!(await findInfluencer(id))) throw new Error("Influencer not found.");
  // Their posts go with them: app_influencer_posts is set to cascade on delete.
  await dbDelete("app_influencers", `id=${eq(id)}`);
}

export async function addPost(influencerId: number, input: PostInput, by: string) {
  const date = input.date.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Date must be YYYY-MM-DD.");
  if (!(POST_FORMATS as readonly string[]).includes(input.format)) throw new Error("Pick a post format.");

  if (!(await findInfluencer(influencerId))) throw new Error("Influencer not found.");

  await dbInsert("app_influencer_posts", [
    {
      influencer_id: influencerId,
      post_date: date,
      format: input.format,
      content_url: clean(input.content_url, 500),
      topic: clean(input.topic, 200),
      likes: count(input.likes),
      comments: count(input.comments),
      saves: count(input.saves),
      shares: count(input.shares),
      estimated_reach: positiveOrNull(input.estimated_reach),
      notes: clean(input.notes, 1000),
      created_at: new Date().toISOString(),
      created_by: by,
    },
  ]);
}
