// Brings approved cash entries of the old app into the new one. A DRY RUN unless --write is given.
//
// Run from the mendeez-live folder, after migration 0027 and reconcile.mjs --out list.csv, with "yes" in the approve column:
//   node scripts/cash/import.mjs --approved list.csv              shows what it would add, writes nothing
//   node scripts/cash/import.mjs --approved list.csv --write      adds them
// Only lines marked yes are added, each with a new entry number and the old one in details.legacy_id. An entry that is
// already in the new app is skipped, and migration 0027 refuses the same legacy_id twice, so a second run adds nothing.
import { readFileSync } from "node:fs";
import { plan } from "./match.mjs";
import { flag, readNewBook, readOldBook, settings, SHOP_NAMES } from "./read.mjs";

const file = flag("approved");
if (!file) {
  console.error("Give the approved list: --approved list.csv");
  process.exit(1);
}
const write = process.argv.includes("--write");
const [head, ...lines] = readFileSync(file, "utf8").replace(/^﻿/, "").split(/\r?\n/).filter(Boolean);
if (!/^approve,id,/.test(head)) throw new Error("That is not a list made by reconcile.mjs --out.");
// the two columns read here never hold a comma
const approved = lines.map((l) => l.split(",")).filter(([yes]) => /^\s*yes\s*$/i.test(yes)).map(([, id]) => id.trim());

const s = settings();
const { add, skipped } = plan(readOldBook(flag("old")).entries, await readNewBook(s), approved, "cash import", flag("since", "2026-12-05"));
for (const x of skipped) console.log(`skipped  ${x.id}: ${x.why}`);
let added = 0;
for (const doc of add) {
  const what = `${SHOP_NAMES[doc.store] || doc.store} ${doc.date} ${doc.type} Rs ${doc.amount} (old ${doc.details.legacy_id})`;
  if (!write) {
    console.log(`would add ${doc.id}: ${what}`);
    continue;
  }
  const res = await fetch(`${s.base}/rest/v1/app_shop_cash_entries`, { method: "POST", headers: { ...s.headers, "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify([{ id: doc.id, store: doc.store, type: doc.type, entry_date: doc.date, doc }]) });
  if (res.ok) {
    added++;
    console.log(`added    ${doc.id}: ${what}`);
  } else console.log(`REFUSED  ${what}: ${(await res.text()).slice(0, 200)}`);
}
console.log(write ? `\n${added} added, ${add.length - added} refused, ${skipped.length} skipped.` : `\nDry run: ${add.length} would be added, ${skipped.length} skipped. Nothing was written. Add --write to add them.`);
