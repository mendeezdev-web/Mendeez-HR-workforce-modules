import { redirect } from "next/navigation";
import { ExpenseForm, FinanceForms, PettyNotice } from "@/components/petty-forms";
import { NavMenu } from "@/components/nav-menu";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { canOpen, requireModule, shopLock } from "@/lib/access";
import { pickShop } from "@/lib/access-shops";
import { balanceOf, PETTY_TYPES } from "@/lib/petty-cash-rules";
import { listPettyEntries, readPettyConfig, triggerSettings } from "@/lib/records/petty-cash";
import { SHOPS } from "@/lib/shops";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function money(value: number) {
  return "Rs " + pkr.format(Math.round(value));
}

function stamp(at: string) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at || "—";
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Karachi" });
}

export default async function PettyCashPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; e?: string }>;
}) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  const finance = canOpen(email, "finance");
  const locked = shopLock(email);
  if (!finance && !locked) redirect("/outlets");

  const shops = finance ? [...SHOPS] : SHOPS.filter((s) => s.code === locked);
  const shop = pickShop(shops, raw.shop);
  const [config, entries] = await Promise.all([readPettyConfig(), listPettyEntries(finance ? undefined : shop.code)]);

  const byShop = new Map<string, typeof entries>();
  for (const e of entries) byShop.set(e.shop_code, [...(byShop.get(e.shop_code) ?? []), e]);
  const mine = byShop.get(shop.code) ?? [];
  const float = Number(config.stores[shop.code]?.float_pkr) || 0;
  const balance = balanceOf(mine);
  const { triggerPct } = triggerSettings(config);
  const issued = mine.filter((e) => e.type === "topup").reduce((s, e) => s + e.delta_pkr, 0);
  const spent = mine.filter((e) => e.type === "expense").reduce((s, e) => s - e.delta_pkr, 0);

  return (
    <Shell title="Petty cash" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        {shops.length > 1 ? <NavMenu label="Shop" items={shops.map((item) => ({ href: `/outlets/petty?shop=${item.code}`, label: item.name, current: item.code === shop.code }))} /> : null}
      </div>
      <p className="mt-4 text-sm text-muted-foreground">
        {shop.name}. The petty box is the cash kept for small expenses. Cash moves into it from the till as a top-up. Each expense is checked against the balance and the float. Mistakes are fixed with a correction, never by changing an entry.
      </p>
      <PettyNotice flag={raw.e} />

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="In the box now" value={money(balance)} />
        <Tile label="Standard float" value={float > 0 ? money(float) : "Not set"} />
        <Tile label="Issued from till" value={money(issued)} />
        <Tile label="Spent" value={money(spent)} detail={float > 0 ? `Top-up asked below ${money((triggerPct / 100) * float)}` : undefined} />
      </div>

      <h2 className="mt-6 text-sm font-medium">Record</h2>
      <ExpenseForm code={shop.code} float={float} />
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
                  <TableHead className="text-right">In the box</TableHead>
                  <TableHead>Last entry</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {SHOPS.map((s) => {
                  const list = byShop.get(s.code) ?? [];
                  const f = Number(config.stores[s.code]?.float_pkr) || 0;
                  const bal = balanceOf(list);
                  const low = f > 0 && bal < (triggerPct / 100) * f;
                  return (
                    <TableRow key={s.code}>
                      <TableCell>{s.name}</TableCell>
                      <TableCell className="text-right">{f > 0 ? money(f) : "Not set"}</TableCell>
                      <TableCell className={`text-right ${low ? "font-medium text-amber-700" : ""}`}>{money(bal)}</TableCell>
                      <TableCell>{list.length ? stamp(list[list.length - 1].at) : "—"}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </>
      ) : null}

      <h2 className="mt-6 text-sm font-medium">Entries, newest first</h2>
      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Kind</TableHead>
              <TableHead>What</TableHead>
              <TableHead>Invoice</TableHead>
              <TableHead className="text-right">Change</TableHead>
              <TableHead>By</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {mine.length === 0 ? (
              <TableRow><TableCell colSpan={6} className="text-muted-foreground">No entries for this shop yet.</TableCell></TableRow>
            ) : null}
            {[...mine].reverse().slice(0, 60).map((e) => (
              <TableRow key={`${e.shop_code}-${e.id}`}>
                <TableCell>{stamp(e.at)}</TableCell>
                <TableCell>{PETTY_TYPES.find((t) => t.id === e.type)?.label ?? e.type}</TableCell>
                <TableCell>{e.description}</TableCell>
                <TableCell>{e.invoice_no || "—"}</TableCell>
                <TableCell className={`text-right tabular-nums ${e.delta_pkr < 0 ? "text-red-700" : "text-emerald-700"}`}>
                  {e.delta_pkr < 0 ? "−" : "+"} {money(Math.abs(e.delta_pkr))}
                </TableCell>
                <TableCell>{e.by_name || e.by}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Shell>
  );
}

function Tile({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {detail ? <p className="mt-1 text-sm text-muted-foreground">{detail}</p> : null}
    </div>
  );
}
