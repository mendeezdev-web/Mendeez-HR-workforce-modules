import { OPEN_ORDERS_ERRORS, PO_ANSWER_STATUSES, PO_STATUS_LABEL, READ_ONLY_ROLES } from "@/lib/constants";
import type { OpenOrdersView, PoView } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { person, requireModule, shopLock } from "@/lib/access";
import { answerOrder, explainReceipt, signOffWeek } from "@/lib/actions/open-orders";
import { readAppConfig } from "@/lib/live/app-config";
import { getOpenOrdersFeed, readPoConfirmations } from "@/lib/live/open-orders";
import { ordersView } from "@/lib/open-orders";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const SHOWS = [
  ["need", "Need an answer"],
  ["all", "All open"],
  ["production", "Production cards"],
  ["out", "Not counted"],
] as const;
const FLAG_LABEL: Record<string, string> = { unanswered: "never answered, past the grace period", past_promised_date: "past the promised date, nothing received", partial_stalled: "part received, nothing for 45 days" };

function errorText(code: string | undefined): string {
  if (!code) return "";
  if (code.startsWith("open:")) return `${code.slice(5)} order(s) still need an answer before the week can be signed off.`;
  return OPEN_ORDERS_ERRORS[code] ?? "";
}

function Keep({ show, q, page }: { show: string; q: string; page: number }) {
  return (
    <>
      <input type="hidden" name="keep_show" value={show} />
      <input type="hidden" name="keep_q" value={q} />
      <input type="hidden" name="keep_page" value={page > 1 ? String(page) : ""} />
    </>
  );
}

export default async function OpenOrdersPage({ searchParams }: { searchParams: Promise<{ show?: string; q?: string; page?: string; e?: string; ok?: string }> }) {
  const email = await requireModule("planning");
  const params = await searchParams;
  const canWrite = !shopLock(email) && !READ_ONLY_ROLES.has(person(email)?.role || "");
  const show = SHOWS.some((s) => s[0] === params.show) ? String(params.show) : "need";
  const q = String(params.q ?? "").trim().slice(0, 60);

  let view: OpenOrdersView | null = null;
  let loadError = "";
  try {
    const [feed, doc, policy] = await Promise.all([
      getOpenOrdersFeed(),
      readPoConfirmations(),
      readAppConfig<{ unconfirmed_order_grace_days?: number; unconfirmed_production_grace_days?: number }>("buy_policy"),
    ]);
    const today = new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
    view = ordersView(feed, doc, Number(policy?.unconfirmed_order_grace_days) || 30, Number(policy?.unconfirmed_production_grace_days) || 120, today);
  } catch {
    loadError = "The open orders could not be read from GTech. Reload in a minute.";
  }

  const needle = q.toLowerCase();
  const matches = (p: PoView) =>
    !needle || p.po_no.toLowerCase().includes(needle) || p.supplier.toLowerCase().includes(needle) || p.lines.some((l) => l.design_no.toLowerCase().includes(needle) || l.design_desc.toLowerCase().includes(needle));
  const filtered = (view?.pos ?? []).filter((p) => (show === "need" ? p.needs_answer : show === "production" ? p.kind === "production" : show === "out" ? !p.counted : true)).filter(matches);
  const rows = slicePage(filtered, readPage(params.page), 25);
  const err = errorText(params.e);
  const done = params.ok === "week" ? "The week is signed off." : params.ok === "receipt" ? "The receipt is explained." : params.ok ? `Saved the answer for ${params.ok}.` : "";

  return (
    <Shell title="Open orders" email={email}>
      <p className="mt-2 text-sm">
        <Link href="/planning" className="underline">Back to planning</Link>
      </p>
      <ReadMore
        className="mt-3 text-sm text-muted-foreground"
        lines={2}
        text="Every purchase order and production card that GTech shows as not fully received. GTech never closes an order by hand, so planning answers each one every week: coming (with the promised date), reduced (to how many pieces), cancelled, closed, or not known. That answer is what the stock picture and the Buy tab count as on order. An order nobody has answered stops counting once it is older than the grace period. Nothing here writes to GTech."
      />
      {done ? <Alert variant="success" className="mt-3"><AlertDescription className="text-inherit">{done}</AlertDescription></Alert> : null}
      {err ? <Alert variant="error" className="mt-3"><AlertDescription className="text-inherit">{err}</AlertDescription></Alert> : null}
      {loadError ? <Alert variant="error" className="mt-3"><AlertDescription className="text-inherit">{loadError}</AlertDescription></Alert> : null}

      {view ? (
        <>
          <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ["Open orders", num.format(view.totals.pos), `${num.format(view.totals.remaining)} pieces still out`],
              ["Need an answer", num.format(view.totals.need_answer), `${num.format(view.totals.past_promised)} past the promised date`],
              ["Counted as on order", num.format(view.totals.counted_remaining), `${num.format(view.totals.excluded_remaining)} pieces not counted`],
              ["Production cards", num.format(view.totals.production.cards), `${num.format(view.totals.production.remaining)} pieces still out`],
            ].map(([label, value, sub]) => (
              <Card key={label}>
                <CardContent>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
                  <p className="text-xs text-muted-foreground">{sub}</p>
                </CardContent>
              </Card>
            ))}
          </section>

          <Card className="mt-4"><CardContent className="flex flex-wrap items-center gap-3">
            <p className="min-w-0 flex-1">
              <span className="font-medium">Week {view.week}.</span>{" "}
              {view.attested
                ? `Signed off by ${view.attested_by} on ${view.attested_at}.`
                : view.totals.need_answer > 0
                  ? `Not signed off: ${view.totals.need_answer} order(s) still need an answer.`
                  : "Every order has an answer. The week can be signed off."}
              <span className="text-muted-foreground"> Grace: {view.grace_days} days for a purchase order, {view.grace_days_production} for a production card. GTech read {view.feed_generated}.</span>
            </p>
            {canWrite && !view.attested ? (
              <form action={signOffWeek}>
                <Keep show={show} q={q} page={rows.page} />
                <Button type="submit" size="sm" disabled={view.totals.need_answer > 0}>All open orders checked</Button>
              </form>
            ) : null}
          </CardContent></Card>

          <form className="mt-4 flex flex-wrap items-end gap-2" action="/planning/orders">
            <NativeSelect name="show" defaultValue={show} aria-label="Which orders">
              {SHOWS.map(([id, label]) => (
                <NativeSelectOption key={id} value={id}>{label}</NativeSelectOption>
              ))}
            </NativeSelect>
            <Input name="q" defaultValue={q} placeholder="PO, supplier or design" className="w-64" aria-label="Search" />
            <Button type="submit" variant="outline">Show</Button>
          </form>

          <Card className="mt-3 py-0"><CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Order</TableHead>
                  <TableHead>Supplier</TableHead>
                  <TableHead className="text-right">Ordered</TableHead>
                  <TableHead className="text-right">Received</TableHead>
                  <TableHead className="text-right">Still out</TableHead>
                  <TableHead>Answer of record</TableHead>
                  {canWrite ? <TableHead>This week&apos;s answer</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.rows.map((p) => (
                  <TableRow key={p.po_no} className="align-top">
                    <TableCell>
                      <p className="font-medium">{p.po_no}</p>
                      <p className="text-xs text-muted-foreground">{p.kind === "production" ? "Production card" : "Purchase order"} · {p.po_date} · {p.age_days} days</p>
                      <p className="max-w-64 truncate text-xs text-muted-foreground" title={p.lines.map((l) => `${l.design_no} ${l.design_desc}`).join("; ")}>
                        {p.lines.length} line(s): {p.lines.slice(0, 2).map((l) => l.design_no).join(", ")}{p.lines.length > 2 ? "…" : ""}
                      </p>
                    </TableCell>
                    <TableCell>{p.supplier || "not set"}<p className="text-xs text-muted-foreground">{p.categories.slice(0, 3).join(", ")}</p></TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(p.pcs)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(p.received)}{p.last_receipt ? <p className="text-xs text-muted-foreground">last {p.last_receipt}</p> : null}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{num.format(p.remaining)}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge variant={p.status === "unconfirmed" || p.status === "unknown" ? "outline" : "secondary"}>{PO_STATUS_LABEL[p.status] ?? p.status}</Badge>
                        {p.needs_answer ? <Badge variant="destructive">needs an answer</Badge> : null}
                        {!p.counted ? <Badge variant="outline">not counted</Badge> : null}
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {p.promised_date ? `Promised ${p.promised_date}. ` : ""}
                        {p.qty_remaining != null ? `Reduced to ${num.format(p.qty_remaining)}. ` : ""}
                        {p.answered_at ? `${p.answered_by} · ${p.answered_at}` : `No answer yet. Counts for ${p.grace_days} days.`}
                      </p>
                      {p.note ? <p className="text-xs">{p.note}</p> : null}
                      {p.flags.map((f) => (
                        <p key={f} className="text-xs text-red-700">{FLAG_LABEL[f] ?? f}</p>
                      ))}
                    </TableCell>
                    {canWrite ? (
                      <TableCell>
                        <form action={answerOrder} className="grid min-w-56 gap-1.5">
                          <Keep show={show} q={q} page={rows.page} />
                          <input type="hidden" name="po_no" value={p.po_no} />
                          <NativeSelect name="status" defaultValue={p.status === "unconfirmed" ? "coming" : p.status} aria-label={`Answer for ${p.po_no}`}>
                            {PO_ANSWER_STATUSES.map((s) => (
                              <NativeSelectOption key={s} value={s}>{PO_STATUS_LABEL[s]}</NativeSelectOption>
                            ))}
                          </NativeSelect>
                          <Input type="date" name="promised_date" defaultValue={p.promised_date ?? ""} aria-label={`Promised date for ${p.po_no}`} />
                          <Input name="qty_remaining" inputMode="numeric" defaultValue={p.qty_remaining ?? ""} placeholder="Pieces, if reduced" aria-label={`Pieces still coming for ${p.po_no}`} />
                          <Input name="note" maxLength={200} defaultValue={p.note} placeholder="Note (optional)" aria-label={`Note for ${p.po_no}`} />
                          <Button type="submit" size="sm" variant="outline">Save answer</Button>
                        </form>
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
                {rows.rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={canWrite ? 7 : 6} className="text-muted-foreground">{show === "need" ? "No order needs an answer." : "No orders match."}</TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </CardContent></Card>
          <Pager {...rows} href={(n) => pageHref("/planning/orders", { show: show === "need" ? undefined : show, q: q || undefined }, n)} />

          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Receipts without a purchase order, last 90 days</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {view.totals.receipts_without_po} receipt line(s), {view.totals.receipts_without_po_unlinked} not explained. Say which order each belongs to, or why there is none.
          </p>
          <Card className="mt-2 py-0"><CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Receipt</TableHead>
                  <TableHead>Supplier</TableHead>
                  <TableHead>Design</TableHead>
                  <TableHead className="text-right">Pieces</TableHead>
                  <TableHead>Explained</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.receipts_without_po.slice(0, 40).map((r, i) => (
                  <TableRow key={`${r.rec_no}-${r.design_no}-${i}`} className="align-top">
                    <TableCell>{r.rec_no}<p className="text-xs text-muted-foreground">{r.rec_date}</p></TableCell>
                    <TableCell>{r.supplier || "not set"}</TableCell>
                    <TableCell>{r.design_no}<p className="text-xs text-muted-foreground">{r.design_desc}</p></TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(r.qty)}</TableCell>
                    <TableCell>
                      {r.link ? (
                        <p className="text-xs">{r.link.po_no ? `Belongs to ${r.link.po_no}. ` : ""}{r.link.reason} <span className="text-muted-foreground">· {r.link.by_name || r.link.by} · {r.link.at}</span></p>
                      ) : canWrite ? (
                        <form action={explainReceipt} className="flex flex-wrap gap-1.5">
                          <Keep show={show} q={q} page={rows.page} />
                          <input type="hidden" name="rec_no" value={r.rec_no} />
                          <Input name="po_no" placeholder="PO number" className="w-32" aria-label={`PO for receipt ${r.rec_no}`} />
                          <Input name="reason" maxLength={200} placeholder="or why there is none" className="w-48" aria-label={`Reason for receipt ${r.rec_no}`} />
                          <Button type="submit" size="sm" variant="outline">Save</Button>
                        </form>
                      ) : (
                        <span className="text-xs text-muted-foreground">Not explained</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {view.receipts_without_po.length === 0 ? (
                  <TableRow><TableCell colSpan={5} className="text-muted-foreground">None.</TableCell></TableRow>
                ) : null}
              </TableBody>
            </Table>
          </CardContent></Card>
          {view.receipts_without_po.length > 40 ?<p className="mt-1 text-xs text-muted-foreground">Showing the newest 40 of {view.receipts_without_po.length}.</p> : null}

          {view.receipts_orphan_po.length ? (
            <>
              <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Receipts pointing at an order that does not exist</h2>
              <ul className="mt-2 grid gap-1 text-sm">
                {view.receipts_orphan_po.slice(0, 20).map((r) => (
                  <li key={r.rec_no}>{r.rec_no} · {r.rec_date} · order {r.po_no} · {r.supplier || "no supplier"} · {num.format(r.qty)} pieces</li>
                ))}
              </ul>
            </>
          ) : null}

          {view.weeks.length ? (
            <>
              <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Weeks signed off</h2>
              <ul className="mt-2 grid gap-1 text-sm">
                {[...view.weeks].reverse().map((w) => (
                  <li key={w.week}>{w.week} · {w.by_name || w.by} · {w.at} · {num.format(w.open_pos)} orders, {num.format(w.remaining)} pieces out</li>
                ))}
              </ul>
            </>
          ) : null}
        </>
      ) : null}
    </Shell>
  );
}
