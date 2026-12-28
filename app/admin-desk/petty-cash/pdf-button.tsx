"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { PETTY_SHEETS_PAGE } from "@/lib/constants";
import { pettyPdf, type TextImage } from "@/lib/petty-pdf";
import type { PettySheet } from "@/lib/types";

const PX = 10; // canvas pixels per mm

/** Text the PDF's own font cannot show (Urdu, for one), drawn as a picture and wrapped to `width` mm. */
function textImage(text: string, width: number, size: number): TextImage {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const px = size * 0.3528 * PX;
  const font = `${px}px sans-serif`;
  ctx.font = font;
  const lines = [""];
  for (const word of text.split(" ")) {
    const next = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines[lines.length - 1] && ctx.measureText(next).width > width * PX) lines.push(word);
    else lines[lines.length - 1] = next;
  }
  const step = px * 1.6;
  canvas.width = Math.ceil(width * PX);
  canvas.height = Math.ceil(step * lines.length);
  ctx.font = font; // setting the size clears it
  ctx.textBaseline = "middle";
  lines.forEach((l, i) => ctx.fillText(l, 0, step * (i + 0.5), canvas.width));
  return { data: canvas.toDataURL("image/png"), height: canvas.height / PX };
}

/** Makes the PDF in the browser from the same sheets the Excel export gives, with the bill photos. */
export function PettyPdfButton({ query }: { query: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function make() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`${PETTY_SHEETS_PAGE}/export?format=json&${query}`);
      if (!res.ok) throw new Error("read");
      const { name, month, sheets } = (await res.json()) as { name: string; month: string; sheets: PettySheet[] };
      const { doc, missing } = await pettyPdf({
        sheets,
        month,
        textImage,
        photo: async (sheet, id) => {
          const got = await fetch(`${PETTY_SHEETS_PAGE}/${sheet}/photo/${id}`).catch(() => null);
          return got?.ok ? new Uint8Array(await got.arrayBuffer()) : null;
        },
      });
      doc.save(`${name}.pdf`);
      if (missing) setError(`The PDF was made, but ${missing} ${missing === 1 ? "photo" : "photos"} could not be loaded. Try again.`);
    } catch {
      setError("The PDF could not be made. Try again in a minute.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={make}>{busy ? "Making PDF…" : "PDF"}</Button>
      {error ? <span role="alert" className="text-xs text-red-700">{error}</span> : null}
    </>
  );
}
