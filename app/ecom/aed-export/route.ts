import { ISO_DATE_STRICT_RE } from "@/lib/constants";
import { NextResponse } from "next/server";
import { sessionEmail } from "@/lib/session";
import { pktToday } from "@/lib/services/dates";
import { liveVendors, readAed, vendorSummary } from "@/lib/live/aed-vendors";
import { canSeeCardBalances } from "@/app/ecom/_tabs/cards";

export const dynamic = "force-dynamic";

const cell = (v: unknown) => {
  const t = String(v ?? "");
  // a leading = + - @ would run as a formula in Excel
  const safe = /^[=+\-@]/.test(t) && !/^-?\d/.test(t) ? `'${t}` : t;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

// One AED vendor's history as a CSV that opens in Excel. Same people as the AED card vendors tab.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const email = await sessionEmail();
  if (!email) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!canSeeCardBalances(email)) return NextResponse.json({ error: "This login cannot open the AED card vendors." }, { status: 403 });

  const from = url.searchParams.get("from") || "";
  const to = url.searchParams.get("to") || "";
  const f = ISO_DATE_STRICT_RE.test(from) ? from : "";
  const t = ISO_DATE_STRICT_RE.test(to) ? to : "";
  const { doc } = await readAed();
  const vendor = liveVendors(doc).find((v) => v.id === url.searchParams.get("vendor"));
  if (!vendor) return NextResponse.json({ error: "That vendor was not found." }, { status: 404 });
  const s = vendorSummary(doc, vendor, f, t, pktToday());
  const head = ["Date", "Description", "Tracking id", "Debit AED", "Credit AED", "Balance AED", "USD", "PKR value", "PKR paid", "After commission", "Rate", "Source", "Entered by", "Status"];
  const rows = [...s.lines].reverse().map((l) => [
    l.d, l.desc, l.ref, l.kind === "debit" ? l.aed : "", l.kind === "credit" ? l.aed : "", l.balance, l.kind === "debit" ? -l.usd : l.usd,
    l.pkr_value == null ? "" : l.kind === "debit" ? -l.pkr_value : l.pkr_value, l.pkr ?? "", l.after_comm ?? "", l.rate ?? "", l.src, l.by,
    l.reviewed_at ? `Reviewed by ${l.reviewed_by}` : l.query ? `Query: ${l.query}` : "Awaiting review",
  ]);
  const csv = [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  const name = `aed-${vendor.name.replace(/[^A-Za-z0-9]+/g, "-").toLowerCase()}${f ? `-from-${f}` : ""}${t ? `-to-${t}` : ""}.csv`;
  return new NextResponse("﻿" + csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"` } });
}
