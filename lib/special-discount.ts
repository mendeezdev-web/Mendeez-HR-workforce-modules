// The special 25% discount log. CEO ruling, 18 Dec 2026: the special discount is for CEO-approved cases only (VIPs, friends,
// relatives, mall management, staff); the shop calls the CEO before billing; it is the one manual bill allowed; and it must carry
// the customer's name and phone, the bill number, the percent and the amount, the reason, and the CEO's approval (a WhatsApp
// screenshot or a written message). Each use is recorded here, so who used it and when is never a guess. Pure: no I/O.

export const SD_KEY = "special_discounts";
export const STANDARD_PCT = 25;

export const SD_CATEGORIES = ["vip", "friend", "relative", "mall", "staff"] as const;
export type SdCategory = (typeof SD_CATEGORIES)[number];
export const SD_CATEGORY_LABEL: Record<SdCategory, string> = { vip: "VIP", friend: "Friend", relative: "Relative", mall: "Mall management", staff: "Staff" };

export type SdReview = { status: "confirmed" | "disputed"; by: string; at: string; note: string };
export type SdEntry = {
  id: string;
  shop: string;
  /** the day of the bill, PKT, YYYY-MM-DD */
  date: string;
  customer: string;
  phone: string;
  bill: string;
  pct: number;
  amount: number;
  category: SdCategory;
  reason: string;
  /** the CEO's approval typed in as text (a copy of his message), "" when only a picture was given */
  approval_text: string;
  /** an app_cash_slips id of the approval screenshot, "" when only text was given */
  approval_slip: string;
  by: string;
  at: string;
  review: SdReview | null;
};
export type SdDoc = { entries: SdEntry[] };

export type SdError = "shop" | "customer" | "phone" | "bill" | "bill_used" | "pct" | "amount" | "category" | "reason" | "approval" | "photo" | "review";
export const SD_ERROR_TEXT: Record<SdError, string> = {
  shop: "Pick the shop.",
  customer: "Type the customer's name.",
  phone: "Type the customer's phone number (10 to 13 digits).",
  bill: "Type the manual bill number.",
  bill_used: "That bill number is already in this log for the shop. A special discount is one manual bill, once.",
  pct: "The percent must be more than 0 and at most 100.",
  amount: "Type the discount amount in rupees.",
  category: "Pick who the discount was for.",
  reason: "Say why in a few words (at least 5 letters).",
  approval: "Attach the CEO's approval: a screenshot of his message, or type his message (at least 10 letters).",
  photo: "The approval picture must be a JPEG or PNG, not empty, and under 4 MB.",
  review: "To dispute an entry, say why (at least 3 letters).",
};

export function sdDoc(raw: unknown): SdDoc {
  const list = raw && typeof raw === "object" && Array.isArray((raw as { entries?: unknown }).entries) ? ((raw as { entries: unknown[] }).entries) : [];
  const entries: SdEntry[] = [];
  for (const r of list) {
    if (!r || typeof r !== "object") continue;
    const e = r as Record<string, unknown>;
    if (typeof e.id !== "string" || typeof e.shop !== "string" || !SD_CATEGORIES.includes(e.category as SdCategory)) continue;
    const rv = e.review && typeof e.review === "object" ? (e.review as Record<string, unknown>) : null;
    entries.push({
      id: e.id, shop: e.shop, date: String(e.date ?? ""), customer: String(e.customer ?? ""), phone: String(e.phone ?? ""), bill: String(e.bill ?? ""),
      pct: Number(e.pct) || 0, amount: Number(e.amount) || 0, category: e.category as SdCategory, reason: String(e.reason ?? ""),
      approval_text: String(e.approval_text ?? ""), approval_slip: String(e.approval_slip ?? ""), by: String(e.by ?? ""), at: String(e.at ?? ""),
      review: rv && (rv.status === "confirmed" || rv.status === "disputed") ? { status: rv.status, by: String(rv.by ?? ""), at: String(rv.at ?? ""), note: String(rv.note ?? "") } : null,
    });
  }
  return { entries };
}

const clean = (v: unknown, max: number) => String(v ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
const letters = (s: string) => (s.match(/\p{L}/gu) || []).length;
const numberOf = (v: unknown) => Number(String(v ?? "").replace(/,/g, "").trim());

export type SdInput = {
  shop: string;
  customer: unknown;
  phone: unknown;
  bill: unknown;
  pct: unknown;
  amount: unknown;
  category: unknown;
  reason: unknown;
  approvalText: unknown;
  /** the id of the approval screenshot already stored, "" when none was given */
  approvalSlip: string;
};

/** Checks one use of the discount against the log so far; `at` is the stamp and `date` the bill day (PKT). */
export function buildEntry(doc: SdDoc, input: SdInput, by: string, at: string, date: string): { ok: true; entry: SdEntry } | { ok: false; error: SdError } {
  if (!input.shop) return { ok: false, error: "shop" };
  const customer = clean(input.customer, 80);
  if (letters(customer) < 2) return { ok: false, error: "customer" };
  const phone = String(input.phone ?? "").replace(/\D/g, "");
  if (phone.length < 10 || phone.length > 13) return { ok: false, error: "phone" };
  const bill = clean(input.bill, 30).toUpperCase();
  if (!bill) return { ok: false, error: "bill" };
  if (doc.entries.some((e) => e.shop === input.shop && e.bill === bill)) return { ok: false, error: "bill_used" };
  const pct = numberOf(input.pct);
  if (!Number.isFinite(pct) || pct <= 0 || pct > 100) return { ok: false, error: "pct" };
  const amount = Math.round(numberOf(input.amount));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 5_000_000) return { ok: false, error: "amount" };
  if (!SD_CATEGORIES.includes(input.category as SdCategory)) return { ok: false, error: "category" };
  const reason = clean(input.reason, 200);
  if (letters(reason) < 5) return { ok: false, error: "reason" };
  const approvalText = clean(input.approvalText, 600);
  if (!input.approvalSlip && letters(approvalText) < 10) return { ok: false, error: "approval" };
  const n = doc.entries.reduce((m, e) => Math.max(m, Number(e.id.replace(/\D/g, "")) || 0), 0) + 1;
  return {
    ok: true,
    entry: {
      id: `SD-${String(n).padStart(4, "0")}`, shop: input.shop, date, customer, phone, bill, pct: Math.round(pct * 100) / 100, amount,
      category: input.category as SdCategory, reason, approval_text: approvalText, approval_slip: input.approvalSlip, by, at, review: null,
    },
  };
}

/** A CEO review of one entry: confirmed, or disputed with a reason. Reviewing again replaces the earlier review. */
export function reviewEntry(doc: SdDoc, id: string, status: "confirmed" | "disputed", note: unknown, by: string, at: string): { ok: true; doc: SdDoc } | { ok: false; error: SdError } {
  const text = clean(note, 200);
  if (status === "disputed" && letters(text) < 3) return { ok: false, error: "review" };
  if (!doc.entries.some((e) => e.id === id)) return { ok: false, error: "shop" };
  return { ok: true, doc: { entries: doc.entries.map((e) => (e.id === id ? { ...e, review: { status, by, at, note: text } } : e)) } };
}

export type SdSummary = { count: number; amount: number; waiting: number; disputed: number; offRate: number; shops: { shop: string; count: number; amount: number }[] };

/** What the CEO sees at a glance: uses in a month (YYYY-MM), money given away, entries not yet reviewed, disputed, and not at the standard percent. */
export function summarize(entries: SdEntry[], month: string): SdSummary {
  const inMonth = entries.filter((e) => e.date.startsWith(month));
  const per = new Map<string, { count: number; amount: number }>();
  for (const e of inMonth) {
    const p = per.get(e.shop) ?? { count: 0, amount: 0 };
    p.count += 1;
    p.amount += e.amount;
    per.set(e.shop, p);
  }
  return {
    count: inMonth.length,
    amount: inMonth.reduce((s, e) => s + e.amount, 0),
    waiting: inMonth.filter((e) => !e.review).length,
    disputed: inMonth.filter((e) => e.review?.status === "disputed").length,
    offRate: inMonth.filter((e) => e.pct !== STANDARD_PCT).length,
    shops: [...per.entries()].map(([shop, v]) => ({ shop, ...v })).sort((a, b) => b.count - a.count),
  };
}

/** A picture is accepted for the approval: JPEG or PNG (a phone screenshot is usually PNG), not empty, under 4 MB. */
export function checkApprovalPicture(contentType: string, bytes: Buffer): string | null {
  if (bytes.length === 0 || bytes.length > 4 * 1024 * 1024) return "size";
  const jpeg = contentType === "image/jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png = contentType === "image/png" && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  return jpeg || png ? null : "type";
}
