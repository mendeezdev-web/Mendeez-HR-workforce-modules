"use client";

import { FormBusy } from "@/components/form-busy";
import type { SheetResult } from "@/lib/types";
import { useState } from "react";
import { readCardSheet } from "@/lib/live/card-sheet";

// The file is read HERE, in the browser. Only the cleaned rows (no card number, no tracking id, no top-up names) are sent.
export function CardUpload({ action }: { action: (formData: FormData) => void | Promise<void> }) {
  const [result, setResult] = useState<SheetResult | null>(null);
  const [fileName, setFileName] = useState("");
  const [reading, setReading] = useState(false);

  async function onPick(file: File | undefined) {
    setResult(null);
    if (!file) return;
    setReading(true);
    setFileName(file.name);
    const text = await file.text();
    setResult(readCardSheet(text));
    setReading(false);
  }

  const s = result?.stats;
  return (
    <div className="grid gap-3 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
      <p className="text-sm text-muted-foreground">
        Download the card sheet from Google Sheets as CSV and choose it here. It is read in this browser: the card number and the names of top-up sellers are dropped before anything is sent. The uploaded sheet replaces the stored history, so upload the full sheet each time.
      </p>
      <input type="file" accept=".csv,text/csv" className="text-sm" onChange={(e) => onPick(e.target.files?.[0])} />
      {reading ? <p className="text-sm text-muted-foreground">Reading {fileName}…</p> : null}

      {result ? (
        <div className="grid gap-2 text-sm">
          {s ? (
            <p>
              {fileName}: {s.rows} rows ({s.charges} charges, {s.topups} top-ups), {s.first || "—"} to {s.last || "—"}. Charged ${s.charged_usd.toLocaleString("en-US")}, topped up ${s.topped_usd.toLocaleString("en-US")}.
              {s.date_carried_forward ? ` ${s.date_carried_forward} charge(s) with a blank date were put under the date above them.` : ""}
            </p>
          ) : null}
          {result.problems.map((p) => (
            <p key={p} className="text-amber-700">{p}</p>
          ))}
          {result.ok ? (
            <form action={action} className="grid gap-2">
              <input type="hidden" name="rows" value={JSON.stringify(result.rows)} />
              <input type="hidden" name="balance" value={result.balance ?? ""} />
              <label className="flex items-start gap-2">
                <input type="checkbox" name="ack" value="yes" className="mt-1" />
                <span>This is the newer, full sheet (tick this only if the upload is refused because it is shorter or ends earlier).</span>
              </label>
              <div>
                <button type="submit" className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground">Save this as the card ledger<FormBusy /></button>
              </div>
            </form>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
