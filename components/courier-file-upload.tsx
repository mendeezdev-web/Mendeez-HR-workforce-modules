"use client";

import { CAT_LABEL, COURIERS, COURIER_FILE_UPLOAD_FIELDS, COURIER_FILE_UPLOAD_MAX_ROWS, LIMIT } from "@/lib/constants";
import type { CourierCat, CourierCols } from "@/lib/types";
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
import { COURIER_UPLOAD_EXAMPLE, courierCsv, guessCourier, parseCourierFile, statusCat } from "@/lib/finance/courier-recon";
import { xlsxBytes } from "@/lib/services/xlsx";

// The courier's file (.xlsx or .csv from PostEx, blueEX, M&P...), read HERE in the browser. Finance checks the four
// columns found (CN, status, order no, booking date; each can be changed, as on the old screen) and what the statuses
// read as, then runs it. Only those four columns go to the server.

/** Saves the example upload file (made in the browser, made-up parcels). */
function downloadExample() {
  const url = URL.createObjectURL(new Blob([xlsxBytes(COURIER_UPLOAD_EXAMPLE, "Courier upload") as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "courier-upload-example.xlsx";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function CourierFileUpload({ action }: { action: (formData: FormData) => void | Promise<void> }) {
  const [name, setName] = useState("");
  const [raw, setRaw] = useState<string[][] | null>(null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [override, setOverride] = useState<Partial<CourierCols>>({});
  const [courier, setCourier] = useState("");
  const [label, setLabel] = useState("");

  async function onPick(file: File | undefined) {
    setRaw(null); setError(""); setOverride({}); setName("");
    if (!file) return;
    setReading(true);
    try {
      const rows = await readSheet(new Uint8Array(await file.arrayBuffer()), file.name);
      const first = parseCourierFile(rows);
      setName(file.name);
      setRaw(rows);
      setCourier(guessCourier(file.name, first.header));
      setLabel(file.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 60));
    } catch (e) {
      setError(e instanceof Error ? e.message : "The file could not be read.");
    }
    setReading(false);
  }

  const parsed = useMemo(() => (raw ? parseCourierFile(raw, override) : null), [raw, override]);
  const rows = parsed?.rows || [];
  const csv = rows.length ? courierCsv(rows) : "";
  const cats = new Map<CourierCat, number>();
  for (const r of rows) { const c = statusCat(r.status); cats.set(c, (cats.get(c) || 0) + 1); }
  const unknown = [...new Set(rows.filter((r) => statusCat(r.status) === "other").map((r) => r.status || "(blank)"))].slice(0, 6);
  const dates = rows.map((r) => r.date).filter(Boolean).sort();
  const tooBig = csv.length > LIMIT || rows.length > COURIER_FILE_UPLOAD_MAX_ROWS;

  return (
    <Card className="mt-2">
      <CardContent className="grid gap-3">
        <Label className="grid justify-items-start gap-1 leading-normal font-normal">
          <span className="text-muted-foreground">Excel or CSV from the courier (.xlsx, .csv; an old binary .xls must be saved as .xlsx first)</span>
          <Input type="file" accept=".xlsx,.xls,.csv,.txt,.htm,.html" className="w-auto max-w-full" onChange={(e) => onPick(e.target.files?.[0])} />
        </Label>
        <p className="text-xs text-muted-foreground">
          Standard format: the Excel downloaded from a courier&apos;s page in E-com Ops, with the courier&apos;s status typed in its last column, <b>Actual Status</b> (Delivered, Returned, In transit…). The columns read are <b>cn</b>, <b>order</b>, <b>Actual Status</b> and <b>dispatched</b>; the others can stay as they are. The courier&apos;s own export also works.{" "}
          <Button type="button" variant="link" className="h-auto p-0 align-baseline text-xs font-normal text-inherit underline" onClick={downloadExample}>Download an example file</Button>
        </p>
        {reading ? <LoadingStatus kind="work" text="Reading the file…" /> : null}
        {error ? <Alert variant="error"><AlertDescription className="text-inherit">{error}</AlertDescription></Alert> : null}

        {raw && parsed ? (
          <>
            <div className="grid gap-2 sm:grid-cols-4">
              {COURIER_FILE_UPLOAD_FIELDS.map((f) => (
                <Label key={f.key} className="grid justify-items-stretch gap-1 text-xs font-normal text-muted-foreground">{f.label}
                  <NativeSelect
                    className="w-full text-foreground"
                    value={parsed.cols ? parsed.cols[f.key] : -1}
                    onChange={(e) => setOverride({ ...override, [f.key]: Number(e.target.value) })}
                  >
                    <NativeSelectOption value={-1}>none</NativeSelectOption>
                    {parsed.header.map((h, i) => <NativeSelectOption key={i} value={i}>{h || `(column ${i + 1})`}</NativeSelectOption>)}
                  </NativeSelect>
                </Label>
              ))}
            </div>
            {parsed.error ? <p className="text-red-700">{name}: {parsed.error}</p> : (
              <>
                <p>
                  {name}: <b>{rows.length}</b> rows{dates.length ? ` · booked ${dates[0]} to ${dates[dates.length - 1]}` : " · no booking date found (in-transit age and the GTech-only list need it)"} ·{" "}
                  {[...cats.entries()].map(([c, n]) => `${n} ${CAT_LABEL[c]}`).join(", ")}
                </p>
                {unknown.length ? <p className="text-amber-700">Statuses not recognised (counted as &quot;not checked&quot;): {unknown.join(", ")}</p> : null}
                <div className="max-h-56 overflow-auto rounded-md ring-1 ring-foreground/10">
                  <Table className="text-xs">
                    <TableHeader><TableRow><TableHead className="h-auto p-1">CN</TableHead><TableHead className="h-auto p-1">Status</TableHead><TableHead className="h-auto p-1">Reads as</TableHead><TableHead className="h-auto p-1">Order</TableHead><TableHead className="h-auto p-1">Date</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {rows.slice(0, 8).map((r, i) => (
                        <TableRow key={i}><TableCell className="p-1">{r.cn}</TableCell><TableCell className="p-1">{r.status}</TableCell><TableCell className="p-1">{CAT_LABEL[statusCat(r.status)]}</TableCell><TableCell className="p-1">{r.order}</TableCell><TableCell className="p-1">{r.date}</TableCell></TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                {tooBig ? <p className="text-red-700">This file is too big for one run (up to {COURIER_FILE_UPLOAD_MAX_ROWS.toLocaleString()} rows). Split it, for example by month, and run each part.</p> : null}
                <form action={action} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="csv" value={tooBig ? "" : csv} />
                  <input type="hidden" name="file" value={name} />
                  <Label className="grid justify-items-stretch gap-1 text-xs font-normal text-muted-foreground">Courier
                    <NativeSelect name="courier" required className="w-full text-foreground" value={courier} onChange={(e) => setCourier(e.target.value)}>
                      <NativeSelectOption value="">pick</NativeSelectOption>
                      {COURIERS.map((c) => <NativeSelectOption key={c} value={c}>{c}</NativeSelectOption>)}
                    </NativeSelect>
                  </Label>
                  <Label className="grid justify-items-start gap-1 text-xs font-normal text-muted-foreground">Label
                    <Input name="label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} className="w-auto text-foreground" />
                  </Label>
                  <Button type="submit" disabled={!rows.length || !courier || tooBig}>Reconcile {rows.length} rows against GTech</Button>
                </form>
              </>
            )}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
