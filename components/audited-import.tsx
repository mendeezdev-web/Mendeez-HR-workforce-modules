"use client";

import type { AuditedPlan } from "@/lib/types";
import { useState } from "react";
import { checkAuditedUpload, saveAuditedUpload } from "@/lib/actions/finance-audited";
import { readSheet, SheetError, toCsv } from "@/lib/finance/sheet-file";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadingStatus } from "@/components/loading/loading-status";

/** Pick the management accounts file, check it, then save. Nothing is stored until the second step. */
export function AuditedImport() {
  const [ready, setReady] = useState<{ text: string; kind: string; seen: string } | null>(null);
  const [name, setName] = useState("");
  const [plan, setPlan] = useState<AuditedPlan | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onPick(file: File | undefined) {
    setPlan(null);
    setError("");
    setReady(null);
    if (!file) return;
    setName(file.name);
    setBusy(true);
    try {
      const kind = /\.json$/i.test(file.name) ? "json" : "sheet";
      const text = kind === "json" ? await file.text() : toCsv(await readSheet(new Uint8Array(await file.arrayBuffer()), file.name));
      const res = await checkAuditedUpload(text, kind);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setReady({ text, kind, seen: res.seen });
      setPlan(res.plan);
    } catch (e) {
      setError(e instanceof SheetError ? e.message : "The file could not be read or checked. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 space-y-4">
      <Card>
        <CardContent>
          <Label className="block leading-normal font-normal">
            <span className="block text-muted-foreground mb-2">Choose Shoaib&apos;s accounts: a sheet (.xlsx or .csv) with one row a month, or the whole file finance_pl_bs.json</span>
            <Input
              type="file"
              accept=".xlsx,.csv,.json"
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

      {plan && ready ? (
        <Card>
          <CardContent>
            <p className="font-medium">Checked: {name}</p>
            <ul className="mt-2 list-disc pl-5 text-muted-foreground">
              <li>After saving: {plan.months} months, from {plan.first} to {plan.last}</li>
              <li>New months: {plan.added.join(", ") || "none"}</li>
              <li>Months whose figures change: {plan.changed.join(", ") || "none"}</li>
            </ul>
            {plan.dropped.length ? (
              <Alert variant="error" className="mt-3">
                <AlertDescription className="text-inherit">This file leaves out what is stored now: {plan.dropped.join(", ")}.</AlertDescription>
              </Alert>
            ) : null}
            <form action={saveAuditedUpload} className="mt-3 grid gap-3">
              <input type="hidden" name="data" value={ready.text} />
              <input type="hidden" name="kind" value={ready.kind} />
              <input type="hidden" name="seen" value={ready.seen} />
              <input type="hidden" name="file" value={name} />
              {plan.dropped.length ? (
                <Label className="font-normal"><Checkbox name="drop" required /> Yes, take out {plan.dropped.join(", ")}</Label>
              ) : null}
              <Label className="font-normal"><Checkbox name="signed" required /> Shoaib has signed these accounts</Label>
              <div><Button type="submit">Save the accounts</Button></div>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
