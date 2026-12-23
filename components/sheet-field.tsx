"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

// The product sheet, either pasted into the box or loaded from a CSV file. The file is read in the browser and its
// text goes into the same textarea the form submits, so the server check is the same for both. The server still
// refuses more than 40 rows.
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
    setNote(`${file.name}: ${dataRows} data row${dataRows === 1 ? "" : "s"} under the header.${dataRows > 39 ? " Too many: the check allows 40 rows including the header." : ""}`);
  }

  return (
    <>
      <Label htmlFor="sheet" className="leading-normal">Sheet (CSV with the header row, up to 40 rows)</Label>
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
