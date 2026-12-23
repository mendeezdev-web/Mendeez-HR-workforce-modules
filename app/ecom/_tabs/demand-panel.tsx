"use client";

import type { DemandLine } from "@/lib/types";
import { useState, useTransition } from "react";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { addDemandLine } from "./actions";
import { csvRow } from "@/lib/services/csv";

const num = new Intl.NumberFormat("en-PK");

// The demand list lives in this browser tab only, as on the legacy page. Lookups go to the server action.
export function DemandPanel() {
  const [list, setList] = useState<DemandLine[]>([]);
  const [barcode, setBarcode] = useState("");
  const [pieces, setPieces] = useState("");
  const [message, setMessage] = useState("");
  const [ok, setOk] = useState(true);
  const [pending, startTransition] = useTransition();

  const groups = new Map<string, DemandLine[]>();
  for (const line of list) groups.set(line.barcode, [...(groups.get(line.barcode) || []), line]);
  const preview = [...list].sort((a, b) => a.ord - b.ord || a.barcode.localeCompare(b.barcode));

  function add(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await addDemandLine(list, barcode, pieces);
      setList(res.list);
      setOk(res.ok);
      setMessage(res.message);
      if (res.ok) {
        setBarcode("");
        setPieces("");
      }
    });
  }

  function removeBarcode(bc: string) {
    setList((rows) => rows.filter((row) => row.barcode !== bc));
  }

  function clearAll() {
    setList([]);
    setMessage("");
  }

  function downloadCsv() {
    if (!list.length) {
      setOk(false);
      setMessage("Add items first.");
      return;
    }
    const head = ["Barcode", "Product Name", "Size", "Location", "Demand Qty", "Stock Qty"];
    const body: (string | number)[][] = [];
    let last = "";
    for (const line of preview) {
      if (last && last !== line.locationName) body.push(["", "", "", "", "", ""]);
      body.push([line.barcode, line.productName, line.size, line.locationName, line.demandQty, line.balanceQty]);
      last = line.locationName;
    }
    // the shared writer, so a product name that starts with = + - @ opens as text, not as a formula
    const text = "\uFEFF" + [head, ...body].map(csvRow).join("\r\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `Mendeez_Demand_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setOk(true);
    setMessage("Downloaded as a CSV file (opens in Excel).");
  }

  return (
    <section className="mt-8">
      <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Demand generator</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Keeps one piece in every outlet. Fills from the outlet with the most stock first. The list is kept in this tab; reloading clears it.
      </p>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <Card>
          <CardContent className="grid gap-3">
            <p className="text-sm font-medium">Enter a barcode</p>
            <form onSubmit={add} className="flex flex-wrap items-center gap-2">
              <Input
                name="barcode"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="Barcode"
                className="h-9 w-48"
                autoComplete="off"
              />
              <Input
                name="pieces"
                type="number"
                min={1}
                value={pieces}
                onChange={(e) => setPieces(e.target.value)}
                placeholder="Pieces"
                className="h-9 w-24"
              />
              <Button type="submit" size="sm" disabled={pending}>
                {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : null}
                {pending ? "Reading stock…" : "Add"}
              </Button>
            </form>
            <p className="text-xs text-muted-foreground">Demand list ({num.format(list.length)} lines)</p>
            <div className="grid max-h-80 gap-2 overflow-y-auto">
              {groups.size === 0 ? <p className="text-sm text-muted-foreground">No items added yet.</p> : null}
              {[...groups.entries()].map(([bc, lines]) => (
                <div key={bc} className="rounded-lg bg-muted/40 p-3 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs">{bc}</span>
                    <Button variant="link" size="xs" onClick={() => removeBarcode(bc)} className="h-auto px-1 font-normal text-muted-foreground underline">Remove</Button>
                  </div>
                  {lines.map((line, i) => (
                    <div key={i} className="mt-1 flex justify-between text-xs text-muted-foreground">
                      <span>{line.locationShort}</span>
                      <span>Demand {num.format(line.demandQty)} of stock {num.format(line.balanceQty)}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="py-0">
          <CardContent className="px-0">
            <p className="px-4 py-3 text-sm font-medium">Demand preview</p>
            <div className="max-h-96 overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Barcode</TableHead>
                    <TableHead>Product</TableHead>
                    <TableHead>Size</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead className="text-right">Demand</TableHead>
                    <TableHead className="text-right">Stock</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {preview.map((line, i) => (
                    <TableRow key={i}>
                      <TableCell className="font-mono text-xs">{line.barcode}</TableCell>
                      <TableCell className="max-w-[180px] truncate">{line.productName}</TableCell>
                      <TableCell>{line.size}</TableCell>
                      <TableCell>{line.locationName}</TableCell>
                      <TableCell className="text-right tabular-nums font-medium">{num.format(line.demandQty)}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">{num.format(line.balanceQty)}</TableCell>
                    </TableRow>
                  ))}
                  {preview.length === 0 ? (
                    <TableRow><TableCell colSpan={6} className="text-muted-foreground">No items yet.</TableCell></TableRow>
                  ) : null}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" onClick={downloadCsv}>Download demand sheet</Button>
        <Button type="button" size="sm" variant="outline" onClick={clearAll}>Clear all</Button>
        {message ? <span className={`text-sm ${ok ? "text-emerald-700" : "text-red-700"}`}>{message}</span> : null}
      </div>
    </section>
  );
}
