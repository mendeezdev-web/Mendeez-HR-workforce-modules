"use server";

import { APPROVAL_PROBLEM, COURIERS, COURIER_BACK } from "@/lib/constants";
import type { ClearAct, FileRow } from "@/lib/types";
import { redirect } from "next/navigation";
import { decidesFinance, person, requireFinanceWrite, requireModule } from "@/lib/access";
import { deskLevel } from "@/lib/desk-level";
import { holdsPower } from "@/lib/powers";
import { acceptRun, applyClearActs, courierShipments, getRun, importOldRuns, pendingItems, readClears, removeRun, saveRun, waitedKeys } from "@/lib/live/courier-recon";
import { COURIER_LINKS_KEY, LINK_ERROR_TEXT, linkCn, linksDoc, removeLink, setLink, type CnLinksDoc } from "@/lib/courier-links";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { importOldStatements, removeStatement, saveStatement } from "@/lib/live/courier-statements";
import { STATEMENT_ERROR_TEXT, parseReturns, parseStatement } from "@/lib/courier-statements";
import { MARK_STATES, type MarkState } from "@/lib/courier-money";
import { MONEY_MARKS_KEY, MONEY_SETTINGS_KEY, marksDoc, settingsDoc, type MarksDoc, type SettingsDoc } from "@/lib/live/courier-money";
import { clearWaits, needsApproval, parseCourierFile } from "@/lib/finance/courier-recon";
import { parseDelimited } from "@/lib/finance/bank-recon";
import { invalidatePrefix } from "@/lib/services/cache";
import { userMessage } from "@/lib/services/errors";

const go = (params: Record<string, string>): never => redirect(`${COURIER_BACK}?${new URLSearchParams(params).toString()}`);
const msg = (e: unknown) => (userMessage(e, "failed")).slice(0, 300);
const clean = (v: FormDataEntryValue | null, n: number) => String(v || "").replace(/\s+/g, " ").trim().slice(0, n);
// The finance head approves big hand clears (Ata 2026-12-03; the sign-off of 2026-12-29 took the tech logins out).
const isApprover = (email: string) => holdsPower(email, "finance_head");
const FINANCE_ONLY = "Only finance clears or re-opens courier items. This login can look.";

export async function runCourierAction(formData: FormData) {
  const email = await requireFinanceWrite();
  const courier = clean(formData.get("courier"), 40);
  if (!COURIERS.includes(courier)) go({ error: "Pick the courier." });
  const parsed = parseCourierFile(parseDelimited(String(formData.get("csv") || "")));
  if (parsed.error) go({ error: parsed.error });
  if (parsed.rows.length > 10000) go({ error: `${parsed.rows.length} rows is more than one run can take (10,000): split the file.` });
  let id = 0;
  try {
    id = (await saveRun(courier, clean(formData.get("label"), 80), clean(formData.get("file"), 120), parsed.rows, email, person(email)?.name || email, null)).id;
  } catch (e) {
    go({ error: `Not saved: ${msg(e)}` });
  }
  go({ run: String(id), done: `Run #${id} saved.` });
}

/**
 * The same courier file import, from E-com Ops > Couriers (anyone with E-com Ops). It is kept as proposed: nothing in it
 * counts, on the courier cards or the pending list, until finance accepts it on Finance > Courier.
 */
export async function importCourierFileAction(formData: FormData) {
  const email = await requireModule("ecom-ops");
  if (!["team", "finance"].includes(deskLevel(email))) redirect("/read-only?why=role");
  const back = (params: Record<string, string>): never => redirect(`/ecom-ops?${new URLSearchParams({ view: "couriers", ...params }).toString()}#import`);
  const courier = clean(formData.get("courier"), 40);
  if (!COURIERS.includes(courier)) back({ err: "Pick the courier." });
  const parsed = parseCourierFile(parseDelimited(String(formData.get("csv") || "")));
  if (parsed.error) back({ err: parsed.error });
  if (parsed.rows.length > 10000) back({ err: `${parsed.rows.length} rows is more than one import can take (10,000): split the file.` });
  let id = 0;
  try {
    id = (await saveRun(courier, clean(formData.get("label"), 80), clean(formData.get("file"), 120), parsed.rows, email, person(email)?.name || email, null, true)).id;
  } catch (e) {
    back({ err: `Not saved: ${msg(e)}` });
  }
  // the date-range totals read the files; the live cards pick the file up on their own refresh (2 minutes)
  invalidatePrefix("ecom-courier-history");
  back({ imported: String(id), rows: String(parsed.rows.length), co: courier });
}

/** Finance accepts a file E-com Ops sent in. From now on it counts like a run finance uploaded. */
export async function acceptRunAction(formData: FormData) {
  const email = await requireFinanceWrite();
  const id = Number(formData.get("id"));
  try {
    await acceptRun(id, email, person(email)?.name || email);
  } catch (e) {
    go({ error: msg(e) });
  }
  invalidatePrefix("ecom-courier-history");
  go({ run: String(id), done: `Run #${id} accepted. It counts from now on.` });
}

/** Copies the ticked runs from the old dashboard (shown first on the "From the old dashboard" view). */
export async function importOldRunsAction(formData: FormData) {
  await requireFinanceWrite();
  const ids = [...new Set(formData.getAll("id").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 200);
  if (!ids.length) go({ view: "old", error: "Tick the runs to bring across." });
  let r = { added: 0, skipped: [] as number[] };
  try {
    r = await importOldRuns(ids);
  } catch (e) {
    go({ view: "old", error: `Stopped: ${msg(e)}. Runs copied before the error stay; running it again skips them.` });
  }
  go({ done: `${r.added} run${r.added === 1 ? "" : "s"} brought across from the old dashboard${r.skipped.length ? `; ${r.skipped.map((n) => "#" + n).join(", ")} skipped (already here or not readable)` : ""}.` });
}

/** Re-judges a saved run's file rows against today's GTech, as a NEW run; the old one stays, marked re-checked. */
export async function recheckRunAction(formData: FormData) {
  const email = await requireFinanceWrite();
  const id = Number(formData.get("id"));
  let next = 0;
  try {
    const old = await getRun(id);
    if (!old) throw new Error("Run not found");
    const rows: FileRow[] = (old.result.lines || []).slice().sort((a, b) => a.i - b.i).map((l) => ({ cn: l.cn, status: l.status, order: l.order, date: l.date })).filter((r) => r.cn || r.order);
    if (!rows.length) throw new Error("This run kept no file rows to re-check: upload the file again");
    next = (await saveRun(old.courier, `Re-check of #${id}${old.label ? " - " + old.label : ""}`, old.file_name, rows, email, person(email)?.name || email, id)).id;
  } catch (e) {
    go({ error: msg(e) });
  }
  go({ run: String(next), done: `Re-checked as #${next}.` });
}

export async function removeRunAction(formData: FormData) {
  const email = await requireFinanceWrite();
  const id = Number(formData.get("id"));
  const reason = clean(formData.get("reason"), 300);
  if (reason.length < 8) go({ error: "Say why this run is removed (at least 8 characters). Its problems stay on the pending list." });
  try {
    await removeRun(id, reason, email, person(email)?.name || email);
  } catch (e) {
    go({ error: msg(e) });
  }
  go({ done: `Run #${id} removed from the list. Its problems stay pending until evidence or a written clear settles them.` });
}

/** Clears pending items by hand with a reason. Big "delivered, GTech posted a return" clears wait for approval. */
export async function clearPendingAction(formData: FormData) {
  const email = await requireFinanceWrite();
  if (!decidesFinance(email)) go({ view: "pending", error: FINANCE_ONLY });
  const reason = clean(formData.get("reason"), 300);
  if (reason.length < 8) go({ view: "pending", error: "Write why (at least a few words)." });
  const keys = [...new Set(formData.getAll("key").map((k) => clean(k, 60)).filter(Boolean))].slice(0, 2000);
  if (!keys.length) go({ view: "pending", error: "Tick the items to clear." });
  let cleared = 0, awaiting = 0, taken = 0;
  try {
    const { items } = await pendingItems();
    const by = new Map(items.map((it) => [it.key, it]));
    const sel = keys.map((k) => by.get(k)).filter((it): it is NonNullable<typeof it> => !!it && it.status === "pending" && !it.awaiting);
    if (!sel.length) throw new Error("None of these is pending any more.");
    const approver = isApprover(email);
    const clears = await readClears();
    // the Rs 10,000 counts what this person cleared of that problem today without approval, so splitting does not avoid it
    const day = (iso: string) => new Date(Date.parse(iso) + 5 * 3600e3).toISOString().slice(0, 10);
    const now = new Date().toISOString();
    const earlier = Object.values(clears).filter((c) => c.by === email && c.problem === APPROVAL_PROBLEM && !c.awaiting && !c.approved && c.at && day(c.at) === day(now)).map((c) => ({ now: APPROVAL_PROBLEM, amount: c.amount }));
    const overLimit = !approver && needsApproval([...earlier, ...sel]);
    // once a clear waited (then was sent back or re-opened), a non-approver's clear of it always waits again
    const waited = approver ? new Set<string>() : await waitedKeys(sel.filter((it) => it.now === APPROVAL_PROBLEM).map((it) => it.key));
    const name = person(email)?.name || email;
    const acts = sel.map((it): ClearAct => {
      const aw = clearWaits({ approver, problem: it.now, overLimit, waitedBefore: waited.has(it.key) });
      return { act: "clear", key: it.key, by: email, note: reason, doc: { by: email, name, at: now, reason, problem: it.now, amount: it.amount, ...(aw ? { awaiting: true } : {}) } };
    });
    const changed = await applyClearActs(acts);
    if (!changed.size) throw new Error("Someone else cleared these a moment ago. Nothing was changed.");
    for (const a of acts) if (!changed.has(a.key)) taken++; else if (a.doc?.awaiting) awaiting++; else cleared++;
  } catch (e) {
    go({ view: "pending", error: msg(e) });
  }
  go({ view: "pending", done: `${cleared} cleared${awaiting ? `, ${awaiting} waiting for the finance head's approval (over Rs 10,000 of "delivered, GTech posted a return", or sent back before)` : ""}${taken ? `, ${taken} left out: someone else cleared them a moment ago` : ""}.` });
}

export async function approveClearAction(formData: FormData) {
  const email = await requireFinanceWrite();
  if (!isApprover(email)) go({ view: "pending", error: "Only the finance head approves these clears." });
  const approve = formData.get("approve") !== "no";
  const note = clean(formData.get("note"), 300);
  if (!approve && note.length < 4) go({ view: "pending", error: "Say why these are sent back (a few words), so the person who cleared them knows." });
  const keys = [...new Set(formData.getAll("key").map((k) => clean(k, 60)).filter(Boolean))].slice(0, 2000);
  if (!keys.length) go({ view: "pending", error: "Tick the items." });
  let done = 0, own = 0;
  try {
    const clears = await readClears();
    const acts: ClearAct[] = [];
    const name = person(email)?.name || email;
    for (const k of keys) {
      const c = clears[k];
      if (!c?.awaiting) continue;
      if (c.by === email) { own++; continue; }
      acts.push({ act: approve ? "approve" : "reject", key: k, by: email, note, seen: c.at, ...(approve ? { doc: { ...c, awaiting: undefined, approved: { by: email, name, at: new Date().toISOString(), note } } } : {}) });
    }
    done = (await applyClearActs(acts)).size;
    if (!done) throw new Error(own ? "You cannot approve your own clear." : "None of these is waiting for approval any more.");
  } catch (e) {
    go({ view: "pending", error: msg(e) });
  }
  go({ view: "pending", done: `${done} ${approve ? "approved" : "sent back to pending"}${own ? `, ${own} of your own left (you cannot approve your own clear)` : ""}.` });
}

export async function reopenAction(formData: FormData) {
  const email = await requireFinanceWrite();
  if (!decidesFinance(email)) go({ view: "pending", error: FINANCE_ONLY });
  const key = clean(formData.get("key"), 60);
  const reason = clean(formData.get("reason"), 300);
  if (reason.length < 4) go({ view: "pending", status: "resolved", error: "Say why this is re-opened (a few words)." });
  try {
    const was = (await readClears())[key];
    if (!was) throw new Error("This item was not cleared by hand, so there is nothing to re-open.");
    const changed = await applyClearActs([{ act: "reopen", key, by: email, note: reason, seen: was.at }]);
    if (!changed.size) throw new Error("Someone else changed this item a moment ago. Look at it again.");
  } catch (e) {
    go({ view: "pending", error: msg(e) });
  }
  go({ view: "pending", done: "Re-opened." });
}

/**
 * "The courier calls this parcel by this CN; GTech holds it under that one." Saves a second-CN link (Finance only). Courier
 * files that list the second CN are then matched to the GTech parcel, and the pending list is judged again with it.
 */
export async function linkSecondCnAction(formData: FormData) {
  const email = await requireFinanceWrite();
  const second = clean(formData.get("second"), 40);
  const first = clean(formData.get("first"), 40);
  const remove = formData.get("remove") === "yes";
  const back = (params: Record<string, string>): never => go({ view: "pending", status: "pending", ...params });
  try {
    const known = remove ? null : new Set((await courierShipments()).map((sh) => linkCn(sh.cn)).filter(Boolean));
    const row = await readAppConfigRow<CnLinksDoc>(COURIER_LINKS_KEY);
    const before = linksDoc(row?.value);
    const who = person(email)?.name || email;
    const at = new Date().toISOString();
    const next = remove
      ? { ok: true as const, doc: removeLink(before, first) }
      : setLink(before, { first, second, note: clean(formData.get("note"), 200), by: email, by_name: who, at }, (cn) => !!known?.has(cn));
    if (!next.ok) back({ error: LINK_ERROR_TEXT[next.error] });
    else {
      const wrote = await writeAppConfigIf<CnLinksDoc>(COURIER_LINKS_KEY, next.doc, email, row?.updated_at ?? null);
      if (!wrote) back({ error: "Someone saved a link at the same moment. Try again." });
      await recordConfigChange({ key: COURIER_LINKS_KEY, by: email, screen: "finance/courier", before: before, after: next.doc });
      invalidatePrefix("courier:pending");
    }
  } catch (e) {
    if (e instanceof Error && e.message === "NEXT_REDIRECT") throw e;
    if (typeof (e as { digest?: unknown })?.digest === "string" && String((e as { digest: string }).digest).startsWith("NEXT_REDIRECT")) throw e;
    back({ error: `Not saved: ${msg(e)}` });
  }
  back({ done: remove ? "The link is removed." : "Linked. The pending list is judged again with it." });
}

/** Saves a courier's payment statement (Finance). Its paid lines and return sheet become evidence on the pending list. */
export async function uploadStatementAction(formData: FormData) {
  const email = await requireFinanceWrite();
  const back = (params: Record<string, string>): never => go({ view: "statements", ...params });
  const parsed = parseStatement(parseDelimited(String(formData.get("csv") || "")));
  if (parsed.error) back({ error: parsed.error });
  let result: Awaited<ReturnType<typeof saveStatement>>;
  try {
    result = await saveStatement({
      courier: clean(formData.get("courier"), 20), label: clean(formData.get("label"), 80), fileName: clean(formData.get("file"), 120), ref: clean(formData.get("ref"), 60),
      by: email, byName: person(email)?.name || email, lines: parsed.lines, returns: parseReturns(String(formData.get("returns") || "")),
    });
  } catch (e) {
    return back({ error: `Not saved: ${msg(e)}. Has scripts/sql/courier-statements.sql been run?` });
  }
  if (!result.ok) return back({ error: result.error === "save" ? `Not saved: ${result.detail ?? "failed"}. Has scripts/sql/courier-statements.sql been run?` : STATEMENT_ERROR_TEXT[result.error] });
  back({ done: `Statement #${result.id} saved: ${result.rows} lines, Rs ${result.paid.toLocaleString("en-US")} paid, ${result.returns} returned. The pending list uses it now.` });
}

/** Removes a statement from the evidence, with a reason. The statement stays on file. */
export async function removeStatementAction(formData: FormData) {
  const email = await requireFinanceWrite();
  const id = Number(formData.get("id"));
  const reason = clean(formData.get("reason"), 300);
  if (!Number.isInteger(id) || id <= 0) go({ view: "statements", error: "Statement not found." });
  if (reason.length < 8) go({ view: "statements", error: STATEMENT_ERROR_TEXT.reason });
  let found = false;
  try {
    found = await removeStatement(id, email, reason);
  } catch (e) {
    go({ view: "statements", error: `Not removed: ${msg(e)}` });
  }
  go({ view: "statements", ...(found ? { done: `Statement #${id} removed. What it settled is pending again.` } : { error: "That statement is not there, or is already removed." }) });
}

/** Copies the old dashboard's statements that are not here yet, with their own numbers. */
export async function importOldStatementsAction(formData: FormData) {
  await requireFinanceWrite();
  const ids = [...new Set(formData.getAll("id").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 200);
  if (!ids.length) go({ view: "old", error: "Tick the statements to bring across." });
  let r = { added: 0, skipped: [] as number[] };
  try {
    r = await importOldStatements(ids);
  } catch (e) {
    go({ view: "old", error: `Stopped: ${msg(e)}. Statements copied before the error stay; running it again skips them.` });
  }
  go({ done: `${r.added} statement${r.added === 1 ? "" : "s"} brought across from the old dashboard${r.skipped.length ? `; ${r.skipped.map((n) => "#" + n).join(", ")} skipped (already here or not readable)` : ""}.` });
}

// ---- courier money: marks and the charge-per-parcel rate (Finance) -----------------------------------------------------------------
async function saveMoneyDoc<T>(key: string, change: (doc: T | null) => T | string, email: string, read: (raw: unknown) => T) {
  const row = await readAppConfigRow<T>(key);
  const before = read(row?.value);
  const next = change(before);
  if (typeof next === "string") return next;
  const wrote = await writeAppConfigIf<T>(key, next, email, row?.updated_at ?? null);
  if (!wrote) return "Someone saved at the same moment. Try again.";
  await recordConfigChange({ key, by: email, screen: "finance/courier", before, after: next });
  invalidatePrefix("courier:pending");
  return "";
}

/** Marks an unpaid parcel: claimed with the courier, written off, or paid outside the statements. Clears with state "none". */
export async function markUnpaidAction(formData: FormData) {
  const email = await requireFinanceWrite();
  const key = clean(formData.get("key"), 80);
  const state = clean(formData.get("state"), 20);
  const note = clean(formData.get("note"), 200);
  const back = (params: Record<string, string>): never => go({ view: "money", ...params });
  if (!key || !/^[A-Za-z&]+\|.+/.test(key)) back({ error: "That parcel is not recognised." });
  if (state !== "none" && !(state in MARK_STATES)) back({ error: "Pick what happened to it." });
  if ((state === "written_off" || state === "paid_elsewhere") && note.length < 5) back({ error: "Write a few words of why." });
  let problem = "";
  try {
    problem = await saveMoneyDoc<MarksDoc>(MONEY_MARKS_KEY, (doc) => {
      const marks = { ...(doc?.marks || {}) };
      if (state === "none") delete marks[key];
      else marks[key] = { state: state as MarkState, note, by: email, by_name: person(email)?.name || email, at: new Date().toISOString() };
      return { marks };
    }, email, marksDoc);
  } catch (e) {
    problem = `Not saved: ${msg(e)}`;
  }
  back(problem ? { error: problem } : { done: state === "none" ? "Mark removed." : "Marked." });
}

/** What the courier charges per parcel, so what it still owes can be worked out net of its charges. */
export async function setChargeRateAction(formData: FormData) {
  const email = await requireFinanceWrite();
  const courier = clean(formData.get("courier"), 20);
  const rate = Number(clean(formData.get("rate"), 10));
  const back = (params: Record<string, string>): never => go({ view: "money", ...params });
  if (!courier) back({ error: "Pick the courier." });
  if (!Number.isFinite(rate) || rate < 0 || rate > 5000) back({ error: "Type the charge per parcel in rupees (0 to 5,000)." });
  let problem = "";
  try {
    problem = await saveMoneyDoc<SettingsDoc>(MONEY_SETTINGS_KEY, (doc) => ({ couriers: { ...(doc?.couriers || {}), [courier]: { ...(doc?.couriers?.[courier] || {}), charge_per_parcel: Math.round(rate) } } }), email, settingsDoc);
  } catch (e) {
    problem = `Not saved: ${msg(e)}`;
  }
  back(problem ? { error: problem } : { done: `${courier}: Rs ${Math.round(rate)} a parcel.` });
}
