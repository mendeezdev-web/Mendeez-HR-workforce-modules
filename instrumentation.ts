// Runs once when the Node.js server starts (see node_modules/next/dist/docs, "instrumentation"). It checks the
// configuration now, so a missing or weak AUTH_SECRET stops the server at start instead of failing on the first sign-in.
// It is skipped during `next build`, so a build machine without the runtime secrets still succeeds.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { assertAuthSecret, getConfig } = await import("@/lib/config");
  assertAuthSecret(getConfig().authSecret);
}
