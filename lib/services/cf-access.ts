// Cloudflare Access: proves that a request came through the Access sign-in page in front of the dashboard. Server-only.
//
// Access adds a signed token (a JWT) to every request it lets through. The token is checked here against the team's
// public keys: the signature, who issued it, which application it is for, and its dates. Without a valid token nothing
// a request says about Cloudflare can be believed, because the server also answers on its Vercel address, where anyone
// can write any header they like.
//
// Settings: CF_ACCESS_TEAM and CF_ACCESS_AUD turn the check on (the visitor's address is then read from Cloudflare's
// header). CF_ACCESS_REQUIRED=true also refuses people who come without a token. Scheduled calls and the WhatsApp
// webhook do not pass through here: they carry their own secrets.
import { createPublicKey, verify, type JsonWebKey, type KeyObject } from "node:crypto";
import { getConfig } from "@/lib/config";

const TOKEN_HEADER = "cf-access-jwt-assertion";
/** Cloudflare changes the keys every few weeks and publishes the next one early. */
const KEYS_MS = 60 * 60_000;
/** How soon the keys may be asked for again, so tokens with made-up key names cannot make us call Cloudflare each time. */
const RETRY_MS = 60_000;
const FIRST_RETRY_MS = 5_000;
/** Allowed difference between our clock and Cloudflare's. */
const SKEW_S = 60;

const store = { team: "", keys: new Map<string, KeyObject>(), at: 0, tried: 0, loading: Promise.resolve() };

/** Reads the team's public keys. A failed read keeps the keys we have, so a short Cloudflare fault signs nobody out. */
async function loadKeys(team: string): Promise<void> {
  try {
    const res = await fetch(`https://${team}/cdn-cgi/access/certs`, { cache: "no-store", signal: AbortSignal.timeout(5_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { keys?: (JsonWebKey & { kid?: string })[] };
    const keys = new Map<string, KeyObject>();
    for (const k of body.keys ?? []) if (k.kid && k.kty === "RSA") keys.set(k.kid, createPublicKey({ key: k, format: "jwk" }));
    if (!keys.size) throw new Error("no keys in the answer");
    store.keys = keys;
    store.at = Date.now();
  } catch (e) {
    console.warn("[cf-access] could not read the team's keys:", e instanceof Error ? e.message : "unknown error");
  }
}

async function keyFor(team: string, kid: string): Promise<KeyObject | undefined> {
  if (store.team !== team) Object.assign(store, { team, keys: new Map(), at: 0, tried: 0 });
  const now = Date.now();
  const held = store.keys.get(kid);
  if (held && now - store.at < KEYS_MS) return held;
  if (now - store.tried >= (store.keys.size ? RETRY_MS : FIRST_RETRY_MS)) {
    store.tried = now;
    store.loading = loadKeys(team);
  }
  await store.loading;
  return store.keys.get(kid);
}

function json(part: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** True when the request carries a valid Access token for this application. False when Access is not set up. Never throws. */
export async function accessVerified(h: Headers): Promise<boolean> {
  const { accessTeam: team, accessAud: aud } = getConfig();
  const token = h.get(TOKEN_HEADER);
  if (!team || !aud || !token || token.length > 8_192) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const head = json(parts[0]);
  const body = json(parts[1]);
  // The algorithm is fixed here and never taken from the token: a token that names its own ("none") proves nothing.
  if (!head || !body || head.alg !== "RS256" || typeof head.kid !== "string") return false;
  const now = Date.now() / 1000;
  const audiences = Array.isArray(body.aud) ? body.aud : [body.aud];
  if (body.iss !== `https://${team}` || !audiences.includes(aud)) return false;
  if (typeof body.exp !== "number" || body.exp < now) return false;
  if (body.nbf !== undefined && !(typeof body.nbf === "number" && body.nbf <= now + SKEW_S)) return false;
  const key = await keyFor(team, head.kid);
  if (!key) return false;
  try {
    return verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], "base64url"));
  } catch {
    return false;
  }
}

/** True when this request may be served to a person: always while CF_ACCESS_REQUIRED is off, else only with a valid token. */
export async function frontDoorOpen(h: () => Promise<Headers>): Promise<boolean> {
  return !getConfig().accessRequired || accessVerified(await h());
}
