import Link from "next/link";
import { redirect } from "next/navigation";
import { CashEntriesTable } from "@/components/cash-entries";
import { ExpenseForm, FinanceForms, PettyNotice } from "@/components/petty-forms";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { canOpen, requireModule, shopLock } from "@/lib/access";
import { pickShop } from "@/lib/access-shops";
import { getOutletCash } from "@/lib/live/outlet-cash";
import { readPettyConfig, triggerSettings } from "@/lib/records/petty-cash";
import { SHOPS } from "@/lib/shops";
import { pktToday } from "@/lib/services/dates";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const PETTY_KINDS = new Set(["petty_topup", "petty_in", "petty_deposit", "expense"]);

function money(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return "—";
  return "Rs " + pkr.format(Math.round(value));
}

export default async function PettyCashPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; e?: string; page?: string }>;
}) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  const finance = canOpen(email, "finance");
  const locked = shopLock(email);
  if (!finance && !locked) redirect("/outlets");

  const shops = finance ? [...SHOPS] : SHOPS.filter((s) => s.code === locked);
  const shop = pickShop(shops, raw.shop);
  // The petty box is the one in the shop's cash book: the same figures as the Cash page. The float, set by finance,
  // is only the reference for the low-balance warning; a missing config reads as no float.
  const [data, config] = await Promise.all([getOutletCash(shop.code), readPettyConfig().catch(() => ({ stores: {} }) as Awaited<ReturnType<typeof readPettyConfig>>)]);
  const { triggerPct } = triggerSettings(config);
  const float = Number(config.stores[shop.code]?.float_pkr) || 0;
  const balance = data.petty ? data.petty.balance : null;
  const low = float > 0 && balance != null && balance < (triggerPct / 100) * float;
  const mine = data.entries.filter((entry) => PETTY_KINDS.has(entry.type) || (entry.type === "correction" && entry.target === "petty"));
  const list = slicePage(mine, readPage(raw.page));
  const others = finance ? await Promise.all(SHOPS.map(async (s) => ({ shop: s, cash: await getOutletCash(s.code) }))) : [];

  return (
    <Shell title="Petty cash" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        {shops.length > 1 ? <NavMenu label="Shop" items={shops.map((item) => ({ href: `/outlets/petty?shop=${item.code}`, label: item.name, current: item.code === shop.code }))} /> : null}
      </div>
      <p className="mt-4 text-sm text-muted-foreground">
        {shop.name}. The petty box is the cash kept for small expenses and staff till-cash rewards. It starts at the shop’s first count, rises with the cash taken from sales into it, and falls with each expense. Cash taken from sales is recorded on the{" "}
        <Link href={`/outlets/cash?shop=${shop.code}`} className="underline">Cash page</Link> as a petty cash top-up, so it comes off the cash to deposit. A mistake is fixed by voiding the entry there and recording it again.
      </p>
      <PettyNotice flag={raw.e} />
      {data.error ? <p className="mt-3 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error} This is not a zero balance.</p> : null}
      {!data.error && !data.petty ? (
        <p className="mt-3 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">
          No count of the drawer and the petty box is saved for this shop, so there is no figure for what the box holds. Expenses are still recorded. Save a cash count on the Cash page to start the box.
        </p>
      ) : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Box should hold now" value={money(balance)} detail={low ? `Below ${triggerPct}% of the float. Take cash from sales into the box.` : undefined} warn={low || (balance != null && balance < 0)} />
        <Tile label="Taken from sales" value={money(data.petty?.topups)} detail="This month" />
        <Tile label="Expenses and rewards" value={money(data.petty?.expenses)} detail="This month" />
        <Tile label="Standard float" value={float > 0 ? money(float) : "Not set"} detail="Reference for the low-balance warning" />
      </div>

      <h2 className="mt-6 text-sm font-medium">Record</h2>
      <ExpenseForm code={shop.code} today={pktToday()} />
      {finance ? <FinanceForms code={shop.code} /> : null}

      {finance ? (
        <>
          <h2 className="mt-6 text-sm font-medium">All shops</h2>
          <div className="mt-3 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Shop</TableHead>
                  <TableHead className="text-right">Float</TableHead>
                  <TableHead className="text-right">Box should hold</TableHead>
                  <TableHead className="text-right">Expenses this month</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {others.map(({ shop: s, cash }) => {
                  const f = Number(config.stores[s.code]?.float_pkr) || 0;
                  const bal = cash.petty ? cash.petty.balance : null;
                  const short = (f > 0 && bal != null && bal < (triggerPct / 100) * f) || (bal != null && bal < 0);
                  return (
                    <TableRow key={s.code}>
                      <TableCell>{s.name}</TableCell>
                      <TableCell className="text-right">{f > 0 ? money(f) : "Not set"}</TableCell>
                      <TableCell className={`text-right ${short ? "font-medium text-amber-700" : ""}`}>{money(bal)}</TableCell>
                      <TableCell className="text-right">{money(cash.petty?.expenses)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </>
      ) : null}

      <h2 className="mt-6 text-sm font-medium">Petty box entries this month, newest first</h2>
      <CashEntriesTable entries={list.rows} empty="No petty box entries for this shop this month." />
      <Pager {...list} href={(n) => pageHref("/outlets/petty", { shop: shop.code }, n)} />
    </Shell>
  );
}

function Tile({ label, value, detail, warn }: { label: string; value: string; detail?: string; warn?: boolean }) {
  return (
    <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${warn ? "text-amber-700" : ""}`}>{value}</p>
      {detail ? <p className="mt-1 text-sm text-muted-foreground">{detail}</p> : null}
    </div>
  );
}
