"use server";

import type { ReviewAction } from "@/lib/types";
import { redirect } from "next/navigation";
import { person } from "@/lib/access";
import { requireUser } from "@/lib/session";
import { pktToday } from "@/lib/services/dates";
import { canEnterCard, canReviewCard, isDay } from "@/lib/live/card-entries";
import {
  addRow, addVendor, checkRow, checkVendor, deleteRow, deleteVendor, editRow, editVendor, importStatement, reviewRows, setRate,
  type StatementLine,
} from "@/lib/live/aed-vendors";
import { userMessage } from "@/lib/services/errors";

// Back to the AED tab only, so a form can never redirect elsewhere.
function backOf(formData: FormData) {
  const b = String(formData.get("back") || "");
  return b.startsWith("/ecom?tab=aed") ? b : "/ecom?tab=aed";
}
function go(back: string, key: "error" | "done", msg: string, vendor?: string): never {
  const url = new URL(back, "http://x");
  url.searchParams.delete("aed_error");
  url.searchParams.delete("aed_done");
  if (vendor !== undefined) {
    if (vendor) url.searchParams.set("vendor", vendor);
    else url.searchParams.delete("vendor");
  }
  url.searchParams.set(key === "error" ? "aed_error" : "aed_done", msg.slice(0, 300));
  redirect(`${url.pathname}${url.search}`);
}
const msg = (e: unknown) => (userMessage(e, "Could not save."));
const who = (email: string) => person(email)?.name || email;
const f = (d: FormData, k: string) => String(d.get(k) ?? "");

async function enterer(formData: FormData) {
  const email = await requireUser({ module: "ecom" });
  const back = backOf(formData);
  if (!canEnterCard(email)) go(back, "error", "AED card vendors are kept by the e-commerce team. This login cannot change them.");
  return { email, back };
}

const vendorFields = (d: FormData) => ({ name: f(d, "name"), commission: f(d, "commission"), card: f(d, "card"), opening: f(d, "opening"), note: f(d, "note") });
const rowFields = (d: FormData) => ({ kind: f(d, "kind"), d: f(d, "d"), desc: f(d, "desc"), aed: f(d, "aed"), ref: f(d, "ref"), pkr: f(d, "pkr"), note: f(d, "note") });

export async function addAedVendorAction(formData: FormData) {
  const { email, back } = await enterer(formData);
  const chk = checkVendor(vendorFields(formData));
  if ("error" in chk) go(back, "error", chk.error);
  let id = "";
  try {
    id = await addVendor(chk.ok, who(email));
  } catch (e) {
    go(back, "error", msg(e));
  }
  go(back, "done", `Vendor ${chk.ok.name} added.`, id);
}

export async function editAedVendorAction(formData: FormData) {
  const { email, back } = await enterer(formData);
  const id = f(formData, "id");
  const chk = checkVendor(vendorFields(formData));
  if ("error" in chk) go(back, "error", chk.error);
  try {
    await editVendor(id, chk.ok, who(email));
  } catch (e) {
    go(back, "error", msg(e));
  }
  go(back, "done", "Vendor saved.");
}

export async function deleteAedVendorAction(formData: FormData) {
  const { email, back } = await enterer(formData);
  if (f(formData, "confirm") !== "yes") go(back, "error", "Tick the box to confirm the vendor should be deleted.");
  try {
    await deleteVendor(f(formData, "id"), who(email));
  } catch (e) {
    go(back, "error", msg(e));
  }
  go(back, "done", "Vendor deleted. Its rows are kept for finance, marked deleted.", "");
}

export async function addAedRowAction(formData: FormData) {
  const { email, back } = await enterer(formData);
  const chk = checkRow(rowFields(formData), pktToday());
  if ("error" in chk) go(back, "error", chk.error);
  let id = "";
  try {
    id = await addRow(f(formData, "vendor"), chk.ok, who(email), f(formData, "confirm_double") === "yes");
  } catch (e) {
    go(back, "error", msg(e));
  }
  go(back, "done", `Saved ${id}. Finance will review it.`);
}

export async function editAedRowAction(formData: FormData) {
  const { email, back } = await enterer(formData);
  const id = f(formData, "id");
  const chk = checkRow(rowFields(formData), pktToday());
  if ("error" in chk) go(back, "error", `${id}: ${chk.error}`);
  try {
    await editRow(id, chk.ok, who(email));
  } catch (e) {
    go(back, "error", msg(e));
  }
  go(back, "done", `${id} updated.`);
}

export async function deleteAedRowAction(formData: FormData) {
  const { email, back } = await enterer(formData);
  const id = f(formData, "id");
  try {
    await deleteRow(id, who(email));
  } catch (e) {
    go(back, "error", msg(e));
  }
  go(back, "done", `${id} deleted.`);
}

export async function setAedRateAction(formData: FormData) {
  const { email, back } = await enterer(formData);
  const d = f(formData, "d");
  const rate = Number(f(formData, "rate").replace(/[,\s]/g, ""));
  if (!isDay(d) || d > pktToday()) go(back, "error", "The rate needs a real date, not in the future.");
  if (!Number.isFinite(rate) || rate < 20 || rate > 500) go(back, "error", "The rate is rupees per dirham, between 20 and 500.");
  try {
    await setRate(f(formData, "vendor"), d, rate, who(email));
  } catch (e) {
    go(back, "error", msg(e));
  }
  go(back, "done", `Rate set to Rs ${rate} per AED from ${d}.`);
}

/** The browser reads the statement and sends only date, description, tracking id, debit and credit (no card number). */
export async function importAedStatementAction(formData: FormData) {
  const { email, back } = await enterer(formData);
  let lines: StatementLine[] = [];
  try {
    const raw = JSON.parse(f(formData, "lines"));
    if (!Array.isArray(raw) || raw.length > 5000) throw new Error();
    lines = raw.map((x) => ({ d: String(x?.d ?? ""), desc: String(x?.desc ?? ""), ref: String(x?.ref ?? ""), card4: String(x?.card4 ?? "").replace(/\D/g, "").slice(-4), debit: Number(x?.debit) || 0, credit: Number(x?.credit) || 0 }));
  } catch {
    go(back, "error", "The statement could not be read. Choose the file again.");
  }
  let res = { added: 0, skipped: 0, refused: 0 };
  try {
    res = await importStatement(f(formData, "vendor"), lines, who(email), pktToday());
  } catch (e) {
    go(back, "error", msg(e));
  }
  go(back, "done", `Statement added: ${res.added} new line${res.added === 1 ? "" : "s"}${res.skipped ? `, ${res.skipped} already there` : ""}${res.refused ? `, ${res.refused} could not be read` : ""}. A top-up described like "(PKR 500,000 @ 76.5)" sets the rate; for any other, add the rupees paid on its row.`);
}

export async function reviewAedAction(formData: FormData) {
  const email = await requireUser({ module: "ecom" });
  const back = backOf(formData);
  if (!canReviewCard(email)) go(back, "error", "Only finance reviews AED card rows.");
  const action = f(formData, "action") as ReviewAction;
  if (!["review", "reopen", "query"].includes(action)) go(back, "error", "Unknown review action.");
  const ids = formData.getAll("id").map(String).filter(Boolean);
  if (!ids.length) go(back, "error", "Tick at least one row.");
  let n = 0;
  let own = 0;
  try {
    ({ n, own } = await reviewRows(ids, action, who(email), email, f(formData, "question")));
  } catch (e) {
    go(back, "error", msg(e));
  }
  go(back, "done", `${n} row${n === 1 ? "" : "s"} ${action === "review" ? "marked reviewed" : action === "reopen" ? "reopened" : "queried"}.${own ? ` ${own} left for somebody else: you entered or changed ${own === 1 ? "it" : "them"}.` : ""}`);
}
