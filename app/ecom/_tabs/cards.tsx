import { Info } from "@/components/info";
import { ISO_DATE_STRICT_RE, VIEW_ONLY_ROLES } from "@/lib/constants";
import type { AedVendorSummary, Store } from "@/lib/types";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ReadMore } from "@/components/read-more";
import { CardEntriesPanel } from "@/components/card-entries-panel";
import { canOpen, person, shopLock } from "@/lib/access";
import { activeCards, canEnterCard, canManageCards, canReviewCard, cardLabel, isOwnEntry } from "@/lib/live/card-entries";
import { cardBalances, cardStore, readStore, summarize } from "@/lib/live/card-ledger";
import { PayCardPicker } from "@/components/pay-cards";
import { usdRates } from "@/lib/api/fx";
import { liveVendors, readAed, toUsd, vendorSummary } from "@/lib/live/aed-vendors";
import { pktToday } from "@/lib/services/dates";
import { Notice } from "./tabs";

const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pkr = (n: number) => `PKR ${Math.round(n).toLocaleString("en-PK")}`;

// The currency the four cards are shown in. The card itself is in dollars; rupees are the main view.
const CURRENCIES = [
  { key: "pkr", label: "PKR", name: "rupees" },
  { key: "usd", label: "USD", name: "US dollars" },
  { key: "aed", label: "AED", name: "dirhams" },
] as const;
type Cur = (typeof CURRENCIES)[number]["key"];
const aedFmt = (n: number) => `AED ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const DATE_LABEL = "grid justify-items-start gap-1 text-xs leading-normal font-normal text-muted-foreground";
const DATE_INPUT = "h-9 w-auto bg-card text-foreground";

// Who sees the Card Balances tab: finance, and the e-commerce team (the card pays their ad platforms).
// A shop-locked login never does (cost data stays away from shop sessions), and neither does the outside ad agency,
// whatever screens its role is given later. The AED card vendors tab and its CSV use this same rule.
export function canSeeCardBalances(email: string) {
  if (shopLock(email) || VIEW_ONLY_ROLES.has(person(email)?.role || "")) return false;
  return canOpen(email, "finance") || canOpen(email, "ecom");
}

/** The AED vendors' cards with their balance now, the same figures as the AED card vendors tab. null = could not be read. */
async function vendorCards(): Promise<AedVendorSummary[] | null> {
  try {
    const { doc } = await readAed();
    return liveVendors(doc).map((v) => vendorSummary(doc, v, "", "", pktToday()));
  } catch {
    return null;
  }
}

/** One tile per vendor card; it opens the vendor. The vendors have their own dirham ledger, so they are not part of "All cards". */
function VendorCards({ vendors, cur }: { vendors: AedVendorSummary[] | null; cur: Cur }) {
  if (vendors && !vendors.length) return null;
  const shown = (v: AedVendorSummary) =>
    cur === "usd" ? usd(toUsd(v.balance)) : cur === "pkr" && v.rate ? pkr(v.balance * v.rate.rate) : aedFmt(v.balance);
  return (
    <section className="mt-4">
      <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Vendor cards (AED)</h2>
      {vendors ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {vendors.map((v) => (
            <Link key={v.vendor.id} href={`/ecom?tab=aed&vendor=${v.vendor.id}`} className="group block rounded-xl">
              <Card size="sm" className="h-full transition group-hover:ring-foreground/30">
                <CardContent>
                  <span className="block font-medium">{v.vendor.name} {v.vendor.card4 ? <span className="font-normal text-muted-foreground">••{v.vendor.card4}</span> : null}</span>
                  <span className={`mt-1 block text-lg font-semibold tabular-nums ${v.balance < 0 ? "text-red-700" : ""}`}>{v.last || v.balance ? shown(v) : "—"}</span>
                  <span className="block text-xs text-muted-foreground">
                    {v.last || v.balance ? `${cur === "aed" ? "" : `${aedFmt(v.balance)}${cur === "pkr" ? (v.rate ? ` at Rs ${v.rate.rate.toFixed(2)}` : ", no rupee rate yet") : ""} · `}balance now${v.last ? `, last entry ${v.last}` : ""}` : "Nothing entered yet"}
                  </span>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      ) : <p className="mt-2 text-sm text-muted-foreground">The vendor cards could not be read just now. Reload the page in a minute.</p>}
    </section>
  );
}

// Card Balances: the dollar card that pays ad platforms and subscriptions. Reads the same ledger as /finance/card
// (lib/live/card-ledger.ts) and shows the same summary, without its upload or answer forms. The e-commerce team enters
// top-ups and spends here (CardEntriesPanel); finance reviews them, and uploads the sheet and answers unknown merchants
// on the Finance card page.
export async function CardsTab({ email, from, to, cur: curQ, card: cardQ, error, done }: { email: string; from?: string; to?: string; cur?: string; card?: string; error?: string; done?: string }) {
  if (!canSeeCardBalances(email)) {
    return <Notice>
        Card balances (the dollar card that pays the ad platforms and subscriptions) are for finance and the e-commerce team.
        This login has neither. Ask an admin if you need them.
      </Notice>;
  }
  const finance = canOpen(email, "finance");

  const f = from && ISO_DATE_STRICT_RE.test(from) ? from : "";
  const t = to && ISO_DATE_STRICT_RE.test(to) ? to : "";
  const cur: Cur = CURRENCIES.find((c) => c.key === curQ)?.key ?? "pkr";
  const [whole, fx, vendors]: [Store, Awaited<ReturnType<typeof usdRates>>, AedVendorSummary[] | null] = await Promise.all([readStore(), usdRates(), vendorCards()]);
  // one payment card chosen: the tiles, months and entries below are that card's only
  const picked = activeCards(whole.cards).find((c) => c.id === cardQ) ?? null;
  const store: Store = picked ? cardStore(whole, picked) : whole;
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
  // Dollars into the chosen currency. Rupees per dollar: what the last top-up really cost when there is one, else
  // today's market rate. Dirhams per dollar: the market rate (the dirham is pegged, 3.6725).
  const ownRate = rateRow?.topups.cost_per_usd ?? null;
  const pkrPerUsd = ownRate ?? fx.pkr;
  const per = cur === "usd" ? 1 : cur === "aed" ? fx.aed : pkrPerUsd;
  const money = (dollars: number) => (per == null ? "—" : cur === "usd" ? usd(dollars) : cur === "aed" ? aedFmt(dollars * per) : pkr(dollars * per));
  const alsoUsd = (dollars: number) => (cur === "usd" ? "" : `${usd(dollars)} · `);
  const rateNote = cur === "usd" ? "The card is in US dollars: no conversion."
    : cur === "aed" ? `$1 = AED ${fx.aed.toFixed(4)} (${fx.live ? `market rate${fx.day ? ` of ${fx.day}` : ""}` : "the dirham's fixed peg"}).`
    : pkrPerUsd == null ? "No rupee rate: there is no top-up to take it from and the market rate could not be read. Try again later."
    : ownRate != null ? `$1 = Rs ${ownRate.toFixed(2)}, what the last top-up cost.${fx.pkr ? ` Market rate${fx.day ? ` of ${fx.day}` : ""}: Rs ${fx.pkr.toFixed(2)}.` : ""}`
    : `$1 = Rs ${pkrPerUsd.toFixed(2)}, the market rate${fx.day ? ` of ${fx.day}` : ""} (no top-up to take the real cost from).`;
  const pageHref = (c: Cur, card: string, dates = true) => `/ecom?tab=cards${dates && f ? `&from=${f}` : ""}${dates && t ? `&to=${t}` : ""}${c === "pkr" ? "" : `&cur=${c}`}${card ? `&card=${card}` : ""}`;
  const curHref = (c: Cur) => pageHref(c, picked?.id ?? "");
  // the real rupee cost of the charges (dollars times the top-up rate in force), shown in the chosen currency
  const costed = cur === "pkr" ? pkr(aboutPkr) : pkrPerUsd == null ? "—" : cur === "usd" ? usd(aboutPkr / pkrPerUsd) : aedFmt((aboutPkr / pkrPerUsd) * fx.aed);
  const topups = s.months.reduce((acc, m) => ({ n: acc.n + m.topups.n, usd: acc.usd + m.topups.usd, pkr: acc.pkr + m.topups.pkr }), { n: 0, usd: 0, pkr: 0 });

  return (
    <>
      <form method="get" action="/ecom" className="mt-4 flex flex-wrap items-end gap-2">
        <input type="hidden" name="tab" value="cards" />
        {cur !== "pkr" ? <input type="hidden" name="cur" value={cur} /> : null}
        {picked ? <input type="hidden" name="card" value={picked.id} /> : null}
        <Label className={DATE_LABEL}>
          From
          <Input type="date" name="from" defaultValue={f} className={DATE_INPUT} />
        </Label>
        <Label className={DATE_LABEL}>
          To
          <Input type="date" name="to" defaultValue={t} className={DATE_INPUT} />
        </Label>
        <Button type="submit" size="sm">Filter</Button>
        {ranged ? <Link href={pageHref(cur, picked?.id ?? "", false)} className="px-2 py-2 text-sm underline">Clear</Link> : null}
        <span className="ml-auto text-xs text-muted-foreground">{s.rows ? `${s.rows} rows${s.last_date ? `, to ${s.last_date}` : ""}` : "No card rows yet"}</span>
      </form>

      <PayCardPicker
        balances={cardBalances(whole)}
        selected={picked?.id ?? ""}
        href={(card) => pageHref(cur, card)}
        money={money}
        allBalance={whole.balance_usd}
        canManage={canManageCards(email)}
        back={curHref(cur)}
      />
      <VendorCards vendors={vendors} cur={cur} />

      {!store.rows.length ? (
        <Notice>{picked ? `Nothing is entered on ${cardLabel(picked)} yet. Add its top-ups and spends below.` : "No card rows yet. Add the top-ups and spends below."}</Notice>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-xs text-muted-foreground">Show the cards in</span>
        <nav className="flex gap-1" aria-label="Currency">
          {CURRENCIES.map((c) => (
            <Link key={c.key} href={curHref(c.key)} title={c.name} aria-current={cur === c.key ? "true" : undefined} className={buttonVariants({ variant: cur === c.key ? "default" : "outline", size: "sm" })}>{c.label}</Link>
          ))}
        </nav>
        <span className="text-xs text-muted-foreground">
          {rateNote}{fx.live && (cur === "aed" || (cur === "pkr" && fx.pkr)) ? <> <a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer" className="underline">Rates by Exchange Rate API</a></> : null}
        </span>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{picked ? `Balance · ${cardLabel(picked)}` : "Card balance"}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{!ranged && store.balance_usd != null ? money(store.balance_usd) : "—"}</p>
            <p className="mt-1 text-xs text-muted-foreground">{ranged ? "Balance shows only for all dates" : `${store.balance_usd != null ? alsoUsd(store.balance_usd) : ""}${store.balance_note}`}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Charged</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{money(charged)}</p>
            <p className="mt-1 text-xs text-muted-foreground">{alsoUsd(charged)}{s.months.length ? `${s.months.length} months shown` : "No charges in range"}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{cur === "pkr" ? "About in rupees" : `Costed charges, in ${cur === "usd" ? "dollars" : "dirhams"}`}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{aboutPkr ? costed : "—"}</p>
            <p className="mt-1 text-xs text-muted-foreground">{cur !== "pkr" && aboutPkr ? `${pkr(aboutPkr)} · ` : ""}{uncosted ? `${usd(uncosted)} not costed yet` : "Dollars times the last top-up rate"}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Rs per $ (last top-up)</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{rateRow?.topups.cost_per_usd != null ? `Rs ${rateRow.topups.cost_per_usd.toFixed(2)}` : "—"}</p>
            <p className="mt-1 text-xs text-muted-foreground">{topups.n ? `${topups.n} top-ups, ${usd(topups.usd)}${topups.pkr ? ` for ${pkr(topups.pkr)}` : ""}` : "No top-ups in range"}</p>
          </CardContent>
        </Card>
      </div>

      {s.unknown.length ? (
        <Card className="mt-3">
          <CardContent>
            {s.unknown.length} unknown merchant{s.unknown.length === 1 ? "" : "s"} need a yes or no from finance.{" "}
            {finance ? <>Answer them on the <Link href="/finance/card" className="underline">Finance card page</Link>.</> : "Finance answers them on the Finance card page."}
          </CardContent>
        </Card>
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
          </CardContent>
        </Card>
      ) : null}

      {latest ? (
        <>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Where the money went · {latest.month}</h2>
          <Card className="mt-2 py-0">
            <CardContent className="px-0">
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
            </CardContent>
          </Card>
        </>
      ) : null}

      <CardEntriesPanel
        entries={store.entries.all}
        cards={whole.cards}
        card={picked?.id}
        sheetLast={picked ? null : store.uploads[0]?.last_date ?? null}
        canEnter={canEnterCard(email)}
        canReview={canReviewCard(email)}
        own={store.entries.all.filter((e) => isOwnEntry(e, email)).map((e) => e.id)}
        back={curHref(cur)}
        from={f}
        to={t}
        error={error}
        done={done}
      />

      <ReadMore text={s.cost_note ?? ""} lines={2} className="mt-6 text-xs text-muted-foreground" />
      <p className="mt-1 text-xs text-muted-foreground"><Info label="How this works">Card numbers, tracking ids and the names on top-ups are not stored or shown here.</Info></p>
    </>
  );
}
