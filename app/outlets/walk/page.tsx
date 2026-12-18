import { WALK_WAIT_MS } from "@/lib/constants";
import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { person, requireModule, shopLock } from "@/lib/access";
import { pickShop, scopedShopsOrLeave, scopeFor } from "@/lib/access-shops";
import {
  confirmPinAction,
  defectChangeAction,
  finishVisitAction,
  reviewVisitStationAction,
  saveVisitAction,
  skipVisitStationAction,
  startVisitAction,
} from "@/lib/actions/photo-walk";
import { complaintCount } from "@/lib/records/photo-walk";
import { DefectActions } from "@/components/photo-walk/defect-actions";
import { FinishVisit, ReviewPicture } from "@/components/photo-walk/visit-actions";
import { VisitForm } from "@/components/photo-walk/visit-form";
import { GpsButton } from "@/components/photo-walk/gps-button";
import { SkipForm } from "@/components/photo-walk/skip-form";
import { StationPhoto } from "@/components/photo-walk/station-photo";
import { getOutletWalk } from "@/lib/live/outlet-walk";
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

export default async function OutletWalkPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; date?: string; page?: string }>;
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
        <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">
          {read.error} <Link href={`/outlets/walk?shop=${shop.code}`} className="underline">Try again</Link>
        </p>
      </Shell>
    );
  }
  const data = read.data;
  // Head office (the scope covers every shop) confirms shop locations.
  const headOffice = (await scopeFor(email)).all;
  // The ASM visit: head office at any shop, a regional manager at the shops of their territory (the shop list above).
  const visits = headOffice || (!locked && person(email)?.role === "regional_manager");
  const visitLeft = data.visit.stations.filter((s) => s.status !== "done" && s.status !== "skipped").length;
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
        text={`${shop.name}. This page is the ASM visit: the visit pictures, the cash count against the books, what was seen, the shelf check, attendance, and the complaints register. The shop's own daily picture walk is no longer done.`}
        lines={3}
        className="mt-4 text-sm text-muted-foreground"
      />
      {shops.length > 1 ? <AllShopsWalk codes={shops.map((item) => item.code)} current={shop.code} date={data.date} today={data.today} /> : null}
      {data.error ? <ReadMore text={data.error} lines={2} className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10" /> : null}

      {headOffice && data.date === data.today && data.pin !== "confirmed" ? (
        <div className="mt-4">
          <GpsButton label="Confirm shop location" run={confirmPinAction.bind(null, shop.code)} />
        </div>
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
      <Pager {...defects} href={(n) => pageHref("/outlets/walk", query, n)} />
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
    <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
      Pending: this visit is not finished yet{formSaved ? " (the form is saved)" : ""}. To finish it, {steps.join(", then ")}. Until then it shows as started, not done, on Store visits.
    </p>
  );
}
