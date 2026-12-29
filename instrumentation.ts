// Runs once when the Node.js server starts (see node_modules/next/dist/docs, "instrumentation"). It checks the
// configuration now, so a missing or weak AUTH_SECRET stops the server at start instead of failing on the first sign-in.
// It also starts the feed rebuild after a deploy (lib/cron/deploy-kick.ts). It is skipped during `next build`, so a build machine without the runtime secrets still succeeds.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { assertAuthSecret, getConfig, signInSettingProblems, weakSecretReason } = await import("@/lib/config");
  assertAuthSecret(getConfig().authSecret);
  // A secret that passes the minimum can still be guessable: say so in the log, and stop a production server that
  // is running on an obvious placeholder (anyone could then sign a session for any person).
  const weak = weakSecretReason(getConfig().authSecret);
  if (weak) {
    console.warn(`[security] AUTH_SECRET ${weak}. Replace it with 32 or more random characters (openssl rand -base64 48); everyone signs in again afterwards.`);
    if (process.env.NODE_ENV === "production" && /placeholder|few different/.test(weak)) throw new Error(`AUTH_SECRET ${weak}`);
  }
  for (const problem of signInSettingProblems(process.env)) console.warn(`[security] ${problem}.`);
  // A typo in the closed-modules list would leave a module open while it looks closed: name it in the log.
  const { unknownFrozen } = await import("@/lib/module-freeze");
  const typo = unknownFrozen(getConfig().readonlyModules);
  if (typo.length) console.warn(`[config] NEW_APP_READONLY_MODULES names ${typo.join(", ")}, which is not a module or area, so it closes nothing.`);
  // Secrets the app never reads but that sit in its environment: named (never their values) so they can be taken out.
  const { presentUnusedSecrets } = await import("@/lib/services/env-audit");
  const extra = presentUnusedSecrets(process.env);
  if (extra.length && process.env.NODE_ENV === "production") {
    console.warn(`[security] ${extra.length} secret(s) in this server's environment are not read by the app: ${extra.map((s) => s.name).join(", ")}. Remove them from the host settings.`);
  }
  // After a deploy that changes the data code every saved feed is cold; start rebuilding them now rather than at the
  // next scheduled run (up to an hour at night). Not awaited, so the server does not wait for it.
  void import("@/lib/cron/deploy-kick").then((m) => m.kickFromServerStart()).catch(() => {});
}
