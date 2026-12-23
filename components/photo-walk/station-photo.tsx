"use client";

import { QUALITY, STATION_PHOTO_MAX_SIDE } from "@/lib/constants";
import type { SaveResult } from "@/lib/types";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "cn";

// Shrinks a picture to MAX_SIDE on its longer side and encodes it as JPEG.
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, STATION_PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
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
        setMessage(body.error || (res.status === 504 || res.status === 408 ? "The check took too long and the photo did not save. Take it again." : "The photo did not save. Try again."));
      }
    } catch {
      setMessage("The photo could not be read. Take it again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Label className="inline-flex cursor-pointer leading-normal font-normal">
      <span className={cn(buttonVariants({ variant: "outline" }), "px-3 font-normal")}>
        {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : null}
        {busy ? "Checking…" : "Take photo"}
      </span>
      <Input
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only size-px border-0 p-0"
        disabled={busy}
        onChange={(e) => onPick(e.target.files?.[0])}
      />
      {message ? <span className={message.startsWith("Photo ") || message === "Checking…" ? "text-muted-foreground" : "font-medium text-red-700"}>{message}</span> : null}
    </Label>
  );
}
