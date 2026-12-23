import { AUDIT_AUDIT_STATUS } from "@/lib/constants";
import type { AuditDay, AuditVariance } from "@/lib/types";
import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { auditMonths, getRetailAudit, getRetailAuditShop, monthLabel } from "@/lib/live/retail-audit";
import { shopByCode } from "@/lib/shops";
import { retailShop } from "@/lib/access-shops";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function money(value: number | null) {
  if (value == null) return "—";
  const body = "Rs " + pkr.format(Math.abs(value));
  if (value < 0) return "−" + body;
  if (value > 0) return "+" + body;
  return body;
}

function dayLabel(iso: string) {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

function statusText(status: string) {
  return AUDIT_AUDIT_STATUS[status]?.label || status;
}

function photoText(photo: AuditVariance["photo"]) {
  if (photo === "none") return "—";
  if (photo === "seen") return "Photo on file · code seen";
  if (photo === "missing") return "Photo on file · code not seen";
  return "Photo on file · not checked";
}

// Why days were missed, late or not finished: the tally of reasons, the days still without one, and each day's reason,
// what happened and who wrote it. The shop writes it on its Stock count page; a manager can write it there too.
function ReasonsTable({ days, shop }: { days: AuditDay[]; shop: string }) {
  const rows = days.filter((day) => day.why || day.needsReason);
  if (!rows.length) return null;
  const tally = new Map<string, number>();
  for (const day of rows) if (day.why && (day.status === "missed" || day.status === "late" || day.status === "incomplete")) tally.set(day.why.reason, (tally.get(day.why.reason) || 0) + 1);
  const open = rows.filter((day) => day.needsReason).length;
  return (
    <>
      <h3 className="mt-6 text-sm font-medium">Why days were missed, late or not finished</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        {tally.size ? [...tally.entries()].sort((a, b) => b[1] - a[1]).map(([reason, count]) => `${reason} ${count}`).join(" · ") : "No reasons given yet"}
        {open ? <span className="text-red-700"> · {open} day{open > 1 ? "s" : ""} with no reason</span> : null}
        . The shop writes the reason on its Stock count page; area managers and head office can{" "}
        {shop ? <Link href={`/outlets/audit?shop=${shop}`} className="underline">add one there</Link> : "add one there"}.
      </p>
      <Card className="mt-2 py-0"><CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Day</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Reason</TableHead>
              <TableHead>What happened</TableHead>
              <TableHead>Written by</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((day) => (
              <TableRow key={day.date}>
                <TableCell>{dayLabel(day.date)}</TableCell>
                <TableCell className={AUDIT_AUDIT_STATUS[day.status]?.tone || ""}>{statusText(day.status)}</TableCell>
                <TableCell>{day.why ? day.why.reason : <span className="text-red-700">no reason given</span>}</TableCell>
                <TableCell className="whitespace-normal">{day.why?.note || ""}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{day.why ? `${day.why.by}${day.why.role && day.why.role !== "shop" ? ` (${day.why.role})` : ""}${day.why.edited ? " · edited" : ""}` : ""}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent></Card>
    </>
  );
}

export default async function RetailAuditPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; shop?: string; page?: string; mix?: string }>;
}) {
  const email = await requireModule("retail");
  const q = await searchParams;
  const data = await getRetailAudit(q.month || "");
  const { code: shop, shops: visibleShops, seesAll } = await retailShop(email, q.shop);
  const detail = shop ? await getRetailAuditShop(data.month, shop) : null;
  const months = auditMonths(data.today);
  const href = (next: { month?: string; shop?: string }) => {
    const params = new URLSearchParams();
    const nextMonth = next.month || data.month;
    const nextShop = next.shop !== undefined ? next.shop : shop;
    if (nextMonth !== data.today.slice(0, 7)) params.set("month", nextMonth);
    if (nextShop) params.set("shop", nextShop);
    const text = params.toString();
    return text ? `/retail/audit?${text}` : "/retail/audit";
  };
  const due = data.shops.reduce((sum, row) => sum + row.due, 0);
  const onTime = data.shops.reduce((sum, row) => sum + row.onTime, 0);
  const open = data.shops.reduce((sum, row) => sum + row.open, 0);
  const old = data.shops.reduce((sum, row) => sum + row.unresolved, 0);
  const short = data.shops.reduce((sum, row) => sum + row.short, 0);
  const over = data.shops.reduce((sum, row) => sum + row.over, 0);
  const counted = data.shops.reduce((sum, row) => sum + row.cardsCounted, 0);
  const priced = data.shops.reduce((sum, row) => sum + (row.tag || 0), 0);
  const anyPrice = data.shops.some((row) => row.tag != null);
  const rate = due ? Math.round((onTime / due) * 100) : null;
  const problems = slicePage(detail?.variances || [], readPage(q.page));
  const mixes = slicePage(detail?.mixes || [], readPage(q.mix));
  const keep = { month: data.month === data.today.slice(0, 7) ? undefined : data.month, shop: shop || undefined };

  return (
    <Shell title="Stock audit" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        <NavMenu
          label="Month"
          items={months.map((month) => ({ href: href({ month, shop: "" }), label: monthLabel(month), current: month === data.month }))}
        />
      </div>
      <ReadMore
        text={`Every working day each shop counts about ${data.config.cards} colour cards blind, by ${data.config.deadline}${data.config.friday ? ` (Fridays by ${data.config.friday})` : ""}. A full round is every card the shop holds, counted once. Started ${dayLabel(data.config.start)} ${data.config.start.slice(0, 4)}.${data.workingToday ? "" : " Counts run Monday to Friday."} This page is pieces and the tag price. Cost stays with finance.`}
        lines={3}
        className="mt-3 text-sm text-muted-foreground"
      />

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Submitted on time</p>
            <p className={`mt-1 text-2xl font-semibold ${rate != null && rate < 80 ? "text-amber-700" : ""}`}>{rate == null ? "—" : `${rate}%`}</p>
            <p className="mt-1 text-xs text-muted-foreground">{onTime} of {due} shop-days due</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Cards counted</p>
            <p className="mt-1 text-2xl font-semibold">{pkr.format(counted)}</p>
            <p className="mt-1 text-xs text-muted-foreground">{monthLabel(data.month)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Open variances</p>
            <p className={`mt-1 text-2xl font-semibold ${old ? "text-red-700" : ""}`}>{open}</p>
            <p className="mt-1 text-xs text-muted-foreground">{old} older than {data.config.unresolved} days</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Short / over</p>
            <p className={`mt-1 text-2xl font-semibold ${short ? "text-amber-700" : ""}`}>{short} / {over}</p>
            <p className="mt-1 text-xs text-muted-foreground">Pieces still open or adjusted</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">At tag price</p>
            <p className={`mt-1 text-2xl font-semibold ${anyPrice && priced < 0 ? "text-red-700" : ""}`}>{anyPrice ? money(priced) : "—"}</p>
            <p className="mt-1 text-xs text-muted-foreground">Shortage minus, excess plus</p>
          </CardContent>
        </Card>
      </div>

      <h2 className="mt-8 text-sm font-medium">Shops · {monthLabel(data.month)}</h2>
      <p className="mt-1 text-sm text-muted-foreground">Open a shop for its days, the differences, and the size mixes.</p>
      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Shop</TableHead>
              <TableHead>Today</TableHead>
              <TableHead className="text-right">On time</TableHead>
              <TableHead className="text-right">Late</TableHead>
              <TableHead className="text-right">Missed</TableHead>
              <TableHead className="text-right">First-count accuracy</TableHead>
              <TableHead className="text-right">Min / audit</TableHead>
              <TableHead className="text-right">Round</TableHead>
              <TableHead className="text-right">Open</TableHead>
              <TableHead className="text-right">Short / over</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.shops.map((row) => (
              <TableRow key={row.code} className={row.code === shop ? "bg-muted" : undefined}>
                <TableCell>
                  <Link href={href({ shop: row.code === shop ? "" : row.code })} className="font-medium underline">{row.name}</Link>
                  <div className="text-xs text-muted-foreground">{row.feed ? `${row.feed.cards} cards · ${pkr.format(row.feed.units)} pcs` : "No stock feed"}</div>
                </TableCell>
                <TableCell className={AUDIT_AUDIT_STATUS[row.today]?.tone}>{statusText(row.today)}</TableCell>
                <TableCell className="text-right">{row.onTime}{row.due ? <span className="text-muted-foreground"> / {row.due}</span> : null}</TableCell>
                <TableCell className="text-right">{row.late}</TableCell>
                <TableCell className={`text-right ${row.missed ? "text-red-700" : ""}`}>{row.missed}</TableCell>
                <TableCell className="text-right">{row.accuracy == null ? "—" : `${row.accuracy}%`}</TableCell>
                <TableCell className="text-right">{row.minutes == null ? "—" : row.minutes}</TableCell>
                <TableCell className="text-right">{row.round ? `${row.round.pct}%` : "—"}</TableCell>
                <TableCell className={`text-right ${row.unresolved ? "text-red-700" : row.open ? "text-amber-700" : ""}`}>{row.open}{row.unresolved ? ` · ${row.unresolved} old` : ""}</TableCell>
                <TableCell className="text-right">{row.short} / {row.over}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {detail ? (
        <>
          <h2 className="mt-8 text-sm font-medium">{detail.name} · {monthLabel(data.month)}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {detail.feed ? `Stock feed ${detail.feed.generated} · ${detail.feed.cards} cards · ${pkr.format(detail.feed.units)} pieces.` : "No stock feed."}
            {" "}
            <Link href={href({ shop: "" })} className="underline">Close</Link>
            {" · "}
            <a href={shop ? `/retail/audit/variances?month=${data.month}&shop=${shop}` : "/retail/audit/variances"} className="underline">Download CSV</a>
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Card>
              <CardContent>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">On time</p>
                <p className="mt-1 text-2xl font-semibold">{detail.compliance == null ? "—" : `${detail.compliance}%`}</p>
                <p className="mt-1 text-xs text-muted-foreground">{detail.onTime} on time · {detail.late} late · {detail.missed} missed{detail.incomplete ? ` · ${detail.incomplete} incomplete` : ""}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">First-count accuracy</p>
                <p className="mt-1 text-2xl font-semibold">{detail.accuracy == null ? "—" : `${detail.accuracy}%`}</p>
                <p className="mt-1 text-xs text-muted-foreground">{detail.cardsCounted} cards counted · {detail.minutes == null ? "—" : `${detail.minutes} min`} median</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Round</p>
                <p className="mt-1 text-2xl font-semibold">{detail.round ? `${detail.round.pct}%` : "—"}</p>
                <p className="mt-1 text-xs text-muted-foreground">{detail.round ? `Round ${detail.round.no} · ${detail.round.areas != null ? `${detail.round.areasDone} of ${detail.round.areas} areas · ` : ""}${detail.round.counted} of ${detail.round.of} cards` : "Not started"}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">At tag price</p>
                <p className={`mt-1 text-2xl font-semibold ${detail.tag != null && detail.tag < 0 ? "text-red-700" : ""}`}>{money(detail.tag)}</p>
                <p className="mt-1 text-xs text-muted-foreground">{detail.short} short · {detail.over} over{detail.unpriced ? ` · ${detail.unpriced} without a price` : ""}</p>
              </CardContent>
            </Card>
          </div>

          <h3 className="mt-6 text-sm font-medium">Working days</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {detail.days.map((day) => (
              <Card key={day.date} className="min-w-16 rounded-lg py-0 text-center">
                <CardContent className="px-2 py-1">
                  <div className="text-xs text-muted-foreground">{dayLabel(day.date)}</div>
                  <div className={`text-xs ${AUDIT_AUDIT_STATUS[day.status]?.tone || ""}`}>{day.submitted || statusText(day.status)}</div>
                  {day.planned ? <div className="text-xs text-muted-foreground">{day.matched}/{day.planned}{day.variances ? ` · ${day.variances}` : ""}</div> : null}
                  {day.reason ? <div className="max-w-40 truncate text-xs text-muted-foreground" title={day.reason}>✎ {day.reason}</div> : day.needsReason ? <div className="text-xs text-red-700">no reason</div> : null}
                </CardContent>
              </Card>
            ))}
            {!detail.days.length ? <p className="text-sm text-muted-foreground">No working days in this month.</p> : null}
          </div>

          <ReasonsTable days={detail.days} shop={shop || ""} />

          {detail.spots.length ? <ReadMore text={`Spot-count suggestions for the next visit: ${detail.spots.join("; ")}. Found again, or open over a week.`} lines={3} className="mt-4 text-sm" /> : null}

          <h3 className="mt-6 text-sm font-medium">Variances · {detail.variances.filter((row) => row.status === "open").length} open · {detail.variances.length} in view</h3>
          <ReadMore text={`An open difference comes back the next working day. Found means the recount matched. Adjusted means a stock adjustment has landed. Open after ${data.config.unresolved} days stays on the shrinkage until then.`} lines={3} className="mt-1 text-sm text-muted-foreground" />
          <div className="mt-3 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Card</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead className="text-right">System</TableHead>
                  <TableHead className="text-right">Counted</TableHead>
                  <TableHead className="text-right">Diff</TableHead>
                  <TableHead>Sizes</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">At tag price</TableHead>
                  <TableHead>Photo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {problems.rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <div className="flex items-start gap-2">
                        {row.image ? <img src={row.image} alt="" className="h-10 w-10 rounded object-cover" /> : null}
                        <div>
                          <div className="font-medium">{row.desc || row.design}</div>
                          <div className="text-xs text-muted-foreground">{row.design} · {row.colour} · {row.category}{row.repeat ? " · found again" : ""}</div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>{dayLabel(row.date)}<div className="text-xs text-muted-foreground">{[row.opened, row.name].filter(Boolean).join(" · ")}</div></TableCell>
                    <TableCell className="text-right">{row.expected}</TableCell>
                    <TableCell className="text-right">{row.counted}</TableCell>
                    <TableCell className={`text-right ${row.diff < 0 ? "text-red-700" : "text-amber-700"}`}>
                      {row.diff > 0 ? "+" : ""}{row.diff}
                      {row.recountDiff != null ? <div className="text-xs text-muted-foreground">Recount {row.recountDate ? dayLabel(row.recountDate) : ""}: {row.recountDiff > 0 ? "+" : ""}{row.recountDiff}</div> : null}
                    </TableCell>
                    <TableCell>{row.sizes || "—"}</TableCell>
                    <TableCell>{row.reason || "—"}{row.note ? <div className="text-xs text-muted-foreground">{row.note}</div> : null}{row.sold ? <div className="text-xs text-muted-foreground">Sold that day: {row.sold}</div> : null}</TableCell>
                    <TableCell className={row.unresolved ? "text-red-700" : row.status === "open" ? "text-amber-700" : row.status === "found" || row.status === "explained" ? "text-emerald-700" : ""}>
                      {row.unresolved ? `Open · ${row.age}d` : row.status === "explained" ? "Explained" : row.status === "found" ? "Found" : row.status === "adjusted" ? "Adjusted" : row.status === "open" ? "Open" : row.status}
                      {row.closedHow ? <div className="text-xs text-muted-foreground">{row.closedHow}</div> : null}
                    </TableCell>
                    <TableCell className={`text-right ${row.tag != null && row.tag < 0 ? "text-red-700" : ""}`}>{money(row.tag)}</TableCell>
                    <TableCell className={row.photo === "missing" ? "text-red-700" : row.photo === "seen" ? "text-emerald-700" : "text-muted-foreground"}>{row.photoId ? <a href={`/api/cash/slip?id=${row.photoId}`} target="_blank" rel="noreferrer" className="underline underline-offset-4">{photoText(row.photo)}</a> : photoText(row.photo)}</TableCell>
                  </TableRow>
                ))}
                {!problems.total ? <TableRow><TableCell colSpan={10}>No variances in {monthLabel(data.month)}.</TableCell></TableRow> : null}
              </TableBody>
            </Table>
          </div>
          <Pager {...problems} href={(n) => pageHref("/retail/audit", { ...keep, mix: mixes.page > 1 ? String(mixes.page) : undefined }, n)} />

          {detail.categories.length ? (
            <>
              <h3 className="mt-8 text-sm font-medium">Shrinkage by category</h3>
              <div className="mt-3 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Category</TableHead>
                      <TableHead className="text-right">Variances</TableHead>
                      <TableHead className="text-right">Net pieces</TableHead>
                      <TableHead className="text-right">At tag price</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.categories.map((row) => (
                      <TableRow key={row.category}>
                        <TableCell>{row.category}</TableCell>
                        <TableCell className="text-right">{row.count}</TableCell>
                        <TableCell className={`text-right ${row.net < 0 ? "text-red-700" : ""}`}>{row.net > 0 ? "+" : ""}{row.net}</TableCell>
                        <TableCell className={`text-right ${row.tag != null && row.tag < 0 ? "text-red-700" : ""}`}>{money(row.tag)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          ) : null}

          {detail.repeats.length ? (
            <>
              <h3 className="mt-8 text-sm font-medium">Cards off more than once</h3>
              <ul className="mt-2 space-y-1 text-sm">
                {detail.repeats.map((row) => (
                  <li key={row.desc + row.colour}><span className="font-medium">{row.desc}</span> · {row.colour} — {row.times} times ({row.dates.map(dayLabel).join(", ")}){row.found ? ` · ${row.found} found` : ""}</li>
                ))}
              </ul>
            </>
          ) : null}

          {detail.mixes.length ? (
            <>
              <h3 className="mt-8 text-sm font-medium">Size mixes · {detail.mixes.length}</h3>
              <p className="mt-1 text-sm text-muted-foreground">The total matched and the sizes did not. These are not variances.</p>
              <div className="mt-3 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Card</TableHead>
                      <TableHead>Sizes</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {mixes.rows.map((row) => (
                      <TableRow key={row.date + row.card}>
                        <TableCell>{dayLabel(row.date)}</TableCell>
                        <TableCell>{row.card}</TableCell>
                        <TableCell>{row.sizes || "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <Pager {...mixes} href={(n) => pageHref("/retail/audit", { ...keep, page: problems.page > 1 ? String(problems.page) : undefined }, n, "mix")} />
            </>
          ) : null}
        </>
      ) : null}
    </Shell>
  );
}
