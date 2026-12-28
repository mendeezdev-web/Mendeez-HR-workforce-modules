"use client";

import { useRouter } from "next/navigation";
import { memo, useCallback, useRef, useState, useTransition } from "react";
import { shrink } from "@/components/cash-forms";
import { LoadingStatus } from "@/components/loading/loading-status";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addPettyPhotoAction, editPettySheetAction, submitPettyEntriesAction } from "@/lib/actions/petty-sheets";
import { EXPENSE_CATEGORIES, PETTY_SHEET_MAX_PHOTOS, PETTY_SHEET_MAX_ROWS, PETTY_SHEETS_PAGE, SHOPS } from "@/lib/constants";
import { sheetAmount, sheetPhotos } from "@/lib/petty-sheet";
import type { PettyDraftLine, PettySheetLine } from "@/lib/types";
import { rs } from "./shared";

type Row = PettyDraftLine & { key: string };
type Photo = { id: string; src: string };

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

const Entry = memo(function Entry({ row, n, photos, disabled, onChange, onRemove }: { row: Row; n: number; photos: string; disabled: boolean; onChange: (key: string, patch: Partial<Row>) => void; onRemove: (key: string) => void }) {
  return (
    <Card>
      <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex items-center gap-2 sm:col-span-2 xl:col-span-4">
          <p className="text-sm font-medium">Entry {n}</p>
          {photos ? <span className="text-xs text-muted-foreground">{photos}</span> : null}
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
 * Type one entry or many, add bill photos, and send them. With `sheet`, corrects a sheet that is already sent. With
 * `picture`, starts with no empty entry: the photos make them.
 */
export function PettyEditor({ today, sheet, picture = false }: { today: string; picture?: boolean; sheet?: { id: string; seen: number; lines: PettySheetLine[] } }) {
  const router = useRouter();
  const newId = useRef("");
  const [rows, setRows] = useState<Row[]>(() =>
    sheet
      ? sheet.lines.map((l, i) => ({ key: `r${i}`, date: l.date, branch: l.branch, category: l.category, description: l.description, voucher: l.voucher, amount: String(l.amount), requested_by: l.requested_by, remarks: l.remarks, photos: l.photos || [] }))
      : picture ? [] : [blank("r0", today)],
  );
  const [photos, setPhotos] = useState<Photo[]>(() => (sheet ? sheetPhotos(sheet.lines).map((p) => ({ id: p.id, src: `${PETTY_SHEETS_PAGE}/${sheet.id}/photo/${p.id}` })) : []));
  const [read, setRead] = useState(!sheet);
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

  async function addPhotos(files: File[]) {
    setNotes([]);
    setProblems([]);
    const said: string[] = [];
    const room = PETTY_SHEET_MAX_PHOTOS - photos.length;
    if (files.length > room) said.push(`A sheet may hold ${PETTY_SHEET_MAX_PHOTOS} photos. Only the first ${room} were taken.`);
    const take = files.slice(0, room);
    for (const [i, file] of take.entries()) {
      setWorking(`${read ? "Reading" : "Saving"} photo ${i + 1} of ${take.length}…`);
      try {
        const small = await shrink(file);
        const data = new FormData();
        data.set("photo", small);
        if (read) data.set("read", "1");
        const res = await addPettyPhotoAction(data);
        if ("error" in res) {
          said.push(`${file.name}: ${res.error}`);
          continue;
        }
        setPhotos((list) => [...list, { id: res.id, src: URL.createObjectURL(small) }]);
        if (res.lines.length) {
          const found = res.lines.map((l) => ({ ...l, key: crypto.randomUUID(), photos: [res.id] }));
          setRows((list) => [...list.filter((r) => !untouched(r)), ...found]);
          said.push(`${file.name}: ${found.length} ${found.length === 1 ? "entry" : "entries"} filled in. Check every box against the bill.`);
        } else {
          // with a single entry there is only one it can belong to; with none, one is opened for it
          const empty = blank(crypto.randomUUID(), today);
          setRows((list) => (list.length > 1 ? list : [{ ...(list[0] || empty), photos: [...(list[0]?.photos || []), res.id] }]));
          if (read) said.push(`${file.name}: ${res.unread ? "the photo could not be read just now" : "no expense could be read from it"}. The photo is kept: type its entry below, and check the entry is ticked under the photo.`);
        }
      } catch {
        said.push(`${file.name}: the photo could not be opened or sent. Try it again.`);
      }
    }
    setNotes(said);
    setWorking("");
  }

  const linked = (id: string, key: string, on: boolean) => setRows((list) => list.map((r) => (r.key === key ? { ...r, photos: on ? [...r.photos, id] : r.photos.filter((p) => p !== id) } : r)));

  function dropPhoto(id: string) {
    setPhotos((list) => list.filter((p) => p.id !== id));
    setRows((list) => list.map((r) => (r.photos.includes(id) ? { ...r, photos: r.photos.filter((p) => p !== id) } : r)));
  }

  function send() {
    const kept = rows.filter((r) => !untouched(r));
    const loose = photos.flatMap((p, i) => (kept.some((r) => r.photos.includes(p.id)) ? [] : [`Photo ${i + 1} is not linked to any entry. Tick its entries, or remove the photo.`]));
    if (!kept.length) return setProblems([sheet ? "A sheet needs at least one entry. To remove them all, go back and delete the whole sheet." : "Add at least one entry."]);
    setRows(kept);
    setNotes([]);
    if (loose.length) return setProblems(loose);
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

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{picture ? "Choose one or more pictures of the bills" : "Bill photos (optional)"}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <Input
            type="file"
            accept="image/*"
            multiple
            aria-label="Add bill photos"
            disabled={busy}
            className="max-w-md"
            onChange={(e) => {
              const files = [...(e.target.files || [])];
              e.target.value = "";
              if (files.length) void addPhotos(files);
            }}
          />
          <Label className="font-normal">
            <Checkbox checked={read} onCheckedChange={(on) => setRead(on === true)} disabled={busy} />
            Read the bills and fill in new entries (the photo is sent to Google Gemini)
          </Label>
          {working ? <LoadingStatus kind="work" text={working} /> : null}
          {notes.length ? <Alert><AlertDescription className="text-inherit"><ul className="list-disc pl-5">{notes.map((n, i) => <li key={i}>{n}</li>)}</ul></AlertDescription></Alert> : null}
          {photos.length ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {photos.map((p, i) => (
                <div key={p.id} className="grid content-start gap-2 rounded-lg border p-2 text-sm">
                  <a href={p.src} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element -- a private photo behind the sign-in, or one just picked */}
                    <img src={p.src} alt={`Photo ${i + 1}`} loading="lazy" className="h-40 w-full object-contain" />
                  </a>
                  <div className="flex items-center justify-between">
                    <span className="font-medium">Photo {i + 1} belongs to:</span>
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => dropPhoto(p.id)} aria-label={`Remove photo ${i + 1}`}>Remove</Button>
                  </div>
                  <div className={`grid gap-1.5 ${rows.length > 5 ? "max-h-36 overflow-y-auto p-1" : ""}`}>
                    {rows.map((r, n) => (
                      <Label key={r.key} className="font-normal">
                        <Checkbox checked={r.photos.includes(p.id)} onCheckedChange={(on) => linked(p.id, r.key, on === true)} disabled={busy} />
                        Entry {n + 1}{r.description ? `: ${r.description.slice(0, 40)}` : ""}
                      </Label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {rows.map((r, i) => (
        <Entry key={r.key} row={r} n={i + 1} photos={photos.flatMap((p, n) => (r.photos.includes(p.id) ? [`Photo ${n + 1}`] : [])).join(", ")} disabled={busy} onChange={change} onRemove={remove} />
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
