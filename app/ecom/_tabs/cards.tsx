import { CARD } from "@/lib/constants";
import type { Store } from "@/lib/types";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ReadMore } from "@/components/read-more";
import { CardEntriesPanel } from "@/components/card-entries-panel";
import { canOpen, shopLock } from "@/lib/access";
import { canEnterCard, canReviewCard } from "@/lib/live/card-entries";
import { readStore, summarize } from "@/lib/live/card-ledger";
import { Notice } from "./tabs";

const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pkr = (n: number) => `PKR ${Math.round(n).toLocaleString("en-PK")}`;
const DATE = /^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;

// Who sees the Card Balances tab: finance, and the e-commerce team (the card pays their ad platforms).
// A shop-locked login never does (cost data stays away from shop sessions).
export function canSeeCardBalances(email: string) {
  if (shopLock(email)) return false;
  return canOpen(email, "finance") || canOpen(email, "ecom");
}

// Card Balances: the dollar card that pays ad platforms and subscriptions. Reads the same ledger as /finance/card
// (lib/live/card-ledger.ts) and shows the same summary, without its upload or answer forms. The e-commerce team enters
// top-ups and spends here (CardEntriesPanel); finance reviews them, and uploads the sheet and answers unknown merchants
// on the Finance card page.
export async function CardsTab({ email, from, to, error, done }: { email: string; from?: string; to?: string; error?: string; done?: string }) {
  if (!canSeeCardBalances(email)) {
    return <Notice>
        Card balances (the dollar card that pays the ad platforms and subscriptions) are for finance and the e-commerce team.
        This login has neither. Ask an admin if you need them.
      </Notice>;
  }
  const finance = canOpen(email, "finance");

  const f = from && DATE.test(from) ? from : "";
  const t = to && DATE.test(to) ? to : "";
  const store: Store = await readStore();
  const filtered = f || t
    ? store.rows.filter((r) => (!f || r.d >= f) && (!t || r.d <= t))
    : store.rows;
  const s = summarize({ ...store, rows: filtered });
  const ranged = Boolean(f || t);
  const latest = s.months[0];
  const rateRow = s.months.find((m) => m.topups.cost_per_usd != null);
  const charged = s.months.reduce((acc, m) => acc + m.usd, 0);
  const aboutPkr = s.months.reduce((acc, m) => acc + m.pkr, 0);
  const uncosted = s.months.reduce((acc, m) => acc + m.uncosted_usd, 0);
  const topups = s.months.reduce((acc, m) => ({ n: acc.n + m.topups.n, usd: acc.usd + m.topups.usd, pkr: acc.pkr + m.topups.pkr }), { n: 0, usd: 0, pkr: 0 });

  return (
    <>
      <form method="get" action="/ecom" className="mt-4 flex flex-wrap items-end gap-2">
        <input type="hidden" name="tab" value="cards" />
        <label className="grid gap-1 text-xs text-muted-foreground">
          From
          <input type="date" name="from" defaultValue={f} className="h-9 rounded-md bg-card px-2 text-sm text-foreground ring-1 ring-foreground/10" />
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          To
          <input type="date" name="to" defaultValue={t} className="h-9 rounded-md bg-card px-2 text-sm text-foreground ring-1 ring-foreground/10" />
        </label>
        <Button type="submit" size="sm">Filter</Button>
        {ranged ? <Link href="/ecom?tab=cards" className="px-2 py-2 text-sm underline">Clear</Link> : null}
        <span className="ml-auto text-xs text-muted-foreground">{s.rows ? `${s.rows} rows${s.last_date ? `, to ${s.last_date}` : ""}` : "No card rows yet"}</span>
      </form>

      {!store.rows.length ? (
        <Notice>No card rows yet. Add the top-ups and spends below.</Notice>
      ) : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className={CARD}>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Card balance</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{!ranged && store.balance_usd != null ? usd(store.balance_usd) : "—"}</p>
          <p className="mt-1 text-xs text-muted-foreground">{ranged ? "Balance shows only for all dates" : store.balance_note}</p>
        </div>
        <div className={CARD}>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Charged</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{usd(charged)}</p>
          <p className="mt-1 text-xs text-muted-foreground">{s.months.length ? `${s.months.length} months shown` : "No charges in range"}</p>
        </div>
        <div className={CARD}>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">About in rupees</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{aboutPkr ? pkr(aboutPkr) : "—"}</p>
          <p className="mt-1 text-xs text-muted-foreground">{uncosted ? `${usd(uncosted)} not costed yet` : "Dollars times the last top-up rate"}</p>
        </div>
        <div className={CARD}>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Rs per $ (last top-up)</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{rateRow?.topups.cost_per_usd != null ? `Rs ${rateRow.topups.cost_per_usd.toFixed(2)}` : "—"}</p>
          <p className="mt-1 text-xs text-muted-foreground">{topups.n ? `${topups.n} top-ups, ${usd(topups.usd)}${topups.pkr ? ` for ${pkr(topups.pkr)}` : ""}` : "No top-ups in range"}</p>
        </div>
      </div>

      {s.unknown.length ? (
        <p className={`mt-3 text-sm ${CARD}`}>
          {s.unknown.length} unknown merchant{s.unknown.length === 1 ? "" : "s"} need a yes or no from finance.{" "}
          {finance ? <>Answer them on the <Link href="/finance/card" className="underline">Finance card page</Link>.</> : "Finance answers them on the Finance card page."}
        </p>
      ) : null}

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Months</h2>
      {s.months.length ? (
        <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead className="text-right">Charged</TableHead>
                <TableHead className="text-right">About (PKR)</TableHead>
                <TableHead className="text-right">Top-ups</TableHead>
                <TableHead className="text-right">Rs per $</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {s.months.map((m) => (
                <TableRow key={m.month}>
                  <TableCell>{m.month}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {usd(m.usd)}
                    {m.uncosted_usd ? <div className="text-xs text-muted-foreground">{usd(m.uncosted_usd)} not costed yet</div> : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{m.pkr ? pkr(m.pkr) : "not costed yet"}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.topups.n ? `${usd(m.topups.usd)} (${pkr(m.topups.pkr)})` : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.topups.cost_per_usd ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}

      {latest ? (
        <>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Where the money went · {latest.month}</h2>
          <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Merchant</TableHead>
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
          </div>
        </>
      ) : null}

      <CardEntriesPanel
        entries={store.entries.all}
        sheetLast={store.uploads[0]?.last_date ?? null}
        canEnter={canEnterCard(email)}
        canReview={canReviewCard(email)}
        back={`/ecom?tab=cards${f ? `&from=${f}` : ""}${t ? `&to=${t}` : ""}`}
        from={f}
        to={t}
        error={error}
        done={done}
      />

      <ReadMore text={s.cost_note ?? ""} lines={2} className="mt-6 text-xs text-muted-foreground" />
      <p className="mt-1 text-xs text-muted-foreground">Card numbers, tracking ids and the names on top-ups are not stored or shown here.</p>
    </>
  );
}
