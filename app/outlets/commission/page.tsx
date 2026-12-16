import type { CommissionFeed, CommissionRow, CommissionTerritory, Rewards } from "@/lib/types";
import { NavMenu } from "@/components/nav-menu";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule, shopLock } from "@/lib/access";
import { pickShop, scopedShopsOrLeave, scopeFor } from "@/lib/access-shops";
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

export default async function CommissionPage({ searchParams }: { searchParams: Promise<{ shop?: string }> }) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  const scope = await scopeFor(email);
  const shops = await scopedShopsOrLeave(email);
  // "All shops" is every shop for head office, and for an area or regional manager their own shops together. It is
  // the default for anyone with more than one shop; a shop login keeps its one shop.
  const many = scope.all || shops.length > 1;
  const asked = shops.find((shop) => shop.code === raw.shop);
  const chosen = asked || (many ? undefined : pickShop(shops, raw.shop));
  const own = new Set<string>(shops.map((shop) => shop.code));

  let feed: CommissionFeed | null = null;
  let error = "";
  try {
    feed = await getCommissionV2();
  } catch {
    error = "The commission feed did not answer. The GTech SQL login may be blocked from this PC.";
  }

  const inScope = (code: string) => (chosen ? code === chosen.code : scope.all || own.has(code));
  // highest sales first (bug doc tab 74)
  const staff = ((feed?.staff || []) as unknown as CommissionRow[]).filter((row) => inScope(row.store_code)).sort((a, b) => b.net - a.net || a.name.localeCompare(b.name));
  const managers = (feed?.managers || []).filter((row) => inScope(row.store_code)).sort((a, b) => (b.shop_net || 0) - (a.shop_net || 0) || a.name.localeCompare(b.name));
  const warnings = (feed?.roster_warnings || []).filter((row) => inScope(row.shop_code));
  const rewards = (feed?.rewards || {}) as unknown as Rewards;
  const territories = scope.all && feed?.regions ? Object.entries(feed.regions as unknown as Record<string, CommissionTerritory>) : [];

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
              { href: "/outlets/commission?shop=all", label: scope.all ? "All shops" : `All shops (${shops.length})`, current: !chosen },
              ...shops.map((shop) => ({ href: `/outlets/commission?shop=${shop.code}`, label: shop.name, current: chosen?.code === shop.code })),
            ]}
          />
        </div>
      ) : null}
      {error ? <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{error}</p> : null}
      {feed ? (
        <>
          <ReadMore
            text={`${chosen?.name || "All shops"}. ${feed.month}, ${feed.as_of}. Read ${feed.generated} PKT. Head-office reward is paid monthly. Till cash is paid at the shop till the same day, from petty cash. Projected sales is what each person reaches by month end if they keep this month's rate so far, and pace is that against their target.`}
            lines={2}
            className="mt-4 text-sm text-muted-foreground"
          />
          {/* the pay files are for managers and head office; a shop login reads its own table here */}
          {shopLock(email) ? null : (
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
            <div className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">
              <p className="mb-2 font-medium">Roster to check before pay</p>
              <ul className="grid gap-1">
                {warnings.map((warning, index) => (
                  <li key={`${warning.shop_code}-${index}`} className="text-muted-foreground">
                    <span className="text-foreground">{warning.shop}:</span> {warning.note}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {managers.length ? (
            <>
              <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Manager reward</h2>
              <div className="mt-2 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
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
              </div>
            </>
          ) : null}

          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Each salesperson</h2>
          <div className="mt-2 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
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
          </div>

          {territories.length ? (
            <>
              <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Regional sales managers</h2>
              <div className="mt-2 grid gap-3 md:grid-cols-2">
                {territories.map(([key, territory]) => (
                  <div key={key} className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
                    <p className="text-sm font-medium">{territory.label || key}</p>
                    <p className="text-xs text-muted-foreground">{territory.manager || "No manager named"}</p>
                    <p className="mt-2 text-sm">
                      {money(territory.net)} of {money(territory.target)} · {pct(territory.achievement)}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Shops at the gate: {territory.shops_at_gate} of {territory.shops_needed} needed. {territory.pays ? `Pays at ${territory.tier_reached}%.` : "Does not pay yet."}
                    </p>
                  </div>
                ))}
              </div>
            </>
          ) : null}

          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">How the reward works</h2>
          <div className="mt-2 grid gap-3 md:grid-cols-2">
            <div className="rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">
              <p className="font-medium">Target</p>
              <ReadMore text="Each shop’s monthly target is split equally among its salespeople, so each person has a personal target. Managers have no personal target. A shop with no manager pays no manager reward." lines={2} className="mt-1 text-muted-foreground" />
            </div>
            <div className="rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">
              <p className="font-medium">Salesperson base reward</p>
              <ul className="mt-1 grid gap-0.5 text-muted-foreground">
                {(rewards.base_tiers || []).map((tier) => (
                  <li key={tier.min_achievement_pct}>From {tier.min_achievement_pct}% of personal target: {money(tier.amount)}</li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-muted-foreground">Nothing below the first rung. The accelerator is retired.</p>
            </div>
            <div className="rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">
              <p className="font-medium">Till cash per bill</p>
              <ul className="mt-1 grid gap-0.5 text-muted-foreground">
                {(rewards.cash_slabs || []).map((slab) => (
                  <li key={slab.min_bill}>Purchase from {money(slab.min_bill)}: {money(slab.bonus)}</li>
                ))}
              </ul>
              {/* The bill-merge rule is for head office only: shown to shop staff it invites splitting bills. */}
              {scope.all ? <p className="mt-1 text-xs text-muted-foreground">Several bills from one customer within 10 minutes count as one purchase.</p> : null}
            </div>
            <div className="rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">
              <p className="font-medium">Manager reward by shop size</p>
              <ul className="mt-1 grid gap-2 text-muted-foreground">
                {(rewards.manager_bands || []).map((band) => (
                  <li key={band.band}>
                    <span className="text-foreground">{band.band}</span> (target from {money(band.min)}):{" "}
                    {band.tiers.map((tier) => `${tier.min}% → ${money(tier.amount)}`).join(", ")}
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10 md:col-span-2">
              <p className="font-medium">Old-stock bounty</p>
              <ReadMore
                text={`${rewards.aged_bounty?.status || "Not live this month."}${rewards.aged_bounty?.tiers?.length ? ` Paid by design age: ${rewards.aged_bounty.tiers.map((tier) => `${tier.min_age_days}+ days ${tier.pct}%`).join(", ")}.` : ""}`}
                lines={2}
                className="mt-1 text-muted-foreground"
              />
            </div>
          </div>
        </>
      ) : null}
    </Shell>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{sub}</p>
    </div>
  );
}
