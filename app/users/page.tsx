import { ONLINE_MS, ROLE_IDS, ROLES } from "@/lib/constants";
import type { LoginRow, UserEvent } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { Info } from "@/components/info";
import { FieldSelect } from "@/components/field-select";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RangeTabs, Status, Tiles, ago, currentSession, initials, placeOf, readDays, roleLabel, span, statusOf, when } from "@/components/user-activity";
import { directory, requireModule } from "@/lib/access";
import { userKey } from "@/lib/services/auth";
import { loginsSince } from "@/lib/services/login-log";
import { activeTimeSince, deviceOf, deviceText, pageLabel, recentEvents, sessionEnd } from "@/lib/services/user-activity";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const STATUS_FILTERS = [
  { value: "all", label: "Everyone" },
  { value: "on", label: "Signed in now" },
  { value: "idle", label: "Signed in, idle" },
  { value: "off", label: "Signed out" },
  { value: "used", label: "Signed in in range" },
  { value: "none", label: "No sign-in in range" },
  { value: "blocked", label: "Access off" },
];

const DEVICE_FILTERS = [
  { value: "all", label: "Any device" },
  { value: "Phone", label: "Phone" },
  { value: "Computer", label: "Computer" },
  { value: "Tablet", label: "Tablet" },
];

const WHO_FILTERS = [
  { value: "all", label: "Every login" },
  { value: "office", label: "Head office logins" },
  { value: "shop", label: "Shop logins" },
  { value: "regional", label: "Regional managers" },
  { value: "failed", label: "With failed sign-ins" },
];

const SORTS = [
  { value: "status", label: "Sort: status, then last seen" },
  { value: "seen", label: "Sort: last seen" },
  { value: "signins", label: "Sort: most sign-ins" },
  { value: "time", label: "Sort: most time in app" },
  { value: "name", label: "Sort: name" },
];

const pick = (list: { value: string }[], value: string | undefined) => (list.some((x) => x.value === value) ? value! : list[0].value);

const RANK = { on: 0, idle: 1, off: 2, none: 3 } as const;

/** The time this request is served. Read once per request: the page is rendered per request on the server. */
function requestTime() {
  return Date.now();
}

function personHref(email: string) {
  return `/users/${userKey(email)}`;
}

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string; q?: string; status?: string; role?: string; device?: string; who?: string; sort?: string; page?: string; e?: string }>;
}) {
  const email = await requireModule("users");
  const sp = await searchParams;
  const now = requestTime();
  const days = readDays(sp.days);
  const since = new Date(now - days * 86_400_000);
  const q = (sp.q || "").trim().toLowerCase().slice(0, 80);
  const statusFilter = STATUS_FILTERS.some((s) => s.value === sp.status) ? sp.status! : "all";
  const roleFilter = sp.role && (sp.role === "owner" || (ROLE_IDS as string[]).includes(sp.role)) ? sp.role : "all";
  const deviceFilter = pick(DEVICE_FILTERS, sp.device);
  const whoFilter = pick(WHO_FILTERS, sp.who);
  const sort = pick(SORTS, sp.sort);

  const [logins, latest, failures, appTime] = await Promise.all([
    loginsSince(since),
    // the last day of steps: enough for the feed and for "now on"
    recentEvents(new Date(now - 86_400_000), 300),
    recentEvents(since, 2000, ["signin_failed"]),
    activeTimeSince(since),
  ]);

  // Newest first, so the first row per person is their latest sign-in.
  const byPerson = new Map<string, { latest: LoginRow; count: number; ms: number }>();
  for (const row of logins) {
    const key = row.email.toLowerCase();
    const ms = Math.max(0, sessionEnd(row, now) - new Date(row.signed_in_at).getTime());
    const cur = byPerson.get(key);
    if (cur) {
      cur.count += 1;
      cur.ms += ms;
    } else byPerson.set(key, { latest: row, count: 1, ms });
  }
  const nowOn = new Map<string, UserEvent>();
  for (const e of latest.rows) {
    if (e.kind !== "page" || nowOn.has(e.email)) continue;
    if (now - new Date(e.at).getTime() < ONLINE_MS) nowOn.set(e.email, e);
  }
  const failedBy = new Map<string, number>();
  for (const e of failures.rows) failedBy.set(e.email, (failedBy.get(e.email) || 0) + 1);

  const everyone = directory().map((p) => {
    const info = byPerson.get(p.email);
    return {
      p,
      info,
      status: statusOf(info?.latest, now),
      failed: failedBy.get(p.email) || 0,
      device: info ? deviceOf(info.latest.user_agent).kind : "",
      appMs: appTime.by.get(p.email)?.ms || 0,
    };
  });

  const counts = {
    on: everyone.filter((r) => r.status.tone === "on").length,
    idle: everyone.filter((r) => r.status.tone === "idle").length,
    active: everyone.filter((r) => r.info).length,
    never: everyone.filter((r) => !r.info && r.p.active).length,
    off: everyone.filter((r) => !r.p.active).length,
    failed: failures.rows.length,
    failedPeople: everyone.filter((r) => r.failed > 0).length,
    signedOut: everyone.filter((r) => r.status.tone === "off").length,
    phone: everyone.filter((r) => r.device === "Phone").length,
    computer: everyone.filter((r) => r.device === "Computer").length,
    shop: everyone.filter((r) => r.p.shop).length,
    shopActive: everyone.filter((r) => r.p.shop && r.info).length,
    appMs: everyone.reduce((total, r) => total + r.appMs, 0),
  };

  const rows = everyone
    .filter((r) => {
      if (q && !r.p.email.includes(q) && !r.p.name.toLowerCase().includes(q)) return false;
      if (roleFilter !== "all" && r.p.role !== roleFilter) return false;
      if (deviceFilter !== "all" && r.device !== deviceFilter) return false;
      if (whoFilter === "office" && r.p.shop) return false;
      if (whoFilter === "shop" && !r.p.shop) return false;
      if (whoFilter === "regional" && r.p.role !== "regional_manager") return false;
      if (whoFilter === "failed" && !r.failed) return false;
      if (statusFilter === "blocked") return !r.p.active;
      if (statusFilter === "used") return Boolean(r.info);
      // matches the "No sign-in" card: people who can sign in but did not, in range
      if (statusFilter === "none") return !r.info && r.p.active;
      if (statusFilter !== "all" && r.status.tone !== statusFilter) return false;
      return true;
    })
    .sort((a, b) => {
      const seen = (b.info?.latest.last_seen_at || "").localeCompare(a.info?.latest.last_seen_at || "");
      const byName = (a.p.name || a.p.email).localeCompare(b.p.name || b.p.email);
      if (sort === "seen") return seen || byName;
      if (sort === "signins") return (b.info?.count || 0) - (a.info?.count || 0) || seen || byName;
      if (sort === "time") return b.appMs - a.appMs || seen || byName;
      if (sort === "name") return byName;
      return RANK[a.status.tone] - RANK[b.status.tone] || seen || a.p.email.localeCompare(b.p.email);
    });
  const page = slicePage(rows, readPage(sp.page));
  const keep = {
    q: q || undefined,
    status: statusFilter === "all" ? undefined : statusFilter,
    role: roleFilter === "all" ? undefined : roleFilter,
    device: deviceFilter === "all" ? undefined : deviceFilter,
    who: whoFilter === "all" ? undefined : whoFilter,
    sort: sort === "status" ? undefined : sort,
  };
  // A card's link: the page as it is, with that card's filter (or sort) turned on, or off again when it already is.
  const cardHref = (key: keyof typeof keep, value: string) => {
    const params = new URLSearchParams({ days: String(days) });
    for (const [k, v] of Object.entries({ ...keep, [key]: keep[key] === value ? undefined : value })) if (v) params.set(k, v);
    return `/users?${params}`;
  };
  const filtered = Object.values(keep).some(Boolean);
  const feed = latest.rows.slice(0, 40);
  const names = new Map(everyone.map((r) => [r.p.email, r.p.name || r.p.email]));

  return (
    <Shell
      title="Users"
      email={email}
      info={
        <>
          Everyone who can sign in: whether they are signed in now, what they are looking at, how often and how long they
          use the app, and from which device and address. Open a person for their profile, every sign-in, the pages they
          opened in order, and failed sign-ins. Times are Pakistan time. A session counts as signed in while page loads
          keep coming (within 15 minutes). Signed in for is how long the logins were open; time in app counts only time on a
          page with the tab in view (at most 30 minutes per page). Every login ends 9 hours after sign-in.
        </>
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <RangeTabs path="/users" days={days} keep={keep} />
        <Link href="/users/staff" className="text-sm underline">Staff logins (mobile sign-in, check-in)</Link>
        <p className="text-xs text-muted-foreground">
          <Info label="Personal data">IP addresses and the pages people open are personal data. Share this screen only with people who need it.</Info>
        </p>
      </div>
      {appTime.ready ? null : (
        <p className="mt-3 text-xs text-muted-foreground">Time in app shows once scripts/sql/user-active-time.sql has been run in Supabase.</p>
      )}
      {sp.e === "unknown" ? <Card className="mt-4"><CardContent>That person is not on the access list.</CardContent></Card> : null}

      <Tiles
        items={[
          { label: "Signed in now", value: counts.on, note: "using the app now", href: cardHref("status", "on"), current: statusFilter === "on", tone: counts.on ? "text-emerald-600" : undefined },
          { label: "Idle", value: counts.idle, note: "signed in, no page lately", href: cardHref("status", "idle"), current: statusFilter === "idle", tone: counts.idle ? "text-amber-600" : undefined },
          { label: "Signed out", value: counts.signedOut, note: "or the 9 hours ran out", href: cardHref("status", "off"), current: statusFilter === "off" },
          { label: days === 1 ? "Signed in today" : `Signed in, ${days} days`, value: counts.active, note: `of ${everyone.length} people`, href: cardHref("status", "used"), current: statusFilter === "used" },
          { label: "No sign-in", value: counts.never, note: "with access, in range", href: cardHref("status", "none"), current: statusFilter === "none" },
          { label: "Access off", value: counts.off, note: "cannot sign in", href: cardHref("status", "blocked"), current: statusFilter === "blocked" },
          { label: "Sign-ins", value: logins.length, note: `${days === 1 ? "today" : `last ${days} days`} · sorts by most`, href: cardHref("sort", "signins"), current: sort === "signins" },
          { label: "Time in app", value: appTime.ready ? span(counts.appMs) : "–", note: appTime.ready ? "everyone, in range · sorts by most" : "not recorded yet", href: cardHref("sort", "time"), current: sort === "time" },
          { label: "Failed sign-ins", value: failures.ready ? counts.failed : "–", note: failures.ready ? `${counts.failedPeople} ${counts.failedPeople === 1 ? "person" : "people"}, in range` : "not recorded yet", href: cardHref("who", "failed"), current: whoFilter === "failed", tone: counts.failed ? "text-destructive" : undefined },
          { label: "On a phone", value: counts.phone, note: "last sign-in from a phone", href: cardHref("device", "Phone"), current: deviceFilter === "Phone" },
          { label: "On a computer", value: counts.computer, note: "last sign-in from a computer", href: cardHref("device", "Computer"), current: deviceFilter === "Computer" },
          { label: "Shop logins", value: counts.shop, note: `${counts.shopActive} signed in, in range`, href: cardHref("who", "shop"), current: whoFilter === "shop" },
        ]}
      />

      <form method="get" action="/users" className="mt-4 flex flex-wrap items-center gap-2">
        <input type="hidden" name="days" value={days} />
        <Input name="q" defaultValue={q} placeholder="Search name or email" className="w-64" />
        <FieldSelect name="status" defaultValue={statusFilter} options={STATUS_FILTERS} className="min-w-44" />
        <FieldSelect name="who" defaultValue={whoFilter} options={WHO_FILTERS} className="min-w-48" />
        <FieldSelect name="device" defaultValue={deviceFilter} options={DEVICE_FILTERS} className="min-w-36" />
        <FieldSelect
          name="role"
          defaultValue={roleFilter}
          className="min-w-52"
          options={[{ value: "all", label: "Every role" }, { value: "owner", label: "Owner" }, ...ROLE_IDS.map((r) => ({ value: r, label: ROLES[r].label }))]}
        />
        <FieldSelect name="sort" defaultValue={sort} options={SORTS} className="min-w-56" />
        <Button type="submit" variant="outline">Filter</Button>
        <span className="text-sm text-muted-foreground">{rows.length} of {everyone.length}</span>
        {filtered ? (
          <Link href={`/users?days=${days}`} className="text-sm underline">Clear</Link>
        ) : null}
      </form>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_22rem]">
        <div className="min-w-0">
          <Card className="py-0">
            <CardContent className="px-0">
              <Table className="text-left">
                <TableHeader>
                  <TableRow className="border-foreground/10 hover:bg-transparent">
                    <TableHead className="h-auto py-2">Person</TableHead>
                    <TableHead className="h-auto py-2">Status</TableHead>
                    <TableHead className="h-auto py-2">Last seen</TableHead>
                    <TableHead className="h-auto py-2">Sign-ins</TableHead>
                    <TableHead className="h-auto py-2">Signed in for</TableHead>
                    <TableHead className="h-auto py-2">Time in app</TableHead>
                    <TableHead className="h-auto py-2">Last device</TableHead>
                    <TableHead className="h-auto py-2">From (IP)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {page.rows.map(({ p, info, status, failed }) => {
                    const on = nowOn.get(p.email);
                    return (
                      <TableRow key={p.email} className="border-foreground/5 hover:bg-foreground/[0.03]">
                        <TableCell className="py-2 align-top">
                          <Link href={personHref(p.email)} className="flex items-center gap-3">
                            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold" aria-hidden>
                              {initials(p)}
                            </span>
                            <span className="min-w-0">
                              <span className="block font-medium hover:underline">{p.name || p.email}</span>
                              <span className="block text-xs text-muted-foreground">
                                {p.name ? `${p.email} · ` : ""}
                                {roleLabel(p.role)} · {placeOf(p)}
                              </span>
                              {p.active ? null : <span className="block text-xs font-medium text-destructive">Access off</span>}
                              {failed ? <span className="block text-xs text-destructive">{failed} failed sign-in{failed === 1 ? "" : "s"}</span> : null}
                            </span>
                          </Link>
                        </TableCell>
                        <TableCell className="py-2 align-top">
                          <Status status={status} />
                          {currentSession(info?.latest, now) ? (
                            <p className="mt-0.5 text-xs text-muted-foreground">for {span(currentSession(info?.latest, now)!.ms)}</p>
                          ) : null}
                          {on?.path ? <p className="mt-0.5 text-xs text-muted-foreground">On {pageLabel(on.path)}</p> : null}
                        </TableCell>
                        <TableCell className="py-2 align-top whitespace-nowrap">
                          {info ? (
                            <>
                              {ago(info.latest.signed_out_at || info.latest.last_seen_at, now)}
                              <p className="text-xs text-muted-foreground">Signed in {when(info.latest.signed_in_at)}</p>
                            </>
                          ) : (
                            ""
                          )}
                        </TableCell>
                        <TableCell className="py-2 align-top tabular-nums">{info?.count || ""}</TableCell>
                        <TableCell className="py-2 align-top tabular-nums">{info ? span(info.ms) : ""}</TableCell>
                        <TableCell className="py-2 align-top tabular-nums">
                          {appTime.ready ? (appTime.by.get(p.email) ? span(appTime.by.get(p.email)!.ms) : "") : "–"}
                          {appTime.by.get(p.email)?.pages ? <span className="block text-xs text-muted-foreground">{appTime.by.get(p.email)!.pages} pages</span> : null}
                        </TableCell>
                        <TableCell className="py-2 align-top">{info ? deviceText(deviceOf(info.latest.user_agent)) : ""}</TableCell>
                        <TableCell className="py-2 align-top font-mono text-xs">{info?.latest.ip || ""}</TableCell>
                      </TableRow>
                    );
                  })}
                  {page.rows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="py-6 text-center text-muted-foreground">Nobody matches.</TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          <Pager {...page} href={(n) => pageHref("/users", { ...keep, days: String(days) }, n)} />
        </div>

        <section className="h-fit">
          <Card>
            <CardContent>
              <h2 className="text-sm font-medium">
                Latest activity <span className="font-normal text-muted-foreground">· last 24 hours</span>
              </h2>
              {!latest.ready ? (
                <p className="mt-2 text-sm text-muted-foreground">
                  Page visits are not recorded yet. Run scripts/sql/user-events.sql once in the Supabase SQL editor.
                </p>
              ) : feed.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">Nothing yet.</p>
              ) : (
                <ul className="mt-3 grid gap-2.5">
                  {feed.map((e, i) => (
                    <li key={`${e.at}-${i}`} className="text-sm">
                      <p className="flex justify-between gap-2">
                        <Link href={personHref(e.email)} className="truncate font-medium hover:underline">{names.get(e.email) || e.email}</Link>
                        <span className="shrink-0 text-xs text-muted-foreground">{ago(e.at, now)}</span>
                      </p>
                      <p className={cn("text-xs", e.kind === "signin_failed" ? "text-destructive" : "text-muted-foreground")}>
                        {e.kind === "page" && e.path
                          ? `Opened ${pageLabel(e.path)}`
                          : e.kind === "signin_failed"
                            ? `Failed sign-in${e.detail ? ` (${e.detail})` : ""}`
                            : `Session ended${e.detail ? ` ${e.detail}` : ""}`}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </section>
      </div>
    </Shell>
  );
}
