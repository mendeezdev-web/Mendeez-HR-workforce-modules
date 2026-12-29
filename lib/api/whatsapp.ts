import { createHmac, timingSafeEqual } from "node:crypto";

// Incoming messages only. Sending goes through the outbox (lib/whatsapp/outbox.ts) and its provider, never from here.

/** The two secrets the webhook needs. Without them it refuses every call. */
export function whatsappConfigured() {
  return Boolean(process.env.WHATSAPP_APP_SECRET && process.env.WHATSAPP_VERIFY_TOKEN);
}

export function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Checks the signature over the body exactly as it arrived. False when no secret is set. */
export function signatureOk(raw: string | Buffer, header: string) {
  const secret = process.env.WHATSAPP_APP_SECRET || "";
  if (!secret || !header) return false;
  const expected = "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
  return safeEqual(header, expected);
}
