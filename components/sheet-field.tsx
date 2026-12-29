"use client";

import { useState } from "react";
import { PRODUCT_UPLOADER_MAX_ROWS } from "@/lib/constants";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

// The product sheet, either pasted into the box or loaded from a CSV file. The file is read in the browser and its
// text goes into the same textarea the form submits, so the server check is the same for both. The server still
// refuses more than PRODUCT_UPLOADER_MAX_ROWS.
export function SheetField({ defaultValue }: { defaultValue: string }) {
  const [text, setText] = useState(defaultValue);
  const [fileName, setFileName] = useState("");
  const [note, setNote] = useState("");

  async function onPick(file: File | undefined) {
    if (!file) return;
    const body = (await file.text()).replace(/^\uFEFF/, "");
    setText(body);
    setFileName(file.name);
    const lines = body.split(/\r?\n/).filter((l) => l.trim() !== "");
    const dataRows = Math.max(0, lines.length - 1);
    setNote(`${file.name}: ${dataRows} data row${dataRows === 1 ? "" : "s"} under the header.${dataRows > PRODUCT_UPLOADER_MAX_ROWS ? ` Too many: one check takes up to ${PRODUCT_UPLOADER_MAX_ROWS} rows. Split the sheet.` : ""}`);
  }

  return (
    <>
      <Label htmlFor="sheet" className="leading-normal">Sheet (CSV with the header row, up to {PRODUCT_UPLOADER_MAX_ROWS} rows)</Label>
      <Input type="file" accept=".csv,text/csv" className="w-auto text-sm" onChange={(e) => onPick(e.target.files?.[0])} />
      {fileName ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      <Textarea
        id="sheet"
        name="sheet"
        rows={8}
        className="field-sizing-fixed bg-background px-3 py-2 font-mono text-xs md:text-xs"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setFileName("");
        }}
      />
    </>
  );
}
