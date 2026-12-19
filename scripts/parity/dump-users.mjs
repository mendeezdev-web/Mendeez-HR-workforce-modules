// Saves who is on /access (email, role, shop, active) and the desk settings (app_config requests_config) to a file, for the real-people access parity check. Read only.
//   node --env-file=.env.local scripts/parity/dump-users.mjs "<output file, outside the repository>"
// The file holds email addresses: keep it out of git and delete it when done.
import fs from "node:fs";

const out = process.argv[2];
if (!out) { console.error("Give the output file path."); process.exit(1); }
const base = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
const svc = process.env.SUPABASE_SERVICE_KEY;
if (!base || !svc) { console.error("SUPABASE_URL and SUPABASE_SERVICE_KEY are needed."); process.exit(1); }
const res = await fetch(`${base}/rest/v1/app_users?select=email,role,shop_code,active`, { headers: { apikey: svc, authorization: `Bearer ${svc}` } });
if (!res.ok) { console.error("app_users read failed", res.status); process.exit(1); }
const users = await res.json();
const cr = await fetch(`${base}/rest/v1/app_config?select=value&key=eq.requests_config`, { headers: { apikey: svc, authorization: `Bearer ${svc}` } });
if (!cr.ok) { console.error("app_config read failed", cr.status); process.exit(1); }
const requestsConfig = (await cr.json())[0]?.value || {};
fs.writeFileSync(out, JSON.stringify({ users, requestsConfig }));
console.log("saved", users.length, "logins and the desk settings (no addresses shown)");
