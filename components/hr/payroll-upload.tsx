"use client";

import type { PayrollCheck, PayrollRow } from "@/lib/types";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadingStatus } from "@/components/loading/loading-status";
import { checkPayrollUpload, savePayrollUpload } from "@/lib/actions/hr-upload";
import { readPayrollCsv } from "@/lib/hr/payroll-file";
import { readSheetFile, SHEET_ACCEPT } from "@/lib/hr/sheet-file";

const num = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function monthLabel(period: string) {
  if (!/^\d{4}-\d{2}$/.test(period)) return period;
  return new Date(period + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

/**
 * Pick the payroll month and the CSV, check, then save. The file is read here in the browser: only the listed columns
 * are sent, so a CNIC column stays on this computer. The check shows totals and counts, never names with pay or bank numbers.
 */
export function PayrollUpload({ defaultPeriod }: { defaultPeriod: string }) {
  const [period, setPeriod] = useState(defaultPeriod);
  const [file, setFile] = useState("");
  const [rows, setRows] = useState<PayrollRow[] | null>(null);
  const [hasBank, setHasBank] = useState(false);
  const [read, setRead] = useState<{ found: string[]; ignored: string[]; dropped: string[]; notes: string[] } | null>(null);
  const [check, setCheck] = useState<PayrollCheck | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [done, setDone] = useState("");
  const [pending, start] = useTransition();

  function reset() {
    setRows(null);
    setRead(null);
    setCheck(null);
    setProblems([]);
    setDone("");
  }

  function runCheck(p: string, r: PayrollRow[], bank: boolean) {
    start(async () => {
      const res = await checkPayrollUpload(p, r, bank);
      setCheck(res);
    });
  }

  async function onPick(f: File | undefined) {
    reset();
    if (!f) return;
    setFile(f.name);
    const sheet = await readSheetFile(f);
    if (!sheet.ok) {
      setProblems([sheet.problem]);
      return;
    }
    const res = readPayrollCsv(sheet.text);
    if (!res.ok) {
      setProblems(res.problems);
      return;
    }
    setRows(res.rows);
    setHasBank(res.hasBank);
    setRead({ found: res.found, ignored: res.ignored, dropped: res.dropped, notes: res.notes });
    runCheck(period, res.rows, res.hasBank);
  }

  function onPeriod(p: string) {
    setPeriod(p);
    setDone("");
    if (rows) runCheck(p, rows, hasBank);
  }

  function save() {
    if (!rows) return;
    start(async () => {
      const res = await savePayrollUpload(period, rows, hasBank, file);
      if (res.ok) {
        setDone(
          `Saved the ${monthLabel(res.period)} payroll for ${rows.length} staff.` +
            (res.bankSaved != null ? ` Bank details saved for ${res.bankSaved}.` : ""),
        );
        setCheck(null);
        setRows(null);
      } else {
        setProblems([res.error]);
      }
    });
  }

  const ok = check && check.ok ? check : null;
  return (
    <div className="mt-4 space-y-4">
      <Card>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <Label className="grid content-start justify-items-start gap-1 leading-normal font-normal">
            <span className="text-muted-foreground">Payroll month</span>
            <Input type="month" value={period} onChange={(e) => onPeriod(e.target.value)} className="w-48" />
          </Label>
          <Label className="grid content-start justify-items-stretch gap-1 leading-normal font-normal">
            <span className="text-muted-foreground">Payroll file (Excel .xlsx or .csv; the first sheet is read)</span>
            <Input type="file" accept={SHEET_ACCEPT} onChange={(e) => onPick(e.target.files?.[0])} />
          </Label>
        </CardContent>
      </Card>

      {/* once the checked summary is up, the same line sits under its Save button instead */}
      {pending && !(ok && rows && read) ? <LoadingStatus kind="work" text="Working…" /> : null}
      {problems.length ? (
        <Alert variant="error">
          <AlertDescription className="text-inherit">
            <p className="font-medium">Not saved. Fix the file and choose it again:</p>
            <ul className="mt-1 list-disc pl-5">
              {problems.map((p, i) => <li key={i}>{p}</li>)}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}
      {check && !check.ok ? <Alert variant="error"><AlertDescription className="text-inherit">{check.error}</AlertDescription></Alert> : null}
      {done ? (
        <Alert variant="success">
          <AlertDescription className="text-inherit">
            {done} <Link href="/hr" className="underline">Open HR</Link>
          </AlertDescription>
        </Alert>
      ) : null}

      {ok && rows && read ? (
        <Card>
          <CardContent>
            <p className="font-medium">Checked: {file} for {monthLabel(period)}</p>
            <ul className="mt-2 list-disc pl-5 text-muted-foreground">
              <li>
                {num.format(ok.summary.headcount)} staff · gross Rs {num.format(ok.summary.gross)} · net Rs {num.format(ok.summary.net)} · deductions Rs {num.format(ok.summary.deductions)} · overtime Rs {num.format(ok.summary.overtime)}
              </li>
              <li>{ok.summary.branches} branches, {ok.summary.departments} departments</li>
              {ok.summary.prevPeriod ? (
                <li>
                  Against {monthLabel(ok.summary.prevPeriod)}: {ok.summary.joined} not on that cycle, {ok.summary.notOnFile} from that cycle not on this file
                </li>
              ) : null}
              <li>Columns read: {read.found.join(", ")}</li>
              {read.ignored.length ? <li>Columns not used: {read.ignored.join(", ")}</li> : null}
              {read.dropped.length ? <li>Left on this computer, never sent: {read.dropped.join(", ")}</li> : null}
              {read.notes.map((n, i) => <li key={i}>{n}</li>)}
              <li>
                {ok.bank === "save"
                  ? `Bank details on ${ok.summary.withBank} rows: saved for this month, shown to the HR role only. They replace any bank details stored for ${monthLabel(period)}.`
                  : ok.bank === "not-hr"
                    ? "The file has bank details. They are saved only when someone with the HR role uploads, so they are left out."
                    : "No bank account column: the Payroll tab shows no bank details for this month."}
              </li>
            </ul>
            <p className={`mt-3 ${ok.replaces ? "text-amber-700" : "text-muted-foreground"}`}>
              {ok.replaces
                ? `${monthLabel(period)} is already saved. Saving replaces it.`
                : ok.latest && period < ok.latest
                  ? `This is older than the latest saved month (${monthLabel(ok.latest)}). It is saved, but HR keeps showing ${monthLabel(ok.latest)}.`
                  : "Saving makes this the month HR shows."}
            </p>
            <Button className="mt-3" onClick={save} disabled={pending}>
              {ok.replaces ? "Save and replace" : "Save"}
            </Button>
            {pending ? <LoadingStatus kind="work" text="Working…" className="mt-2" /> : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
