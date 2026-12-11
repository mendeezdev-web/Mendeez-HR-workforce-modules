"use client";

import { CAT_LABEL, COURIERS, COURIER_FILE_UPLOAD_FIELDS, COURIER_FILE_UPLOAD_MAX_ROWS, LIMIT } from "@/lib/constants";
import type { CourierCat, CourierCols } from "@/lib/types";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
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
    <div className="mt-2 grid gap-3 rounded-xl bg-card p-4 text-sm text-card-foreground ring-1 ring-foreground/10">
      <label className="grid gap-1">
        <span className="text-muted-foreground">Excel or CSV from the courier (.xlsx, .csv; an old binary .xls must be saved as .xlsx first)</span>
        <input type="file" accept=".xlsx,.xls,.csv,.txt,.htm,.html" className="text-sm" onChange={(e) => onPick(e.target.files?.[0])} />
      </label>
      <p className="text-xs text-muted-foreground">
        Standard format: the Excel downloaded from a courier&apos;s page in E-com Ops, with the courier&apos;s status typed in its last column, <b>Actual Status</b> (Delivered, Returned, In transit…). The columns read are <b>cn</b>, <b>order</b>, <b>Actual Status</b> and <b>dispatched</b>; the others can stay as they are. The courier&apos;s own export also works.{" "}
        <button type="button" className="underline" onClick={downloadExample}>Download an example file</button>
      </p>
      {reading ? <p className="text-muted-foreground">Reading…</p> : null}
      {error ? <p className="rounded-md bg-red-50 px-3 py-2 text-red-700">{error}</p> : null}

      {raw && parsed ? (
        <>
          <div className="grid gap-2 sm:grid-cols-4">
            {COURIER_FILE_UPLOAD_FIELDS.map((f) => (
              <label key={f.key} className="grid gap-1 text-xs text-muted-foreground">{f.label}
                <select
                  className="h-8 rounded-md border bg-background px-2 text-sm text-foreground"
                  value={parsed.cols ? parsed.cols[f.key] : -1}
                  onChange={(e) => setOverride({ ...override, [f.key]: Number(e.target.value) })}
                >
                  <option value={-1}>none</option>
                  {parsed.header.map((h, i) => <option key={i} value={i}>{h || `(column ${i + 1})`}</option>)}
                </select>
              </label>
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
                <table className="w-full text-xs">
                  <thead><tr className="text-left text-muted-foreground"><th className="p-1">CN</th><th className="p-1">Status</th><th className="p-1">Reads as</th><th className="p-1">Order</th><th className="p-1">Date</th></tr></thead>
                  <tbody>
                    {rows.slice(0, 8).map((r, i) => (
                      <tr key={i} className="border-t"><td className="p-1">{r.cn}</td><td className="p-1">{r.status}</td><td className="p-1">{CAT_LABEL[statusCat(r.status)]}</td><td className="p-1">{r.order}</td><td className="p-1">{r.date}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {tooBig ? <p className="text-red-700">This file is too big for one run (up to {COURIER_FILE_UPLOAD_MAX_ROWS.toLocaleString()} rows). Split it, for example by month, and run each part.</p> : null}
              <form action={action} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="csv" value={tooBig ? "" : csv} />
                <input type="hidden" name="file" value={name} />
                <label className="grid gap-1 text-xs text-muted-foreground">Courier
                  <select name="courier" required className="h-8 rounded-md border bg-background px-2 text-sm text-foreground" value={courier} onChange={(e) => setCourier(e.target.value)}>
                    <option value="">pick</option>
                    {COURIERS.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-xs text-muted-foreground">Label
                  <input name="label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} className="h-8 rounded-md border bg-background px-2 text-sm text-foreground" />
                </label>
                <Button type="submit" disabled={!rows.length || !courier || tooBig}>Reconcile {rows.length} rows against GTech</Button>
              </form>
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
