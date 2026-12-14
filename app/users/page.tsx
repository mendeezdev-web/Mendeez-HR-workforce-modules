import { ONLINE_MS, ROLE_IDS, ROLES } from "@/lib/constants";
import type { LoginRow, UserEvent } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { Info } from "@/components/info";
import { FieldSelect } from "@/components/field-select";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RangeTabs, Status, Tiles, ago, card, currentSession, initials, placeOf, readDays, roleLabel, span, statusOf, when } from "@/components/user-activity";
import { directory, requireModule } from "@/lib/access";
import { loginsSince } from "@/lib/services/login-log";
import { activeTimeSince, deviceOf, deviceText, pageLabel, recentEvents, sessionEnd } from "@/lib/services/user-activity";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const STATUS_FILTERS = [
  { value: "all", label: "Everyone" },
  { value: "on", label: "Signed in now" },
  { value: "idle", label: "Signed in, idle" },
  { value: "off", label: "Signed out" },
  { value: "none", label: "No sign-in in range" },
  { value: "blocked", label: "Access off" },
];

const RANK = { on: 0, idle: 1, off: 2, none: 3 } as const;

/** The time this request is served. Read once per request: the page is rendered per request on the server. */
function requestTime() {
  return Date.now();
}

function personHref(email: string) {
  return `/users/${encodeURIComponent(email)}`;
}

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string; q?: string; status?: string; role?: string; page?: string; e?: string }>;
}) {
  const email = await requireModule("users");
  const sp = await searchParams;
  const now = requestTime();
  const days = readDays(sp.days);
  const since = new Date(now - days * 86_400_000);
  const q = (sp.q || "").trim().toLowerCase().slice(0, 80);
  const statusFilter = STATUS_FILTERS.some((s) => s.value === sp.status) ? sp.status! : "all";
  const roleFilter = sp.role && (sp.role === "owner" || (ROLE_IDS as string[]).includes(sp.role)) ? sp.role : "all";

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
    return { p, info, status: statusOf(info?.latest, now), failed: failedBy.get(p.email) || 0 };
  });

  const counts = {
    on: everyone.filter((r) => r.status.tone === "on").length,
    idle: everyone.filter((r) => r.status.tone === "idle").length,
    active: everyone.filter((r) => r.info).length,
    never: everyone.filter((r) => !r.info && r.p.active).length,
    off: everyone.filter((r) => !r.p.active).length,
    failed: failures.rows.length,
  };

  const rows = everyone
    .filter((r) => {
      if (q && !r.p.email.includes(q) && !r.p.name.toLowerCase().includes(q)) return false;
      if (roleFilter !== "all" && r.p.role !== roleFilter) return false;
      if (statusFilter === "blocked") return !r.p.active;
      if (statusFilter !== "all" && r.status.tone !== statusFilter) return false;
      return true;
    })
    .sort((a, b) => {
      const d = RANK[a.status.tone] - RANK[b.status.tone];
      if (d) return d;
      const la = a.info?.latest.last_seen_at || "";
      const lb = b.info?.latest.last_seen_at || "";
      return lb.localeCompare(la) || a.p.email.localeCompare(b.p.email);
    });
  const page = slicePage(rows, readPage(sp.page));
  const keep = { q: q || undefined, status: statusFilter === "all" ? undefined : statusFilter, role: roleFilter === "all" ? undefined : roleFilter };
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
        <p className="text-xs text-muted-foreground">
          <Info label="Personal data">IP addresses and the pages people open are personal data. Share this screen only with people who need it.</Info>
        </p>
      </div>
      {appTime.ready ? null : (
        <p className="mt-3 text-xs text-muted-foreground">Time in app shows once scripts/sql/user-active-time.sql has been run in Supabase.</p>
      )}
      {sp.e === "unknown" ? <p className={cn(card, "mt-4 p-4 text-sm")}>That person is not on the access list.</p> : null}

      <Tiles
        items={[
          { label: "Signed in now", value: counts.on, note: counts.idle ? `${counts.idle} more idle` : undefined },
          { label: days === 1 ? "Signed in today" : `Signed in, ${days} days`, value: counts.active, note: `of ${everyone.length} people` },
          { label: "Sign-ins", value: logins.length, note: days === 1 ? "today" : `last ${days} days` },
          { label: "No sign-in", value: counts.never, note: "with access, in range" },
          { label: "Access off", value: counts.off },
          { label: "Failed sign-ins", value: failures.ready ? counts.failed : "–", note: failures.ready ? "in range" : "not recorded yet" },
        ]}
      />

      <form method="get" action="/users" className="mt-4 flex flex-wrap items-center gap-2">
        <input type="hidden" name="days" value={days} />
        <Input name="q" defaultValue={q} placeholder="Search name or email" className="w-64" />
        <FieldSelect name="status" defaultValue={statusFilter} options={STATUS_FILTERS} className="min-w-44" />
        <FieldSelect
          name="role"
          defaultValue={roleFilter}
          className="min-w-52"
          options={[{ value: "all", label: "Every role" }, { value: "owner", label: "Owner" }, ...ROLE_IDS.map((r) => ({ value: r, label: ROLES[r].label }))]}
        />
        <Button type="submit" variant="outline">Filter</Button>
        {q || statusFilter !== "all" || roleFilter !== "all" ? (
          <Link href={`/users?days=${days}`} className="text-sm underline">Clear</Link>
        ) : null}
      </form>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_22rem]">
        <div className="min-w-0">
          <div className={cn(card, "overflow-x-auto")}>
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr className="border-b border-foreground/10">
                  <th className="px-3 py-2 font-medium">Person</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Last seen</th>
                  <th className="px-3 py-2 font-medium">Sign-ins</th>
                  <th className="px-3 py-2 font-medium">Signed in for</th>
                  <th className="px-3 py-2 font-medium">Time in app</th>
                  <th className="px-3 py-2 font-medium">Last device</th>
                  <th className="px-3 py-2 font-medium">From (IP)</th>
                </tr>
              </thead>
              <tbody>
                {page.rows.map(({ p, info, status, failed }) => {
                  const on = nowOn.get(p.email);
                  return (
                    <tr key={p.email} className="border-b border-foreground/5 last:border-0 align-top hover:bg-foreground/[0.03]">
                      <td className="px-3 py-2">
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
                      </td>
                      <td className="px-3 py-2">
                        <Status status={status} />
                        {currentSession(info?.latest, now) ? (
                          <p className="mt-0.5 text-xs text-muted-foreground">for {span(currentSession(info?.latest, now)!.ms)}</p>
                        ) : null}
                        {on?.path ? <p className="mt-0.5 text-xs text-muted-foreground">On {pageLabel(on.path)}</p> : null}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {info ? (
                          <>
                            {ago(info.latest.signed_out_at || info.latest.last_seen_at, now)}
                            <p className="text-xs text-muted-foreground">Signed in {when(info.latest.signed_in_at)}</p>
                          </>
                        ) : (
                          ""
                        )}
                      </td>
                      <td className="px-3 py-2 tabular-nums">{info?.count || ""}</td>
                      <td className="px-3 py-2 tabular-nums">{info ? span(info.ms) : ""}</td>
                      <td className="px-3 py-2 tabular-nums">
                        {appTime.ready ? (appTime.by.get(p.email) ? span(appTime.by.get(p.email)!.ms) : "") : "–"}
                        {appTime.by.get(p.email)?.pages ? <span className="block text-xs text-muted-foreground">{appTime.by.get(p.email)!.pages} pages</span> : null}
                      </td>
                      <td className="px-3 py-2">{info ? deviceText(deviceOf(info.latest.user_agent)) : ""}</td>
                      <td className="px-3 py-2 font-mono text-xs">{info?.latest.ip || ""}</td>
                    </tr>
                  );
                })}
                {page.rows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">Nobody matches.</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <Pager {...page} href={(n) => pageHref("/users", { ...keep, days: String(days) }, n)} />
        </div>

        <section className={cn(card, "h-fit p-4")}>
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
        </section>
      </div>
    </Shell>
  );
}
