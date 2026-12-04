import { timingSafeEqual } from "node:crypto";

// Cron routes are called with `Authorization: Bearer <CRON_SECRET>`. Fail closed: a missing secret refuses every call,
// so deleting the env var cannot open the endpoint. The secret is never accepted in the URL, where logs would keep it.
export function cronAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET || "";
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization") || "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
