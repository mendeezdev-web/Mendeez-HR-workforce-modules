// Secrets that sit in the web server's environment although no code in this app reads them. The app runs on the open
// internet; a secret it never uses can only hurt it (a leak or an injected script reads everything in the environment).
// lib/services/env-audit.test.ts proves the list is true: it fails if the code starts reading one of these names.
export const UNUSED_SECRETS: { name: string; why: string }[] = [
  { name: "SUPABASE_ACCESS_TOKEN", why: "Supabase management token: can change the database's security and delete projects. Only a person at a terminal needs it." },
  { name: "LOGIN_PASSWORD", why: "A plain password; sign-in here uses the emailed code." },
  { name: "TEST_LOGIN_PASSWORD", why: "A test login's password, for local test scripts only." },
  { name: "R2_SECRET_ACCESS_KEY", why: "Storage secret that nothing here reads (files go through Supabase storage)." },
  { name: "R2_ACCESS_KEY_ID", why: "The pair of R2_SECRET_ACCESS_KEY." },
  { name: "SUPABASE_KEY", why: "A second database key. The app reads SUPABASE_SERVICE_KEY." },
  { name: "ANTHROPIC_API_KEY", why: "Not read by any code; a stolen one spends money." },
  { name: "CLOUDFLARE_API_TOKEN", why: "Can change the domain and who gets through the front door. Nothing here calls Cloudflare." },
  { name: "ORIGIN_SECRET", why: "A shared secret for a front-door check that this app does not have." },
  { name: "BLOB_WEBHOOK_PUBLIC_KEY", why: "Not read by any code." },
];

/** Names (never values) of the listed secrets that are present in this environment. */
export function presentUnusedSecrets(env: Record<string, string | undefined>): { name: string; why: string }[] {
  return UNUSED_SECRETS.filter((s) => (env[s.name] ?? "").trim() !== "");
}
