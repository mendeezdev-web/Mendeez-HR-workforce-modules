import type { MonthPerson } from "@/lib/types";
import Link from "next/link";
import { PeopleCombobox } from "@/components/people-combobox";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { getSalesMonth, scopedSalesMonth } from "@/lib/live/retail-month-person";
import { scopedCodes } from "@/lib/access-shops";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const one = new Intl.NumberFormat("en-PK", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function money(value: number | null) {
  return value == null ? "—" : "Rs " + pkr.format(Math.round(value));
}

function dayLabel(iso: string) {
  if (!iso) return "";
  return new Date(iso.slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

function savedLabel(stamp: string) {
  const day = stamp.slice(0, 10);
  if (!day) return stamp;
  const label = new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const time = stamp.slice(11, 16);
  return time ? `${label} ${time}` : label;
}

function nextGoal(person: MonthPerson, rungs: number[]) {
  if (person.target <= 0) return "No personal target this month.";
  const reached = person.achievement || 0;
  const next = rungs.find((pct) => pct > reached);
  if (!next) return `Past ${rungs[rungs.length - 1] || 100}%. Sales after that still count through yesterday.`;
  const need = Math.max(0, Math.round(person.target * (next / 100) - person.net));
  return `Sell ${money(need)} more to reach ${next}%.`;
}

export default async function RetailMonthPersonPage({ searchParams }: { searchParams: Promise<{ who?: string }> }) {
  const email = await requireModule("retail");
  const query = await searchParams;
  const within = await scopedCodes(email);
  const full = await getSalesMonth();
  const data = within ? scopedSalesMonth(full, within) : full;
  const roster = data.people.filter((person) => person.target > 0);
  const extra = data.people.filter((person) => person.target <= 0);
  const person = data.people.find((item) => item.code === query.who) || roster[0] || data.people[0] || null;
  const width = person?.achievement == null ? 0 : Math.max(0, Math.min(person.achievement, 100));

  return (
    <Shell title="My month" email={email}>
      <ReadMore
        text={`One salesperson’s sales against the personal target. Sales include GST. Gift-card bills are out. A return stays with the person who rang it. Full days only, so today is not included${data.from && data.to ? `: ${dayLabel(data.from)} through ${dayLabel(data.to)}` : ""}. ${data.elapsed} of ${data.days} days. The figure is rounded down to one decimal, so it cannot tick up to the next mark.`}
        lines={3}
        className="mt-3 text-sm text-muted-foreground"
      />
      <ReadMore
        text={`A big bill is one purchase of ${data.bigBill ? money(data.bigBill) : "the set minimum"} or more. ${within ? "" : "Bills at the same shop, on the same day, within 10 minutes, for the same customer, are one purchase. "}Each seller on it is counted. Share of shop is this person’s sales divided by the people listed at that shop. A shop manager is left out of this list. A month-end pace appears after 5 full days.`}
        lines={3}
        className="mt-2 text-sm text-muted-foreground"
      />
      {data.staleHours != null && data.staleHours > 6 ? (
        <p className="mt-2 text-sm text-amber-700">These numbers are {Math.round(data.staleHours)} hours old, saved {savedLabel(data.generated)}.</p>
      ) : null}
      {data.error ? <ReadMore text={data.error} lines={2} className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10" /> : null}

      <form action="/retail/month" className="mt-4 flex flex-wrap items-center gap-3">
        <PeopleCombobox
          name="who"
          ariaLabel="Salesperson"
          defaultValue={person?.code || ""}
          placeholder="Pick a salesperson"
          searchPlaceholder="Search by name or shop…"
          emptyText="No salesperson matches."
          options={[
            ...roster.map((item) => ({ value: item.code, label: `${item.name} · ${item.shop}`, group: "On a roster" })),
            ...extra.map((item) => ({ value: item.code, label: item.name, group: "Not on a shop roster" })),
          ]}
        />
        <Button type="submit">Show</Button>
      </form>

      {person ? (
        <>
          <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">{person.name}</h2>
              <p className="text-sm text-muted-foreground">{person.offRoster ? "Not on a shop roster" : person.shop}</p>
            </div>
            <p className="text-sm font-medium">{data.label}</p>
          </div>

          <div className="mt-4 rounded-xl bg-card p-6 text-center ring-1 ring-foreground/10">
            <p className="text-sm text-muted-foreground">Reached</p>
            <p className="mt-1 text-5xl font-semibold tabular-nums">{person.achievement == null ? "—" : `${one.format(person.achievement)}%`}</p>
            <p className="mt-2 text-sm text-muted-foreground">{money(person.net)} of the {money(person.target)} target</p>
            <div className="mt-4 h-3 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-foreground" style={{ width: `${width}%` }} />
            </div>
            {data.rungs.length ? (
              <div className="mt-2 flex justify-between text-xs text-muted-foreground">
                {data.rungs.map((pct) => <span key={pct}>{pct}%</span>)}
              </div>
            ) : null}
            <p className="mt-4 text-sm">{nextGoal(person, data.rungs)}</p>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ["Units per bill", person.upt == null ? "—" : person.upt.toFixed(2)],
              ["Average bill", money(person.atv)],
              ["Average piece", money(person.asp)],
              ["Big bills", String(person.bigBills), person.bigBills ? money(person.bigNet) : "None yet"],
              ["Share of shop", person.share == null ? "—" : `${one.format(person.share)}%`],
              ["Still to sell", money(person.remaining)],
              ["At this pace", money(person.projNet), person.projAchievement == null ? "A few more days are needed" : `${one.format(person.projAchievement)}% by month end`],
              ["Bills", pkr.format(person.bills), person.units ? `${pkr.format(person.units)} pieces` : ""],
            ].map(([label, value, sub]) => (
              <div key={label} className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
                {sub ? <p className="mt-1 text-xs text-muted-foreground">{sub}</p> : null}
              </div>
            ))}
          </div>
        </>
      ) : !data.error ? <p className="mt-6 text-sm text-muted-foreground">No salesperson is on this month yet.</p> : null}
    </Shell>
  );
}
