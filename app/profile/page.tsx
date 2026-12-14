import { PROFILE_FIELDS, SESSION_COOKIE } from "@/lib/constants";
import Link from "next/link";
import { cookies } from "next/headers";
import { Shell } from "@/components/shell";
import { LinkTabs } from "@/components/link-tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Devices,
  Journey,
  PersonCard,
  RangeTabs,
  SecurityList,
  SessionsTable,
  Tiles,
  TopPages,
  card,
  personTotals,
  readDays,
  statusOf,
} from "@/components/user-activity";
import { canOpen, person } from "@/lib/access";
import { endMyOtherSessionsAction, saveMyProfileAction } from "@/lib/actions/users";
import { logout } from "@/lib/actions/login";
import { requireUser } from "@/lib/session";
import { readSessionId } from "@/lib/services/auth";
import { eventsOf, loginsOf, sessionViews } from "@/lib/services/user-activity";
import { profileOf } from "@/lib/services/user-profiles";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "journey", label: "My activity" },
  { id: "sessions", label: "Sign-ins" },
  { id: "security", label: "Security" },
] as const;

const ERRORS: Record<string, string> = {
  end: "The sessions could not be ended. Try again.",
  busy: "Your details could not be saved just now. Try again.",
};

function requestTime() {
  return Date.now();
}

// Every signed-in person, for their own account only: no module check, like /app.
export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; days?: string; e?: string; ok?: string; ended?: string }>;
}) {
  const email = await requireUser();
  const sp = await searchParams;
  const p = person(email);
  const now = requestTime();
  const tab = TABS.some((t) => t.id === sp.tab) ? sp.tab! : "overview";
  const days = readDays(sp.days);
  const since = new Date(now - days * 86_400_000);

  const [logins, events, profile] = await Promise.all([loginsOf(email, since), eventsOf(email, since), profileOf(email)]);
  const sessions = sessionViews(logins, events.rows, now);
  const totals = personTotals(logins, sessions, events.rows, now);
  const jar = await cookies();
  const mySid = readSessionId(jar.get(SESSION_COOKIE)?.value);
  const others = sessions.filter((s) => s.open && s.id && s.id !== mySid);
  const error = sp.e ? ERRORS[sp.e] || "That was not saved." : "";
  const selfFields = PROFILE_FIELDS.filter((f) => f.self);

  return (
    <Shell title="My profile" email={email} info={<>Your account: your details, where you are signed in, what you opened and when, and any failed sign-ins on your email. Only you and the people who run Users see this.</>}>
      {error ? <p className={cn(card, "p-4 text-sm text-destructive")}>{error}</p> : null}
      {sp.ok ? <p className={cn(card, "p-4 text-sm")}>Saved.</p> : null}
      {sp.ended ? (
        <p className={cn(card, "p-4 text-sm")}>
          {sp.ended === "0" ? "There were no other sessions to end." : `${sp.ended} other session${sp.ended === "1" ? "" : "s"} ended. Those devices are signed out within about 2 minutes.`}
        </p>
      ) : null}

      {p ? (
        <div className={error || sp.ok || sp.ended ? "mt-3" : ""}>
          <PersonCard p={p} profile={profile} status={statusOf(logins[0], now)} latest={logins[0]} now={now} />
        </div>
      ) : null}
      {canOpen(email, "users") ? (
        <p className="mt-2 text-sm">
          <Link href="/users" className="underline">Everyone&apos;s sign-ins and activity: Users</Link>
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
        <LinkTabs label="Sections" className="mt-0" items={TABS.map((t) => ({ href: `/profile?tab=${t.id}&days=${days}`, label: t.label, current: t.id === tab }))} />
        <RangeTabs path="/profile" days={days} keep={{ tab }} />
      </div>

      {tab === "overview" ? (
        <>
          <Tiles
            items={[
              { label: "Sign-ins", value: totals.signIns },
              { label: "Days active", value: totals.days },
              { label: "Time signed in", value: totals.time },
              { label: "Time in app", value: events.ready ? totals.appTime : "–", note: "on pages, tab in view" },
              { label: "Pages opened", value: events.ready ? totals.pages : "–" },
              { label: "Failed sign-ins", value: events.ready ? totals.failed : "–" },
            ]}
          />

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <section className={cn(card, "p-4")}>
              <h2 className="text-sm font-medium">Where you are signed in</h2>
              <ul className="mt-3 grid gap-2 text-sm">
                {sessions
                  .filter((s) => s.open)
                  .map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {s.device.kind || "Device"} · {[s.device.browser, s.device.os].filter(Boolean).join(" on ") || "unknown browser"}
                        {s.id === mySid ? <span className="ml-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">This device</span> : null}
                        <span className="block text-xs text-muted-foreground">{s.ip || "address unknown"}</span>
                      </span>
                      {s.id !== mySid ? (
                        <form action={endMyOtherSessionsAction}>
                          <input type="hidden" name="sid" value={s.id} />
                          <Button type="submit" variant="outline" size="sm">Sign out</Button>
                        </form>
                      ) : null}
                    </li>
                  ))}
              </ul>
              <div className="mt-4 flex flex-wrap gap-2">
                {others.length ? (
                  <form action={endMyOtherSessionsAction}>
                    <Button type="submit" variant="outline" size="sm">Sign out every other device</Button>
                  </form>
                ) : null}
                <form action={logout}>
                  <Button type="submit" variant="outline" size="sm">Sign out here</Button>
                </form>
              </div>
            </section>

            <form action={saveMyProfileAction} className={cn(card, "grid gap-3 p-4")}>
              <h2 className="text-sm font-medium">Your details</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {selfFields
                  .filter((f) => f.key !== "about")
                  .map((f) => (
                    <div key={f.key} className="grid gap-1.5">
                      <Label htmlFor={`me-${f.key}`}>{f.label}</Label>
                      <Input id={`me-${f.key}`} name={f.key} maxLength={f.max} defaultValue={profile[f.key] || ""} />
                    </div>
                  ))}
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="me-about">Notes</Label>
                <Textarea id="me-about" name="about" rows={2} maxLength={400} defaultValue={profile.about || ""} />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" size="sm" className="w-fit">Save</Button>
                <span className="text-xs text-muted-foreground">Name, role, job title and shop are set by head office.</span>
              </div>
            </form>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <TopPages sessions={sessions} />
            <Devices logins={logins} />
          </div>
        </>
      ) : null}

      {tab === "journey" ? <Journey sessions={sessions} ready={events.ready} linkPages /> : null}

      {tab === "sessions" ? <SessionsTable sessions={sessions} mySid={mySid} end={{ action: endMyOtherSessionsAction, hidden: {} }} /> : null}

      {tab === "security" ? (
        <>
          <p className="mt-4 text-sm text-muted-foreground">
            A failed sign-in you did not make means someone tried your email. Sign out every other device and tell head office.
          </p>
          {!events.ready ? <p className={cn(card, "mt-3 p-4 text-sm text-muted-foreground")}>Failed sign-ins are not recorded yet.</p> : null}
          <SecurityList events={events.rows} ready={events.ready} />
        </>
      ) : null}
    </Shell>
  );
}
