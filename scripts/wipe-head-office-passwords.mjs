// Wipes the stored passwords of head-office logins, once they all sign in with the emailed code:
//   - the password in Supabase Auth is replaced with a long random one that is not shown or kept anywhere;
//   - the mobile password hash in the staff_logins settings document is removed. The mobile number and the payroll link stay.
// It does not touch shop logins, staff logins, or a login named in PASSWORD_OK_EMAILS. Accounts in Supabase Auth that are
// not on the dashboard's list are counted and left alone.
//
// It prints counts only, never a name. Without --write it changes nothing. It can be run again if it stops half way.
//   node --env-file=.env.local scripts/wipe-head-office-passwords.mjs          (look)
//   node --env-file=.env.local scripts/wipe-head-office-passwords.mjs --write  (wipe)
//
// Before --write: Ata has signed in with the emailed code and the fingerprint step on the new version, on both logins.
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";

const STAFF_LOGINS_KEY = "staff_logins";
const PRIVILEGED = new Set(["owner", "techmaster", "aisha"]);
const addr = (v) => String(v || "").trim().toLowerCase();

/**
 * Every dashboard login sorted into head, shop, staff and kept. The rule is loginKind in lib/sign-in-rules.ts, except
 * that any shop code counts as a shop here: when in doubt a login is left alone. lib/wipe-passwords.test.ts compares them.
 */
export function sortLogins(rows, ownerEmail, keepList) {
  const keep = new Set(String(keepList || "").split(",").map(addr).filter(Boolean));
  const owner = addr(ownerEmail);
  const out = { head: new Set(), shop: new Set(), staff: new Set(), kept: new Set() };
  const put = (email, role, shop) => {
    const kind = email === owner || PRIVILEGED.has(role) ? "head" : role === "staff" ? "staff" : role === "outlet" || shop ? "shop" : "head";
    out[kind === "head" && keep.has(email) ? "kept" : kind].add(email);
  };
  for (const r of rows) if (addr(r.email)) put(addr(r.email), String(r.role || ""), String(r.shop_code || "").trim());
  if (owner && !rows.some((r) => addr(r.email) === owner)) put(owner, "owner", "");
  return out;
}

/** The staff_logins document without the password of any login in `head`, and how many were taken out. */
export function withoutHashes(doc, head) {
  let removed = 0;
  const next = Object.fromEntries(
    Object.entries(doc || {}).map(([email, login]) => {
      if (!head.has(addr(email)) || !login?.hash) return [email, login];
      removed++;
      const rest = { ...login };
      delete rest.hash;
      delete rest.pass_at;
      return [email, rest];
    }),
  );
  return { next, removed };
}

class Stop extends Error {}

async function main() {
  const write = process.argv.includes("--write");
  const base = String(process.env.SUPABASE_URL || "").trim().replace(/\/$/, "");
  const key = String(process.env.SUPABASE_SERVICE_KEY || "").trim();
  if (!base || !key) throw new Stop("SUPABASE_URL and SUPABASE_SERVICE_KEY are needed.");
  if (!addr(process.env.LOGIN_EMAIL)) throw new Stop("LOGIN_EMAIL is needed, so the owner login is counted as head office.");
  const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  const call = async (what, path, init = {}) => {
    const res = await fetch(base + path, { ...init, headers: { ...headers, ...init.headers }, signal: AbortSignal.timeout(20_000) });
    // The answer can name a person, so only the status is printed.
    if (!res.ok) throw new Stop(`${what} failed (HTTP ${res.status}).`);
    return res.json();
  };

  const rows = await call("Reading the users list", "/rest/v1/app_users?select=email,role,shop_code&order=email.asc&limit=1000");
  // A full page means there may be more people than were read, and a missing one would be counted as a stranger.
  if (!rows.length || rows.length >= 1000) throw new Stop("The users list came back empty or cut off. Nothing was changed.");
  const logins = sortLogins(rows, process.env.LOGIN_EMAIL, process.env.PASSWORD_OK_EMAILS);

  const accounts = [];
  for (let page = 1; ; page++) {
    const { users = [] } = await call("Reading the Auth accounts", `/auth/v1/admin/users?page=${page}&per_page=200`);
    accounts.push(...users);
    if (users.length < 200) break;
  }
  const todo = accounts.filter((u) => logins.head.has(addr(u.email)));
  const known = new Set([...logins.head, ...logins.kept, ...logins.shop, ...logins.staff]);

  const readDoc = async () => (await call("Reading the mobile logins", `/rest/v1/app_config?select=value,updated_at&key=eq.${STAFF_LOGINS_KEY}`))[0];
  let row = await readDoc();

  console.log(`Head-office logins: ${logins.head.size}`);
  console.log(`  with an Auth account (its password, if it has one, is replaced): ${todo.length}`);
  console.log(`  with a mobile password (removed): ${withoutHashes(row?.value, logins.head).removed}`);
  console.log(`Left alone: ${logins.shop.size} shop, ${logins.staff.size} staff, ${logins.kept.size} kept by PASSWORD_OK_EMAILS, ${accounts.filter((u) => !known.has(addr(u.email))).length} Auth accounts not on the list.`);
  if (!write) return console.log("Nothing was changed. Add --write to wipe.");

  // The mobile passwords first: one save, only if nobody else saved in between.
  let removed = 0;
  for (let attempt = 0; row; attempt++) {
    const change = withoutHashes(row.value, logins.head);
    if (!change.removed) break;
    const saved = await call("Saving the mobile logins", `/rest/v1/app_config?key=eq.${STAFF_LOGINS_KEY}&updated_at=eq.${encodeURIComponent(row.updated_at)}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ value: change.next, updated_by: "wipe-head-office-passwords", updated_at: new Date().toISOString() }),
    });
    if (saved.length === 1) {
      removed = change.removed;
      break;
    }
    if (attempt === 2) throw new Stop("Somebody kept saving the mobile logins at the same moment. Nothing was changed; run it again.");
    row = await readDoc();
  }
  console.log(`Mobile passwords removed: ${removed}`);

  let done = 0;
  try {
    for (const u of todo) {
      // The ending satisfies a project rule that asks for upper case, lower case, a digit and a sign. 72 is the longest allowed.
      const password = randomBytes(40).toString("base64url") + "aA1!";
      await call("Replacing a password", `/auth/v1/admin/users/${encodeURIComponent(u.id)}`, { method: "PUT", body: JSON.stringify({ password }) });
      done++;
    }
  } finally {
    console.log(`Auth passwords replaced: ${done} of ${todo.length}`);
  }
}

// Not when a test imports the two functions above.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e instanceof Stop ? e.message : `Stopped: ${e instanceof Error ? e.name : "error"}. Run it again to continue.`);
    process.exitCode = 1;
  });
}
