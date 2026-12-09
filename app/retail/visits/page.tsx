import { MAINT_CATEGORIES, SHOPS } from "@/lib/constants";
import type { RetailVisits, VisitDefect, VisitShop } from "@/lib/types";
import { requireModule } from "@/lib/access";
import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getRetailVisits, visitDays } from "@/lib/live/retail-visits";
import { shopByCode } from "@/lib/shops";
import { retailShop } from "@/lib/access-shops";

export const dynamic = "force-dynamic";

const VISITS_WAIT_MS = 20_000;

/** The board, or the reason it is missing. A read that takes longer than VISITS_WAIT_MS carries on in the background
 *  (its result is kept for the next load), and this load shows a note instead of waiting on the phone. */
async function readVisits(): Promise<{ data: RetailVisits | null; error: string }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = setTimeout(() => resolve("late"), VISITS_WAIT_MS);
  });
  try {
    const got = await Promise.race([getRetailVisits(), late]);
    if (got === "late") return { data: null, error: "The store visits are taking long to read. Reload the page in a minute." };
    return { data: got, error: "" };
  } catch (e) {
    console.error("[retail/visits] read failed:", e instanceof Error ? e.message.slice(0, 200) : "unknown error");
    return { data: null, error: "The store visits could not be read just now. Reload the page in a minute." };
  } finally {
    clearTimeout(timer);
  }
}

const TABS = [
  { id: "evidence", label: "Fixed on photo" },
  { id: "red", label: "Coming back" },
  { id: "claimed", label: "Shop claims fixed" },
  { id: "open", label: "Open" },
  { id: "closed", label: "Closed, 30 days" },
] as const;

function dayLabel(iso: string) {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

function mark(state: "done" | "started" | "none", gps: boolean) {
  if (state === "done") return <span className={gps ? "text-emerald-700" : "text-amber-700"}>✓</span>;
  if (state === "started") return <span className="text-amber-700">◐</span>;
  return <span className="text-muted-foreground">·</span>;
}

function todayState(row: VisitShop, today: string) {
  return row.week.find((cell) => cell.date === today)?.state || "none";
}

// Today's visit at this shop: finished, under way, or not started. The visit itself runs on the shop's walk page.
function VisitLink({ row, today }: { row: VisitShop; today: string }) {
  const state = todayState(row, today);
  if (state === "done") return <p className="text-sm font-medium text-emerald-700">Visited today ✓</p>;
  return (
    <Link href={`/outlets/walk?shop=${row.code}#asm-visit`} className="inline-flex rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground">
      {state === "started" ? "Continue the visit" : "Start the visit here"}
    </Link>
  );
}

function severityTone(severity: string) {
  return severity === "critical" || severity === "high" ? "text-red-700" : "text-amber-700";
}

export default async function RetailVisitsPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; tab?: string; page?: string; maint?: string }>;
}) {
  const email = await requireModule("retail");
  const q = await searchParams;
  const { code: shop, shops: visibleShops, seesAll } = await retailShop(email, q.shop);
  const read = await readVisits();
  if (!read.data) {
    return (
      <Shell title="Store visits" email={email}>
        <p className="mt-4 rounded-xl bg-card p-4 text-sm text-card-foreground ring-1 ring-foreground/10">
          {read.error} The visit itself still works from each shop&apos;s walk page:
        </p>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm">
          {visibleShops.map((item) => (
            <Link key={item.code} href={`/outlets/walk?shop=${item.code}#asm-visit`} className="underline">{item.name}</Link>
          ))}
        </div>
      </Shell>
    );
  }
  const data = read.data;
  const days = visitDays(data.today);
  const mine = shop ? data.defects.filter((row) => row.code === shop) : data.defects;
  const counts = Object.fromEntries(TABS.map((tab) => [tab.id, mine.filter((row) => row.group === tab.id).length])) as Record<(typeof TABS)[number]["id"], number>;
  const asked = TABS.some((tab) => tab.id === q.tab);
  const tab = (asked ? q.tab : TABS.find((item) => item.id !== "closed" && counts[item.id])?.id || "evidence") as (typeof TABS)[number]["id"];
  const problems = slicePage(mine.filter((row) => row.group === tab), readPage(q.page));
  const maintenance = slicePage(
    mine.filter((row) => row.status !== "closed" && (MAINT_CATEGORIES as readonly string[]).includes(row.category)),
    readPage(q.maint),
  );
  const shared = {
    shop: shop || undefined,
    tab: tab === "evidence" ? undefined : tab,
  };
  const href = (next: { shop?: string; tab?: string }) => {
    const params = new URLSearchParams();
    const nextShop = next.shop !== undefined ? next.shop : shop;
    const nextTab = next.tab !== undefined ? next.tab : tab;
    if (nextShop) params.set("shop", nextShop);
    if (nextTab && nextTab !== "evidence") params.set("tab", nextTab);
    const text = params.toString();
    return text ? `/retail/visits?${text}` : "/retail/visits";
  };
  const csv = shop ? `/retail/visits/maintenance?shop=${shop}` : "/retail/visits/maintenance";
  // Where to go: the shops this person may visit, most need first.
  const ranked = data.shops.filter((row) => visibleShops.some((item) => item.code === row.code)).sort((a, b) => b.need - a.need);

  return (
    <Shell title="Store visits" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-muted-foreground">Every shop at least once a week. This week {ranked.filter((row) => !row.due).length} of {ranked.length} visited.</span>
      </div>
      <ReadMore text="Taking the pictures still happens on the shop walk. Closing a problem still happens there too." lines={2} className="mt-3 text-sm text-muted-foreground" />

      <h2 className="mt-8 text-sm font-medium">Where to go today</h2>
      <p className="mt-1 text-sm text-muted-foreground">Ranked by what needs a visit most. The visit starts on the shop&apos;s walk page, with the phone&apos;s location on, inside the shop.</p>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        {ranked.slice(0, 3).map((row) => (
          <div key={row.code} className={`rounded-xl bg-card p-4 text-card-foreground ring-1 ${row.due ? "ring-red-300" : "ring-foreground/10"}`}>
            <div className="flex items-start justify-between gap-3">
              <p className="font-medium">{row.name}</p>
              <span className={row.due ? "text-sm text-red-700" : "text-sm text-emerald-700"}>{row.due ? "Due" : row.lastVisit ? `Visited ${dayLabel(row.lastVisit)}` : "Visited"}</span>
            </div>
            <ReadMore text={row.why} lines={2} className="mt-2 text-sm text-muted-foreground" />
            <div className="mt-3">
              <VisitLink row={row} today={data.today} />
            </div>
          </div>
        ))}
      </div>
      {ranked.length > 3 ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <span className="text-muted-foreground">Another shop:</span>
          {ranked.slice(3).map((row) => (
            <Link key={row.code} href={`/outlets/walk?shop=${row.code}#asm-visit`} className="underline">
              {row.name}{todayState(row, data.today) === "done" ? " (visited today)" : row.due ? " · due" : ""}
            </Link>
          ))}
        </div>
      ) : null}

      <h2 className="mt-8 text-sm font-medium">Visits, last 7 days</h2>
      <ReadMore text="A tick is a finished visit. Green means the phone was at the shop. A half mark was started and not finished." lines={2} className="mt-1 text-sm text-muted-foreground" />
      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Shop</TableHead>
              {days.map((day) => <TableHead key={day} className="text-center">{dayLabel(day)}</TableHead>)}
              <TableHead>Last visit</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.shops.map((row) => (
              <TableRow key={row.code}>
                <TableCell>{row.name}</TableCell>
                {row.week.map((cell) => <TableCell key={cell.date} className="text-center">{mark(cell.state, cell.gps)}</TableCell>)}
                <TableCell className={row.due ? "text-red-700" : "text-muted-foreground"}>
                  {row.lastVisit ? `${dayLabel(row.lastVisit)} (${row.daysSince}d)` : "Never"}
                  {row.due ? " · due" : ""}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <h2 className="mt-8 text-sm font-medium">This week: what they reported against what the visit found</h2>
      <ReadMore text="A clean week of walks next to a critical finding is the gap worth a conversation." lines={2} className="mt-1 text-sm text-muted-foreground" />
      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Shop</TableHead>
              <TableHead>Managers’ walks, last 7 days</TableHead>
              <TableHead>Last visit</TableHead>
              <TableHead>Gap</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.shops.map((row) => (
              <TableRow key={row.code}>
                <TableCell>{row.name}</TableCell>
                <TableCell>{row.walked} walks · {row.onTime} on time · condition {row.condition == null ? "—" : `${row.condition}%`} · {row.critical} critical</TableCell>
                <TableCell>
                  {row.visitDate ? (
                    <>
                      {dayLabel(row.visitDate)} · condition {row.visitCondition == null ? "—" : `${row.visitCondition}%`} · {row.visitCritical} critical
                      {row.footfall ? ` · ${row.footfall}` : ""}
                      {row.staff ? ` · ${row.staff} staff` : ""}
                      {row.blocker ? <div className="text-amber-700">Blocker: {row.blocker}</div> : null}
                      {row.found ? <div>{row.found}</div> : null}
                    </>
                  ) : "No visit yet"}
                </TableCell>
                <TableCell className={row.gap ? "text-amber-700" : ""}>{row.gap || "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <h2 className="mt-8 text-sm font-medium">Resolution board</h2>
      <ReadMore text="One record per problem. A photo that shows it fixed waits here to be closed. A claim from the shop waits for the next picture." lines={2} className="mt-1 text-sm text-muted-foreground" />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <NavMenu
          label="Shop"
          items={[...(seesAll ? [{ href: href({ shop: "" }), label: "All shops", current: !shop }] : []), ...visibleShops.map((item) => ({ href: href({ shop: item.code }), label: item.name, current: item.code === shop }))]}
        />
        {TABS.map((item) => (
          <Link key={item.id} href={href({ tab: item.id })} className={item.id === tab ? "rounded-lg bg-primary px-3 py-1.5 text-sm text-primary-foreground" : "text-sm underline"}>
            {item.label} {counts[item.id]}
          </Link>
        ))}
      </div>
      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Shop</TableHead>
              <TableHead>Where</TableHead>
              <TableHead>Problem</TableHead>
              <TableHead>First seen</TableHead>
              <TableHead className="text-right">Seen again</TableHead>
              <TableHead>Type</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {problems.rows.map((row: VisitDefect) => (
              <TableRow key={row.id}>
                <TableCell>{row.shop}</TableCell>
                <TableCell>{row.station || "Reported"}</TableCell>
                <TableCell><span className={severityTone(row.severity)}>{row.severity || "open"}</span> {row.text}</TableCell>
                <TableCell>{row.opened ? `${dayLabel(row.opened)} (${row.age}d)` : "—"}</TableCell>
                <TableCell className={`text-right ${row.red ? "text-red-700" : ""}`}>{row.seen ? `${row.seen}×` : "—"}</TableCell>
                <TableCell>{row.category.replace("_", "/")}</TableCell>
              </TableRow>
            ))}
            {!problems.total ? <TableRow><TableCell colSpan={6}>Nothing here.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...problems} href={(n) => pageHref("/retail/visits", { ...shared, maint: maintenance.page > 1 ? String(maintenance.page) : undefined }, n)} />

      <h2 className="mt-8 text-sm font-medium">Maintenance list — {maintenance.total} open</h2>
      <p className="mt-1 text-sm text-muted-foreground">Maintenance, IT/POS, and safety that are still open{shop ? " at this shop" : ""}.</p>
      <p className="mt-2 text-sm"><Link href={csv} className="underline">Download CSV</Link></p>
      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Shop</TableHead>
              <TableHead>Where</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Problem</TableHead>
              <TableHead>Since</TableHead>
              <TableHead className="text-right">Seen</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {maintenance.rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell>{row.shop}</TableCell>
                <TableCell>{row.station}</TableCell>
                <TableCell>{row.category.replace("_", "/")}</TableCell>
                <TableCell>{row.text}</TableCell>
                <TableCell>{row.opened ? `${dayLabel(row.opened)} (${row.age}d)` : "—"}</TableCell>
                <TableCell className="text-right">{row.seen ? `${row.seen}×` : "—"}</TableCell>
                <TableCell>{row.status.replaceAll("_", " ")}</TableCell>
              </TableRow>
            ))}
            {!maintenance.total ? <TableRow><TableCell colSpan={7}>No maintenance, IT/POS, or safety problems open.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...maintenance} href={(n) => pageHref("/retail/visits", { ...shared, page: problems.page > 1 ? String(problems.page) : undefined }, n, "maint")} />
    </Shell>
  );
}
