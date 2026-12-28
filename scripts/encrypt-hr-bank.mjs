// Seals the staff bank account numbers already stored in app_hr_bank (plain text) with FIELD_ENCRYPTION_KEY.
// Shows what it would do by default; pass --write to store. Rows already sealed are skipped, so it can run twice.
//   node --env-file=.env.local scripts/encrypt-hr-bank.mjs          (look)
//   node --env-file=.env.local scripts/encrypt-hr-bank.mjs --write  (seal)
import { createCipheriv, randomBytes } from "node:crypto";

const write = process.argv.includes("--write");
const raw = String(process.env.FIELD_ENCRYPTION_KEY || "").trim();
const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
if (key.length !== 32) { console.error("FIELD_ENCRYPTION_KEY must be 32 bytes (64 hex characters)."); process.exit(1); }
const base = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
const svc = process.env.SUPABASE_SERVICE_KEY;
if (!base || !svc) { console.error("SUPABASE_URL and SUPABASE_SERVICE_KEY are needed."); process.exit(1); }
const h = { apikey: svc, Authorization: `Bearer ${svc}`, "Content-Type": "application/json" };

const seal = (plain) => {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `enc1:${iv.toString("base64url")}:${c.getAuthTag().toString("base64url")}:${data.toString("base64url")}`;
};

// Supabase returns at most 1,000 rows a request, so the table is read in pages.
const rows = [];
for (;;) {
  const res = await fetch(`${base}/rest/v1/app_hr_bank?select=period,employee_id,bank_account&order=period.asc,employee_id.asc&limit=1000&offset=${rows.length}`, { headers: h });
  if (!res.ok) { console.error("Could not read app_hr_bank:", res.status); process.exit(1); }
  const page = await res.json();
  if (!page.length) break;
  rows.push(...page);
}
const todo = rows.filter((r) => r.bank_account && !r.bank_account.startsWith("enc1:"));
console.log(`${rows.length} rows, ${rows.length - todo.length} already sealed or empty, ${todo.length} to seal.${write ? "" : " (nothing written; add --write)"}`);
if (!write) process.exit(0);
let done = 0;
for (const r of todo) {
  const u = `${base}/rest/v1/app_hr_bank?period=eq.${encodeURIComponent(r.period)}&employee_id=eq.${encodeURIComponent(r.employee_id)}`;
  const p = await fetch(u, { method: "PATCH", headers: { ...h, Prefer: "return=minimal" }, body: JSON.stringify({ bank_account: seal(r.bank_account) }) });
  if (!p.ok) { console.error(`Stopped at ${r.employee_id} ${r.period}: ${p.status}. Rows sealed so far stay sealed; run again to continue.`); process.exit(1); }
  done++;
}
console.log(`Sealed ${done} rows.`);
