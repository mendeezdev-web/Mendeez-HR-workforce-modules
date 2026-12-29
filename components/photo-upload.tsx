"use client";

import { EDIT_PHOTO_MAX_SIDE, EDIT_PHOTO_MIN_BYTES } from "@/lib/constants";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import { toJpeg } from "@/components/studio/image";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

const MAX_SEND = 4 * 1024 * 1024;

/**
 * Picks one portrait photo and sends it to `action` (a route that takes the JPEG as its body). A JPEG of up to 4 MB is sent
 * exactly as it is; anything else is made into a JPEG first. The server checks everything again.
 */
export function PhotoUpload({ action, label, withNote = false }: { action: string; label: string; withNote?: boolean }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);

  async function send(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setSaid(null);
    try {
      if (file.size < EDIT_PHOTO_MIN_BYTES) throw new Error(`The photo is only ${Math.round(file.size / 1024)} KB. It must be at least ${EDIT_PHOTO_MIN_BYTES / 1024} KB. The old photo stays.`);
      let body: Blob = file;
      if (file.type !== "image/jpeg" || file.size > MAX_SEND) {
        body = (await toJpeg(file, EDIT_PHOTO_MAX_SIDE, 0.92).catch(() => {
          throw new Error("That file could not be read as a picture. The old photo stays.");
        })).blob;
      }
      const res = await fetch(`${action}${withNote && note.trim() ? `&note=${encodeURIComponent(note.trim())}` : ""}`, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body, credentials: "same-origin" });
      const answer = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok || !answer.ok) throw new Error(answer.error || "It took too long or did not arrive. Open the page again to see if the photo changed.");
      setSaid({ ok: true, text: answer.message || "Saved." });
      setNote("");
      router.refresh();
    } catch (e) {
      setSaid({ ok: false, text: e instanceof Error ? e.message : "The photo was not saved. The old photo stays." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-2">
      {withNote ? <Input value={note} maxLength={300} placeholder="What you changed (optional)" onChange={(e) => setNote(e.target.value)} disabled={busy} /> : null}
      <Label className="w-fit cursor-pointer leading-normal font-normal">
        <span className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
          {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : null}
          {busy ? "Saving, about half a minute…" : label}
        </span>
        <Input
          type="file"
          accept="image/*"
          className="sr-only size-px border-0 p-0"
          disabled={busy}
          onChange={(e) => {
            void send(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </Label>
      {said ? <p role="status" className={cn("text-sm", said.ok ? "text-emerald-700" : "text-red-700")}>{said.text}</p> : null}
    </div>
  );
}
