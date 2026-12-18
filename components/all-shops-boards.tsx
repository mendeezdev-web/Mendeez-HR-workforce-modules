import { Info } from "@/components/info";
import { FormBusy } from "@/components/form-busy";
import { AUDIT_STATUS } from "@/lib/constants";
import Link from "next/link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getLiveDigest } from "@/lib/live/pwalk-digest-live";
import { getAuditBoard } from "@/lib/live/retail-audit";
import { addDays } from "@/lib/services/dates";
import { profileFor, seededKeys } from "@/lib/photo-walk/defs";
import { pinsByStore } from "@/lib/records/photo-walks";

// The "All shops" boards on Daily walk and Stock count, as the old dashboard had them: one row per shop the login can
// see, today's state at a glance, a row opens that shop below. Shown only to logins with more than one shop.

const BOX = "mt-4 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10";
const time = (stamp: string | null) => (stamp ? stamp.slice(11, 16) : "");
function dayText(iso: string, today: string) {
  const label = new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return iso === today ? `Today · ${label}` : label;
}
const pill = (n: number, tone: "red" | "amber") =>
  n ? <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${tone === "red" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}>{n}</span> : <span>0</span>;

export async function AllShopsWalk({ codes, current, date, today }: { codes: string[]; current: string; date: string; today: string }) {
  let digest: Awaited<ReturnType<typeof getLiveDigest>> | null = null;
  try {
    digest = await getLiveDigest(date);
  } catch {
    digest = null;
  }
  // Shop pins (where check-in and walks are measured from): confirmed, or still provisional. Missing = not pinned.
  const pins = await pinsByStore().catch(() => null);
  const rows = digest ? digest.shops.filter((s) => codes.includes(s.code)) : [];
  const walked = rows.filter((s) => s.status === "done").length;
  const href = (d: string, shop = current) => `/outlets/walk?shop=${shop}${d === today ? "" : `&date=${d}`}`;
  return (
    <section className={BOX}>
      <h2 className="font-medium">All shops — photo walk · {dayText(date, today)}</h2>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        <Link href={href(addDays(date, -1))} className="rounded-md px-2 py-1 ring-1 ring-foreground/15" aria-label="Day before">◀</Link>
        <span className="font-medium">{dayText(date, today)}</span>
        {date < today ? <Link href={href(addDays(date, 1))} className="rounded-md px-2 py-1 ring-1 ring-foreground/15" aria-label="Day after">▶</Link> : null}
        <form action="/outlets/walk" className="flex items-center gap-1">
          <input type="hidden" name="shop" value={current} />
          <input type="date" name="date" defaultValue={date} max={today} className="rounded-md border bg-background px-2 py-1" />
          <button type="submit" className="rounded-md px-2 py-1 ring-1 ring-foreground/15">Go<FormBusy /></button>
        </form>
      </div>
      {!digest ? (
        <p className="mt-3 text-sm text-red-700">The walks of all shops could not be read just now. Reload in a minute.</p>
      ) : (
        <>
          <p className="mt-2 text-sm text-muted-foreground">
            {walked} of {rows.length} walked{rows.some((s) => s.status === "open") ? ` · ${rows.filter((s) => s.status === "open").length} in progress` : ""}
            {digest.line ? <> · <b className="font-medium text-foreground">{digest.at.slice(11, 16)} digest:</b> {digest.line}</> : null}
          </p>
          <div className="mt-2 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Shop</TableHead>
                  <TableHead>Walk</TableHead>
                  <TableHead className="text-right">Condition</TableHead>
                  <TableHead className="text-right">Compliance</TableHead>
                  <TableHead className="text-right">Issues</TableHead>
                  <TableHead className="text-right">Open defects</TableHead>
                  <TableHead>ASM</TableHead>
                  <TableHead>Pin</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((s) => (
                  <TableRow key={s.code} className={s.code === current ? "bg-muted/60" : ""}>
                    <TableCell>
                      <Link href={href(date, s.code)} className={s.code === current ? "font-semibold underline" : "underline"}>{s.name}</Link>
                      <span className="block text-xs text-muted-foreground">{profileFor(s.code)} · {seededKeys(s.code, date).length} pics</span>
                    </TableCell>
                    <TableCell className={s.status === "done" ? (s.late ? "text-amber-700" : "text-emerald-700") : s.status === "open" ? "text-amber-700" : "text-muted-foreground"}>
                      {s.status === "done" ? `done ${time(s.finished_at)}${s.late ? " (late)" : ""}` : s.status === "open" ? (
                        <>
                          {s.pics_done} of {s.pics_total} pictures
                          <span className="block text-xs">{s.pics_total > 0 && s.pics_done >= s.pics_total ? "all pictures in: ready to submit" : `in progress since ${time(s.started_at)}`}</span>
                        </>
                      ) : "Not started"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{s.condition ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.compliance ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.status === "none" ? "—" : s.issues}</TableCell>
                    <TableCell className="text-right tabular-nums">{pill(s.open_defects, s.red_defects ? "red" : "amber")}</TableCell>
                    <TableCell>{s.asm_walk === "done" ? "visited" : s.asm_walk === "open" ? "pending" : s.visit_due ? <span className="text-red-700">due</span> : "—"}</TableCell>
                    <TableCell>{!pins ? "—" : !pins[s.code] ? <span className="text-red-700">not pinned</span> : pins[s.code].provisional ? <span className="text-amber-700">provisional</span> : <span className="text-emerald-700">✓</span>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </section>
  );
}

export async function AllShopsAudit({ codes, current, date = "" }: { codes: string[]; current: string; date?: string }) {
  let board: Awaited<ReturnType<typeof getAuditBoard>> | null = null;
  try {
    board = await getAuditBoard(date);
  } catch {
    board = null;
  }
  if (!board) return <p className={`${BOX} text-sm text-red-700`}>The stock counts of all shops could not be read just now. Reload in a minute.</p>;
  const rows = board.shops.filter((s) => codes.includes(s.code));
  const today = board.today;
  const auditHref = (d: string, shop = current) => `/outlets/audit?shop=${shop}${d === today ? "" : `&date=${d}`}`;
  return (
    <section className={BOX}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link href={auditHref(addDays(board.date, -1))} className="rounded-md px-2 py-1 ring-1 ring-foreground/15" aria-label="Day before">◀</Link>
        <span className="font-medium">{dayText(board.date, board.today)}</span>
        {board.date < board.today ? <Link href={auditHref(addDays(board.date, 1))} className="rounded-md px-2 py-1 ring-1 ring-foreground/15" aria-label="Day after">▶</Link> : null}
        <form action="/outlets/audit" className="flex items-center gap-1">
          <input type="hidden" name="shop" value={current} />
          <input type="date" name="date" defaultValue={board.date} min={board.start} max={board.today} className="rounded-md border bg-background px-2 py-1" />
          <button type="submit" className="rounded-md px-2 py-1 ring-1 ring-foreground/15">Go<FormBusy /></button>
        </form>
        <span className="text-muted-foreground">· pick a shop to open it</span>
      </div>
      <div className="mt-2 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Shop</TableHead>
              <TableHead>{board.date === board.today ? "Today" : "Count"}</TableHead>
              <TableHead className="text-right">Cards</TableHead>
              <TableHead className="text-right">Off</TableHead>
              <TableHead className="text-right">Open variances</TableHead>
              <TableHead className="text-right">Round</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((s) => (
              <TableRow key={s.code} className={s.code === current ? "bg-muted/60" : ""}>
                <TableCell><Link href={auditHref(board.date, s.code)} className={s.code === current ? "font-semibold underline" : "underline"}>{s.name}</Link></TableCell>
                <TableCell className={s.today === "on_time" ? "text-emerald-700" : s.today === "late" || s.today === "missed" ? "text-red-700" : "text-muted-foreground"}>
                  {AUDIT_STATUS[s.today] || s.today}
                  {s.by ? <div className="text-xs text-muted-foreground">by {s.by}</div> : null}
                </TableCell>
                <TableCell className="text-right tabular-nums">{s.cards ?? "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{s.off ?? "—"}</TableCell>
                <TableCell className="text-right">
                  {s.open ? <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">{s.open}{s.old ? ` · ${s.old} old` : ""}</span> : "0"}
                </TableCell>
                <TableCell className="text-right tabular-nums">{s.round ? <>{s.round.pct}% <span className="text-muted-foreground">r{s.round.no}</span></> : "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Open variances and Round are as they stand now, whichever day is picked. Old = open more than {board.unresolved} days. <Info>Round = share of the shop&apos;s cards counted in the current full round.</Info></p>
    </section>
  );
}
