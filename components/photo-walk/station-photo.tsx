"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const MAX_SIDE = 1280;   // px. The phone shrinks the picture before it is sent, so it stays well under the 4 MB cap and the database stays small.
const QUALITY = 0.85;

// Shrinks a picture to MAX_SIDE on its longer side and encodes it as JPEG.
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
  if (!blob) throw new Error("encode failed");
  return blob;
}

export function StationPhoto({ walkId, station, label }: { walkId: string; station: string; label: string }) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function onPick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setMessage("Sending…");
    try {
      const jpeg = await shrink(file);
      const res = await fetch(`/api/walk/photo?walk=${encodeURIComponent(walkId)}&station=${encodeURIComponent(station)}`, {
        method: "POST",
        headers: { "Content-Type": "image/jpeg" },
        body: jpeg,
        credentials: "same-origin",
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.ok) {
        setMessage("Photo saved for " + label + ".");
        router.refresh();
      } else {
        setMessage(body.error || "The photo did not save. Try again.");
      }
    } catch {
      setMessage("The photo could not be read. Take it again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
      <span className="rounded-md border px-3 py-1.5 hover:bg-muted">{busy ? "Sending…" : "Take photo"}</span>
      <input
        type="file"
        accept="image/jpeg"
        capture="environment"
        className="sr-only"
        disabled={busy}
        onChange={(e) => onPick(e.target.files?.[0])}
      />
      {message ? <span className="text-muted-foreground">{message}</span> : null}
    </label>
  );
}
