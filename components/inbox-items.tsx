"use client";

import type { WarehouseInboxItem } from "@/lib/types";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const num = new Intl.NumberFormat("en-PK");

/** The three kinds of advice, worst first, with the colour each is shown in (the fixed shades swap on a dark page, see globals.css). */
const VERDICTS = [
  { key: "Should not send", tone: "bg-red-50 text-red-700" },
  { key: "Check first", tone: "bg-amber-50 text-amber-700" },
  { key: "Looks okay", tone: "bg-emerald-50 text-emerald-700" },
] as const;

function toneOf(verdict: string) {
  return VERDICTS.find((v) => v.key === verdict)?.tone ?? "";
}

/** True when the warehouse and the other shops together hold less than what was asked, for any size. */
function isShort(item: WarehouseInboxItem) {
  return item.lines.some((line) => line.central + line.shops < line.qty);
}

/** How many designs show before "Show all" is pressed. */
const FIRST = 8;

/**
 * The designs of one stock request as a table the warehouse can filter: by advice, by "short", and by a search box.
 * Each size shows what was asked, what the shop holds now, and what can be sent.
 */
export function InboxItems({ id, items }: { id: number; items: WarehouseInboxItem[] }) {
  const [filter, setFilter] = useState("all");
  const [term, setTerm] = useState("");
  const [all, setAll] = useState(false);

  const short = items.filter(isShort).length;
  const needle = term.trim().toLowerCase();
  const shown = items.filter((item) => {
    if (filter === "short" ? !isShort(item) : filter !== "all" && item.verdict !== filter) return false;
    return !needle || `${item.name} ${item.design} ${item.colour} ${item.lines.map((line) => line.bc).join(" ")}`.toLowerCase().includes(needle);
  });
  const visible = all || needle || shown.length <= FIRST ? shown : shown.slice(0, FIRST);
  const filters = [
    { key: "all", label: "All", count: items.length },
    ...VERDICTS.map((v) => ({ key: v.key as string, label: v.key as string, count: items.filter((item) => item.verdict === v.key).length })),
    { key: "short", label: "Short of stock", count: short },
  ].filter((f) => f.key === "all" || f.count > 0);

  return (
    <div className="mt-3 grid gap-2">
      {items.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label={`Show designs of request ${id}`} className="flex flex-wrap gap-1.5">
            {filters.map((f) => (
              <Button
                key={f.key}
                type="button"
                variant={filter === f.key ? "default" : "outline"}
                size="xs"
                aria-pressed={filter === f.key}
                onClick={() => { setFilter(f.key); setAll(false); }}
                className="h-auto rounded-full px-2.5 py-1 font-normal"
              >
                {f.label} <span className="tabular-nums opacity-70">{num.format(f.count)}</span>
              </Button>
            ))}
          </div>
          {items.length > FIRST ? (
            <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Find a design, colour or barcode" aria-label={`Find a design in request ${id}`} className="h-8 w-56 text-xs" />
          ) : null}
        </div>
      ) : null}

      <Card className="py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Design</TableHead>
                <TableHead className="text-right">Asked</TableHead>
                <TableHead>Sizes: asked, at the shop, can send, barcode</TableHead>
                <TableHead>Advice</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((item, n) => (
                <TableRow key={`${item.design}-${item.colour}-${n}`} className="align-top">
                  <TableCell className="whitespace-normal">
                    <p className="font-medium">{item.name}</p>
                    <p className="text-xs text-muted-foreground">{[item.design, item.colour].filter(Boolean).join(" · ")}</p>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{num.format(item.lines.reduce((sum, line) => sum + line.qty, 0))}</TableCell>
                  <TableCell className="whitespace-normal">
                    <div className="flex flex-wrap gap-1.5">
                      {item.lines.map((line, k) => {
                        const can = line.central + line.shops;
                        const lacking = can < line.qty;
                        return (
                          <Badge key={k} variant="outline" className={`block h-auto shrink rounded-md py-1 text-left font-normal whitespace-normal tabular-nums ${lacking ? "border-red-200 bg-red-50" : ""}`}>
                            <span className="font-medium">{line.size || "pcs"} × {num.format(line.qty)}</span>
                            <span className="text-muted-foreground"> · shop has {num.format(line.here)} · can send {num.format(can)}</span>
                            {line.bc ? <span className="block font-mono text-[11px] text-muted-foreground">{line.bc}</span> : null}
                          </Badge>
                        );
                      })}
                      {item.lines.length === 0 ? <span className="text-xs text-muted-foreground">No sizes given</span> : null}
                    </div>
                  </TableCell>
                  <TableCell className="min-w-56 whitespace-normal">
                    <Badge variant="secondary" className={toneOf(item.verdict)}>{item.verdict}</Badge>
                    <p className="mt-1 text-xs text-muted-foreground">{item.reason}</p>
                  </TableCell>
                </TableRow>
              ))}
              {shown.length === 0 ? (
                <TableRow><TableCell colSpan={4} className="text-muted-foreground">No design matches.</TableCell></TableRow>
              ) : null}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      {shown.length > visible.length ? (
        <Button variant="outline" size="sm" className="justify-self-start" onClick={() => setAll(true)}>Show all {num.format(shown.length)} designs</Button>
      ) : all && shown.length > FIRST ? (
        <Button variant="outline" size="sm" className="justify-self-start" onClick={() => setAll(false)}>Show fewer</Button>
      ) : null}
    </div>
  );
}
