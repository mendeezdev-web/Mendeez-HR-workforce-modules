import { ASK_DEPTS, ASK_MAX_CHARS, SESSION_COOKIE } from "@/lib/constants";
import type { AskDept } from "@/lib/types";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { canOpen } from "@/lib/access";
import { isSignInAllowed, refreshAccess } from "@/lib/access-store";
import { readSession } from "@/lib/services/auth";
import { askDept } from "@/lib/live/assistant";

export const dynamic = "force-dynamic";

function isDept(value: unknown): value is AskDept {
  return typeof value === "string" && (ASK_DEPTS as readonly string[]).includes(value);
}

// The same sign-in rule as requireUser, but it answers with JSON instead of a redirect.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { dept?: unknown; message?: unknown } | null;
  const dept = body?.dept;
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (!isDept(dept)) return NextResponse.json({ error: "Ask from a finance or planning screen." }, { status: 400 });
  if (!message) return NextResponse.json({ error: "Type a question first." }, { status: 400 });
  if (message.length > ASK_MAX_CHARS) {
    return NextResponse.json({ error: `Keep the question under ${ASK_MAX_CHARS} characters.` }, { status: 400 });
  }

  const jar = await cookies();
  const email = readSession(jar.get(SESSION_COOKIE)?.value);
  if (!email) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  await refreshAccess();
  if (!isSignInAllowed(email) || !canOpen(email, dept)) {
    return NextResponse.json({ error: "This login cannot ask about this screen." }, { status: 403 });
  }

  try {
    const answer = await askDept(dept, message);
    return NextResponse.json({ answer });
  } catch (e) {
    if (e instanceof Error && e.message === "missing-key") {
      return NextResponse.json({ error: "The assistant key is not set." }, { status: 503 });
    }
    return NextResponse.json({ error: "The assistant did not answer. Try again in a moment." }, { status: 502 });
  }
}
