"use client";

import type { AuditedPlan } from "@/lib/types";
import { useState } from "react";
import { checkAuditedUpload, readOldClosedMonths, saveAuditedUpload } from "@/lib/actions/finance-audited";
import type { ClosedMonth } from "@/lib/finance/old-closed-months";
import { readSheet, SheetError, toCsv } from "@/lib/finance/sheet-file";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LoadingStatus } from "@/components/loading/loading-status";

const rs = (n: number | undefined) => (n === undefined ? "blank" : n.toLocaleString("en-PK"));

/** Pick the management accounts file, or the closed months of the old dashboard, check it, then save. Nothing is stored until the second step. */
export function AuditedImport() {
  const [ready, setReady] = useState<{ text: string; kind: string; seen: string } | null>(null);
  const [name, setName] = useState("");
  const [plan, setPlan] = useState<AuditedPlan | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [old, setOld] = useState<ClosedMonth[] | null>(null);

  function clear() {
    setPlan(null);
    setError("");
    setReady(null);
    setOld(null);
  }

  async function check(text: string, kind: string) {
    const res = await checkAuditedUpload(text, kind);
    if (!res.ok) return setError(res.error);
    setReady({ text, kind, seen: res.seen });
    setPlan(res.plan);
  }

  async function onOld() {
    clear();
    setName("Closed months from the old dashboard");
    setBusy(true);
    try {
      const res = await readOldClosedMonths();
      if (!res.ok) return setError(res.error);
      setOld(res.months);
      await check(res.text, "sheet");
    } catch {
      setError("The old dashboard could not be read. Try again in a minute.");
    } finally {
      setBusy(false);
    }
  }

  async function onPick(file: File | undefined) {
    clear();
    if (!file) return;
    setName(file.name);
    setBusy(true);
    try {
      const kind = /\.json$/i.test(file.name) ? "json" : "sheet";
      await check(kind === "json" ? await file.text() : toCsv(await readSheet(new Uint8Array(await file.arrayBuffer()), file.name)), kind);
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
          <div className="mt-4 border-t pt-4">
            <p className="mb-2 text-muted-foreground">Or take the months Shoaib closed that only the old dashboard has. You see the figures before anything is saved.</p>
            <Button type="button" variant="outline" onClick={onOld} disabled={busy}>Read them from the old dashboard</Button>
          </div>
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
            {old ? (
              <div className="mt-3">
                <Table>
                  <TableHeader>
                    <TableRow><TableHead>Month</TableHead><TableHead className="text-right">Net sales</TableHead><TableHead className="text-right">Gross profit</TableHead><TableHead className="text-right">Operating profit</TableHead><TableHead className="text-right">Net profit</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {old.map((m) => (
                      <TableRow key={m.month}>
                        <TableCell>{m.month}</TableCell>
                        {[m.net_sales, m.gross_profit, m.operating_profit, m.net].map((v, i) => <TableCell key={i} className="text-right tabular-nums">{rs(v)}</TableCell>)}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <p className="mt-2 text-xs text-muted-foreground">A line the old file does not have is left blank, and so are sale including GST, returns and discounts.</p>
              </div>
            ) : null}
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
