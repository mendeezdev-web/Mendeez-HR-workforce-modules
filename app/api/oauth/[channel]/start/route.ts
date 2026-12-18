import { authorizeUrl, isAdChannel } from "@/lib/live/ad-connect";
import { back, connector, newState, originOf } from "@/lib/live/ad-connect-http";

export const dynamic = "force-dynamic";

// "Connect" on Marketing: sends the person to the platform's sign-in page, with a signed state that only they can bring back.
export async function GET(req: Request, ctx: { params: Promise<{ channel: string }> }) {
  const { channel } = await ctx.params;
  if (!isAdChannel(channel)) return new Response("Not found", { status: 404 });
  const email = await connector();
  if (!email) return back(req, "e=connect-forbidden");
  try {
    return Response.redirect(authorizeUrl(channel, originOf(req), newState(email, channel)), 302);
  } catch {
    return back(req, "e=connect-app");
  }
}
