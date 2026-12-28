// The petty cash PDF: each sheet's entries in a table, then the bill photos of an older sheet that has them. The caller supplies the photos and the
// drawing of text the built-in PDF font has no letters for, so this runs in the browser and in a test alike.
import { PETTY_SHEET_COLUMNS } from "@/lib/constants";
import { pettyTotals, sheetPhotos } from "@/lib/petty-sheet";
import type { PettySheet, PettySheetStatus } from "@/lib/types";

/** A PNG data URL and its height in mm. */
export type TextImage = { data: string; height: number };

const LABEL: Record<PettySheetStatus, string> = { waiting: "Waiting for approval", approved: "Approved", rejected: "Rejected", returned: "Sent back for correction", replaced: "Replaced by a correction", deleted: "Deleted" };

const rs = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" });
const plain = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/\u2026/g, "...");
const foreign = (s: string) => /[^\u0000-\u00ff]/.test(s);

// mm; A4 on its side, 10 mm margins
const WIDTHS = { sr: 10, date: 20, branch: 34, category: 32, description: 54, voucher: 30, amount: 26, requested_by: 30, remarks: 27 };
const LEFT = 10;
const FULL = 277;
const BOTTOM = 200;

export async function pettyPdf(input: {
  sheets: PettySheet[];
  month: string;
  photo: (sheet: string, id: string) => Promise<Uint8Array | null>;
  textImage: (text: string, width: number, size: number) => TextImage;
}) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });
  let y = 14;
  let missing = 0;

  const line = (text: string, size: number, bold = false) => {
    const s = plain(text);
    if (foreign(s)) {
      const im = input.textImage(s, FULL, size);
      if (y + im.height > BOTTOM) next();
      doc.addImage(im.data, "PNG", LEFT, y - 4, FULL, im.height);
      y += im.height + 1;
      return;
    }
    doc.setFont("helvetica", bold ? "bold" : "normal").setFontSize(size);
    for (const part of doc.splitTextToSize(s, FULL) as string[]) {
      if (y > BOTTOM) next();
      doc.text(part, LEFT, y);
      y += size * 0.5;
    }
  };
  const next = () => {
    doc.addPage();
    y = 14;
  };

  line(`Petty cash${input.month ? `, sheets sent in ${input.month}` : ""}`, 15, true);
  if (input.sheets.length !== 1) {
    const { all } = pettyTotals(input.sheets);
    line(`${input.sheets.length} sheets. Requested Rs ${rs(all.requested)}, approved Rs ${rs(all.approved)}, pending Rs ${rs(all.pending)}, rejected Rs ${rs(all.rejected)}${all.returned ? `, sent back Rs ${rs(all.returned)}` : ""}.`, 10);
  }

  for (const s of input.sheets) {
    y += 4;
    if (y > BOTTOM - 40) next();
    line(`${s.file_name} (${LABEL[s.status]})`, 12, true);
    line(`Sent by ${s.by_name} on ${day(s.at)}${s.decided_at ? `. ${LABEL[s.status]} by ${s.decided_by_name} on ${day(s.decided_at)}` : ""}${s.note ? `. Remarks: ${s.note}` : ""}`, 9);
    const photos = sheetPhotos(s.lines);
    const images = new Map<string, TextImage>();
    autoTable(doc, {
      startY: y,
      margin: { left: LEFT, right: LEFT, top: 12, bottom: 12 },
      theme: "grid",
      styles: { fontSize: 8, cellPadding: 1.2, overflow: "linebreak", valign: "top" },
      headStyles: { fillColor: [40, 40, 40] },
      footStyles: { fillColor: [235, 235, 235], textColor: 20 },
      showFoot: "lastPage",
      columnStyles: Object.fromEntries([
        ...PETTY_SHEET_COLUMNS.map((c, i) => [i, { cellWidth: WIDTHS[c.key], halign: c.key === "amount" ? "right" : "left" }]),
        [PETTY_SHEET_COLUMNS.length, { cellWidth: 14 }],
      ]),
      head: [[...PETTY_SHEET_COLUMNS.map((c) => c.label), ...(photos.length ? ["Photos"] : [])]],
      body: s.lines.map((l) => [
        ...PETTY_SHEET_COLUMNS.map((c) => (c.key === "amount" ? rs(l.amount) : plain(String(l[c.key] ?? "")))),
        ...(photos.length ? [photos.flatMap((p, i) => (l.photos?.includes(p.id) ? [i + 1] : [])).join(", ")] : []),
      ]),
      foot: [["", "", "", "", "", "Total", { content: rs(s.total), styles: { halign: "right" } }, "", "", ...(photos.length ? [""] : [])]],
      didParseCell: ({ section, cell, column, row }) => {
        const raw = String(cell.raw ?? "");
        const key = PETTY_SHEET_COLUMNS[column.index]?.key;
        if (section !== "body" || !key || !foreign(raw)) return;
        const im = input.textImage(raw, WIDTHS[key] - 2.4, 8);
        images.set(`${row.index}:${column.index}`, im);
        cell.text = [];
        cell.styles.minCellHeight = im.height + 2.4;
      },
      didDrawCell: ({ section, cell, column, row }) => {
        const im = section === "body" ? images.get(`${row.index}:${column.index}`) : undefined;
        if (im) doc.addImage(im.data, "PNG", cell.x + 1.2, cell.y + 1.2, cell.width - 2.4, im.height);
      },
      rowPageBreak: "avoid",
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;

    // two photos side by side, each in a box of 134 x 84 mm
    for (let i = 0; i < photos.length; i++) {
      if (i % 2 === 0 && y + 90 > BOTTOM) next();
      const x = LEFT + (i % 2) * 140;
      const p = photos[i];
      doc.setFont("helvetica", "normal").setFontSize(9);
      doc.text(doc.splitTextToSize(`Photo ${i + 1}: ${p.entries.length === 1 ? "entry" : "entries"} ${p.entries.join(", ")}`, 134).slice(0, 2), x, y);
      const bytes = await input.photo(s.id, p.id);
      if (bytes) {
        const size = doc.getImageProperties(bytes);
        const scale = Math.min(134 / size.width, 80 / size.height);
        doc.addImage(bytes, "JPEG", x, y + 5, size.width * scale, size.height * scale);
      } else {
        missing++;
        doc.text("This photo could not be loaded.", x, y + 10);
      }
      if (i % 2 === 1 || i === photos.length - 1) y += 92;
    }
  }
  return { doc, missing };
}
