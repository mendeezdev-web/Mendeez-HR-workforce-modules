"use client";

import { PAYROLL_UPLOAD_BOX } from "@/lib/constants";
import type { PayrollCheck, PayrollRow } from "@/lib/types";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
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
      <div className={`${PAYROLL_UPLOAD_BOX} grid gap-3 sm:grid-cols-2`}>
        <label className="flex flex-col gap-1">
          <span className="text-muted-foreground">Payroll month</span>
          <input type="month" value={period} onChange={(e) => onPeriod(e.target.value)} className="h-9 w-48 rounded-md border bg-background px-2" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-muted-foreground">Payroll file (Excel .xlsx or .csv; the first sheet is read)</span>
          <input type="file" accept={SHEET_ACCEPT} onChange={(e) => onPick(e.target.files?.[0])} className="text-sm" />
        </label>
      </div>

      {pending ? <p className="text-sm text-muted-foreground">Working…</p> : null}
      {problems.length ? (
        <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          <p className="font-medium">Not saved. Fix the file and choose it again:</p>
          <ul className="mt-1 list-disc pl-5">
            {problems.map((p, i) => <li key={i}>{p}</li>)}
          </ul>
        </div>
      ) : null}
      {check && !check.ok ? <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{check.error}</p> : null}
      {done ? (
        <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {done} <Link href="/hr" className="underline">Open HR</Link>
        </p>
      ) : null}

      {ok && rows && read ? (
        <div className={PAYROLL_UPLOAD_BOX}>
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
        </div>
      ) : null}
    </div>
  );
}
