"use client";

import { useState } from "react";
import { checkAuditedUpload, saveAuditedUpload } from "@/lib/actions/finance-audited";
import { Button } from "@/components/ui/button";

type Summary = { months: number; first: string; last: string; source: string; asOf: string };

/** Pick the management accounts file, check it, then save. Nothing is stored until the second step. */
export function AuditedImport() {
  const [text, setText] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onPick(file: File | undefined) {
    setSummary(null);
    setError("");
    setText(null);
    if (!file) return;
    setName(file.name);
    const body = await file.text();
    setBusy(true);
    const res = await checkAuditedUpload(body);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setText(body);
    setSummary(res.summary);
  }

  return (
    <div className="mt-4 space-y-4">
      <label className="block rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">
        <span className="block text-muted-foreground mb-2">Choose finance_pl_bs.json from Shoaib&apos;s management accounts</span>
        <input
          type="file"
          accept=".json,application/json"
          onChange={(e) => onPick(e.target.files?.[0])}
          className="text-sm"
        />
      </label>

      {busy ? <p className="text-sm text-muted-foreground">Checking the file…</p> : null}
      {error ? <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}

      {summary && text ? (
        <div className="rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">
          <p className="font-medium">Checked: {name}</p>
          <ul className="mt-2 list-disc pl-5 text-muted-foreground">
            <li>{summary.months} months, from {summary.first} to {summary.last}</li>
            {summary.asOf ? <li>Accounts as of {summary.asOf}</li> : null}
            {summary.source ? <li>{summary.source}</li> : null}
          </ul>
          <p className="mt-3 text-muted-foreground">Saving replaces the stored audited P&amp;L for every month in the file. The old copy is overwritten.</p>
          <form action={saveAuditedUpload} className="mt-3">
            <input type="hidden" name="data" value={text} />
            <Button type="submit">Save and replace</Button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
