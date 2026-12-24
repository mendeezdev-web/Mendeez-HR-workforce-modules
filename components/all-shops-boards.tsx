import { Info } from "@/components/info";
import { AUDIT_STATUS } from "@/lib/constants";
import Link from "next/link";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getLiveDigest } from "@/lib/live/pwalk-digest-live";
import { getAuditBoard } from "@/lib/live/retail-audit";
import { addDays } from "@/lib/services/dates";
import { profileFor, seededKeys } from "@/lib/photo-walk/defs";
import { pinsByStore } from "@/lib/records/photo-walks";

// The "All shops" boards on Daily walk and Stock count, as the old dashboard had them: one row per shop the login can
// see, today's state at a glance, a row opens that shop below. Shown only to logins with more than one shop.

const time = (stamp: string | null) => (stamp ? stamp.slice(11, 16) : "");
function dayText(iso: string, today: string) {
  const label = new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return iso === today ? `Today · ${label}` : label;
}
const pill = (n: number, tone: "red" | "amber") =>
  n ? <Badge variant="secondary" className={tone === "red" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}>{n}</Badge> : <span>0</span>;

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
    <section className="mt-4">
      <Card className="text-base">
        <CardContent>
          <h2 className="font-medium">All shops — photo walk · {dayText(date, today)}</h2>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <Link href={href(addDays(date, -1))} className={buttonVariants({ variant: "outline", size: "sm" })} aria-label="Day before">◀</Link>
            <span className="font-medium">{dayText(date, today)}</span>
            {date < today ? <Link href={href(addDays(date, 1))} className={buttonVariants({ variant: "outline", size: "sm" })} aria-label="Day after">▶</Link> : null}
            <form action="/outlets/walk" className="flex items-center gap-1">
              <input type="hidden" name="shop" value={current} />
              <Input type="date" name="date" defaultValue={date} max={today} className="w-auto" />
              <Button type="submit" variant="outline" size="sm">Go</Button>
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
              <div className="mt-2">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Shop</TableHead>
                      <TableHead>Walk</TableHead>
                      <TableHead className="text-right">Condition</TableHead>
                      <TableHead className="text-right">Compliance</TableHead>
                      <TableHead className="text-right">Issues</TableHead>
                      <TableHead className="text-right">Open defects</TableHead>
                      <TableHead>ASM visit</TableHead>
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
                        <TableCell>{s.asm_walk === "done" ? "visited" : s.asm_walk === "open" ? "pending" : s.visit_due ? (
                            <>
                              <span className="text-red-700">weekly visit due</span>
                              <span className="block text-xs text-muted-foreground">{s.last_visit ? `last visit ${dayText(s.last_visit, "")}` : "no visit in 90 days"}</span>
                            </>
                          ) : "—"}</TableCell>
                        <TableCell>{!pins ? "—" : !pins[s.code] ? <span className="text-red-700">not pinned</span> : pins[s.code].provisional ? <span className="text-amber-700">provisional</span> : <span className="text-emerald-700">✓</span>}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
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
  if (!board) {
    return (
      <Alert variant="destructive" className="mt-4 rounded-xl p-4">
        <AlertDescription className="text-inherit">The stock counts of all shops could not be read just now. Reload in a minute.</AlertDescription>
      </Alert>
    );
  }
  const rows = board.shops.filter((s) => codes.includes(s.code));
  const today = board.today;
  const auditHref = (d: string, shop = current) => `/outlets/audit?shop=${shop}${d === today ? "" : `&date=${d}`}`;
  return (
    <section className="mt-4">
      <Card className="text-base">
        <CardContent>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Link href={auditHref(addDays(board.date, -1))} className={buttonVariants({ variant: "outline", size: "sm" })} aria-label="Day before">◀</Link>
            <span className="font-medium">{dayText(board.date, board.today)}</span>
            {board.date < board.today ? <Link href={auditHref(addDays(board.date, 1))} className={buttonVariants({ variant: "outline", size: "sm" })} aria-label="Day after">▶</Link> : null}
            <form action="/outlets/audit" className="flex items-center gap-1">
              <input type="hidden" name="shop" value={current} />
              <Input type="date" name="date" defaultValue={board.date} min={board.start} max={board.today} className="w-auto" />
              <Button type="submit" variant="outline" size="sm">Go</Button>
            </form>
            <span className="text-muted-foreground">· pick a shop to open it</span>
          </div>
          <div className="mt-2">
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
                      {s.open ? <Badge variant="secondary" className="bg-red-100 text-red-700">{s.open}{s.old ? ` · ${s.old} old` : ""}</Badge> : "0"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{s.round ? <>{s.round.pct}% <span className="text-muted-foreground">r{s.round.no}</span></> : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Open variances and Round are as they stand now, whichever day is picked. Old = open more than {board.unresolved} days. <Info>Round = share of the shop&apos;s cards counted in the current full round.</Info></p>
        </CardContent>
      </Card>
    </section>
  );
}
