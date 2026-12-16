import { NextResponse } from "next/server";
import { canOpen } from "@/lib/access";
import { getPlanById, planCsv } from "@/lib/live/push-plan";
import { sessionEmail } from "@/lib/session";

export const dynamic = "force-dynamic";

// The plan's lines as a CSV for the warehouse. The same sign-in and module rule as the Planning screen.
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!/^push_[0-9a-z_]+$/.test(id)) return NextResponse.json({ error: "Bad plan id." }, { status: 400 });

  const email = await sessionEmail();
  if (!email) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!canOpen(email, "planning")) return NextResponse.json({ error: "This login cannot open Planning." }, { status: 403 });

  const plan = await getPlanById(id);
  if (!plan) return NextResponse.json({ error: "That plan was not found." }, { status: 404 });
  return new NextResponse("﻿" + planCsv(plan), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${id}.csv"`,
    },
  });
}
