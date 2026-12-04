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

// A 16-character average-hash of the picture: 8x8 grey, each cell above the mean is 1. Two pictures of the same place
// on different days differ in few bits; the server compares it against earlier days (see DUP_BITS).
async function fingerprint(blob: Blob): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = 8;
    canvas.height = 8;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, 8, 8);
    bitmap.close();
    const px = ctx.getImageData(0, 0, 8, 8).data;
    const grey: number[] = [];
    for (let i = 0; i < 64; i++) grey.push(0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]);
    const mean = grey.reduce((a, b) => a + b, 0) / 64;
    const bits = grey.map((g) => (g >= mean ? "1" : "0")).join("");
    let hex = "";
    for (let i = 0; i < 64; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
    return hex;
  } catch {
    return null;
  }
}

type SaveResult = {
  ok?: boolean;
  error?: string;
  status?: "done" | "retake";
  forced?: boolean;
  retakesLeft?: number;
  reason?: string | null;
  aiError?: string | null;
};

// What the check said, in words the shop can act on.
function outcome(label: string, body: SaveResult): string {
  if (body.status === "retake") {
    const left = body.retakesLeft ?? 0;
    return `${body.reason ?? "Take it again."} Retakes left for ${label}: ${left}.`;
  }
  if (body.forced) return `Photo saved for ${label}, flagged for head office: ${body.reason ?? "the check was not happy with it"}.`;
  if (body.aiError) return `Photo saved for ${label}. The check did not run (${body.aiError}); head office will look at it.`;
  return `Photo accepted for ${label}.`;
}

export function StationPhoto({ walkId, station, label }: { walkId: string; station: string; label: string }) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function onPick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setMessage("Checking…");
    try {
      const jpeg = await shrink(file);
      const hash = await fingerprint(jpeg);
      const query = `walk=${encodeURIComponent(walkId)}&station=${encodeURIComponent(station)}${hash ? `&hash=${hash}` : ""}`;
      const res = await fetch(`/api/walk/photo?${query}`, {
        method: "POST",
        headers: { "Content-Type": "image/jpeg" },
        body: jpeg,
        credentials: "same-origin",
      });
      const body = (await res.json().catch(() => ({}))) as SaveResult;
      if (res.ok) {
        setMessage(outcome(label, body));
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
      <span className="rounded-md border px-3 py-1.5 hover:bg-muted">{busy ? "Checking…" : "Take photo"}</span>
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
