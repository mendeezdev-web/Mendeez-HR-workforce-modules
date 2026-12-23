"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { LoadingStatus } from "@/components/loading/loading-status";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { checkPettySheetAction, submitPettySheetAction } from "@/lib/actions/petty-sheets";
import { PETTY_SHEET_MAX_BYTES, PETTY_SHEETS_PAGE } from "@/lib/constants";
import type { PettySheetCheck } from "@/lib/types";
import { SheetLines } from "../lines";
import { rs } from "../shared";

/** Choose the file, see what it says, then send it. The server reads the file both times; nothing is saved until Send. */
export function PettySheetUpload({ replaces }: { replaces: string }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [check, setCheck] = useState<PettySheetCheck | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const body = (f: File) => {
    const data = new FormData();
    data.set("file", f);
    data.set("replaces", replaces);
    return data;
  };

  function pick(f: File | undefined) {
    setCheck(null);
    setError("");
    setFile(f || null);
    if (!f) return;
    if (f.size > PETTY_SHEET_MAX_BYTES) return setError(`The file is larger than ${PETTY_SHEET_MAX_BYTES / 1000} KB. Remove pictures or extra sheets, or split it.`);
    start(async () => {
      try {
        setCheck(await checkPettySheetAction(body(f)));
      } catch {
        setError("The file could not be sent. Check the connection and choose it again.");
      }
    });
  }

  function send() {
    if (!file) return;
    start(async () => {
      try {
        const res = await submitPettySheetAction(body(file));
        if ("error" in res) setError(res.error);
        else router.push(`${PETTY_SHEETS_PAGE}/${res.id}?ok=sent`);
      } catch {
        setError("The sheet could not be sent. Check the list before trying again.");
      }
    });
  }

  return (
    <div className="mt-4 space-y-4">
      <Card>
        <CardContent className="grid gap-1.5">
          <Label htmlFor="petty-file">Excel file (.xlsx or .xls; the first sheet is read)</Label>
          <Input id="petty-file" type="file" accept=".xlsx,.xls" disabled={pending} onChange={(e) => pick(e.target.files?.[0])} className="max-w-md" />
        </CardContent>
      </Card>

      {pending ? <LoadingStatus kind="work" text="Working…" /> : null}
      {error ? <Alert variant="error"><AlertDescription className="text-inherit">{error}</AlertDescription></Alert> : null}
      {check?.problems.length ? (
        <Alert variant="error">
          <AlertDescription className="text-inherit">
            <p className="font-medium">Not sent. Fix these in Excel, save, and choose the file again:</p>
            <ul className="mt-1 list-disc pl-5">
              {check.problems.slice(0, 40).map((p, i) => <li key={i}>{p}</li>)}
            </ul>
            {check.problems.length > 40 ? <p className="mt-1">…and {check.problems.length - 40} more.</p> : null}
          </AlertDescription>
        </Alert>
      ) : null}

      {check?.lines.length ? (
        <>
          <p className="text-sm font-medium">Preview: {check.lines.length} {check.lines.length === 1 ? "line" : "lines"}, total {rs(check.total)}</p>
          <SheetLines lines={check.lines} total={check.total} />
          {check.ok ? <Button onClick={send} disabled={pending}>Submit for approval</Button> : null}
        </>
      ) : null}
    </div>
  );
}
