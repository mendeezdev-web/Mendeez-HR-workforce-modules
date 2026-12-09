"use client";

import { BANKS } from "@/lib/constants";
import type { BankId, StatementCols } from "@/lib/types";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { readSheet } from "@/lib/finance/sheet-file";
import { guessBank, money, statementCsv, statementFromRows } from "@/lib/finance/bank-recon";

// The bank's statement file (.xlsx, .csv, or the HTML ".xls" some portals give), read HERE in the browser. Finance checks
// the columns found (and can change them, as on the old screen), sees what will be saved, then saves. Only the usable
// rows go to the server, as plain CSV with ISO dates, so the server reads exactly what the preview showed.

const FIELDS: { key: keyof StatementCols; label: string }[] = [
  { key: "date", label: "Date" },
  { key: "description", label: "Narration" },
  { key: "ref", label: "Cheque / reference" },
  { key: "debit", label: "Debit (out)" },
  { key: "credit", label: "Credit (in)" },
  { key: "balance", label: "Balance" },
  { key: "amount", label: "Amount (one column)" },
  { key: "type", label: "DR / CR (with Amount)" },
  { key: "comment", label: "Comment / category" },
];
const LIMIT = 950_000; // a server action takes 1 MB
const rs = (v: number) => `Rs ${Math.round(v).toLocaleString("en-PK")}`;

export function BankStatementUpload({ action }: { action: (formData: FormData) => void | Promise<void> }) {
  const [name, setName] = useState("");
  const [raw, setRaw] = useState<string[][] | null>(null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [override, setOverride] = useState<Partial<StatementCols>>({});
  const [bank, setBank] = useState<BankId | "">("");

  async function onPick(file: File | undefined) {
    setRaw(null); setError(""); setOverride({}); setName("");
    if (!file) return;
    setReading(true);
    try {
      const rows = await readSheet(new Uint8Array(await file.arrayBuffer()), file.name);
      setName(file.name);
      setRaw(rows);
      setBank(guessBank(file.name, rows) || "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The file could not be read.");
    }
    setReading(false);
  }

  const parsed = useMemo(() => (raw ? statementFromRows(raw, override) : null), [raw, override]);
  const asRead = parsed?.rows || [];
  // a statement listed newest first is turned round, so lines of one day keep the bank's order (and the balance check works)
  const descending = asRead.length > 1 && asRead[0].date > asRead[asRead.length - 1].date;
  const rows = descending ? asRead.slice().reverse() : asRead;
  const csv = rows.length ? statementCsv(rows) : "";
  const dates = rows.map((r) => r.date).sort();
  const totalIn = rows.reduce((s, r) => s + r.credit, 0), totalOut = rows.reduce((s, r) => s + r.debit, 0);
  let breaks = 0;
  for (let i = 1; i < rows.length; i++) {
    const p = rows[i - 1].balance, c = rows[i].balance;
    if (p != null && c != null && Math.abs(money(p + rows[i].credit - rows[i].debit) - c) > 0.01) breaks++;
  }

  return (
    <div className="mt-2 grid gap-3 rounded-xl bg-card p-4 text-sm text-card-foreground ring-1 ring-foreground/10">
      <label className="grid gap-1">
        <span className="text-muted-foreground">Statement file from the bank (.xlsx, .csv; an old binary .xls must be saved as .xlsx first)</span>
        <input type="file" accept=".xlsx,.xls,.csv,.txt,.htm,.html" className="text-sm" onChange={(e) => onPick(e.target.files?.[0])} />
      </label>
      {reading ? <p className="text-muted-foreground">Reading…</p> : null}
      {error ? <p className="rounded-md bg-red-50 px-3 py-2 text-red-700">{error}</p> : null}

      {raw && parsed ? (
        <>
          {!parsed.cols ? (
            <p className="text-red-700">{name}: no header row with a date column was found in the first rows. Check that this is the statement export.</p>
          ) : (
            <>
              <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
                {FIELDS.map((f) => (
                  <label key={f.key} className="grid gap-1 text-xs text-muted-foreground">{f.label}
                    <select
                      className="h-8 rounded-md border bg-background px-2 text-sm text-foreground"
                      value={parsed.cols![f.key]}
                      onChange={(e) => setOverride({ ...override, [f.key]: Number(e.target.value) })}
                    >
                      <option value={-1}>none</option>
                      {parsed.header.map((h, i) => <option key={i} value={i}>{h || `(column ${i + 1})`}</option>)}
                    </select>
                  </label>
                ))}
              </div>
              <p>
                {name}: <b>{rows.length}</b> usable line{rows.length === 1 ? "" : "s"}
                {parsed.skipped ? `, ${parsed.skipped} rows without a date or an amount left out (totals, blank lines)` : ""}
                {dates.length ? ` · ${dates[0]} to ${dates[dates.length - 1]}` : ""} · in {rs(totalIn)} · out {rs(totalOut)}
                {rows.some((r) => r.balance != null) ? ` · last balance ${rs(rows[rows.length - 1].balance ?? 0)}` : " · no balance column picked"}
              </p>
              {breaks ? <p className="text-amber-700">{breaks} place{breaks === 1 ? "" : "s"} where the balance does not follow the line before. Check the debit and credit columns before saving.</p> : null}
              {descending ? <p className="text-muted-foreground">The file lists the newest line first: it is read oldest first.</p> : null}
              <div className="max-h-64 overflow-auto rounded-md ring-1 ring-foreground/10">
                <table className="w-full text-xs">
                  <thead><tr className="text-left text-muted-foreground"><th className="p-1">Date</th><th className="p-1">Narration</th><th className="p-1">Ref</th><th className="p-1 text-right">Out</th><th className="p-1 text-right">In</th><th className="p-1 text-right">Balance</th></tr></thead>
                  <tbody>
                    {rows.slice(0, 8).map((r, i) => (
                      <tr key={i} className="border-t">
                        <td className="p-1 whitespace-nowrap">{r.date}</td><td className="p-1">{r.description}</td><td className="p-1">{r.ref}</td>
                        <td className="p-1 text-right tabular-nums">{r.debit ? rs(r.debit) : ""}</td><td className="p-1 text-right tabular-nums">{r.credit ? rs(r.credit) : ""}</td>
                        <td className="p-1 text-right tabular-nums">{r.balance != null ? rs(r.balance) : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {csv.length > LIMIT ? <p className="text-red-700">This file is too big to send in one go. Split it into two files (for example by month) and upload each.</p> : null}
              <form action={action} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="view" value="import" />
                <input type="hidden" name="file" value={name} />
                <input type="hidden" name="csv" value={csv.length > LIMIT ? "" : csv} />
                <label className="grid gap-1 text-xs text-muted-foreground">Which bank
                  <select name="bank" required className="h-8 rounded-md border bg-background px-2 text-sm text-foreground" value={bank} onChange={(e) => setBank(e.target.value as BankId)}>
                    <option value="">pick</option>
                    {BANKS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                  </select>
                </label>
                <Button type="submit" disabled={!rows.length || !bank || csv.length > LIMIT}>Save {rows.length} lines{bank ? ` to ${bank.toUpperCase()}` : ""}</Button>
                <span className="text-xs text-muted-foreground">Lines already kept are skipped, so saving an overlapping statement is safe.</span>
              </form>
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
