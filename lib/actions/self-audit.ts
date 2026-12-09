"use server";

import type { Counts } from "@/lib/types";
import { redirect } from "next/navigation";
import { person, requireModule } from "@/lib/access";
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
