// Every cash entry made in the old app since 5 December 2026, looked for in the new app. READS ONLY: it changes nothing
// in either app.
//
// Run from the mendeez-live folder:
//   node scripts/cash/reconcile.mjs [--since 2026-12-05] [--out list.csv] [--old shop_cash_records.json]
// It prints matched, missing and doubtful per shop, with rupee sums. --out writes one line per entry; put "yes" in its
// "approve" column for the entries to bring over, then give that file to import.mjs. The old book is read from
// ../finance-dashboard (origin/main); run "git -C ../finance-dashboard fetch" first for the latest.
import { writeFileSync } from "node:fs";
import { reconcile, refOf, totals } from "./match.mjs";
import { flag, readNewBook, readOldBook, settings, SHOP_NAMES } from "./read.mjs";

const since = flag("since", "2026-12-05");
const old = readOldBook(flag("old"));
const now = await readNewBook(settings());
const { rows, voided } = reconcile(old.entries, now, since);

const rs = (n) => Math.round(n).toLocaleString("en-PK");
const cell = ([n, amount]) => `${n} / Rs ${rs(amount)}`;
const line = (...cells) => console.log(cells.map((c, i) => String(c).padEnd(i ? 22 : 12)).join(""));
console.log(`Old app's cash book, entries recorded since ${since} (last change ${old.updated || "unknown"}), against ${now.length} entries in the new app.\n`);
line("Shop", "Matched", "Missing", "Doubtful", "All");
const all = { matched: [0, 0], missing: [0, 0], doubtful: [0, 0] };
for (const [store, t] of [...totals(rows)].sort((a, b) => Object.values(b[1]).reduce((s, x) => s + x[0], 0) - Object.values(a[1]).reduce((s, x) => s + x[0], 0))) {
  for (const k of Object.keys(all)) all[k] = [all[k][0] + t[k][0], all[k][1] + t[k][1]];
  line(SHOP_NAMES[store] || store, cell(t.matched), cell(t.missing), cell(t.doubtful), Object.values(t).reduce((s, x) => s + x[0], 0));
}
line("All", cell(all.matched), cell(all.missing), cell(all.doubtful), rows.length);
console.log(`\n${voided.length} more were voided in the old app itself and are left out.`);

const out = flag("out");
if (out) {
  const q = (v) => (/[",\r\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const head = ["approve", "id", "shop", "state", "day", "recorded", "type", "amount", "reference", "what", "by", "new entry", "why"];
  const lines = rows.map((r) => ["", `${r.entry.store}/${r.entry.id}`, SHOP_NAMES[r.entry.store] || "", r.state, r.entry.date, r.entry.at, r.entry.type, r.entry.amount, refOf(r.entry), r.entry.details?.what || r.entry.details?.source || "", r.entry.by_name || r.entry.by || "", r.with, r.why]);
  writeFileSync(out, "﻿" + [head, ...lines].map((l) => l.map(q).join(",")).join("\r\n") + "\r\n");
  console.log(`One line per entry: ${out}`);
}
