"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { shrink } from "@/components/cash-forms";
import { LoadingStatus } from "@/components/loading/loading-status";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { readChequeAction, saveChequeAction, setChequeClearedAction } from "@/lib/actions/cheques";
import { CHEQUE_VENDOR_MAX } from "@/lib/constants";
import type { Cheque } from "@/lib/types";

const BLANK = { issue_date: "", vendor: "", amount: "" };
const OFFLINE = "No answer from the server. Check the connection and try again.";

/** Add a cheque, or correct one (`cheque`). A photo fills the boxes in; nothing is saved until Save is pressed. */
export function ChequeForm({ cheque, onSaved }: { cheque?: Cheque; onSaved?: () => void }) {
  const router = useRouter();
  const newId = useRef("");
  const picker = useRef<HTMLInputElement>(null);
  const [values, setValues] = useState(cheque ? { issue_date: cheque.issue_date, vendor: cheque.vendor, amount: String(cheque.amount) } : BLANK);
  const [photo, setPhoto] = useState<File | null>(null);
  const [note, setNote] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [reading, startReading] = useTransition();
  const [saving, startSaving] = useTransition();
  const busy = reading || saving;
  const key = cheque?.id ?? "new";

  function pick(file: File | undefined) {
    setPhoto(null);
    setNote(null);
    if (!file) return;
    startReading(async () => {
      let small: File;
      try {
        small = await shrink(file);
      } catch {
        if (picker.current) picker.current.value = "";
        return setNote({ kind: "error", text: "That photo could not be opened. Take it again, or type the details." });
      }
      setPhoto(small);
      try {
        const data = new FormData();
        data.set("photo", small);
        const res = await readChequeAction(data);
        if ("error" in res) return setNote({ kind: "error", text: res.error });
        const { read } = res;
        // a new photo replaces what an earlier one filled in on a new cheque; on an edit, an unread box keeps its value
        setValues((v) => (cheque ? { issue_date: read.issue_date || v.issue_date, vendor: read.vendor || v.vendor, amount: read.amount || v.amount } : read));
        const missed = [!read.issue_date && "issue date", !read.vendor && "vendor name", !read.amount && "amount"].filter(Boolean);
        setNote(missed.length
          ? { kind: "error", text: `Could not read the ${missed.join(", ")}. Type it in, and check the rest against the cheque.` }
          : { kind: "success", text: "Filled in from the photo. Check every box against the cheque, then save." });
      } catch {
        setNote({ kind: "error", text: OFFLINE });
      }
    });
  }

  function save(event: FormEvent) {
    event.preventDefault();
    setNote(null);
    startSaving(async () => {
      newId.current ||= crypto.randomUUID();
      const data = new FormData();
      data.set("mode", cheque ? "edit" : "add");
      data.set("id", cheque?.id ?? newId.current);
      for (const [name, value] of Object.entries(values)) data.set(name, value);
      if (photo) data.set("photo", photo);
      try {
        const res = await saveChequeAction(data);
        if (res.error) return setNote({ kind: "error", text: res.error });
      } catch {
        return setNote({ kind: "error", text: OFFLINE });
      }
      if (!cheque) {
        newId.current = "";
        setValues(BLANK);
        setPhoto(null);
        if (picker.current) picker.current.value = "";
        setNote({ kind: "success", text: "Cheque saved as Not Cleared." });
      }
      router.refresh();
      onSaved?.();
    });
  }

  const field = (name: keyof typeof BLANK) => ({
    id: `${name}-${key}`,
    value: values[name],
    disabled: busy,
    required: true,
    onChange: (e: { target: { value: string } }) => setValues((v) => ({ ...v, [name]: e.target.value })),
  });

  return (
    <form onSubmit={save} className="grid gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor={`photo-${key}`}>Cheque photo (optional, fills in the details)</Label>
        <Input ref={picker} id={`photo-${key}`} type="file" accept="image/*" disabled={busy} onChange={(e) => pick(e.target.files?.[0])} className="max-w-md" />
      </div>
      {reading ? <LoadingStatus kind="work" text="Reading the cheque…" /> : null}
      <div className={cheque ? "grid gap-3" : "grid gap-3 sm:grid-cols-3"}>
        <div className="grid gap-1.5">
          <Label htmlFor={`issue_date-${key}`}>Cheque issue date</Label>
          <Input type="date" {...field("issue_date")} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`vendor-${key}`}>Vendor name</Label>
          <Input maxLength={CHEQUE_VENDOR_MAX} autoComplete="off" {...field("vendor")} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`amount-${key}`}>Cheque amount (Rs)</Label>
          <Input inputMode="decimal" autoComplete="off" {...field("amount")} />
        </div>
      </div>
      {note ? <Alert variant={note.kind}><AlertDescription className="text-inherit">{note.text}</AlertDescription></Alert> : null}
      <div>
        <Button type="submit" disabled={busy}>{saving ? "Saving…" : cheque ? "Save changes" : "Save cheque"}</Button>
      </div>
    </form>
  );
}

/** The buttons on one row: switch the clearance status, and correct the entry. */
export function ChequeActions({ cheque }: { cheque: Cheque }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function toggle() {
    setError("");
    start(async () => {
      try {
        const res = await setChequeClearedAction(cheque.id, !cheque.cleared);
        if (res.error) return setError(res.error);
        router.refresh();
      } catch {
        setError(OFFLINE);
      }
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant={cheque.cleared ? "outline" : "default"} disabled={pending} onClick={toggle}>
        {pending ? "Saving…" : cheque.cleared ? "Mark Not Cleared" : "Mark Cleared"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger render={<Button size="sm" variant="outline" />}>Edit</DialogTrigger>
        <DialogContent>
          <DialogHeader><DialogTitle>Edit cheque</DialogTitle></DialogHeader>
          <ChequeForm cheque={cheque} onSaved={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
      {error ? <p role="alert" className="w-full text-xs text-red-700">{error}</p> : null}
    </div>
  );
}
