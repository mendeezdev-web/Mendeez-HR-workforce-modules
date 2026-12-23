"use client";

import { LoadingStatus } from "@/components/loading/loading-status";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
    <Card>
      <CardContent className="grid gap-3">
        <p className="text-sm text-muted-foreground">
          Download the card sheet from Google Sheets as CSV and choose it here. It is read in this browser: the card number and the names of top-up sellers are dropped before anything is sent. The uploaded sheet replaces the stored history, so upload the full sheet each time.
        </p>
        <Input type="file" accept=".csv,text/csv" className="w-auto max-w-full justify-self-start" onChange={(e) => onPick(e.target.files?.[0])} />
        {reading ? <LoadingStatus kind="work" text={`Reading ${fileName}…`} /> : null}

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
                <Label className="items-start leading-normal font-normal">
                  <Checkbox name="ack" value="yes" className="mt-0.5" />
                  <span>This is the newer, full sheet (tick this only if the upload is refused because it is shorter or ends earlier).</span>
                </Label>
                <div>
                  <Button type="submit" size="lg" className="px-4">Save this as the card ledger</Button>
                </div>
              </form>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
