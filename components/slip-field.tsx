"use client";

import { CASH_FORMS_MAX_BYTES, CASH_FORMS_MAX_SIDE } from "@/lib/constants";
import { useState, type ChangeEvent } from "react";
import { LoaderCircle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Shrinks a picture and encodes it as JPEG, lowering the quality and then the size until it fits in `maxBytes`. */
export async function shrink(file: File, maxBytes = CASH_FORMS_MAX_BYTES): Promise<File> {
  const bitmap = await createImageBitmap(file);
  try {
    for (const side of [CASH_FORMS_MAX_SIDE, 1200, 900]) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no canvas");
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.85, 0.7, 0.55, 0.4]) {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
        if (blob && blob.size <= maxBytes) return new File([blob], "slip.jpg", { type: "image/jpeg" });
      }
    }
  } finally {
    bitmap.close();
  }
  throw new Error("too large");
}

/**
 * Photo of a slip or a bill. The picture is shrunk on the phone and put back into the same file field, so it is sent
 * with the form. When it cannot be read the field is cleared and the shop is told, rather than saving a broken picture.
 */
export function SlipField({ label, required = false, name = "slip", maxBytes }: { label: string; required?: boolean; name?: string; maxBytes?: number }) {
  const [state, setState] = useState<"" | "busy" | "ready" | "failed">("");
  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return setState("");
    setState("busy");
    try {
      const small = await shrink(file, maxBytes);
      const list = new DataTransfer();
      list.items.add(small);
      input.files = list.files;
      setState("ready");
    } catch {
      input.value = "";
      setState("failed");
    }
  }
  return (
    <Label className="flex-col items-stretch gap-1 leading-normal font-normal">
      {label}
      <Input name={name} type="file" accept="image/*" required={required} onChange={pick} />
      {state === "busy" ? (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
          Preparing the photo…
        </span>
      ) : null}
      {state === "failed" ? <span className="text-xs text-red-700">That photo could not be read. Take it again{required ? "" : ", or save without it"}.</span> : null}
      {required && state !== "ready" ? <span className="text-xs text-muted-foreground">A photo is required. The entry is not saved without it.</span> : null}
    </Label>
  );
}
