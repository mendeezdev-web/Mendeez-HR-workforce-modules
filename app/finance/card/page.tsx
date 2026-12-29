import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Shell } from "@/components/shell";
import { CardUpload } from "@/components/card-upload";
import { CardEntriesPanel } from "@/components/card-entries-panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { answerMerchantAction, markSeenAction, uploadCardSheetAction } from "@/lib/actions/card";
import { activeCards, canEnterCard, canManageCards, canReviewCard, cardLabel, isOwnEntry } from "@/lib/live/card-entries";
import { cardBalances, cardStore, readStore, summarize } from "@/lib/live/card-ledger";
import { PayCardPicker } from "@/components/pay-cards";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pkr = (n: number) => `Rs ${Math.round(n).toLocaleString("en-PK")}`;

export default async function CardPage({ searchParams }: { searchParams: Promise<{ error?: string; done?: string; card?: string; card_error?: string; card_done?: string }> }) {
  const email = await requireModule("finance");
  const q = await searchParams;
  const whole = await readStore();
  // one payment card chosen: the tiles, months and entries below are that card's only
  const picked = activeCards(whole.cards).find((c) => c.id === q.card) ?? null;
  const store = picked ? cardStore(whole, picked) : whole;
  const s = summarize(store);
  const waiting = whole.entries.all.filter((e) => !e.deleted_at && !e.reviewed_at).length;
  const here = picked ? `/finance/card?card=${picked.id}` : "/finance/card";
  const latest = s.months[0];

  return (
    <Shell title="Card balances" email={email} info={<>The dollar card that pays ad platforms and subscriptions. The e-commerce team enters the top-ups and spends on E-com &gt; Card Balances; finance reviews them below. Rupee costs use what the last top-up really cost per dollar.</>}>
      
      {waiting ? <Alert variant="warning" className="mt-4"><AlertDescription className="text-inherit">{waiting} card {waiting === 1 ? "entry is" : "entries are"} waiting for your review. <a href="#card-entries" className="underline">Review them</a>.</AlertDescription></Alert> : null}
      {q.error ? <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">{q.error}</AlertDescription></Alert> : null}
      {q.done === "uploaded" ? <Alert variant="success" className="mt-4"><AlertDescription className="text-inherit">Card ledger saved.</AlertDescription></Alert> : null}

      <PayCardPicker
        balances={cardBalances(whole)}
        selected={picked?.id ?? ""}
        href={(card) => (card ? `/finance/card?card=${card}` : "/finance/card")}
        money={usd}
        allBalance={whole.balance_usd}
        canManage={canManageCards(email)}
        back={here}
      />

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{picked ? `Balance · ${cardLabel(picked)}` : "Card balance"}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{s.balance_usd == null ? "—" : usd(s.balance_usd)}</p>
            <p className="mt-1 text-xs text-muted-foreground">{store.balance_note}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Latest month charges</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{latest ? usd(latest.usd) : "—"}</p>
            <p className="mt-1 text-xs text-muted-foreground">{latest ? `${latest.month} · about ${pkr(latest.pkr)}` : "No charges yet"}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Last upload</p>
            <p className="mt-1 text-sm">{s.last_upload ? `${s.last_upload.rows} rows, to ${s.last_upload.last_date}` : "Nothing uploaded yet"}</p>
            <p className="mt-1 text-xs text-muted-foreground">{s.last_upload ? `by ${s.last_upload.by} at ${s.last_upload.at.slice(0, 16).replace("T", " ")}` : ""}</p>
          </CardContent>
        </Card>
      </div>

      <CardEntriesPanel
        entries={store.entries.all}
        cards={whole.cards}
        card={picked?.id}
        sheetLast={picked ? null : store.uploads[0]?.last_date ?? null}
        canEnter={canEnterCard(email)}
        canReview={canReviewCard(email)}
        own={store.entries.all.filter((e) => isOwnEntry(e, email)).map((e) => e.id)}
        back={here}
        error={q.card_error}
        done={q.card_done}
      />

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Upload the sheet</h2>
      <div className="mt-2">
        <CardUpload action={uploadCardSheetAction} />
      </div>

      {s.unknown.length ? (
        <>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Unknown merchants: is this business?</h2>
          <Card className="mt-2 py-0">
            <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Merchant text on the card</TableHead>
                  <TableHead className="text-right">Charges</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Last</TableHead>
                  <TableHead>Answer</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {s.unknown.map((u) => (
                  <TableRow key={u.raw}>
                    <TableCell className="font-mono text-xs">{u.raw || "(no text)"}</TableCell>
                    <TableCell className="text-right tabular-nums">{u.n}</TableCell>
                    <TableCell className="text-right tabular-nums">{usd(u.usd)}</TableCell>
                    <TableCell>{u.last}</TableCell>
                    <TableCell>
                      <div className="flex gap-2">
                        <form action={answerMerchantAction}>
                          <input type="hidden" name="raw" value={u.raw} />
                          <input type="hidden" name="verdict" value="business" />
                          <Button type="submit" variant="outline" size="xs">Business</Button>
                        </form>
                        <form action={answerMerchantAction}>
                          <input type="hidden" name="raw" value={u.raw} />
                          <input type="hidden" name="verdict" value="not_business" />
                          <Button type="submit" variant="outline" size="xs">Not business (drop)</Button>
                        </form>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </CardContent>
          </Card>
        </>
      ) : null}

      {s.doubles.length ? (
        <>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Possible double charges</h2>
          <ul className="mt-2 grid gap-2 text-sm">
            {s.doubles.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3">
                <span>{d.label}: {usd(d.usd)} on {d.first} and again on {d.second}</span>
                <form action={markSeenAction}>
                  <input type="hidden" name="id" value={d.id} />
                  <Button type="submit" variant="outline" size="xs">Mark as seen</Button>
                </form>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Months</h2>
      {s.months.length ? (
        <Card className="mt-2 py-0">
          <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead className="text-right">Charged</TableHead>
                <TableHead className="text-right">About (PKR)</TableHead>
                <TableHead className="text-right">Top-ups</TableHead>
                <TableHead className="text-right">Rs per $ (last top-up)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {s.months.map((m) => (
                <TableRow key={m.month}>
                  <TableCell>{m.month}</TableCell>
                  <TableCell className="text-right tabular-nums">{usd(m.usd)}{m.uncosted_usd ? <div className="text-xs text-muted-foreground">{usd(m.uncosted_usd)} not costed yet</div> : null}</TableCell>
                  <TableCell className="text-right tabular-nums">{pkr(m.pkr)}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.topups.n ? `${usd(m.topups.usd)} (${pkr(m.topups.pkr)})` : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.topups.cost_per_usd ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </CardContent>
        </Card>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">No card rows yet. Upload the sheet above.</p>
      )}

      {latest ? (
        <>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Where the money went · {latest.month}</h2>
          <Card className="mt-2 py-0">
            <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Line</TableHead>
                  <TableHead>Group</TableHead>
                  <TableHead className="text-right">Charges</TableHead>
                  <TableHead className="text-right">Charged</TableHead>
                  <TableHead className="text-right">About (PKR)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {latest.lines.map((l) => (
                  <TableRow key={l.key}>
                    <TableCell>{l.label}</TableCell>
                    <TableCell>{l.group === "ads" ? "Ads" : l.group === "tools" ? "Tools" : "Other"}</TableCell>
                    <TableCell className="text-right tabular-nums">{l.n}</TableCell>
                    <TableCell className="text-right tabular-nums">{usd(l.usd)}</TableCell>
                    <TableCell className="text-right tabular-nums">{l.pkr ? pkr(l.pkr) : "not costed yet"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </CardContent>
          </Card>
        </>
      ) : null}
    </Shell>
  );
}
