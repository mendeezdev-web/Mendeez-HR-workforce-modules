"use client";

import { Info } from "@/components/info";
import { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AED_EXAMPLE_MARK, AED_STATEMENT_EXAMPLE_CSV } from "@/lib/constants";
import { parseCsv, parseDate } from "@/lib/live/card-sheet";

const EXAMPLE = "data:text/csv;charset=utf-8," + encodeURIComponent(AED_STATEMENT_EXAMPLE_CSV);

type Line = { d: string; desc: string; ref: string; card4: string; debit: number; credit: number };
type Read = { lines: Line[]; refused: number; first: string; last: string; debit: number; credit: number } | { error: string };

const norm = (h: string) => String(h || "").toLowerCase().replace(/[^a-z#]/g, "");
const money = (s: string | undefined) => {
  const t = String(s ?? "").replace(/aed|usd|pkr|rs\.?/gi, "").replace(/[,\s]/g, "");
  if (!/[0-9]/.test(t)) return 0;
  const n = Math.abs(Number(t.replace(/[()]/g, "").replace(/^-/, "")));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};
// ISO and "2 Nov 2026" go through the card-sheet reader. All-number dates (02/11/2026) are read day first, as UAE
// statements write them; the first and last dates are shown before anything is sent, so a wrong read is seen.
function day(s: string | undefined): string | null {
  const t = String(s ?? "").trim();
  const iso = parseDate(t.split(/[ T]/)[0]) ?? parseDate(t);
  if (iso) return iso;
  const m = t.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/);
  if (!m) return null;
  const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
  const dt = new Date(Date.UTC(y, +m[2] - 1, +m[1]));
  return dt.getUTCDate() === +m[1] && dt.getUTCMonth() === +m[2] - 1 ? dt.toISOString().slice(0, 10) : null;
}

// The example's own lines, compared by what they say and not how they are written: Excel saves "1 Dec 2026" as "1-Dec-26"
// and 5000.00 as 5000.
const lineKey = (d: string | null, desc: string, debit: number, credit: number) => [d, desc, debit, credit].join("|");
const EXAMPLE_LINES = new Set(
  parseCsv(AED_STATEMENT_EXAMPLE_CSV).slice(1).map((r) => lineKey(day(r[0]), r[1], money(r[4]), money(r[5]))),
);

export function readStatement(text: string): Read {
  const all = parseCsv(text);
  let hi = -1;
  for (let i = 0; i < Math.min(all.length, 20); i++) {
    const hs = all[i].map(norm);
    if (hs.includes("date") && hs.some((h) => h === "debit" || h === "dr") && hs.some((h) => h === "credit" || h === "cr")) { hi = i; break; }
  }
  if (hi < 0) return { error: "No heading row with Date, Debit and Credit was found. Download the example CSV above and use the same headings." };
  const H = all[hi].map(norm);
  const col = (...names: string[]) => H.findIndex((h) => names.includes(h));
  const cDate = col("date");
  const cDesc = col("description", "details", "narration", "merchant", "particulars");
  const cRef = col("trackingid", "tracking", "reference", "ref", "refno", "transactionid");
  const cCard = col("card#", "card", "cardno", "cardnumber");
  const cDr = col("debit", "dr");
  const cCr = col("credit", "cr");
  const lines: Line[] = [];
  let refused = 0;
  let examples = 0;
  const unfinished: string[] = [];
  for (const [i, r] of all.entries()) {
    if (i <= hi || !r.some((c) => String(c).trim())) continue;
    const d = day(r[cDate]);
    const debit = money(r[cDr]);
    const credit = money(r[cCr]);
    const said = cDesc >= 0 ? String(r[cDesc] ?? "").trim() : "";
    // an example line left as it came is skipped; one with real figures typed in must get its real description too
    if (said.startsWith(AED_EXAMPLE_MARK + " ")) {
      if (EXAMPLE_LINES.has(lineKey(d, said, debit, credit))) examples++;
      else unfinished.push(`line ${i + 1} ("${said.slice(0, 40)}")`);
      continue;
    }
    if (!d || (!debit && !credit) || (debit && credit)) { refused++; continue; }
    // only the last 4 digits of the card number are kept, so the full number never leaves this computer
    const card4 = cCard >= 0 ? String(r[cCard] ?? "").replace(/\D/g, "").slice(-4) : "";
    lines.push({ d, desc: cDesc >= 0 ? String(r[cDesc] ?? "").trim().slice(0, 80) : "", ref: cRef >= 0 ? String(r[cRef] ?? "").trim().slice(0, 40) : "", card4, debit, credit });
  }
  if (unfinished.length) {
    const more = unfinished.length > 5 ? ` and ${unfinished.length - 5} more` : "";
    return { error: `The description still starts with "${AED_EXAMPLE_MARK}" on ${unfinished.slice(0, 5).join(", ")}${more}. Type the real description there, save the file and choose it again. Nothing was added.` };
  }
  if (!lines.length && examples && !refused) return { error: "This file has only the example lines. Replace them with the lines from the vendor's statement." };
  if (!lines.length) return { error: `No line could be read${refused ? ` (${refused} refused: no date, or no amount)` : ""}.` };
  const ds = lines.map((l) => l.d).sort();
  return { lines, refused, first: ds[0], last: ds[ds.length - 1], debit: lines.reduce((a, l) => a + l.debit, 0), credit: lines.reduce((a, l) => a + l.credit, 0) };
}

const aed = (n: number) => `AED ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Upload a vendor's card statement (CSV). Read here; only date, description, tracking id and amounts are sent. */
export function AedStatementUpload({ vendor, back, action }: { vendor: string; back: string; action: (formData: FormData) => void }) {
  const [read, setRead] = useState<Read | null>(null);
  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.currentTarget.files?.[0];
    if (!file) return setRead(null);
    if (file.size > 5_000_000) return setRead({ error: "The file is over 5 MB. Upload one month at a time." });
    setRead(readStatement(await file.text()));
  }
  return (
    <form action={action} className="grid gap-2 text-sm">
      <input type="hidden" name="vendor" value={vendor} />
      <input type="hidden" name="back" value={back} />
      <div><a href={EXAMPLE} download="vendor-statement-example.csv" className={buttonVariants({ variant: "outline", size: "sm" })}>Download example CSV</a></div>
      <Input type="file" accept=".csv,text/csv" onChange={pick} className="w-auto text-sm" />
      {read && "error" in read ? <p className="text-red-700">{read.error}</p> : null}
      {read && "lines" in read ? (
        <>
          <input type="hidden" name="lines" value={JSON.stringify(read.lines)} />
          <p className="text-muted-foreground">{read.lines.length} lines, {read.first} to {read.last}: debits {aed(read.debit)}, credits {aed(read.credit)}{read.refused ? `. ${read.refused} lines could not be read and will be left out` : ""}. <Info>Check the dates look right. Lines already in the ledger are skipped. Only the last 4 digits of the card are sent.</Info></p>
          <div><Button type="submit" size="sm">Add these lines</Button></div>
        </>
      ) : null}
    </form>
  );
}
