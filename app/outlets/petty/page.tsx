import { Info } from "@/components/info";
import { PETTY_KINDS } from "@/lib/constants";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CashEntriesTable } from "@/components/cash-entries";
import { ExpenseForm, FloatForm, PettyNotice } from "@/components/petty-forms";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { canOpen, homeFor, person } from "@/lib/access";
import { mayWriteCash, pickShop, scopedShopsOrLeave } from "@/lib/access-shops";
import { getOutletCash } from "@/lib/live/outlet-cash";
import { maySetFloat } from "@/lib/petty-cash-rules";
import { readPettyConfig, triggerSettings } from "@/lib/records/petty-cash";
import { requireUser } from "@/lib/session";
import { pktToday } from "@/lib/services/dates";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function money(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return "—";
  return "Rs " + pkr.format(Math.round(value));
}

export default async function PettyCashPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; e?: string; page?: string }>;
}) {
  // Open to everyone with the outlet screens (a shop login, its area or regional manager) and to finance, each for the
  // shops they may see.
  const email = await requireUser();
  if (!canOpen(email, "outlets") && !canOpen(email, "finance")) redirect(homeFor(email));
  const raw = await searchParams;
  const shops = await scopedShopsOrLeave(email);
  const shop = pickShop(shops, raw.shop);
  const setsFloat = maySetFloat(person(email));
  // The petty box is the one in the shop's cash book: the same figures as the Cash page. The float, set on this page by
  // finance or a manager, is only the reference for the low-balance warning; a missing config reads as no float.
  const [data, config] = await Promise.all([getOutletCash(shop.code), readPettyConfig().catch(() => ({ stores: {} }) as Awaited<ReturnType<typeof readPettyConfig>>)]);
  const { triggerPct } = triggerSettings(config);
  const setting = config.stores[shop.code];
  const float = Number(setting?.float_pkr) || 0;
  const balance = data.petty ? data.petty.balance : null;
  const low = float > 0 && balance != null && balance < (triggerPct / 100) * float;
  const mine = data.entries.filter((entry) => PETTY_KINDS.has(entry.type) || (entry.type === "correction" && entry.target === "petty"));
  const list = slicePage(mine, readPage(raw.page));
  const others = shops.length > 1 ? await Promise.all(shops.map(async (s) => ({ shop: s, cash: await getOutletCash(s.code) }))) : [];

  return (
    <Shell title="Petty cash" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        {shops.length > 1 ? <NavMenu label="Shop" items={shops.map((item) => ({ href: `/outlets/petty?shop=${item.code}`, label: item.name, current: item.code === shop.code }))} /> : null}
      </div>
      <p className="mt-4 text-sm text-muted-foreground">{shop.name}. <Info>The petty box is the cash kept for small expenses and staff till-cash rewards. It starts at the shop’s first count, rises with the cash taken from sales into it, and falls with each expense. Cash taken from sales is recorded on the{" "}<Link href={`/outlets/cash?shop=${shop.code}`} className="underline">Cash page</Link> as a petty cash top-up, so it comes off the cash to deposit. A mistake is fixed by voiding the entry there and recording it again.</Info></p>
      <PettyNotice flag={raw.e} />
      {data.error ? <Card className="mt-3"><CardContent>{data.error} This is not a zero balance.</CardContent></Card> : null}
      {!data.error && !data.petty ? (
        <Card className="mt-3">
          <CardContent>
            No count of the drawer and the petty box is saved for this shop, so there is no figure for what the box holds. Expenses are still recorded. Save a cash count on the Cash page to start the box.
          </CardContent>
        </Card>
      ) : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Box should hold now" value={money(balance)} detail={low ? `Below ${triggerPct}% of the float. Take cash from sales into the box.` : undefined} warn={low || (balance != null && balance < 0)} />
        <Tile label="Taken from sales" value={money(data.petty?.topups)} detail="This month" />
        <Tile label="Expenses and rewards" value={money(data.petty?.expenses)} detail="This month" />
        {data.petty?.pending ? <Tile label="Pending petty cash deposit" value={money(data.petty.pending)} detail="Last month's leftover: deposit it in the bank and record it on the Cash page" warn /> : null}
        <Tile label="Standard float" value={float > 0 ? money(float) : "Not set"} detail="Reference for the low-balance warning" />
      </div>

      {float <= 0 ? (
        <Alert variant="warning" className="mt-3">
          <AlertDescription className="text-inherit">
            No standard float is set for this shop. Expenses are still recorded, but there is no low-balance warning.{" "}
            {setsFloat ? "Set the float below." : "Ask finance or the area manager to set it on this page."}
          </AlertDescription>
        </Alert>
      ) : null}

      {(await mayWriteCash(email, shop.code)) ? (
        <>
          <h2 className="mt-6 text-sm font-medium">Record</h2>
          <ExpenseForm key={shop.code} code={shop.code} today={pktToday()} />
        </>
      ) : null}
      {setsFloat ? (
        <FloatForm
          key={`float-${shop.code}-${float}`}
          code={shop.code}
          current={float}
          setBy={setting?.float_set_by ? person(setting.float_set_by)?.name || setting.float_set_by.split("@")[0] : ""}
          setAt={setting?.float_set_at ? String(setting.float_set_at).slice(0, 10) : ""}
        />
      ) : null}

      {others.length ? (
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
    <Card>
      <CardContent>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className={`mt-1 text-2xl font-semibold tabular-nums ${warn ? "text-amber-700" : ""}`}>{value}</p>
        {detail ? <p className="mt-1 text-sm text-muted-foreground">{detail}</p> : null}
      </CardContent>
    </Card>
  );
}
