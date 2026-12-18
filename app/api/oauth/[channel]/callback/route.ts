import { finishConnect, isAdChannel } from "@/lib/live/ad-connect";
import { back, connector, originOf, stateOk } from "@/lib/live/ad-connect-http";

export const dynamic = "force-dynamic";

// Where TikTok / Snapchat send the person back after they approve access. The one-time code is swapped for a token,
// which is stored sealed. TikTok calls the code auth_code, Snapchat calls it code.
export async function GET(req: Request, ctx: { params: Promise<{ channel: string }> }) {
  const { channel } = await ctx.params;
  if (!isAdChannel(channel)) return new Response("Not found", { status: 404 });
  const email = await connector();
  if (!email) return back(req, "e=connect-forbidden");
  const q = new URL(req.url).searchParams;
  if (q.get("error")) return back(req, "e=connect-denied");
  if (!stateOk(q.get("state"), email, channel)) return back(req, "e=connect-state");
  const code = q.get("auth_code") || q.get("code") || "";
  if (!code) return back(req, "e=connect-denied");
  try {
    await finishConnect(channel, code, originOf(req), email);
  } catch (e) {
    console.warn(`[ad-connect] ${channel} connect failed:`, e instanceof Error ? e.message : e);
    return back(req, e instanceof Error && e.message === "app-not-set" ? "e=connect-app" : "e=connect-failed");
  }
  return back(req, `ok=connected-${channel}`);
}
