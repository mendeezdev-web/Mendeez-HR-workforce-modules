import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PETTY_SHEET_COLUMNS } from "@/lib/constants";
import { sheetPhotos } from "@/lib/petty-sheet";
import type { PettySheetLine } from "@/lib/types";
import { rs } from "./shared";

/** A sheet's lines in the template's columns, with the total under Amount. Used by the preview and the sheet's page. */
export function SheetLines({ lines, total }: { lines: PettySheetLine[]; total: number }) {
  const photos = sheetPhotos(lines).map((p) => p.id);
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {PETTY_SHEET_COLUMNS.map((c) => <TableHead key={c.key} className={c.key === "amount" ? "text-right" : undefined}>{c.label}</TableHead>)}
          {photos.length ? <TableHead>Photos</TableHead> : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {lines.map((l, i) => (
          <TableRow key={i}>
            <TableCell className="tabular-nums">{l.sr}</TableCell>
            <TableCell className="whitespace-nowrap">{l.date}</TableCell>
            <TableCell>{l.branch}</TableCell>
            <TableCell>{l.category}</TableCell>
            <TableCell className="min-w-56 whitespace-normal">{l.description}</TableCell>
            <TableCell>{l.voucher}</TableCell>
            <TableCell className="text-right tabular-nums">{rs(l.amount)}</TableCell>
            <TableCell>{l.requested_by}</TableCell>
            <TableCell className="whitespace-normal">{l.remarks}</TableCell>
            {photos.length ? (
              <TableCell>
                {l.photos?.map((id) => <a key={id} href={`#photo-${id}`} className="mr-2 whitespace-nowrap underline">Photo {photos.indexOf(id) + 1}</a>)}
              </TableCell>
            ) : null}
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell colSpan={6} className="font-medium">Total requested</TableCell>
          <TableCell className="text-right font-semibold tabular-nums">{rs(total)}</TableCell>
          <TableCell colSpan={photos.length ? 3 : 2} />
        </TableRow>
      </TableFooter>
    </Table>
  );
}
