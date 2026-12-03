import { createHmac, timingSafeEqual } from "node:crypto";

export function whatsappConfigured() {
  return Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_APP_SECRET && process.env.WHATSAPP_VERIFY_TOKEN);
}

export function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function signatureOk(raw: string, header: string) {
  const secret = process.env.WHATSAPP_APP_SECRET || "";
  if (!secret || !header) return false;
  const expected = "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
  return safeEqual(header, expected);
}

export async function sendWhatsApp(to: string, body: string) {
  const version = process.env.WHATSAPP_GRAPH_VERSION || "v22.0";
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID || "";
  const token = process.env.WHATSAPP_TOKEN || "";
  if (!phoneId || !token) throw new Error("missing-key");
  const resp = await fetch(`https://graph.facebook.com/${version}/${phoneId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: { preview_url: false, body },
    }),
  });
  if (!resp.ok) throw new Error("wa-" + resp.status);
}
