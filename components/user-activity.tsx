// Pieces shared by the Users screens (/users, /users/[email]) and My profile (/profile). Server components only:
// the forms post to server actions, and a session's pages open in a Disclosure, so nothing here is browser code.
import { MODULES, ONLINE_MS, PROFILE_FIELDS, ROLES, SESSION_MS, TZ, USERS_RANGES, USERS_TONE } from "@/lib/constants";
import type { LinkTab, LoginRow, Person, SessionView, UserEvent, UserProfile, UsersStatus } from "@/lib/types";
import Link from "next/link";
import type { CSSProperties } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Disclosure } from "@/components/disclosure";
import { LinkTabs } from "@/components/link-tabs";
import { deviceOf, deviceText, pageLabel, sessionEnd, topPages } from "@/lib/services/user-activity";
import { shopByCode } from "@/lib/shops";
import { cn } from "@/lib/utils";

export const card = "rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10";

// 12-hour clock with AM/PM ("14 Dec, 2:15 PM"), Pakistan time.
const dateFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "2-digit", month: "short" });
const timeFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true });
const dayFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", day: "2-digit", month: "short", year: "numeric" });

export function when(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  return `${dateFmt.format(d)}, ${timeFmt.format(d)}`;
}

export function clock(iso: string) {
  return timeFmt.format(new Date(iso));
}

export function dayOf(iso: string) {
  return dayFmt.format(new Date(iso));
}

export function span(ms: number) {
  const mins = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (!h && !m && ms > 0) return `${Math.max(1, Math.round(ms / 1000))}s`;
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
}

/** "just now", "12 min ago", "3 h ago", "4 days ago". */
export function ago(iso: string | null | undefined, now: number) {
  if (!iso) return "";
  const ms = now - new Date(iso).getTime();
  if (ms < 60_000) return "just now";
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)} min ago`;
  if (ms < 86_400_000) return `${Math.round(ms / 3_600_000)} h ago`;
  const d = Math.round(ms / 86_400_000);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

/** Where a person stands right now, from their latest sign-in. */
export function statusOf(latest: LoginRow | undefined, now: number): UsersStatus {
  if (!latest) return { label: "No sign-in in this range", tone: "none" };
  if (latest.signed_out_at) return { label: "Signed out", tone: "off" };
  if (new Date(latest.signed_in_at).getTime() + SESSION_MS < now) return { label: "Session expired", tone: "off" };
  const seen = now - new Date(latest.last_seen_at).getTime();
  if (seen < ONLINE_MS) return { label: "Signed in now", tone: "on" };
  return { label: "Signed in, idle", tone: "idle" };
}

/** The sign-in still running, if any: when it started, how long so far, and when the 9-hour limit ends it. */
export function currentSession(latest: LoginRow | undefined, now: number) {
  if (!latest || latest.signed_out_at) return null;
  const start = new Date(latest.signed_in_at).getTime();
  if (start + SESSION_MS < now) return null;
  return { since: latest.signed_in_at, ms: now - start, endsAt: new Date(start + SESSION_MS).toISOString() };
}

export function Status({ status, className }: { status: UsersStatus; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 font-medium", USERS_TONE[status.tone], className)}>
      <span
        aria-hidden
        className={cn(
          "size-2 rounded-full",
          status.tone === "on" ? "bg-emerald-500" : status.tone === "idle" ? "bg-amber-500" : "bg-muted-foreground/40",
        )}
      />
      {status.label}
    </span>
  );
}

export function roleLabel(role: string) {
  return role === "owner" ? "Owner" : ROLES[role as keyof typeof ROLES]?.label || role;
}

export function placeOf(p: Person) {
  if (p.shop) return shopByCode(p.shop)?.name || p.shop;
  return p.territory ? `Head office · ${p.territory}` : "Head office";
}

export function initials(p: Person) {
  const src = p.name && p.name !== "Owner" ? p.name : p.email;
  const parts = src.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "?";
}

/** The number tiles along the top of a screen. */
/**
 * A row of figure cards. A card with `href` is a link (it filters or sorts the list below); `current` marks the card
 * whose filter is on, and its link then turns the filter off again.
 */
export function Tiles({ items }: { items: { label: string; value: string | number; note?: string; href?: string; current?: boolean; tone?: string }[] }) {
  return (
    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {items.map((t) => {
        const body = (
          <>
            <p className="text-xs text-muted-foreground">{t.label}</p>
            <p className={cn("mt-1 text-xl font-semibold tabular-nums", t.tone)}>{t.value}</p>
            {t.note ? <p className="mt-0.5 text-xs text-muted-foreground">{t.note}</p> : null}
          </>
        );
        if (!t.href) {
          return (
            <Card key={t.label} className="py-0">
              <CardContent className="px-4 py-3">{body}</CardContent>
            </Card>
          );
        }
        return (
          <Link
            key={t.label}
            href={t.href}
            aria-current={t.current ? "true" : undefined}
            title={t.current ? "Showing these people. Click to show everyone again." : "Click to show these people"}
            className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Card
              className={cn(
                "h-full py-0 transition group-hover:bg-foreground/[0.04] group-hover:ring-foreground/25",
                t.current && "ring-2 ring-foreground/60 bg-foreground/[0.04]",
              )}
            >
              <CardContent className="px-4 py-3">{body}</CardContent>
            </Card>
          </Link>
        );
      })}
    </div>
  );
}

/** 1 / 7 / 30 / 90 days, keeping the page's other params. */
export function RangeTabs({ path, days, keep }: { path: string; days: number; keep: Record<string, string | undefined> }) {
  const items: LinkTab[] = USERS_RANGES.map((d) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(keep)) if (v) q.set(k, v);
    q.set("days", String(d));
    return { href: `${path}?${q}`, label: d === 1 ? "Today" : `${d} days`, current: d === days };
  });
  return <LinkTabs label="Range" items={items} className="mt-0" />;
}

export function readDays(value?: string) {
  const n = Number(value);
  return (USERS_RANGES as readonly number[]).includes(n) ? n : 7;
}

/** Name, role, shop, screens and profile details. */
export function PersonCard({ p, profile, status, latest, now }: { p: Person; profile: UserProfile; status: UsersStatus; latest?: LoginRow; now: number }) {
  const cur = currentSession(latest, now);
  const facts = PROFILE_FIELDS.filter((f) => f.key !== "about" && profile[f.key]).map((f) => ({ label: f.label, value: profile[f.key] as string }));
  return (
    <section>
      <Card>
        <CardContent>
          <div className="flex flex-wrap items-start gap-4">
            <div className="flex size-14 shrink-0 items-center justify-center rounded-full bg-foreground text-lg font-semibold text-background" aria-hidden>
              {initials(p)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-lg font-semibold">{p.name || p.email}</p>
              <p className="text-sm text-muted-foreground">{p.email}</p>
              <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <Status status={status} />
                <span className="text-muted-foreground">{roleLabel(p.role)}</span>
                <span className="text-muted-foreground">{placeOf(p)}</span>
                {p.active ? null : <span className="font-medium text-destructive">Access off</span>}
              </p>
              {cur ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  Signed in at {clock(cur.since)} · <span className="font-medium text-foreground">{span(cur.ms)} so far</span> · signs out at {clock(cur.endsAt)}
                </p>
              ) : latest ? (
                <p className="mt-1 text-sm text-muted-foreground">Last signed in {when(latest.signed_in_at)}</p>
              ) : null}
            </div>
          </div>
          {facts.length ? (
            <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
              {facts.map((f) => (
                <div key={f.label}>
                  <dt className="text-xs text-muted-foreground">{f.label}</dt>
                  <dd>{f.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {profile.about ? <p className="mt-3 whitespace-pre-line text-sm">{profile.about}</p> : null}
          <div className="mt-4">
            <p className="text-xs text-muted-foreground">Screens this role opens</p>
            <p className="mt-1 flex flex-wrap gap-1.5">
              {p.modules.length ? (
                p.modules.map((m) => (
                  <Badge key={m} variant="secondary" className="rounded-md font-normal">
                    {pageLabel(MODULE_HREF[m] || `/${m}`)}
                  </Badge>
                ))
              ) : (
                <span className="text-sm text-muted-foreground">None</span>
              )}
            </p>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}

// a module id to its address, so PersonCard can reuse pageLabel for the screen names
const MODULE_HREF: Record<string, string> = Object.fromEntries(MODULES.map((m) => [m.id, m.href]));

/** Every sign-in in the range: device, address, how long, how many pages, and a button to end an open one. */
export function SessionsTable({
  sessions,
  mySid,
  end,
}: {
  sessions: SessionView[];
  mySid: string | null;
  /** The form that ends one session; left out where ending is not allowed. Gets `sid` added. */
  end?: { action: (fd: FormData) => Promise<void>; hidden: Record<string, string> };
}) {
  if (!sessions.length) {
    return (
      <Card className="mt-3">
        <CardContent className="text-muted-foreground">No sign-ins in this range.</CardContent>
      </Card>
    );
  }
  return (
    <Card className="mt-3 py-0">
      <CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow className="border-foreground/10">
              <TableHead className="h-auto py-2">Signed in</TableHead>
              <TableHead className="h-auto py-2">Ended</TableHead>
              <TableHead className="h-auto py-2">Signed in for</TableHead>
              <TableHead className="h-auto py-2">Time in app</TableHead>
              <TableHead className="h-auto py-2">Pages</TableHead>
              <TableHead className="h-auto py-2">Device</TableHead>
              <TableHead className="h-auto py-2">From (IP)</TableHead>
              <TableHead className="h-auto py-2">Method</TableHead>
              <TableHead className="h-auto py-2"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sessions.map((s) => {
              const mine = !!mySid && s.id === mySid;
              return (
                <TableRow key={s.id || s.signedIn} className="border-foreground/5 [&>td]:align-top">
                  <TableCell className="py-2 whitespace-nowrap">
                    {when(s.signedIn)}
                    {mine ? <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">This device</p> : null}
                  </TableCell>
                  <TableCell className="py-2 whitespace-nowrap">
                    {s.signedOut ? (
                      when(s.signedOut)
                    ) : s.open ? (
                      <span className="text-amber-700 dark:text-amber-400">
                        Still open · seen {clock(s.lastSeen)}
                        <span className="block text-xs text-muted-foreground">signs out at {clock(new Date(new Date(s.signedIn).getTime() + SESSION_MS).toISOString())}</span>
                      </span>
                    ) : (
                      <span className="text-muted-foreground">Expired · last seen {when(s.lastSeen)}</span>
                    )}
                  </TableCell>
                  <TableCell className="py-2 tabular-nums">{span(s.ms)}</TableCell>
                  <TableCell className="py-2 tabular-nums">{s.steps.length ? span(s.steps.reduce((a, st) => a + (st.ms || 0), 0)) : ""}</TableCell>
                  <TableCell className="py-2 tabular-nums">{s.steps.length || ""}</TableCell>
                  <TableCell className="py-2">{deviceText(s.device)}</TableCell>
                  <TableCell className="py-2 font-mono text-xs">{s.ip || ""}</TableCell>
                  <TableCell className="py-2 text-muted-foreground">{s.method === "password" ? "Password" : "Email code"}</TableCell>
                  <TableCell className="py-2 text-right">
                    {end && s.open && s.id && !mine ? (
                      <form action={end.action}>
                        {Object.entries(end.hidden).map(([k, v]) => (
                          <input key={k} type="hidden" name={k} value={v} />
                        ))}
                        <input type="hidden" name="sid" value={s.id} />
                        <Button type="submit" variant="outline" size="sm">End</Button>
                      </form>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

/**
 * The journey: each sign-in with the pages opened in it, in order, and the time spent on each. The newest sign-in
 * starts open. Pages link back to the same screen.
 */
export function Journey({ sessions, ready, linkPages }: { sessions: SessionView[]; ready: boolean; linkPages: boolean }) {
  if (!ready) {
    return (
      <Card className="mt-3">
        <CardContent className="text-muted-foreground">
          Page visits are not being recorded yet: the activity table has not been created in the database. Run
          scripts/sql/user-events.sql once in the Supabase SQL editor; visits are recorded from then on.
        </CardContent>
      </Card>
    );
  }
  const withSteps = sessions.filter((s) => s.steps.length);
  if (!withSteps.length) {
    return (
      <Card className="mt-3">
        <CardContent className="text-muted-foreground">No pages recorded in this range.</CardContent>
      </Card>
    );
  }
  const days = withSteps.map((s) => dayOf(s.signedIn));
  return (
    <div className="mt-3 grid gap-2">
      {withSteps.map((s, i) => {
        // a day heading above the first sign-in of each day
        const head = i === 0 || days[i] !== days[i - 1] ? days[i] : "";
        const total = s.steps.reduce((a, st) => a + (st.ms || 0), 0);
        return (
          <div key={s.id}>
            {head ? <p className="mt-2 mb-1 text-xs font-medium text-muted-foreground">{head}</p> : null}
            <Card className="py-0">
              <CardContent className="px-0">
                <Disclosure
                  key={String(i === 0)}
                  defaultOpen={i === 0}
                  triggerClassName="flex-wrap items-center justify-start gap-x-3 gap-y-1 px-4 py-3 font-normal hover:no-underline **:data-[slot=accordion-trigger-icon]:ml-0"
                  contentClassName="pb-0"
                  summary={
                    <>
                      <span className="font-medium tabular-nums">
                        {clock(s.signedIn)}–{s.signedOut ? clock(s.signedOut) : s.open ? "now" : clock(s.lastSeen)}
                      </span>
                      <span className="text-muted-foreground">{s.steps.length} pages · {span(total)} in app</span>
                      <span className="text-muted-foreground">{deviceText(s.device)}</span>
                      <span className="ml-auto text-xs text-muted-foreground group-aria-expanded/accordion-trigger:hidden">Show</span>
                      <span className="ml-auto hidden text-xs text-muted-foreground group-aria-expanded/accordion-trigger:inline">Hide</span>
                    </>
                  }
                >
                  <ol className="border-t border-foreground/10 px-4 py-2">
                    {s.steps.map((st, n) => (
                      <li key={`${st.at}-${n}`} className="relative flex gap-3 py-1.5 pl-5 text-sm">
                        <span aria-hidden className="absolute top-3 left-1 size-2 rounded-full bg-foreground/40" />
                        {n < s.steps.length - 1 ? <span aria-hidden className="absolute top-5 bottom-[-6px] left-[7px] w-px bg-foreground/15" /> : null}
                        <span className="w-16 shrink-0 tabular-nums text-muted-foreground">{clock(st.at)}</span>
                        <span className="min-w-0 flex-1">
                          {linkPages ? (
                            <Link href={st.path} className="hover:underline">{st.label}</Link>
                          ) : (
                            st.label
                          )}
                        </span>
                        <span className="shrink-0 tabular-nums text-muted-foreground">{st.ms == null ? "" : span(st.ms)}</span>
                      </li>
                    ))}
                  </ol>
                </Disclosure>
              </CardContent>
            </Card>
          </div>
        );
      })}
    </div>
  );
}

export function TopPages({ sessions }: { sessions: SessionView[] }) {
  const top = topPages(sessions.flatMap((s) => s.steps));
  if (!top.length) return null;
  const max = top[0].count;
  return (
    <section>
      <Card className="h-full">
        <CardContent>
          <h3 className="text-sm font-medium">Most used screens</h3>
          <ul className="mt-3 grid gap-2">
            {top.map((t, i) => (
              <li key={t.label} className="text-sm">
                <div className="flex justify-between gap-3">
                  <span className="truncate">{t.label}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">{t.count}× · {span(t.ms)}</span>
                </div>
                <Progress value={Math.max(4, (t.count / max) * 100)} aria-hidden className="mt-1" trackClassName="h-1.5" indicatorClassName="chart-grow-x rounded-full bg-foreground/70" style={{ "--i": i } as CSSProperties} />
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </section>
  );
}

/** Devices this person signed in from in the range, most recent first. */
export function Devices({ logins }: { logins: LoginRow[] }) {
  const by = new Map<string, { text: string; last: string; count: number; ips: Set<string> }>();
  for (const l of logins) {
    const text = deviceText(deviceOf(l.user_agent));
    const cur = by.get(text) || { text, last: l.signed_in_at, count: 0, ips: new Set<string>() };
    cur.count += 1;
    if (l.ip) cur.ips.add(l.ip);
    if (l.signed_in_at > cur.last) cur.last = l.signed_in_at;
    by.set(text, cur);
  }
  const rows = [...by.values()].sort((a, b) => b.last.localeCompare(a.last));
  if (!rows.length) return null;
  return (
    <section>
      <Card className="h-full">
        <CardContent>
          <h3 className="text-sm font-medium">Devices</h3>
          <ul className="mt-3 grid gap-2 text-sm">
            {rows.map((d) => (
              <li key={d.text}>
                <p>{d.text}</p>
                <p className="text-xs text-muted-foreground">
                  {d.count} sign-in{d.count === 1 ? "" : "s"} · last {when(d.last)} · {d.ips.size} address{d.ips.size === 1 ? "" : "es"}
                </p>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </section>
  );
}

/** Failed sign-ins and ended sessions: what someone should look at if the account might be misused. */
export function SecurityList({ events, ready }: { events: UserEvent[]; ready: boolean }) {
  if (!ready) return null;
  const rows = events.filter((e) => e.kind === "signin_failed" || e.kind === "session_ended").reverse();
  if (!rows.length) {
    return (
      <Card className="mt-3">
        <CardContent className="text-muted-foreground">No failed sign-ins or ended sessions in this range.</CardContent>
      </Card>
    );
  }
  return (
    <Card className="mt-3 py-0">
      <CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow className="border-foreground/10">
              <TableHead className="h-auto py-2">When</TableHead>
              <TableHead className="h-auto py-2">What</TableHead>
              <TableHead className="h-auto py-2">Device</TableHead>
              <TableHead className="h-auto py-2">From (IP)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((e, i) => (
              <TableRow key={`${e.at}-${i}`} className="border-foreground/5">
                <TableCell className="py-2 whitespace-nowrap">{when(e.at)}</TableCell>
                <TableCell className={cn("py-2", e.kind === "signin_failed" && "text-destructive")}>
                  {e.kind === "signin_failed" ? "Failed sign-in" : "Session ended"}
                  {e.detail ? <span className="text-muted-foreground"> · {e.detail}</span> : null}
                </TableCell>
                <TableCell className="py-2">{e.kind === "signin_failed" ? deviceText(deviceOf(e.user_agent)) : ""}</TableCell>
                <TableCell className="py-2 font-mono text-xs">{e.ip || ""}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

/** Totals for a person over the range. */
export function personTotals(logins: LoginRow[], sessions: SessionView[], events: UserEvent[], now: number) {
  const days = new Set(logins.map((l) => dayOf(l.signed_in_at)));
  for (const e of events) if (e.kind === "page") days.add(dayOf(e.at));
  const ms = logins.reduce((a, l) => a + Math.max(0, sessionEnd(l, now) - new Date(l.signed_in_at).getTime()), 0);
  return {
    signIns: logins.length,
    days: days.size,
    time: span(ms),
    appTime: span(sessions.reduce((a, s) => a + s.steps.reduce((b, st) => b + (st.ms || 0), 0), 0)),
    pages: sessions.reduce((a, s) => a + s.steps.length, 0),
    failed: events.filter((e) => e.kind === "signin_failed").length,
    open: sessions.filter((s) => s.open).length,
  };
}
