"use server";

import { REASON_DAYS } from "@/lib/constants";
import type { Counts, DayFile, MonthDoc } from "@/lib/types";
import { redirect } from "next/navigation";
import { person, requireModule, shopLock } from "@/lib/access";
import { scopedCodes } from "@/lib/access-shops";
import { needsReasonStatus, reasonRules } from "@/lib/live/outlet-audit";
import { checkSlip, saveCashSlip } from "@/lib/records/cash-slips";
import { monthKey, readSelfAuditDoc, saveSelfAuditDoc } from "@/lib/records/self-audit";
import { addDays, pktToday } from "@/lib/services/dates";
import { shopByCode } from "@/lib/shops";
import { countShopFor } from "@/lib/live/self-audit-access";
import { loadCountDay, saveCountDay, saveCountRound } from "@/lib/live/self-audit-count";
import * as R from "@/lib/self-audit-rules";

/** A whole number typed in the count form, or null when blank or not a number. */
function numField(value: FormDataEntryValue | null): number | null {
  const text = String(value ?? "").trim();
  if (text === "") return null;
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0 || n > 100000) return null;
  return Math.round(n);
}

function countsFrom(formData: FormData, cards: { id: string; sizes: { bc: string }[]; sizes_required: boolean; kind?: string }[]): Counts {
  const out: Counts = {};
  for (const card of cards) {
    const n = numField(formData.get(`n|${card.id}`));
    const sizes: Record<string, number | null> = {};
    let any = false;
    for (const s of card.sizes) {
      const v = numField(formData.get(`s|${card.id}|${s.bc}`));
      sizes[s.bc] = v;
      if (v !== null) any = true;
    }
    out[card.id] = { n, sizes: any ? sizes : null };
  }
  return out;
}

function backToAudit(shop: string, flag: string, extra = "") {
  redirect(`/outlets/audit?shop=${encodeURIComponent(shop)}&${flag}${extra}`);
}

/** Records when the count was started (the time per audit). Only the first start counts. */
export async function startCount(formData: FormData) {
  const email = await requireModule("outlets");
  const store = await countShopFor(email, String(formData.get("shop") ?? ""));
  if (!store) redirect("/outlets/audit");
  const who = { email, name: person(email)?.name || email };
  let flag = "saved=1";
  try {
    const got = await loadCountDay(store, who);
    if ("error" in got) flag = `e=${got.error}`;
    else if (!got.day.started_at) {
      got.day.started_at = R.pktStamp();
      got.day.by = who.email;
      got.day.by_name = who.name;
      await saveCountDay(got.L, store);
    }
  } catch {
    flag = "e=save";
  }
  backToAudit(store, flag);
}

/** The count: one number per card (or per size where the form asks for sizes). Off cards go to a size recount. */
export async function submitCount(formData: FormData) {
  const email = await requireModule("outlets");
  const store = await countShopFor(email, String(formData.get("shop") ?? ""));
  if (!store) redirect("/outlets/audit");
  const who = { email, name: person(email)?.name || email };
  let flag = "saved=1";
  let left = 0;
  try {
    const got = await loadCountDay(store, who);
    if ("error" in got) {
      flag = `e=${got.error}`;
    } else {
      const counts = countsFrom(formData, got.day.plan);
      const out = R.applySubmit(got.day, counts, got.book, got.L.rules, R.pktStamp(), who);
      if (!out.ok) {
        flag = `e=${out.code}`;
        left = out.left || 0;
      } else {
        got.L.month.days[got.day.date] = got.day;
        R.applyQueue(got.L.round, got.day, out.counted, out.varUpdates, got.L.rules);
        await saveCountDay(got.L, store);
        await saveCountRound(got.L, store);
      }
    }
  } catch {
    flag = "e=save";
  }
  backToAudit(store, flag, left ? `&left=${left}` : "");
}

/** The recount: a number per size for each card that was off. */
export async function recountCount(formData: FormData) {
  const email = await requireModule("outlets");
  const store = await countShopFor(email, String(formData.get("shop") ?? ""));
  if (!store) redirect("/outlets/audit");
  const who = { email, name: person(email)?.name || email };
  let flag = "saved=1";
  try {
    const got = await loadCountDay(store, who);
    if ("error" in got) {
      flag = `e=${got.error}`;
    } else {
      const pending = got.day.plan.filter((p) => got.day.pending.includes(p.id));
      const counts = countsFrom(formData, pending);
      const out = R.applyRecount(got.day, counts, got.book, got.L.rules, R.pktStamp());
      if (!out.ok) {
        flag = `e=${out.code}`;
      } else {
        got.L.month.days[got.day.date] = got.day;
        await saveCountDay(got.L, store);
      }
    }
  } catch {
    flag = "e=save";
  }
  backToAudit(store, flag);
}

/**
 * The reason for a card that is still off after its recount: a reason from the list, a few words, and one photo of the
 * counted pieces with today's code on paper. Opens a variance in the shop's round book and closes the day once every
 * such card has its reason. The photo is checked and the request refused before anything is stored.
 */
export async function explainCount(formData: FormData) {
  const email = await requireModule("outlets");
  const store = await countShopFor(email, String(formData.get("shop") ?? ""));
  if (!store) redirect("/outlets/audit");
  const who = { email, name: person(email)?.name || email };
  const id = String(formData.get("id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  const note = String(formData.get("note") ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 200);
  const file = formData.get("slip");
  let flag = "saved=1";
  try {
    const got = await loadCountDay(store, who);
    if ("error" in got) {
      flag = `e=${got.error}`;
    } else {
      const hasPhoto = !!file && typeof file === "object" && "arrayBuffer" in file && file.size > 0;
      const refusal = R.explainRefusal(got.day, id, reason, hasPhoto, got.L.rules);
      if (refusal) {
        flag = `e=${refusal}`;
      } else {
        const picture = file as File;
        const bytes = Buffer.from(await picture.arrayBuffer());
        const type = String(picture.type || "").toLowerCase();
        if (checkSlip(type, bytes)) {
          flag = "e=explain-photo";
        } else {
          // the shop's evidence pictures share one table; entry_id says which day and card this one belongs to
          const saved = await saveCashSlip({ shopCode: store, entryId: `count ${got.day.date} ${id}`.slice(0, 120), bytes, contentType: type, by: email });
          const out = R.applyExplain(got.day, got.L.round, { id, reason, note, photo: saved.id }, got.book, got.L.rules, R.pktStamp(), who);
          if (!out.ok) {
            flag = `e=${out.code}`;
          } else {
            got.L.month.days[got.day.date] = got.day;
            // the round book first: if the day's save then fails, the next try finds the variance and only closes the day
            await saveCountRound(got.L, store);
            await saveCountDay(got.L, store);
          }
        }
      }
    }
  } catch {
    flag = "e=save";
  }
  backToAudit(store, flag);
}

/**
 * Why a count was missed, finished late or not finished: a reason from the list and a few words, kept on the shop's
 * month record under remarks[date]. The shop gives it for its own last 14 count days (or for today, before the day is
 * missed); anyone else who can open the shop on Outlets (area managers, head office) may give it for that shop. A later
 * reason replaces the earlier one, and the earlier ones are kept in prev.
 */
export async function saveCountReason(formData: FormData) {
  const email = await requireModule("outlets");
  const locked = shopLock(email);
  const store = locked || String(formData.get("shop") ?? "").trim();
  const codes = await scopedCodes(email);
  if (!shopByCode(store) || (codes && !codes.includes(store))) redirect("/outlets/audit?e=reason-shop");
  const today = pktToday();
  const date = String(formData.get("date") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  const note = String(formData.get("note") ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 300);
  let flag = "e=reason-saved";
  try {
    const rules = await reasonRules();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today || date < addDays(today, -REASON_DAYS) || !rules.isCountDay(date)) flag = "e=reason-day";
    else if (!rules.reasons.includes(reason)) flag = "e=reason-pick";
    else if (reason === "Other" && note.length < 5) flag = "e=reason-other";
    else {
      const month = date.slice(0, 7);
      const key = monthKey(store, month);
      const doc = ((await readSelfAuditDoc(key)) ?? { store, month, days: {} }) as unknown as MonthDoc;
      const status = rules.statusOf(((doc.days || {}) as unknown as Record<string, DayFile>)[date] || null, date, today);
      // a shop cannot attach a reason to a day it counted on time
      if (locked && date < today && !needsReasonStatus(status, date, today)) flag = "e=reason-ontime";
      else {
        const who = person(email);
        const old = doc.remarks?.[date];
        const prev = old ? [...(old.prev || []), { reason: old.reason, note: old.note, by: old.by, at: old.at }].slice(-5) : [];
        doc.remarks = { ...(doc.remarks || {}), [date]: { reason, note, by: email, by_name: who?.name || email, role: locked ? "shop" : "head office or area manager", at: R.pktStamp(), prev } };
        await saveSelfAuditDoc(key, store, month, doc as unknown as Record<string, unknown>);
      }
    }
  } catch {
    flag = "e=reason-save";
  }
  backToAudit(store, flag);
}
