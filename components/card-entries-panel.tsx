import { Info } from "@/components/info";
import { FormBusy } from "@/components/form-busy";
import { CARD_ENTRIES_PANEL_INPUT, CARD_ENTRIES_PANEL_LABEL, MAX_SHOWN, SMALL } from "@/lib/constants";
import type { CardEntry, PayCard, Props } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { addCardEntryAction, deleteCardEntryAction, editCardEntryAction, reviewCardEntryAction } from "@/lib/actions/card-entries";
import { pktToday } from "@/lib/services/dates";

// The e-commerce team's dollar-card top-ups and spends, with finance's review. Shown on E-com > Card Balances (where
// e-com enters) and on Finance > Card balances (where finance reviews). Server component: plain forms, no browser code.

const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const rs = (n: number) => `Rs ${Math.round(n).toLocaleString("en-PK")}`;

function EntryFields({ e, kind, cards = [], card }: { e?: CardEntry; kind: "charge" | "topup"; cards?: PayCard[]; card?: string }) {
  const inUse = cards.filter((c) => !c.deleted_at);
  const chosen = e ? (inUse.some((c) => c.id === e.card) ? e.card : "") : card ?? (inUse.length === 1 ? inUse[0].id : "");
  return (
    <>
      <input type="hidden" name="kind" value={kind} />
      {inUse.length ? (
        <label className={CARD_ENTRIES_PANEL_LABEL}>
          Card
          <select name="card" required defaultValue={chosen} className={CARD_ENTRIES_PANEL_INPUT}>
            <option value="">choose the card</option>
            {inUse.map((c) => <option key={c.id} value={c.id}>{c.name} ••{c.card4}</option>)}
          </select>
        </label>
      ) : null}
      <label className={CARD_ENTRIES_PANEL_LABEL}>
        Date
        <input type="date" name="d" required defaultValue={e?.d ?? pktToday()} max={pktToday()} className={CARD_ENTRIES_PANEL_INPUT} />
      </label>
      {kind === "charge" ? (
        <label className={CARD_ENTRIES_PANEL_LABEL}>
          Spent on (merchant)
          <input name="desc" required maxLength={80} defaultValue={e?.desc ?? ""} placeholder="e.g. Facebook ads, Shopify" className={`${CARD_ENTRIES_PANEL_INPUT} w-56`} />
        </label>
      ) : null}
      <label className={CARD_ENTRIES_PANEL_LABEL}>
        {kind === "charge" ? "Dollars charged" : "Dollars received"}
        <input name="usd" required inputMode="decimal" defaultValue={e ? String(e.usd) : ""} placeholder="0.00" className={`${CARD_ENTRIES_PANEL_INPUT} w-28`} />
      </label>
      {kind === "topup" ? (
        <label className={CARD_ENTRIES_PANEL_LABEL}>
          Rupees paid (with commission)
          <input name="pkr" inputMode="numeric" defaultValue={e?.pkr != null ? String(e.pkr) : ""} placeholder="e.g. 500000" className={`${CARD_ENTRIES_PANEL_INPUT} w-36`} />
        </label>
      ) : null}
      <label className={CARD_ENTRIES_PANEL_LABEL}>
        Note
        <input name="note" maxLength={200} defaultValue={e?.note ?? ""} placeholder="optional" className={`${CARD_ENTRIES_PANEL_INPUT} w-56`} />
      </label>
    </>
  );
}

function status(e: CardEntry, sheetLast: string | null) {
  if (e.deleted_at) return <span className="text-muted-foreground">Deleted by {e.deleted_by} {e.deleted_at.slice(0, 10)}</span>;
  const covered = sheetLast && !e.card && e.d <= sheetLast ? <div className="text-xs text-amber-700">On or before the sheet upload ({sheetLast}): not counted</div> : null;
  if (e.reviewed_at) return <><span className="text-emerald-700">Reviewed by {e.reviewed_by}</span>{covered}</>;
  if (e.query) return <><span className="text-red-700">Query from {e.query_by}: {e.query}</span>{covered}</>;
  return <><span className="text-amber-700">Awaiting finance review</span>{covered}</>;
}

export function CardEntriesPanel({ entries, cards = [], card, sheetLast, canEnter, canReview, back, from, to, error, done }: Props) {
  const cardOf = new Map(cards.map((c) => [c.id, c]));
  const anyCard = cards.some((c) => !c.deleted_at) || entries.some((e) => e.card);
  const picked = card ? cardOf.get(card) : undefined;
  const inRange = entries.filter((e) => (!from || e.d >= from) && (!to || e.d <= to));
  const shown = [...inRange].sort((a, b) => (a.d > b.d ? -1 : a.d < b.d ? 1 : a.at > b.at ? -1 : 1)).slice(0, MAX_SHOWN);
  const active = inRange.filter((e) => !e.deleted_at);
  const topups = active.filter((e) => e.kind === "topup");
  const spends = active.filter((e) => e.kind === "charge");
  const waiting = active.filter((e) => !e.reviewed_at);

  return (
    <section id="card-entries" className="mt-8">
      <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Top-ups and spends entered by e-com{picked ? ` · ${picked.name} ••${picked.card4}` : ""}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{" "}{sheetLast
          ? `Finance's sheet upload covers the card to ${sheetLast}. Entries dated after it are added to the balance and the months; entries on or before it are already in the sheet and are not counted again.`
          : "No sheet is uploaded, so the balance is the top-ups less the spends entered here."}{anyCard ? " Each entry is on one card; an entry on a card always counts towards that card's balance." : ""} <Info>The e-commerce team enters every top-up and every spend on the card; finance reviews them. A reviewed entry is locked; finance can reopen it.</Info></p>
      {error ? <p className="mt-3 rounded-xl bg-card p-3 text-sm text-red-700 ring-1 ring-foreground/10">{error}</p> : null}
      {done ? <p className="mt-3 rounded-xl bg-card p-3 text-sm text-emerald-700 ring-1 ring-foreground/10">{done}</p> : null}

      {canEnter ? (
        <div className="mt-3 grid gap-2">
          <details className="rounded-xl bg-card p-3 ring-1 ring-foreground/10">
            <summary className="cursor-pointer text-sm font-medium">+ Add top-up</summary>
            <form action={addCardEntryAction} className="mt-3 flex flex-wrap items-end gap-2">
              <input type="hidden" name="back" value={back} />
              <EntryFields kind="topup" cards={cards} card={card} />
              <label className="flex items-center gap-1 text-xs text-muted-foreground"><input type="checkbox" name="confirm_double" value="yes" /> save anyway if it looks like a double</label>
              <Button type="submit" size="sm">Save top-up</Button>
            </form>
          </details>
          <details className="rounded-xl bg-card p-3 ring-1 ring-foreground/10">
            <summary className="cursor-pointer text-sm font-medium">+ Spend</summary>
            <form action={addCardEntryAction} className="mt-3 flex flex-wrap items-end gap-2">
              <input type="hidden" name="back" value={back} />
              <EntryFields kind="charge" cards={cards} card={card} />
              <label className="flex items-center gap-1 text-xs text-muted-foreground"><input type="checkbox" name="confirm_double" value="yes" /> save anyway if it looks like a double</label>
              <Button type="submit" size="sm">Save spend</Button>
            </form>
          </details>
        </div>
      ) : null}

      <p className="mt-3 text-sm">
        {from || to ? "In these dates: " : ""}
        {topups.length} top-up{topups.length === 1 ? "" : "s"}, {usd(topups.reduce((a, e) => a + e.usd, 0))}
        {topups.some((e) => e.pkr) ? ` for ${rs(topups.reduce((a, e) => a + (e.pkr || 0), 0))}` : ""}; {spends.length} spend{spends.length === 1 ? "" : "s"},{" "}
        {usd(spends.reduce((a, e) => a + e.usd, 0))}. {waiting.length} awaiting review.
      </p>

      {canReview && waiting.length ? (
        <form action={reviewCardEntryAction} className="mt-2">
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="action" value="review" />
          {waiting.map((e) => <input key={e.id} type="hidden" name="id" value={e.id} />)}
          <Button type="submit" size="sm" variant="outline">Mark all {waiting.length} awaiting as reviewed</Button>
        </form>
      ) : null}

      {shown.length ? (
        <div className="mt-3 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                {anyCard ? <TableHead>Card</TableHead> : null}
                <TableHead>Type</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="text-right">Spend</TableHead>
                <TableHead className="text-right">Top-up</TableHead>
                <TableHead className="text-right">Rs paid</TableHead>
                <TableHead className="text-right">Rs per $</TableHead>
                <TableHead>Entered</TableHead>
                <TableHead>Status</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((e) => {
                const gone = Boolean(e.deleted_at);
                const open = !gone && !e.reviewed_at;
                return (
                  <TableRow key={e.id} className={gone ? "opacity-50 line-through" : ""}>
                    <TableCell className="whitespace-nowrap">{e.d}<div className="text-xs text-muted-foreground no-underline">{e.id}</div></TableCell>
                    {anyCard ? (
                      <TableCell className="whitespace-nowrap">
                        {e.card && cardOf.get(e.card) ? <>{cardOf.get(e.card)!.name} <span className="text-xs text-muted-foreground">••{cardOf.get(e.card)!.card4}</span></> : <span className="text-amber-700">No card</span>}
                      </TableCell>
                    ) : null}
                    <TableCell>{e.kind === "topup" ? "Top-up" : "Spend"}</TableCell>
                    <TableCell className="max-w-64">{e.desc || "—"}{e.note ? <div className="text-xs text-muted-foreground">{e.note}</div> : null}</TableCell>
                    <TableCell className="text-right tabular-nums">{e.kind === "charge" ? usd(e.usd) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{e.kind === "topup" ? usd(e.usd) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{e.pkr ? rs(e.pkr) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{e.kind === "topup" && e.pkr ? (e.pkr / e.usd).toFixed(2) : "—"}</TableCell>
                    <TableCell className="text-xs">
                      {e.by}<div className="text-muted-foreground">{e.at.slice(0, 16).replace("T", " ")}</div>
                      {e.edited_at ? <div className="text-muted-foreground">edited by {e.edited_by}</div> : null}
                    </TableCell>
                    <TableCell className="text-xs">{status(e, sheetLast)}</TableCell>
                    <TableCell className="text-xs">
                      <div className="flex flex-col items-start gap-1 no-underline">
                        {canEnter && open ? (
                          <>
                            <details>
                              <summary className="cursor-pointer underline">Edit</summary>
                              <form action={editCardEntryAction} className="mt-2 flex flex-wrap items-end gap-2">
                                <input type="hidden" name="back" value={back} />
                                <input type="hidden" name="id" value={e.id} />
                                <EntryFields e={e} kind={e.kind} cards={cards} />
                                <Button type="submit" size="sm">Save</Button>
                              </form>
                            </details>
                            <details>
                              <summary className="cursor-pointer underline">Delete</summary>
                              <form action={deleteCardEntryAction} className="mt-2">
                                <input type="hidden" name="back" value={back} />
                                <input type="hidden" name="id" value={e.id} />
                                <button type="submit" className={`${SMALL} text-red-700`}>Yes, delete {e.id}<FormBusy /></button>
                              </form>
                            </details>
                          </>
                        ) : null}
                        {canReview && open ? (
                          <>
                            <form action={reviewCardEntryAction}>
                              <input type="hidden" name="back" value={back} />
                              <input type="hidden" name="action" value="review" />
                              <input type="hidden" name="id" value={e.id} />
                              <button type="submit" className={SMALL}>Reviewed<FormBusy /></button>
                            </form>
                            <details>
                              <summary className="cursor-pointer underline">Query</summary>
                              <form action={reviewCardEntryAction} className="mt-2 flex gap-1">
                                <input type="hidden" name="back" value={back} />
                                <input type="hidden" name="action" value="query" />
                                <input type="hidden" name="id" value={e.id} />
                                <input name="question" required maxLength={200} placeholder="What needs fixing?" className={`${CARD_ENTRIES_PANEL_INPUT} w-48`} />
                                <button type="submit" className={SMALL}>Send<FormBusy /></button>
                              </form>
                            </details>
                          </>
                        ) : null}
                        {canReview && !gone && e.reviewed_at ? (
                          <form action={reviewCardEntryAction}>
                            <input type="hidden" name="back" value={back} />
                            <input type="hidden" name="action" value="reopen" />
                            <input type="hidden" name="id" value={e.id} />
                            <button type="submit" className={SMALL}>Reopen<FormBusy /></button>
                          </form>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">{entries.length ? "No entries in these dates." : "Nothing entered yet."}</p>
      )}
      {inRange.length > MAX_SHOWN ? <p className="mt-2 text-xs text-muted-foreground">Showing the latest {MAX_SHOWN} of {inRange.length}. Narrow the dates to see older ones.</p> : null}
    </section>
  );
}
