"use client";

import type { AuditedImportSummary } from "@/lib/types";
import { useState } from "react";
import { checkAuditedUpload, saveAuditedUpload } from "@/lib/actions/finance-audited";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadingStatus } from "@/components/loading/loading-status";

/** Pick the management accounts file, check it, then save. Nothing is stored until the second step. */
export function AuditedImport() {
  const [text, setText] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [summary, setSummary] = useState<AuditedImportSummary | null>(null);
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
      <Card>
        <CardContent>
          <Label className="block leading-normal font-normal">
            <span className="block text-muted-foreground mb-2">Choose finance_pl_bs.json from Shoaib&apos;s management accounts</span>
            <Input
              type="file"
              accept=".json,application/json"
              onChange={(e) => onPick(e.target.files?.[0])}
              className="w-auto text-sm"
            />
          </Label>
        </CardContent>
      </Card>

      {busy ? <LoadingStatus kind="work" text="Checking the file…" /> : null}
      {error ? (
        <Alert variant="error">
          <AlertDescription className="text-inherit">{error}</AlertDescription>
        </Alert>
      ) : null}

      {summary && text ? (
        <Card>
          <CardContent>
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
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
