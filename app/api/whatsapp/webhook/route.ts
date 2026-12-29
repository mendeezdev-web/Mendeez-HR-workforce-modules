import { safeEqual, signatureOk, whatsappConfigured } from "@/lib/api/whatsapp";
import { receiveReply } from "@/lib/whatsapp/replies";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token") || "";
  const challenge = url.searchParams.get("hub.challenge") || "";
  const expect = process.env.WHATSAPP_VERIFY_TOKEN || "";
  if (mode === "subscribe" && expect && safeEqual(token, expect)) {
    return new Response(challenge, { status: 200 });
  }
  return new Response("forbidden", { status: 403 });
}

export async function POST(req: Request) {
  if (!whatsappConfigured()) return new Response("webhook not configured", { status: 503 });
  // the bytes as they arrived: the signature is over them, not over a re-read text
  const raw = Buffer.from(await req.arrayBuffer());
  if (!signatureOk(raw, req.headers.get("x-hub-signature-256") || "")) {
    return new Response("bad signature", { status: 401 });
  }
  let body: {
    entry?: { changes?: { value?: { contacts?: { wa_id?: string; profile?: { name?: string } }[]; messages?: { id?: string; from?: string; timestamp?: string; type?: string; text?: { body?: string }; context?: { id?: string } }[] } }[] }[];
  } | null;
  try {
    body = JSON.parse(raw.toString("utf8"));
  } catch {
    return new Response("bad json", { status: 400 });
  }
  for (const entry of body?.entry || []) {
    for (const change of entry.changes || []) {
      const value = change.value || {};
      const names = new Map((value.contacts || []).map((c) => [c.wa_id || "", c.profile?.name || ""]));
      for (const msg of value.messages || []) {
        await receiveReply({
          from: msg.from || "",
          name: names.get(msg.from || "") || "",
          text: msg.type === "text" ? msg.text?.body || "" : "A message that is not text.",
          id: msg.id || "",
          at: msg.timestamp || "",
          quoted: msg.context?.id || "",
        });
      }
    }
  }
  return Response.json({ received: true });
}
