import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const kept: unknown[] = [];
vi.mock("@/lib/whatsapp/replies", () => ({ receiveReply: async (m: unknown) => void kept.push(m) }));
const { POST } = await import("@/app/api/whatsapp/webhook/route");

const BODY = JSON.stringify({ entry: [{ changes: [{ value: { contacts: [{ wa_id: "92300", profile: { name: "Shoaib" } }], messages: [{ id: "wamid.1", from: "92300", timestamp: "1767", type: "text", text: { body: "جی ہاں" }, context: { id: "ours" } }] } }] }] });
const sign = (body: string | Buffer, secret = "s3cret") => "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
const post = (body: string | Buffer, signature?: string) => POST(new Request("https://x/api/whatsapp/webhook", { method: "POST", body: new Uint8Array(Buffer.from(body)), headers: signature ? { "x-hub-signature-256": signature } : {} })).then((r) => r.status);

beforeEach(() => {
  kept.length = 0;
  vi.unstubAllEnvs();
  vi.stubEnv("WHATSAPP_APP_SECRET", "s3cret");
  vi.stubEnv("WHATSAPP_VERIFY_TOKEN", "v");
});

describe("the webhook", () => {
  it("takes a signed message with the number of the message it answers", async () => {
    expect(await post(BODY, sign(BODY))).toBe(200);
    expect(kept).toEqual([{ from: "92300", name: "Shoaib", text: "جی ہاں", id: "wamid.1", at: "1767", quoted: "ours" }]);
  });
  it.each([["no signature", undefined], ["another secret", sign(BODY, "other")], ["another body", sign(BODY + " ")], ["a short one", "sha256="]])("refuses %s", async (_n, signature) => {
    expect(await post(BODY, signature)).toBe(401);
    expect(kept).toEqual([]);
  });
  it("refuses everything when no secret is set, a signature made with an empty secret too", async () => {
    vi.stubEnv("WHATSAPP_APP_SECRET", "");
    expect(await post(BODY, sign(BODY, ""))).toBe(503);
  });
  it("checks the bytes, not the text they decode to", async () => {
    const raw = Buffer.concat([Buffer.from('{"a":"'), Buffer.from([0xff]), Buffer.from('"}')]);
    expect(await post(raw, sign(raw))).toBe(200);
    expect(await post(raw, sign(raw.toString("utf8")))).toBe(401);
  });
  it("answers a signed body that is not JSON, or is empty JSON, without failing", async () => {
    expect([await post("x", sign("x")), await post("null", sign("null"))]).toEqual([400, 200]);
  });
});
