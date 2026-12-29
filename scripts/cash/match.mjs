// Compares the old app's cash book with the new one, entry by entry. Pure: no files, no network, so it can be tested.
// Used by reconcile.mjs (reads only) and import.mjs.
//
// Entry numbers prove nothing: after 5 December both apps gave out the same numbers to different entries (Malir did).
// An old entry and a new one are the same when the shop, day, type, amount and reference agree. Each new entry can
// answer for one old entry only, so two genuine Rs 200 water bottles need two entries in the new app.

/** What moves cash or is a count. Reviews and void notes follow their entry and are not compared on their own. */
export const COMPARED = ["deposit", "petty_topup", "petty_in", "petty_deposit", "expense", "card_settlement", "count", "correction"];

const tidy = (v) => String(v ?? "").replace(/[^0-9a-z]/gi, "").toUpperCase().replace(/^0+(?=.)/, "");
const days = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/** The reference that names one entry: the bank slip, the machine and batch, the bill, or what a count found. */
export function refOf(e) {
  const d = e.details || {};
  if (e.type === "deposit" || e.type === "petty_deposit") return tidy(d.bank_ref || d.slip_no);
  if (e.type === "card_settlement") return tidy(d.batch) ? `${tidy(d.batch)}/${tidy(d.terminal)}` : "";
  if (e.type === "count") return `${Math.round(Number(d.drawer) || 0)}/${Math.round(Number(d.petty) || 0)}`;
  if (e.type === "expense") return d.category === "reward" ? (Array.isArray(d.bills) && d.bills.length ? d.bills : [d.bill]).map(tidy).filter(Boolean).sort().join("+") : tidy(d.bill || d.invoice);
  return "";
}

/** The digits of a bank slip number, without what was typed around them ("HBL SLIP 74688476"). */
const digits = (v) => (String(v ?? "").match(/\d/g) || []).join("");

/** The same reference, allowing for how it was typed: words around a slip number, or the terminal by another name. */
function sameReference(old, now) {
  const a = refOf(old);
  const b = refOf(now);
  if (!a || !b) return false;
  if (a === b) return true;
  if (old.type === "deposit" || old.type === "petty_deposit") return digits(a).length >= 6 && digits(a) === digits(b);
  // one shop called its machine "3", "KEENU" and by its long number: the batch number is what the bank uses
  if (old.type === "card_settlement") return a.split("/")[0] === b.split("/")[0];
  return false;
}

const isReward = (e) => e.type === "expense" && e.details?.category === "reward";
const said = (e) => String(e.details?.what || "").trim() || "nothing";
const kindOf = (e) => (e.type === "expense" ? `expense:${e.details?.category || ""}` : e.type);
const amountOf = (e) => Math.round(Number(e.amount) || 0);
const wordsOf = (e) => tidy([e.details?.what, e.details?.source].filter(Boolean).join(" "));

/** How well a new entry answers for an old one: "same", why it is only a maybe, or null. */
export function compare(old, now) {
  if (old.store !== now.store || old.type !== now.type) return null;
  const a = refOf(old);
  const b = refOf(now);
  const sameRef = sameReference(old, now);
  const sameDay = old.date === now.date;
  const sameAmount = amountOf(old) === amountOf(now);
  // the very entry, carried over before the two books parted
  if (old.at && old.at === now.at && sameAmount) return sameDay ? "same" : `same entry, but dated ${now.date}`;
  if (now.void) return sameDay && sameAmount && (sameRef || !a || !b) && kindOf(old) === kindOf(now) ? "the matching entry was voided in the new app" : null;
  // one bill earns one reward, whichever day the shop wrote it down
  if (isReward(old) && isReward(now) && sameRef && sameAmount) return "same";
  if (sameDay && sameAmount) {
    if (a && b && !sameRef) return old.type === "count" ? null : `same day and amount, but the reference is ${b}, not ${a}`;
    if (kindOf(old) !== kindOf(now)) return `same day and amount, under another expense head ("${said(now)}")`;
    if (!sameRef && old.type === "expense" && wordsOf(old) !== wordsOf(now)) return `same day, head and amount, but described as "${said(now)}"`;
    return "same";
  }
  if (sameRef && old.type !== "count" && sameAmount) return `same reference and amount, but dated ${now.date}`;
  if (sameRef && old.type !== "count" && sameDay) return `same reference and day, but the amount is ${amountOf(now)}`;
  if (sameAmount && !a && !b && kindOf(old) === kindOf(now) && old.type !== "count" && days(old.date, now.date) <= 3) return `same amount, but dated ${now.date}`;
  return null;
}

/**
 * Sorts the old app's entries recorded on or after `since` into matched, doubtful (a person has to look) and missing.
 * Entries voided in the old app are set aside: they moved no cash.
 */
export function reconcile(oldEntries, newEntries, since) {
  const mine = oldEntries.filter((e) => COMPARED.includes(e.type) && String(e.at).slice(0, 10) >= since).sort((x, y) => String(x.at).localeCompare(String(y.at)));
  const voided = mine.filter((e) => e.void);
  const open = mine.filter((e) => !e.void);
  const pool = new Map();
  for (const e of newEntries) if (COMPARED.includes(e.type)) pool.set(e.store, [...(pool.get(e.store) || []), e]);
  const used = new Set();
  const result = new Map();
  const imported = new Map(newEntries.filter((e) => e.details?.legacy_id && !e.void).map((e) => [`${e.store}|${e.details.legacy_id}`, e]));
  // brought over by import.mjs already
  for (const e of open) {
    const hit = imported.get(`${e.store}|${e.id}`);
    if (hit) {
      used.add(hit.id);
      result.set(e, { state: "matched", with: hit.id, why: "imported" });
    }
  }
  // sure matches first, so a doubtful one never takes an entry a sure one needs
  for (const sure of [true, false]) {
    for (const e of open) {
      if (result.has(e)) continue;
      const found = (pool.get(e.store) || []).filter((n) => !used.has(n.id)).map((n) => ({ n, why: compare(e, n) })).filter((x) => x.why && (x.why === "same") === sure);
      // a live entry before a voided one, then the nearest in time
      found.sort((x, y) => Number(!!x.n.void) - Number(!!y.n.void) || Math.abs(Date.parse(x.n.at) - Date.parse(e.at)) - Math.abs(Date.parse(y.n.at) - Date.parse(e.at)));
      if (!found.length) continue;
      used.add(found[0].n.id);
      result.set(e, { state: sure ? "matched" : "doubtful", with: found[0].n.id, why: sure ? "" : found[0].why });
    }
  }
  const rows = open.map((e) => ({ entry: e, ...(result.get(e) || { state: "missing", with: "", why: "nothing like it in the new app" }) }));
  return { rows, voided };
}

/** Counts and rupees per shop and state. */
export function totals(rows) {
  const out = new Map();
  for (const r of rows) {
    const t = out.get(r.entry.store) || { matched: [0, 0], missing: [0, 0], doubtful: [0, 0] };
    t[r.state][0] += 1;
    t[r.state][1] += amountOf(r.entry);
    out.set(r.entry.store, t);
  }
  return out;
}

/**
 * The entries to add to the new book for the approved old ids: a new number each, the old number in details.legacy_id.
 * An id is "<shop code>/<old entry id>". Anything already imported, voided, not found or no longer missing is skipped
 * with the reason, so running it twice adds nothing.
 */
export function plan(oldEntries, newEntries, approved, by, since) {
  const { rows } = reconcile(oldEntries, newEntries, since);
  const state = new Map(rows.map((r) => [`${r.entry.store}/${r.entry.id}`, r]));
  const next = new Map();
  for (const e of newEntries) next.set(e.store, Math.max(next.get(e.store) || 0, Number(String(e.id).split("-")[1]) || 0));
  const add = [];
  const skipped = [];
  for (const id of [...new Set(approved)]) {
    const row = state.get(id);
    if (!row) skipped.push({ id, why: "not an entry of the old app recorded since that day, or voided there" });
    else if (row.state === "matched") skipped.push({ id, why: row.why === "imported" ? `already imported as ${row.with}` : `already in the new app as ${row.with}` });
    else add.push(row.entry);
  }
  add.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return {
    skipped,
    add: add.map((e) => {
      const n = (next.get(e.store) || 0) + 1;
      next.set(e.store, n);
      return { ...e, id: `${e.store.slice(-3)}-${String(n).padStart(5, "0")}`, details: { ...(e.details || {}), legacy_id: e.id, imported_by: by } };
    }),
  };
}
