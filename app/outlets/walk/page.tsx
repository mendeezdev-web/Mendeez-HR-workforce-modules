import { WALK_WAIT_MS } from "@/lib/constants";
import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { person, requireModule, shopLock } from "@/lib/access";
import { pickShop, scopedShopsOrLeave, scopeFor } from "@/lib/access-shops";
import {
  confirmPinAction,
  defectChangeAction,
  finishVisitAction,
  finishWalkAction,
  reviewVisitStationAction,
  saveVisitAction,
  skipStationAction,
  skipVisitStationAction,
  startVisitAction,
  startWalkAction,
} from "@/lib/actions/photo-walk";
import { complaintCount } from "@/lib/records/photo-walk";
import { DefectActions } from "@/components/photo-walk/defect-actions";
import { FinishVisit, ReviewPicture } from "@/components/photo-walk/visit-actions";
import { VisitForm } from "@/components/photo-walk/visit-form";
import { FinishForm } from "@/components/photo-walk/finish-form";
import { GpsButton } from "@/components/photo-walk/gps-button";
import { SkipForm } from "@/components/photo-walk/skip-form";
import { StationPhoto } from "@/components/photo-walk/station-photo";
import { getOutletWalk } from "@/lib/live/outlet-walk";
import { shopByCode } from "@/lib/shops";
import { AllShopsWalk } from "@/components/all-shops-boards";

export const dynamic = "force-dynamic";

function dayLabel(stamp: string) {
  const day = stamp.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return stamp || "—";
  return new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** The shop's walk, or why it is missing. A slow database read gives a note after WALK_WAIT_MS instead of leaving the
 *  phone on "Loading…". */
async function readWalk(code: string, date: string | undefined): Promise<{ data: Awaited<ReturnType<typeof getOutletWalk>> | null; error: string }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = setTimeout(() => resolve("late"), WALK_WAIT_MS);
  });
  try {
    const got = await Promise.race([getOutletWalk(code, date), late]);
    if (got === "late") return { data: null, error: "The walk records are taking long to read." };
    return { data: got, error: "" };
  } catch (e) {
    console.error("[outlets/walk] read failed:", e instanceof Error ? e.message.slice(0, 200) : "unknown error");
    return { data: null, error: "The walk records could not be read just now." };
  } finally {
    clearTimeout(timer);
  }
}

function mark(ok: boolean | null) {
  if (ok == null) return "—";
  return ok ? "Yes" : "No";
}

export default async function OutletWalkPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; date?: string; page?: string; station?: string }>;
}) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  const locked = shopLock(email);
  const shops = await scopedShopsOrLeave(email);
  const shop = pickShop(shops, raw.shop);
  const read = await readWalk(shop.code, raw.date);
  if (!read.data) {
    return (
      <Shell title="Daily walk" email={email}>
        <div className="flex flex-wrap items-center gap-3">
          {shops.length > 1 ? <NavMenu label="Shop" items={shops.map((item) => ({ href: `/outlets/walk?shop=${item.code}`, label: item.name, current: item.code === shop.code }))} /> : null}
        </div>
        <Card className="mt-4">
          <CardContent>
            {read.error} <Link href={`/outlets/walk?shop=${shop.code}`} className="underline">Try again</Link>
          </CardContent>
        </Card>
      </Shell>
    );
  }
  const data = read.data;
  // Head office (the scope covers every shop) confirms shop locations.
  const headOffice = (await scopeFor(email)).all;
  // The ASM visit: head office at any shop, a regional manager at the shops of their territory (the shop list above).
  const visits = headOffice || (!locked && person(email)?.role === "regional_manager");
  const walkId = `PW-${shop.code}-${data.today}`;
  const visitLeft = data.visit.stations.filter((s) => s.status !== "done" && s.status !== "skipped").length;
  const stations = slicePage(data.day?.stations || [], readPage(raw.station));
  const defects = slicePage(data.defects, readPage(raw.page));
  const query = { shop: shop.code, date: data.date === data.today ? undefined : data.date };

  return (
    <Shell title="Daily walk" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        {shops.length > 1 ? <NavMenu label="Shop" items={shops.map((item) => ({ href: `/outlets/walk?shop=${item.code}`, label: item.name, current: item.code === shop.code }))} /> : null}
        {headOffice ? <Link href="/outlets/digest" className="text-sm underline">Head-office digest</Link> : null}
        {visits && data.date === data.today ? <a href="#asm-visit" className="text-sm underline">ASM visit</a> : null}
      </div>
      <ReadMore
        text={`${shop.name}. The daily walk is pictures of the shop, taken in the shop, before ${data.due === "17:00" ? "5:00 pm on Friday" : data.due === "13:00" ? "1:00 pm" : "2:00 pm"}. Condition is what the pictures showed. Compliance is on time, inside the shop, and without a flag. A defect stays open until a later picture shows it gone.`}
        lines={3}
        className="mt-4 text-sm text-muted-foreground"
      />
      {shops.length > 1 ? <AllShopsWalk codes={shops.map((item) => item.code)} current={shop.code} date={data.date} today={data.today} /> : null}
      {data.error ? <Card className="mt-4"><CardContent><ReadMore text={data.error} lines={2} /></CardContent></Card> : null}

      <form action="/outlets/walk" className="mt-3 flex flex-wrap items-end gap-2">
        <input type="hidden" name="shop" value={shop.code} />
        <Label className="leading-normal font-normal">Day <Input type="date" name="date" defaultValue={data.date} max={data.today} className="w-auto" /></Label>
        <Button type="submit" variant="outline">Show</Button>
        {data.date !== data.today ? <Link href={`/outlets/walk?shop=${shop.code}`} className="text-sm underline">Today</Link> : null}
      </form>

      <div className="mt-4 flex flex-wrap gap-2">
        {data.week.map((day) => (
          <Link key={day.date} href={day.date === data.today ? `/outlets/walk?shop=${shop.code}` : `/outlets/walk?shop=${shop.code}&date=${day.date}`} className={cn(buttonVariants({ variant: day.date === data.date ? "default" : "outline" }), "h-auto flex-col gap-0 px-3 py-2 text-center font-normal whitespace-normal")}>
            <span className="block">{dayLabel(day.date)}</span>
            <span className="block">{day.status === "done" ? (day.condition == null ? "Done" : day.condition + "%") : day.status === "open" ? `${day.done}/${day.of || "—"}` : "—"}</span>
          </Link>
        ))}
      </div>

      {data.day ? (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Tile label={data.date === data.today ? "Today" : dayLabel(data.date)} value={data.day.status === "done" ? `Done ${data.day.finished}` : data.day.status === "open" ? "In progress" : "Not started"} detail={data.day.status === "open" ? `${data.day.stations.filter((row) => row.status === "done" || row.status === "skipped").length} of ${data.day.stations.length} pictures` : `Due by ${data.due}`} />
            <Tile label="Condition" value={data.day.condition == null ? "—" : data.day.condition + "%"} />
            <Tile label="Compliance" value={data.day.compliance == null ? "—" : data.day.compliance + "%"} />
            <Tile label="Open defects" value={String(data.openDefects)} detail={data.pin === "confirmed" ? "Shop location confirmed" : data.pin === "provisional" ? "Shop location not confirmed" : "Shop location not pinned"} />
          </div>
          {data.day.flags.length ? <ReadMore text={data.day.flags.join(" · ")} lines={2} className="mt-3 text-sm text-amber-700" /> : null}
          {data.day.critical ? <p className="mt-2 text-sm text-red-700">{data.day.critical} critical {data.day.critical === 1 ? "issue" : "issues"} on this walk.</p> : null}
          {data.day.reported ? <ReadMore text={`Reported: ${data.day.reported}${data.day.note ? ` — ${data.day.note}` : ""}`} lines={2} className="mt-2 text-sm" /> : null}
          {data.day.remarks.length ? (
            <div className="mt-4 overflow-x-auto">
              <Table>
                <TableHeader><TableRow><TableHead>Check</TableHead><TableHead>Answer</TableHead><TableHead>Note</TableHead></TableRow></TableHeader>
                <TableBody>
                  {data.day.remarks.map((row) => (
                    <TableRow key={row.label}>
                      <TableCell>{row.label}</TableCell>
                      <TableCell className={row.ok === false ? "font-medium text-red-700" : ""}>{row.label === "Staff present" ? row.detail || "—" : mark(row.ok)}</TableCell>
                      <TableCell>{row.label === "Staff present" ? "" : row.detail}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
          {data.day.issues.length ? (
            <ul className="mt-4 space-y-1 text-sm">
              {data.day.issues.map((issue, index) => (
                <li key={index}><ReadMore text={`${issue.station ? `${issue.station}: ` : ""}${issue.text}`} lines={2} className={issue.severity === "critical" || issue.severity === "high" ? "text-red-700" : ""} /></li>
              ))}
            </ul>
          ) : null}
          {stations.total ? (
            <>
              <h2 className="mt-6 text-sm font-medium">Pictures</h2>
              <div className="mt-3 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Place</TableHead>
                      <TableHead>Picture</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Retakes</TableHead>
                      <TableHead>Note</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {stations.rows.map((row) => (
                      <TableRow key={row.key}>
                        <TableCell>{row.label}</TableCell>
                        <TableCell>
                          {row.photo ? (
                            <a href={`/api/walk/photo?id=${encodeURIComponent(row.photo)}`} target="_blank" rel="noreferrer">
                              {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route, already sized */}
                              <img src={`/api/walk/photo?id=${encodeURIComponent(row.photo)}`} alt={`${row.label} picture`} loading="lazy" className="h-12 w-16 rounded object-cover ring-1 ring-foreground/10" />
                            </a>
                          ) : "—"}
                        </TableCell>
                        <TableCell>{row.status === "done" ? "Accepted" : row.status === "skipped" ? "Skipped" : "Waiting"}</TableCell>
                        <TableCell className="text-right">{row.retakes || "—"}</TableCell>
                        <TableCell>{row.skip || (row.forced ? "Flagged for review" : "")}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <Pager {...stations} href={(n) => pageHref("/outlets/walk", query, n, "station")} />
            </>
          ) : null}
        </>
      ) : null}

      {data.date === data.today ? (
        <section className="mt-6">
          <h2 className="text-sm font-medium">Today&apos;s pictures</h2>
          {!data.day || data.day.status === "none" ? (
            <div className="mt-3">
              <GpsButton label="Start today's walk" run={startWalkAction.bind(null, shop.code)} />
            </div>
          ) : data.day.status === "done" ? (
            <p className="mt-2 text-sm">This walk is finished.</p>
          ) : (
            <ul className="mt-3 space-y-3 text-sm">
              {data.day.stations
                .filter((s) => s.status !== "done" && s.status !== "skipped")
                .map((s) => (
                  <li key={s.key} className="flex flex-wrap items-center gap-3">
                    <span className="w-56">
                      {s.label}{s.status === "received" ? " · photo received" : ""}
                      {s.retake ? (
                        <span className="mt-1 flex items-start gap-2 text-xs text-red-700">
                          {s.photo ? (
                            // eslint-disable-next-line @next/next/no-img-element -- served by our own route, already sized
                            <img src={`/api/walk/photo?id=${encodeURIComponent(s.photo)}`} alt={`${s.label}, the picture sent back`} loading="lazy" className="h-10 w-12 flex-none rounded object-cover ring-1 ring-foreground/10" />
                          ) : null}
                          <span>Picture received but sent back: {s.retake} Take it again.</span>
                        </span>
                      ) : null}
                    </span>
                    <StationPhoto walkId={walkId} station={s.key} label={s.label} />
                    <SkipForm station={s.key} label={s.label} run={skipStationAction.bind(null, shop.code)} />
                  </li>
                ))}
            </ul>
          )}
          {data.day?.status === "open" && data.day.stations.every((s) => s.status === "done" || s.status === "skipped") ? (
            <FinishForm label={shop.name} run={finishWalkAction.bind(null, shop.code)} />
          ) : null}
          {headOffice && data.pin !== "confirmed" ? (
            <div className="mt-4">
              <GpsButton label="Confirm shop location" run={confirmPinAction.bind(null, shop.code)} />
            </div>
          ) : null}
        </section>
      ) : null}

      {visits && data.date === data.today ? (
        <section id="asm-visit" className="mt-6 scroll-mt-4">
          <h2 className="text-sm font-medium">ASM visit</h2>
          <ReadMore
            text="The ASM visit to this shop: the visit pictures, the cash count against the books, what was seen, the shelf check, attendance, and the complaints register. The visit cannot finish while an open complaint is unreviewed."
            lines={2}
            className="mt-1 text-sm text-muted-foreground"
          />
          {data.visit.status === "none" ? (
            <div className="mt-3">
              <GpsButton label="Start ASM visit" run={startVisitAction.bind(null, shop.code)} />
            </div>
          ) : data.visit.status === "done" ? (
            <p className="mt-2 text-sm">This visit is finished.</p>
          ) : (
            <>
              <VisitStatus left={visitLeft} formSaved={!!data.visit.form?.submitted_at} />
              <ul className="mt-3 space-y-3 text-sm">
                {data.visit.stations
                  .filter((s) => s.status !== "done" && s.status !== "skipped")
                  .map((s) => (
                    <li key={s.key} className="flex flex-wrap items-center gap-3">
                      <span className="w-56">
                      {s.label}{s.status === "received" ? " · photo received" : ""}
                      {s.retake ? (
                        <span className="mt-1 flex items-start gap-2 text-xs text-red-700">
                          {s.photo ? (
                            // eslint-disable-next-line @next/next/no-img-element -- served by our own route, already sized
                            <img src={`/api/walk/photo?id=${encodeURIComponent(s.photo)}`} alt={`${s.label}, the picture sent back`} loading="lazy" className="h-10 w-12 flex-none rounded object-cover ring-1 ring-foreground/10" />
                          ) : null}
                          <span>Picture received but sent back: {s.retake} Take it again.</span>
                        </span>
                      ) : null}
                    </span>
                      <StationPhoto walkId={`PWA-${shop.code}-${data.today}`} station={s.key} label={s.label} />
                      <SkipForm station={s.key} label={s.label} run={skipVisitStationAction.bind(null, shop.code)} />
                    </li>
                  ))}
              </ul>
              {data.visit.stations.some((s) => s.status === "done") ? (
                <div className="mt-4 overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Place</TableHead>
                        <TableHead>Picture</TableHead>
                        <TableHead>Review</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.visit.stations
                        .filter((s) => s.status === "done")
                        .map((s) => (
                          <TableRow key={s.key}>
                            <TableCell>{s.label}</TableCell>
                            <TableCell>
                              {s.photo ? (
                                <a href={`/api/walk/photo?id=${encodeURIComponent(s.photo)}`} target="_blank" rel="noreferrer">
                                  {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route, already sized */}
                                  <img src={`/api/walk/photo?id=${encodeURIComponent(s.photo)}`} alt={`${s.label} picture`} loading="lazy" className="h-12 w-16 rounded object-cover ring-1 ring-foreground/10" />
                                </a>
                              ) : "—"}
                            </TableCell>
                            <TableCell>
                              <ReviewPicture station={s.key} label={s.label} review={s.review} run={reviewVisitStationAction.bind(null, shop.code)} />
                            </TableCell>
                          </TableRow>
                        ))}
                    </TableBody>
                  </Table>
                </div>
              ) : null}
              {data.visit.form ? (
                <div className="mt-4">
                  <VisitForm
                    initial={data.visit.form}
                    shelf={data.visit.form.shelf}
                    complaints={await complaintCount(shop.code)}
                    picturesLeft={visitLeft}
                    run={saveVisitAction.bind(null, shop.code)}
                  />
                </div>
              ) : null}
              {!visitLeft && data.visit.form?.submitted_at ? (
                <div className="mt-4">
                  <FinishVisit run={finishVisitAction.bind(null, shop.code)} />
                </div>
              ) : null}
            </>
          )}
        </section>
      ) : null}

      <h2 className="mt-6 text-sm font-medium">Defects</h2>
      <ReadMore text={`${data.openDefects} open. A red row has been seen again on three or more walks. The shop marks a defect fixed here; the next picture decides. Head office closes or reopens it.`} lines={2} className="mt-1 text-sm text-muted-foreground" />
      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Opened</TableHead>
              <TableHead>Place</TableHead>
              <TableHead>Severity</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>What was seen</TableHead>
              <TableHead className="text-right">Days</TableHead>
              <TableHead>Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {defects.rows.map((row) => (
              <TableRow key={row.id || row.opened + row.text}>
                <TableCell>{dayLabel(row.opened)}</TableCell>
                <TableCell>{row.station}</TableCell>
                <TableCell className={row.severity === "critical" || row.severity === "high" || row.red ? "font-medium text-red-700" : ""}>{row.severity || "—"}{row.red ? " · seen again" : ""}</TableCell>
                <TableCell>{row.status === "fixed_claimed" ? "Shop says fixed" : row.status === "evidence" ? "Picture shows it fixed" : row.status === "closed" ? "Closed" : "Open"}</TableCell>
                <TableCell>{row.text}</TableCell>
                <TableCell className="text-right">{row.age}</TableCell>
                <TableCell>
                  <DefectActions id={row.id} status={row.status} category={row.category} headOffice={headOffice} run={defectChangeAction.bind(null, shop.code)} />
                </TableCell>
              </TableRow>
            ))}
            {!defects.total ? <TableRow><TableCell colSpan={7} className="text-muted-foreground">No open defects.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...defects} href={(n) => pageHref("/outlets/walk", { ...query, station: stations.page > 1 ? String(stations.page) : undefined }, n)} />
    </Shell>
  );
}

/** An open ASM visit counts as Pending everywhere until Finish visit is pressed. Saving the form alone does not finish it,
 *  so this says what is still to do. */
function VisitStatus({ left, formSaved }: { left: number; formSaved: boolean }) {
  const steps = [
    left ? `take or skip the ${left} picture${left === 1 ? "" : "s"} left` : "",
    formSaved ? "" : "save the visit form",
    "press Finish visit",
  ].filter(Boolean);
  return (
    <Alert variant="warning" className="mt-3">
      <AlertDescription className="text-inherit">
        Pending: this visit is not finished yet{formSaved ? " (the form is saved)" : ""}. To finish it, {steps.join(", then ")}. Until then it shows as started, not done, on Store visits.
      </AlertDescription>
    </Alert>
  );
}

function Tile({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <Card>
      <CardContent>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
        {detail ? <p className="mt-1 text-sm text-muted-foreground">{detail}</p> : null}
      </CardContent>
    </Card>
  );
}
