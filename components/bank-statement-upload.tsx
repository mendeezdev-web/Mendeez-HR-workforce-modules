"use client";

import { BANKS, BANK_STATEMENT_UPLOAD_FIELDS, LIMIT } from "@/lib/constants";
import type { BankId, StatementCols } from "@/lib/types";
import { useMemo, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LoadingStatus } from "@/components/loading/loading-status";
import { readSheet } from "@/lib/finance/sheet-file";
import { guessBank, money, statementCsv, statementFromRows } from "@/lib/finance/bank-recon";

// The bank's statement file (.xlsx, .csv, or the HTML ".xls" some portals give), read HERE in the browser. Finance checks
// the columns found (and can change them, as on the old screen), sees what will be saved, then saves. Only the usable
// rows go to the server, as plain CSV with ISO dates, so the server reads exactly what the preview showed.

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
    <Card className="mt-2">
      <CardContent className="grid gap-3">
        <Label className="grid justify-items-start gap-1 leading-normal font-normal">
          <span className="text-muted-foreground">Statement file from the bank (.xlsx, .csv; an old binary .xls must be saved as .xlsx first)</span>
          <Input type="file" accept=".xlsx,.xls,.csv,.txt,.htm,.html" className="w-auto max-w-full" onChange={(e) => onPick(e.target.files?.[0])} />
        </Label>
        {reading ? <LoadingStatus kind="work" text="Reading the file…" /> : null}
        {error ? <Alert variant="error"><AlertDescription className="text-inherit">{error}</AlertDescription></Alert> : null}

        {raw && parsed ? (
          <>
            {!parsed.cols ? (
              <p className="text-red-700">{name}: no header row with a date column was found in the first rows. Check that this is the statement export.</p>
            ) : (
              <>
                <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
                  {BANK_STATEMENT_UPLOAD_FIELDS.map((f) => (
                    <Label key={f.key} className="grid justify-items-stretch gap-1 text-xs font-normal text-muted-foreground">{f.label}
                      <NativeSelect
                        className="w-full text-foreground"
                        value={parsed.cols![f.key]}
                        onChange={(e) => setOverride({ ...override, [f.key]: Number(e.target.value) })}
                      >
                        <NativeSelectOption value={-1}>none</NativeSelectOption>
                        {parsed.header.map((h, i) => <NativeSelectOption key={i} value={i}>{h || `(column ${i + 1})`}</NativeSelectOption>)}
                      </NativeSelect>
                    </Label>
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
                  <Table className="text-xs">
                    <TableHeader><TableRow><TableHead className="h-auto p-1">Date</TableHead><TableHead className="h-auto p-1">Narration</TableHead><TableHead className="h-auto p-1">Ref</TableHead><TableHead className="h-auto p-1 text-right">Out</TableHead><TableHead className="h-auto p-1 text-right">In</TableHead><TableHead className="h-auto p-1 text-right">Balance</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {rows.slice(0, 8).map((r, i) => (
                        <TableRow key={i}>
                          <TableCell className="p-1 whitespace-nowrap">{r.date}</TableCell><TableCell className="p-1">{r.description}</TableCell><TableCell className="p-1">{r.ref}</TableCell>
                          <TableCell className="p-1 text-right tabular-nums">{r.debit ? rs(r.debit) : ""}</TableCell><TableCell className="p-1 text-right tabular-nums">{r.credit ? rs(r.credit) : ""}</TableCell>
                          <TableCell className="p-1 text-right tabular-nums">{r.balance != null ? rs(r.balance) : ""}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                {csv.length > LIMIT ? <p className="text-red-700">This file is too big to send in one go. Split it into two files (for example by month) and upload each.</p> : null}
                <form action={action} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="view" value="import" />
                  <input type="hidden" name="file" value={name} />
                  <input type="hidden" name="csv" value={csv.length > LIMIT ? "" : csv} />
                  <Label className="grid justify-items-stretch gap-1 text-xs font-normal text-muted-foreground">Which bank
                    <NativeSelect name="bank" required className="w-full text-foreground" value={bank} onChange={(e) => setBank(e.target.value as BankId)}>
                      <NativeSelectOption value="">pick</NativeSelectOption>
                      {BANKS.map((b) => <NativeSelectOption key={b.id} value={b.id}>{b.label}</NativeSelectOption>)}
                    </NativeSelect>
                  </Label>
                  <Button type="submit" disabled={!rows.length || !bank || csv.length > LIMIT}>Save {rows.length} lines{bank ? ` to ${bank.toUpperCase()}` : ""}</Button>
                  <span className="text-xs text-muted-foreground">Lines already kept are skipped, so saving an overlapping statement is safe.</span>
                </form>
              </>
            )}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
