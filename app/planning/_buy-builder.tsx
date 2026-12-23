import { BUY_ERRORS } from "@/lib/constants";
import type { PlanningBuyRow, PoDraft } from "@/lib/types";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { addBuyLine, removeBuyLine, setBuyStatus, setOpenToBuy } from "@/lib/actions/buy";
import { moqCheck, orderFor, otbPosition, splitSizes } from "@/lib/buy-order";

const num = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const money = (n: number) => `Rs ${num.format(Math.round(n))}`;

export type BuyKeep = { rank?: string; q?: string; cat?: string; lead?: string; cover?: string };

function Keep({ keep }: { keep: BuyKeep }) {
  return (
    <>
      {(["rank", "q", "cat", "lead", "cover"] as const).map((k) => (
        <input key={k} type="hidden" name={`keep_${k}`} value={keep[k] ?? ""} />
      ))}
    </>
  );
}

const read = (v: string | undefined, min: number, max: number): number | null => {
  const n = Number(String(v ?? "").trim());
  return String(v ?? "").trim() !== "" && Number.isFinite(n) && n >= min && n <= max ? n : null;
};

/** The working for one category, the MOQ check, and the form that adds it to a supplier's PO draft. */
export function BuyBuilder({ row, keep, canWrite }: { row: PlanningBuyRow; keep: BuyKeep; canWrite: boolean }) {
  const lead = read(keep.lead, 0, 24) ?? row.lead;
  const cover = row.cls === "winter" ? 0 : (read(keep.cover, 0, 24) ?? row.policy);
  const { need, toOrder, over } = orderFor(row, lead, cover);
  const moq = row.moq > 0 ? moqCheck(toOrder, row.moq, row.perMonth) : null;
  const pcs = moq?.rounded ? moq.minOrder : toOrder;
  const sizes = splitSizes(row.curve, pcs);
  return (
    <Card className="mt-4"><CardContent>
      <p className="text-sm font-medium">Order builder · {row.category}</p>
      <form action="/planning" className="mt-3 flex flex-wrap items-end gap-3 text-sm">
        <input type="hidden" name="view" value="buy" />
        <input type="hidden" name="cat" value={row.category} />
        {keep.rank ? <input type="hidden" name="rank" value={keep.rank} /> : null}
        {keep.q ? <input type="hidden" name="q" value={keep.q} /> : null}
        <Label className="grid justify-items-start gap-1 leading-normal font-normal">
          <span className="text-muted-foreground">Lead time (months)</span>
          <Input name="lead" inputMode="decimal" defaultValue={String(lead)} className="w-28" />
        </Label>
        {row.cls === "winter" ? null : (
          <Label className="grid justify-items-start gap-1 leading-normal font-normal">
            <span className="text-muted-foreground">Cover (months)</span>
            <Input name="cover" inputMode="decimal" defaultValue={String(cover)} className="w-28" />
          </Label>
        )}
        <Button type="submit" variant="outline">Work it out</Button>
      </form>
      <p className="mt-3 text-sm">
        {row.cls === "winter" ? `Need = one season = ${num.format(need)}.` : `Need = ${num.format(row.perMonth)} × (${lead} lead + ${cover} cover) = ${num.format(need)}.`}
        <br />
        To order = {num.format(need)} − {num.format(row.pieces)} in stock − {num.format(row.onOrder)} on order = <b>{num.format(toOrder)} pieces</b>
        {toOrder === 0 ? (over > 0 ? ` (${num.format(over)} pieces over the policy already)` : " (covered)") : ""}
      </p>
      {moq?.rounded ? (
        <p className="mt-2 text-sm text-amber-800">
          Minimum {num.format(row.moq)} per colour: {moq.colours} colour{moq.colours > 1 ? "s" : ""} = {num.format(moq.minOrder)} pieces, {num.format(moq.extra)} more than the need
          {moq.extraMonths != null ? ` (${moq.extraMonths} extra months)` : ""}. The box below starts at {num.format(moq.minOrder)}; type {num.format(toOrder)} to order the need and negotiate.
        </p>
      ) : row.moq > 0 && toOrder > 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">Minimum {num.format(row.moq)} per colour: the need already clears it.</p>
      ) : null}
      {sizes.length ? <p className="mt-2 text-sm">By the last 12 months of sizes: {sizes.map((s) => `${s.size} ${num.format(s.pieces)}`).join(" · ")}.</p> : null}
      {canWrite ? (
        <form action={addBuyLine} className="mt-3 flex flex-wrap items-end gap-3 text-sm">
          <Keep keep={keep} />
          <input type="hidden" name="cat" value={row.category} />
          <input type="hidden" name="lead" value={String(lead)} />
          <input type="hidden" name="cover" value={String(cover)} />
          <Label className="grid justify-items-start gap-1 leading-normal font-normal">
            <span className="text-muted-foreground">Supplier</span>
            <NativeSelect name="supplier" defaultValue={row.supplierChoices[0] ?? "other"}>
              {row.supplierChoices.map((s, i) => (
                <NativeSelectOption key={s} value={s}>{s.split(" (")[0]}{i === 0 ? " (main source)" : ""}</NativeSelectOption>
              ))}
              <NativeSelectOption value="other">Other</NativeSelectOption>
            </NativeSelect>
          </Label>
          <Label className="grid justify-items-start gap-1 leading-normal font-normal">
            <span className="text-muted-foreground">If other</span>
            <Input name="supplier_other" maxLength={80} className="w-44" />
          </Label>
          <Label className="grid justify-items-start gap-1 leading-normal font-normal">
            <span className="text-muted-foreground">Pieces</span>
            <Input name="pcs" inputMode="numeric" defaultValue={pcs > 0 ? String(pcs) : ""} className="w-28" />
          </Label>
          <Label className="grid justify-items-start gap-1 leading-normal font-normal">
            <span className="text-muted-foreground">Note for the draft</span>
            <Input name="note" maxLength={300} className="w-56" />
          </Label>
          <Button type="submit">Add to draft</Button>
        </form>
      ) : null}
      <p className="mt-2 text-xs text-muted-foreground">
        Cost each {row.costEach ? money(row.costEach) : "not known"}, from the average stock cost. Adding a category that is already in that supplier&apos;s draft replaces it.
      </p>
    </CardContent></Card>
  );
}

const STATUS_NEXT: Record<string, [string, string][]> = {
  draft: [["sent", "Mark sent"], ["cancelled", "Cancel"]],
  sent: [["received", "Mark received"], ["draft", "Back to draft"], ["cancelled", "Cancel"]],
  received: [],
  cancelled: [],
};

/** The PO drafts: the open-to-buy ceiling, what is already committed against it, and every draft with its lines. */
export function BuyDrafts({ drafts, otb, otbMonth, keep, canWrite, canSetCeiling, flag }: { drafts: PoDraft[]; otb: number | null; otbMonth: string; keep: BuyKeep; canWrite: boolean; canSetCeiling: boolean; flag: { e?: string; ok?: string } }) {
  const pos = otbPosition(otb, drafts);
  const shown = [...drafts].reverse().slice(0, 60);
  const err = flag.e ? BUY_ERRORS[flag.e] ?? "" : "";
  const done = flag.ok === "open-to-buy" ? "The open-to-buy is saved." : flag.ok === "removed" ? "The line is out of the draft." : flag.ok ? `Saved: ${flag.ok}.` : "";
  return (
    <section id="drafts" className="mt-8">
      <h2 className="text-sm font-medium">PO drafts</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        What planning decided to order, by supplier. A draft is entered in GTech by hand; the next open-orders list then shows it as a real order. Nothing here writes to GTech. Drafted and sent orders count against the open-to-buy until they are received.
      </p>
      {done ? <Alert variant="success" className="mt-2"><AlertDescription className="text-inherit">{done}</AlertDescription></Alert> : null}
      {err ? <Alert variant="error" className="mt-2"><AlertDescription className="text-inherit">{err}</AlertDescription></Alert> : null}
      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ["Open-to-buy (at cost)", pos.ceiling == null ? "Not set" : money(pos.ceiling), pos.ceiling == null ? "" : `set for ${otbMonth || "an earlier month"}`],
          ["Drafted and sent", money(pos.committed), `${pos.open} order${pos.open === 1 ? "" : "s"}`],
          ["Left to spend", pos.left == null ? "—" : money(pos.left), pos.left != null && pos.left < 0 ? "over the ceiling" : ""],
        ].map(([label, value, sub]) => (
          <Card key={label} size="sm">
            <CardContent>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
              <p className={`mt-1 text-xl font-semibold tabular-nums ${label === "Left to spend" && pos.left != null && pos.left < 0 ? "text-red-700" : ""}`}>{value}</p>
              <p className="text-xs text-muted-foreground">{sub}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      {canSetCeiling ? (
        <form action={setOpenToBuy} className="mt-3 flex flex-wrap items-end gap-2 text-sm">
          <Keep keep={keep} />
          <Label className="grid justify-items-start gap-1 leading-normal font-normal">
            <span className="text-muted-foreground">Open-to-buy for this month, at cost (blank clears it)</span>
            <Input name="amount" inputMode="numeric" defaultValue={pos.ceiling == null ? "" : String(pos.ceiling)} className="w-48" />
          </Label>
          <Button type="submit" variant="outline">Set</Button>
        </form>
      ) : null}
      <Card className="mt-3 py-0"><CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Draft</TableHead>
              <TableHead>Supplier</TableHead>
              <TableHead>Lines</TableHead>
              <TableHead className="text-right">Pieces</TableHead>
              <TableHead className="text-right">Cost</TableHead>
              <TableHead>Status</TableHead>
              {canWrite ? <TableHead /> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((d) => (
              <TableRow key={d.id} className="align-top">
                <TableCell>
                  <a href={`/planning/buy/csv?id=${d.id}`} className="underline">{d.id}</a>
                  <p className="text-xs text-muted-foreground">{d.created_at.slice(0, 16)} · {d.by_name || d.created_by}</p>
                  {d.note ? <p className="max-w-48 text-xs">{d.note}</p> : null}
                </TableCell>
                <TableCell>{d.supplier.split(" (")[0]}</TableCell>
                <TableCell>
                  {d.lines.map((l) => (
                    <div key={l.cat} className="flex flex-wrap items-center gap-2 text-xs">
                      <span>{l.cat} {num.format(l.pcs)}</span>
                      <span className="text-muted-foreground">{Object.entries(l.sizes).map(([s, n]) => `${s} ${n}`).join(" ")}{l.moq_note ? ` · ${l.moq_note}` : ""}</span>
                      {canWrite && d.status === "draft" ? (
                        <form action={removeBuyLine}>
                          <Keep keep={keep} />
                          <input type="hidden" name="id" value={d.id} />
                          <input type="hidden" name="cat_line" value={l.cat} />
                          <Button type="submit" variant="link" className="h-auto p-0 text-xs font-normal text-inherit underline" aria-label={`Take ${l.cat} out of ${d.id}`}>remove</Button>
                        </form>
                      ) : null}
                    </div>
                  ))}
                </TableCell>
                <TableCell className="text-right tabular-nums">{num.format(d.pcs)}</TableCell>
                <TableCell className="text-right tabular-nums">{money(d.cost)}</TableCell>
                <TableCell>
                  <Badge variant={d.status === "cancelled" ? "outline" : "secondary"} className="capitalize">{d.status}</Badge>
                  {d.status_at ? <p className="text-xs text-muted-foreground">{d.status_at.slice(0, 16)}</p> : null}
                </TableCell>
                {canWrite ? (
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {(STATUS_NEXT[d.status] ?? []).map(([status, label]) => (
                        <form key={status} action={setBuyStatus}>
                          <Keep keep={keep} />
                          <input type="hidden" name="id" value={d.id} />
                          <input type="hidden" name="status" value={status} />
                          <Button type="submit" size="sm" variant="outline">{label}</Button>
                        </form>
                      ))}
                    </div>
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
            {!shown.length ? <TableRow><TableCell colSpan={canWrite ? 7 : 6} className="text-muted-foreground">No drafts yet. Open a category above and add it.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </CardContent></Card>
    </section>
  );
}
