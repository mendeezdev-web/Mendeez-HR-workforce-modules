import { CASH_FINANCE_ROLES, RECLOSE_REASON_MIN, SHOPS } from "@/lib/constants";
import type { ClosedMonth, ClosedMonthHead, CommissionFeed, CommissionRow, CommissionTerritory, Rewards } from "@/lib/types";
import { LinkTabs } from "@/components/link-tabs";
import { NavMenu } from "@/components/nav-menu";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { redirect } from "next/navigation";
import { person, shopLock } from "@/lib/access";
import { closeCommissionMonth, recloseCommissionMonth } from "@/lib/actions/commission-close";
import { monthsToClose } from "@/lib/commission-close";
import { getClosedMonth, listClosedMonths, listRecloses } from "@/lib/records/commission-history";
import { readTargetsConfig } from "@/lib/live/targets-config";
import { pktToday } from "@/lib/services/dates";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { monthUsable } from "@/lib/cron/promote-month";
import { pickShop } from "@/lib/access-shops";
import { payFeed, payScope } from "@/lib/pay-scope";
import { requireUser } from "@/lib/session";
import { getCommissionV2 } from "@/lib/live/commission-feed";
import { shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-PK");

function money(value: number | null | undefined) {
  return value == null ? "—" : "Rs " + pkr.format(Math.round(value));
}

function pct(value: number | null | undefined) {
  return value == null ? "—" : `${value}%`;
}

function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0);
}

function paceTone(value: number | null) {
  if (value == null) return "";
  if (value >= 100) return "text-emerald-700";
  if (value >= 75) return "text-amber-700";
  return "text-red-700";
}

const CLOSE_NOTES: Record<string, string> = {
  closewho: "Only finance closes a pay month.",
  closetable: "The closed-months table is not set up yet (scripts/sql/commission-history.sql). Nothing was closed.",
  closemonth: "Choose the month to close.",
  closenotover: "That month is not over yet. A month is closed after its last day.",
  closeearly: "Last month can be closed from the 2nd. On the 1st GTech is still taking the last day’s bills.",
  closeclosed: "That month is already closed. To work it out again, open it and use Close again.",
  closenotargets: "That month has no targets approved by Ata, so there is nothing to close.",
  closefail: "The month could not be worked out or stored just now. Nothing was closed; try again in a minute.",
  reclosemonth: "Choose a closed month to close again.",
  recloseold: "Only the newest closed month can be closed again.",
  reclosereason: "Write why the month is closed again, in a few words. Nothing was changed.",
  reclosesame: "Worked out again, nobody’s pay changes, so the stored statement stays as it is.",
  recloserace: "Someone else closed this month again a moment ago. Nothing was changed; read the new statement first.",
  reclosefail: "The month could not be worked out or stored just now. The stored statement is unchanged; try again in a minute.",
};

const SORTS = [
  { id: "sales", label: "Sales, high to low" },
  { id: "achieved", label: "Achieved %" },
  { id: "pace", label: "Month-end pace" },
  { id: "name", label: "Name" },
] as const;

export default async function CommissionPage({ searchParams }: { searchParams: Promise<{ shop?: string; month?: string; e?: string; closed?: string; sort?: string }> }) {
  // not requireModule("outlets"): finance and HR see pay without having the shop screens
  const email = await requireUser();
  const pay = await payScope(email);
  if (!pay) redirect("/read-only?why=pay");
  const raw = await searchParams;
  const shops = SHOPS.filter((s) => pay.shops.includes(s.code));
  // "All shops" is every shop for head office, and for an area or regional manager their own shops together. It is
  // the default for anyone with more than one shop; a shop login keeps its one shop.
  const many = pay.all || shops.length > 1;
  const asked = shops.find((shop) => shop.code === raw.shop);
  const chosen = asked || (many ? undefined : pickShop(shops, raw.shop));
  const own = new Set<string>(shops.map((shop) => shop.code));

  // Closed months: the final statement stored at the close, shown as it was paid. The current month is live from GTech.
  const closedList: ClosedMonthHead[] | null = await listClosedMonths();
  const askedMonth = /^\d{4}-\d{2}$/.test(raw.month || "") && closedList?.some((row) => row.month === raw.month) ? String(raw.month) : "";
  let feed: CommissionFeed | null = null;
  let stored: ClosedMonth | null = null;
  let error = "";
  try {
    if (askedMonth) {
      stored = await getClosedMonth(askedMonth);
      feed = stored ? payFeed(stored.feed, pay) : null;
      if (!feed) error = "That closed month could not be read.";
    } else {
      feed = payFeed(await getCommissionV2(), pay);
    }
  } catch {
    error = askedMonth ? "That closed month could not be read just now." : "The commission feed did not answer. The GTech SQL login may be blocked from this PC.";
  }
  const finance = !shopLock(email) && CASH_FINANCE_ROLES.has(person(email)?.role || "");
  const toClose = finance && closedList ? monthsToClose(pktToday(), closedList.map((row) => row.month), Object.entries(((await readTargetsConfig().catch(() => null))?.months || {}) as Record<string, { approved?: boolean }>).filter(([, row]) => monthUsable(row)).map(([m]) => m)) : [];
  // only the newest closed month can be closed again; every earlier statement of it is listed with the reason
  const mayReclose = finance && !!stored && closedList?.map((row) => row.month).sort().pop() === stored.month;
  const recloses = finance && stored ? await listRecloses(stored.month) : [];
  const monthQuery = askedMonth ? `&month=${askedMonth}` : "";

  const inScope = (code: string) => (chosen ? code === chosen.code : pay.all || own.has(code));
  // Highest sales first by default (bug doc tab 74); the Sort by tabs above the table pick another order.
  const sort = SORTS.some((s) => s.id === raw.sort) ? String(raw.sort) : "sales";
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
  const order: Record<string, (a: CommissionRow, b: CommissionRow) => number> = {
    sales: (a, b) => n(b.net) - n(a.net),
    achieved: (a, b) => n(b.achievement) - n(a.achievement),
    pace: (a, b) => n(b.proj_achievement) - n(a.proj_achievement),
    name: () => 0,
  };
  const staff = ((feed?.staff || []) as unknown as CommissionRow[])
    .filter((row) => inScope(row.store_code))
    .sort((a, b) => order[sort](a, b) || a.name.localeCompare(b.name));
  const managers = (feed?.managers || []).filter((row) => inScope(row.store_code)).sort((a, b) => n(b.shop_net) - n(a.shop_net) || a.name.localeCompare(b.name));
  const warnings = (feed?.roster_warnings || []).filter((row) => inScope(row.shop_code));
  const rewards = (feed?.rewards || {}) as unknown as Rewards;
  const territories = feed?.regions ? Object.entries(feed.regions as unknown as Record<string, CommissionTerritory>) : [];

  const headOffice = sum(staff.map((row) => row.head_office));
  const bounty = sum(staff.map((row) => row.bounty));
  const tillCash = sum(staff.map((row) => row.till_cash));
  const managerPay = sum(managers.map((row) => row.manager_pay));

  return (
    <Shell title="Commission" email={email}>
      {shops.length > 1 ? (
        <div className="flex flex-wrap items-center gap-3">
          <NavMenu
            label="Shop"
            items={[
              { href: `/outlets/commission?shop=all${monthQuery}`, label: pay.all ? "All shops" : `All shops (${shops.length})`, current: !chosen },
              ...shops.map((shop) => ({ href: `/outlets/commission?shop=${shop.code}${monthQuery}`, label: shop.name, current: chosen?.code === shop.code })),
            ]}
          />
        </div>
      ) : null}
      {closedList?.length ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <NavMenu
            label="Month"
            items={[
              { href: `/outlets/commission?shop=${chosen?.code || "all"}`, label: "This month (live)", current: !askedMonth },
              ...closedList.map((row) => ({ href: `/outlets/commission?shop=${chosen?.code || "all"}&month=${row.month}`, label: `${row.month} (closed)`, current: askedMonth === row.month })),
            ]}
          />
        </div>
      ) : null}
      {raw.e && CLOSE_NOTES[raw.e] ? <Card className="mt-4 text-red-700"><CardContent>{CLOSE_NOTES[raw.e]}</CardContent></Card> : null}
      {raw.closed && stored ? <Card className="mt-4"><CardContent>{raw.closed === "2" ? `${stored.month} was closed again. This is the new statement; the one it replaced is kept below.` : `${stored.month} is closed. This is its final statement.`}</CardContent></Card> : null}
      {stored ? (
        <Card className="mt-4">
          <CardContent>
            <span className="font-medium">Final statement of {stored.month}.</span> Closed {String(stored.closed_at).slice(0, 10)} by {stored.closed_by}, on {stored.rates_from === "archive" ? "the rates kept for that month" : "the rates in force at the close"}.{pay.all ? ` Ladder ${money(stored.summary.ladder)}, old-stock bounty ${money(stored.summary.bounty)}, managers ${money(stored.summary.manager_pay)}, till cash ${money(stored.summary.till_cash)}.` : ""} These figures do not change unless finance closes the month again.
            {recloses.length ? (
              <ul className="mt-3 grid gap-1 text-muted-foreground">
                {recloses.map((row) => (
                  <li key={row.replaced_at}>
                    Closed again {String(row.replaced_at).slice(0, 10)} by {row.replaced_by}: {row.reason}. Before: head office {money(row.summary.head_office_total)}, till cash {money(row.summary.till_cash)}.
                  </li>
                ))}
              </ul>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
      {mayReclose && stored ? (
        <form action={recloseCommissionMonth} className="mt-4">
          <input type="hidden" name="month" value={stored.month} />
          <Card>
            <CardContent className="flex flex-wrap items-end gap-3">
              <Label className="grid min-w-64 flex-1 gap-1 leading-normal font-normal">
                Close {stored.month} again: why
                <Input name="reason" required minLength={RECLOSE_REASON_MIN} maxLength={300} placeholder="e.g. a seller was on the wrong shop in the roster" />
              </Label>
              <Button type="submit" variant="outline">Close again</Button>
              <p className="basis-full text-muted-foreground">Works the month out again from GTech and replaces the statement above. The old statement is kept with your name and the reason. If anyone was already paid, settle the difference with them.</p>
            </CardContent>
          </Card>
        </form>
      ) : null}
      {toClose.length ? (
        <form action={closeCommissionMonth} className="mt-4">
          <Card>
            <CardContent className="flex flex-wrap items-end gap-3">
              <Label className="grid justify-items-start gap-1 leading-normal font-normal">
                Close a finished month
                <NativeSelect name="month" defaultValue={toClose[0]}>
                  {toClose.map((month) => (
                    <NativeSelectOption key={month} value={month}>{month}</NativeSelectOption>
                  ))}
                </NativeSelect>
              </Label>
              <Button type="submit" variant="outline">Close month</Button>
              <p className="basis-full text-muted-foreground">Closing works the month out one last time and stores it as the final statement. Check the roster and the targets of that month first: closing it again afterwards needs a reason, and both statements are kept.</p>
            </CardContent>
          </Card>
        </form>
      ) : null}
      {error ? <Card className="mt-4"><CardContent>{error}</CardContent></Card> : null}
      {feed?.target_pending ? (
        <Card className="mt-4"><CardContent><span className="font-medium">Target pending.</span> Ata has not approved this month&apos;s targets yet, so the head-office reward and the manager reward wait and show as 0. Sales and till cash are counted as usual.</CardContent></Card>
      ) : null}
      {feed ? (
        <>
          <ReadMore
            text={`${chosen?.name || "All shops"}. ${feed.month}, ${feed.as_of}. Read ${feed.generated} PKT. Head-office reward is paid monthly. Till cash is paid at the shop till the same day, from petty cash. Projected sales is what each person reaches by month end if they keep this month's rate so far, and pace is that against their target.`}
            lines={2}
            className="mt-4 text-sm text-muted-foreground"
          />
          {/* the pay files are for finance and the owner; everyone else reads the table here */}
          {!pay.file || stored ? null : (
            <p className="mt-2 flex flex-wrap gap-3 text-sm">
              <a className="underline underline-offset-4" href={`/outlets/commission/export?type=staff&shop=${chosen?.code || "all"}`}>Download salespeople CSV</a>
              <a className="underline underline-offset-4" href={`/outlets/commission/export?type=managers&shop=${chosen?.code || "all"}`}>Download managers CSV</a>
            </p>
          )}

          <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Head-office reward" value={money(headOffice)} sub="Base ladder plus old-stock bounty" />
            <Stat label="Old-stock bounty" value={money(bounty)} sub={rewards.aged_bounty?.status || "Not live this month"} />
            <Stat label="Manager reward" value={money(managerPay)} sub={`${managers.length} managers`} />
            <Stat label="Till cash" value={money(tillCash)} sub="Paid at the till from petty cash" />
          </section>

          {warnings.length ? (
            <Card className="mt-4">
              <CardContent>
                <p className="mb-2 font-medium">Roster to check before pay</p>
                <ul className="grid gap-1">
                  {warnings.map((warning, index) => (
                    <li key={`${warning.shop_code}-${index}`} className="text-muted-foreground">
                      <span className="text-foreground">{warning.shop}:</span> {warning.note}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          {managers.length ? (
            <>
              <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Manager reward <span className="normal-case tracking-normal">· highest shop sales first</span></h2>
              <Card className="mt-2 py-0">
                <CardContent className="px-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Manager</TableHead>
                        <TableHead>Shop</TableHead>
                        <TableHead className="text-right">Shop target</TableHead>
                        <TableHead className="text-right">Shop sales</TableHead>
                        <TableHead className="text-right">Achieved</TableHead>
                        <TableHead>Band</TableHead>
                        <TableHead className="text-right">Manager reward</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {managers.map((row) => (
                        <TableRow key={`${row.store_code}-${row.code}`}>
                          <TableCell className="font-medium">{row.name}</TableCell>
                          <TableCell>{row.store}</TableCell>
                          <TableCell className="text-right">{money(row.shop_target)}</TableCell>
                          <TableCell className="text-right">{money(row.shop_net)}</TableCell>
                          <TableCell className={`text-right ${paceTone(row.shop_achievement)}`}>{pct(row.shop_achievement)}</TableCell>
                          <TableCell>{row.band || "—"}</TableCell>
                          <TableCell className="text-right font-medium">{money(row.manager_pay)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </>
          ) : null}

          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Each salesperson</h2>
          <p className="mt-1 text-sm text-muted-foreground">A GTech slip for one shop can show different sales. {stored ? "Here" : "Here today is not counted yet,"} gift card (GiftKarte) bills are left out, and sales a person made at another shop are included.</p>
          <LinkTabs
            label="Sort by"
            className="mt-2"
            items={SORTS.map((s) => ({
              href: `/outlets/commission?shop=${chosen?.code || "all"}${monthQuery}${s.id === "sales" ? "" : `&sort=${s.id}`}`,
              label: s.label,
              current: s.id === sort,
            }))}
          />
          <Card className="mt-2 py-0">
            <CardContent className="px-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Salesperson</TableHead>
                    {chosen ? null : <TableHead>Shop</TableHead>}
                    <TableHead className="text-right">Target</TableHead>
                    <TableHead className="text-right">Sales</TableHead>
                    <TableHead className="text-right">Achieved</TableHead>
                    <TableHead className="text-right">Projected sales</TableHead>
                    <TableHead className="text-right">Month-end pace</TableHead>
                    <TableHead className="text-right">Base reward</TableHead>
                    <TableHead className="text-right">Old-stock bounty</TableHead>
                    <TableHead className="text-right">Head-office reward</TableHead>
                    <TableHead className="text-right">Till cash</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {staff.map((row) => (
                    <TableRow key={`${row.store_code}-${row.code}`}>
                      <TableCell className="font-medium">{row.name}</TableCell>
                      {chosen ? null : <TableCell className={row.off_roster ? "text-muted-foreground" : ""}>{row.store}</TableCell>}
                      <TableCell className="text-right">{row.target ? money(row.target) : "—"}</TableCell>
                      <TableCell className="text-right">{money(row.net)}</TableCell>
                      <TableCell className="text-right">{pct(row.achievement)}</TableCell>
                      <TableCell className="text-right">{money(row.proj_net)}</TableCell>
                      <TableCell className={`text-right font-medium ${paceTone(row.proj_achievement)}`}>{pct(row.proj_achievement)}</TableCell>
                      <TableCell className="text-right">{money(row.base)}</TableCell>
                      <TableCell className="text-right">{money(row.bounty)}</TableCell>
                      <TableCell className="text-right font-medium">{money(row.head_office)}</TableCell>
                      <TableCell className="text-right">{money(row.till_cash)}</TableCell>
                    </TableRow>
                  ))}
                  {!staff.length ? (
                    <TableRow>
                      <TableCell colSpan={chosen ? 10 : 11} className="text-muted-foreground">No salespeople in this shop this month.</TableCell>
                    </TableRow>
                  ) : (
                    <TableRow className="font-medium">
                      <TableCell>Total</TableCell>
                      {chosen ? null : <TableCell />}
                      <TableCell className="text-right">{money(sum(staff.map((row) => row.target)))}</TableCell>
                      <TableCell className="text-right">{money(sum(staff.map((row) => row.net)))}</TableCell>
                      <TableCell />
                      <TableCell className="text-right">{money(sum(staff.map((row) => row.proj_net || 0)))}</TableCell>
                      <TableCell />
                      <TableCell className="text-right">{money(sum(staff.map((row) => row.base)))}</TableCell>
                      <TableCell className="text-right">{money(bounty)}</TableCell>
                      <TableCell className="text-right">{money(headOffice)}</TableCell>
                      <TableCell className="text-right">{money(tillCash)}</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {territories.length ? (
            <>
              <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Regional sales managers</h2>
              <div className="mt-2 grid gap-3 md:grid-cols-2">
                {territories.map(([key, territory]) => (
                  <Card key={key}>
                    <CardContent>
                      <p className="text-sm font-medium">{territory.label || key}</p>
                      <p className="text-xs text-muted-foreground">{territory.manager || "No manager named"}</p>
                      <p className="mt-2 text-sm">
                        {money(territory.net)} of {money(territory.target)} · {pct(territory.achievement)}
                      </p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Shops at the gate: {territory.shops_at_gate} of {territory.shops_needed} needed. {territory.pays ? `Pays at ${territory.tier_reached}%.` : "Does not pay yet."}
                      </p>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </>
          ) : null}

          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">How the reward works</h2>
          <div className="mt-2 grid gap-3 md:grid-cols-2">
            <Card>
              <CardContent>
                <p className="font-medium">Target</p>
                <ReadMore text="Each shop’s monthly target is split equally among its salespeople, so each person has a personal target. Managers have no personal target. A shop with no manager pays no manager reward." lines={2} className="mt-1 text-muted-foreground" />
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <p className="font-medium">Salesperson base reward</p>
                <ul className="mt-1 grid gap-0.5 text-muted-foreground">
                  {(rewards.base_tiers || []).map((tier) => (
                    <li key={tier.min_achievement_pct}>From {tier.min_achievement_pct}% of personal target: {money(tier.amount)}</li>
                  ))}
                </ul>
                <p className="mt-1 text-xs text-muted-foreground">Nothing below the first rung. The accelerator is retired.</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <p className="font-medium">Till cash per bill</p>
                <ul className="mt-1 grid gap-0.5 text-muted-foreground">
                  {(rewards.cash_slabs || []).map((slab) => (
                    <li key={slab.min_bill}>Purchase from {money(slab.min_bill)}: {money(slab.bonus)}</li>
                  ))}
                </ul>
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <p className="font-medium">Manager reward by shop size</p>
                <ul className="mt-1 grid gap-2 text-muted-foreground">
                  {(rewards.manager_bands || []).map((band) => (
                    <li key={band.band}>
                      <span className="text-foreground">{band.band}</span> (target from {money(band.min)}):{" "}
                      {band.tiers.map((tier) => `${tier.min}% → ${money(tier.amount)}`).join(", ")}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
            <Card className="md:col-span-2">
              <CardContent>
                <p className="font-medium">Old-stock bounty</p>
                <ReadMore
                  text={`${rewards.aged_bounty?.status || "Not live this month."}${rewards.aged_bounty?.tiers?.length ? ` Paid by design age: ${rewards.aged_bounty.tiers.map((tier) => `${tier.min_age_days}+ days ${tier.pct}%`).join(", ")}.` : ""}`}
                  lines={2}
                  className="mt-1 text-muted-foreground"
                />
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}
    </Shell>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <Card>
      <CardContent>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
        <p className="mt-1 text-xs text-muted-foreground">{sub}</p>
      </CardContent>
    </Card>
  );
}
