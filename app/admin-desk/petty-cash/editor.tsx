"use client";

import { useRouter } from "next/navigation";
import { memo, useCallback, useRef, useState, useTransition } from "react";
import { shrink } from "@/components/cash-forms";
import { LoadingStatus } from "@/components/loading/loading-status";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { editPettySheetAction, readPettyPictureAction, submitPettyEntriesAction } from "@/lib/actions/petty-sheets";
import { EXPENSE_CATEGORIES, PETTY_SHEET_MAX_ROWS, PETTY_SHEETS_PAGE, SHOPS } from "@/lib/constants";
import { sheetAmount } from "@/lib/petty-sheet";
import type { PettyDraftLine, PettySheetLine } from "@/lib/types";
import { rs } from "./shared";

type Row = PettyDraftLine & { key: string };

const FIELDS = [
  { key: "date", label: "Date", type: "date" },
  { key: "branch", label: "Branch / Department", list: "petty-branches" },
  { key: "category", label: "Expense category", list: "petty-categories" },
  { key: "voucher", label: "Voucher / bill number" },
  { key: "description", label: "Expense description", max: 300, wide: true },
  { key: "amount", label: "Amount (Rs)", mode: "decimal" },
  { key: "requested_by", label: "Requested by" },
  { key: "remarks", label: "Remarks (optional)", max: 300, wide: true },
] as const satisfies readonly { key: Exclude<keyof PettyDraftLine, "photos">; label: string; type?: string; list?: string; max?: number; mode?: "decimal"; wide?: boolean }[];

const blank = (key: string, date: string): Row => ({ key, date, branch: "", category: "", description: "", voucher: "", amount: "", requested_by: "", remarks: "", photos: [] });

/** Nothing of its own on it yet: the date, branch and name are carried over from the entry above. */
const untouched = (r: Row) => !r.category && !r.description && !r.voucher && !r.amount && !r.remarks && !r.photos.length;

const Entry = memo(function Entry({ row, n, disabled, onChange, onRemove }: { row: Row; n: number; disabled: boolean; onChange: (key: string, patch: Partial<Row>) => void; onRemove: (key: string) => void }) {
  return (
    <Card>
      <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex items-center gap-2 sm:col-span-2 xl:col-span-4">
          <p className="text-sm font-medium">Entry {n}</p>
          <Button type="button" size="sm" variant="outline" className="ml-auto" disabled={disabled} onClick={() => onRemove(row.key)} aria-label={`Delete entry ${n}`}>Delete</Button>
        </div>
        {FIELDS.map((f) => (
          <div key={f.key} className={`grid gap-1.5 ${"wide" in f ? "xl:col-span-2" : ""}`}>
            <Label htmlFor={`${f.key}-${row.key}`}>{f.label}</Label>
            <Input
              id={`${f.key}-${row.key}`}
              type={"type" in f ? f.type : "text"}
              list={"list" in f ? f.list : undefined}
              inputMode={"mode" in f ? f.mode : undefined}
              maxLength={"max" in f ? f.max : 80}
              autoComplete="off"
              disabled={disabled}
              value={row[f.key]}
              onChange={(e) => onChange(row.key, { [f.key]: e.target.value })}
            />
          </div>
        ))}
      </CardContent>
    </Card>
  );
});

/**
 * Type one entry or many and send them. With `sheet`, corrects a sheet that is already sent. With `picture`, the entries
 * are read from pictures of the bills instead, and checked here before they are sent.
 */
export function PettyEditor({ today, sheet, picture = false }: { today: string; picture?: boolean; sheet?: { id: string; seen: number; lines: PettySheetLine[] } }) {
  const router = useRouter();
  const newId = useRef("");
  const [rows, setRows] = useState<Row[]>(() =>
    sheet
      ? sheet.lines.map((l, i) => ({ key: `r${i}`, date: l.date, branch: l.branch, category: l.category, description: l.description, voucher: l.voucher, amount: String(l.amount), requested_by: l.requested_by, remarks: l.remarks, photos: l.photos || [] }))
      : picture ? [] : [blank("r0", today)],
  );
  const [pictures, setPictures] = useState<string[]>([]);
  const [working, setWorking] = useState("");
  const [notes, setNotes] = useState<string[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [saving, start] = useTransition();
  const busy = !!working || saving;

  const change = useCallback((key: string, patch: Partial<Row>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r))), []);
  const remove = useCallback((key: string) => setRows((list) => list.filter((r) => r.key !== key)), []);

  function add() {
    setRows((list) => {
      const last = list[list.length - 1];
      return [...list, { ...blank(crypto.randomUUID(), last?.date || today), branch: last?.branch || "", requested_by: last?.requested_by || "" }];
    });
  }

  /** Reads each picture into new entries. The picture itself is not saved; it stays on the screen to check against. */
  async function readPictures(files: File[]) {
    setNotes([]);
    setProblems([]);
    const said: string[] = [];
    for (const [i, file] of files.entries()) {
      setWorking(`Reading picture ${i + 1} of ${files.length}…`);
      try {
        const small = await shrink(file);
        const data = new FormData();
        data.set("photo", small);
        const res = await readPettyPictureAction(data);
        if ("error" in res) {
          said.push(`${file.name}: ${res.error}`);
          continue;
        }
        const src = URL.createObjectURL(small);
        setPictures((list) => [...list, src]);
        const found = res.lines.map((l) => ({ ...l, key: crypto.randomUUID() }));
        setRows((list) => [...list.filter((r) => !untouched(r)), ...found]);
        said.push(found.length ? `${file.name}: ${found.length} ${found.length === 1 ? "entry" : "entries"} filled in. Check every box against the bill.` : `${file.name}: no expense could be read from it. Try a clearer picture, or type the entry.`);
      } catch {
        said.push(`${file.name}: the picture could not be opened or sent. Try it again.`);
      }
    }
    setNotes(said);
    setWorking("");
  }

  function send() {
    const kept = rows.filter((r) => !untouched(r));
    if (!kept.length) return setProblems([sheet ? "A sheet needs at least one entry. To remove them all, go back and delete the whole sheet." : "Add at least one entry."]);
    setRows(kept);
    setNotes([]);
    setProblems([]);
    const entries: PettyDraftLine[] = kept.map((r) => ({ date: r.date, branch: r.branch, category: r.category, description: r.description, voucher: r.voucher, amount: r.amount, requested_by: r.requested_by, remarks: r.remarks, photos: r.photos }));
    start(async () => {
      try {
        newId.current ||= crypto.randomUUID().replaceAll("-", "").slice(0, 16);
        const res = sheet ? await editPettySheetAction(sheet.id, sheet.seen, entries) : await submitPettyEntriesAction(newId.current, entries);
        if ("problems" in res) setProblems(res.problems);
        else router.push(`${PETTY_SHEETS_PAGE}/${res.id}?ok=${sheet ? "edited" : "sent"}`);
      } catch {
        setProblems(["No answer from the server. Check the list of sheets before trying again."]);
      }
    });
  }

  const total = rows.reduce((a, r) => a + (sheetAmount(r.amount) || 0), 0);

  return (
    <div className="mt-4 space-y-4">
      <datalist id="petty-branches">{SHOPS.map((s) => <option key={s.code} value={s.name} />)}</datalist>
      <datalist id="petty-categories">{EXPENSE_CATEGORIES.map((c) => <option key={c.code} value={c.name} />)}</datalist>

      {picture ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Choose one or more pictures of the bills</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <Input
              type="file"
              accept="image/*"
              multiple
              aria-label="Pictures of the bills"
              disabled={busy}
              className="max-w-md"
              onChange={(e) => {
                const files = [...(e.target.files || [])];
                e.target.value = "";
                if (files.length) void readPictures(files);
              }}
            />
            <p className="text-sm text-muted-foreground">Google Gemini reads each picture and fills in the entries below: one for a single bill, several for a picture with several bills or a list. The pictures are not saved with the entries.</p>
            {working ? <LoadingStatus kind="work" text={working} /> : null}
            {notes.length ? <Alert><AlertDescription className="text-inherit"><ul className="list-disc pl-5">{notes.map((n, i) => <li key={i}>{n}</li>)}</ul></AlertDescription></Alert> : null}
            {pictures.length ? (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {pictures.map((src, i) => (
                  <a key={src} href={src} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element -- a picture just picked, only in this browser */}
                    <img src={src} alt={`Picture ${i + 1}, to check the entries against`} className="h-40 w-full rounded-lg border object-contain" />
                  </a>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {rows.map((r, i) => (
        <Entry key={r.key} row={r} n={i + 1} disabled={busy} onChange={change} onRemove={remove} />
      ))}

      {problems.length ? (
        <Alert variant="error">
          <AlertDescription className="text-inherit">
            <p className="font-medium">Not saved:</p>
            <ul className="mt-1 list-disc pl-5">{problems.slice(0, 40).map((p, i) => <li key={i}>{p}</li>)}</ul>
            {problems.length > 40 ? <p className="mt-1">…and {problems.length - 40} more.</p> : null}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" disabled={busy || rows.length >= PETTY_SHEET_MAX_ROWS} onClick={add}>Add another entry</Button>
        <Button type="button" disabled={busy} onClick={send}>{saving ? "Saving…" : sheet ? "Save and send for approval" : "Submit for approval"}</Button>
        <p className="text-sm font-medium">{rows.length} {rows.length === 1 ? "entry" : "entries"}, total {rs(total)}</p>
      </div>
    </div>
  );
}
