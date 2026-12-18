import { PROFILE_FIELDS, SESSION_COOKIE } from "@/lib/constants";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { LinkTabs } from "@/components/link-tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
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
  when,
} from "@/components/user-activity";
import { person, requireModule } from "@/lib/access";
import { endUserSessionsAction, saveUserProfileAction } from "@/lib/actions/users";
import { readSessionId } from "@/lib/services/auth";
import { eventsOf, loginsOf, sessionViews } from "@/lib/services/user-activity";
import { profileOf } from "@/lib/services/user-profiles";
import { hrFullAccess } from "@/lib/live/hr";
import { staffLoginOf } from "@/lib/services/staff-logins";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "journey", label: "Journey" },
  { id: "sessions", label: "Sign-ins" },
  { id: "security", label: "Security" },
  { id: "profile", label: "Profile details" },
] as const;

const ERRORS: Record<string, string> = {
  end: "The session could not be ended. Try again.",
  "bad-joined": "Joined on must be a date.",
  busy: "Someone else was saving at the same moment. Try again.",
};

function requestTime() {
  return Date.now();
}

export default async function UserPage({
  params,
  searchParams,
}: {
  params: Promise<{ email: string }>;
  searchParams: Promise<{ tab?: string; days?: string; e?: string; ok?: string; ended?: string }>;
}) {
  const me = await requireModule("users");
  const raw = (await params).email;
  const sp = await searchParams;
  let addr = "";
  try {
    addr = decodeURIComponent(raw).trim().toLowerCase();
  } catch {
    notFound();
  }
  const p = person(addr);
  if (!p) notFound();

  const now = requestTime();
  const tab = TABS.some((t) => t.id === sp.tab) ? sp.tab! : "overview";
  const days = readDays(sp.days);
  const since = new Date(now - days * 86_400_000);
  const base = `/users/${encodeURIComponent(p.email)}`;

  const [logins, events, profile, staffLogin] = await Promise.all([loginsOf(p.email, since), eventsOf(p.email, since), profileOf(p.email), staffLoginOf(p.email)]);
  const hrId = hrFullAccess(me) ? staffLogin?.employee_id?.trim() || "" : "";
  const sessions = sessionViews(logins, events.rows, now);
  const totals = personTotals(logins, sessions, events.rows, now);
  const status = statusOf(logins[0], now);
  const jar = await cookies();
  const mySid = readSessionId(jar.get(SESSION_COOKIE)?.value);
  const endForm = { action: endUserSessionsAction, hidden: { email: p.email, tab } };
  const error = sp.e ? ERRORS[sp.e] || "That was not saved." : "";

  return (
    <Shell title={p.name || p.email} email={me} info={<>One person: profile, every sign-in, the pages they opened in order and how long they stayed, and failed sign-ins. Role, shop and access are changed on Access.</>}>
      <p className="text-sm">
        <Link href="/users" className="text-muted-foreground hover:underline">← All users</Link>
        {hrId ? <> · <Link href={`/hr/person/${encodeURIComponent(hrId)}`} className="underline">HR record: pay, leave, attendance</Link></> : null}
      </p>
      {error ? <p className={cn(card, "mt-3 p-4 text-sm text-destructive")}>{error}</p> : null}
      {sp.ok ? <p className={cn(card, "mt-3 p-4 text-sm")}>Saved.</p> : null}
      {sp.ended ? (
        <p className={cn(card, "mt-3 p-4 text-sm")}>
          {sp.ended === "0" ? "No open session was ended." : `${sp.ended} session${sp.ended === "1" ? "" : "s"} ended. They are signed out within about 2 minutes.`}
        </p>
      ) : null}

      <div className="mt-3">
        <PersonCard p={p} profile={profile} status={status} latest={logins[0]} now={now} />
      </div>

      <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
        <LinkTabs
          label="Sections"
          className="mt-0"
          items={TABS.map((t) => ({ href: `${base}?tab=${t.id}&days=${days}`, label: t.label, current: t.id === tab }))}
        />
        {tab === "profile" ? null : <RangeTabs path={base} days={days} keep={{ tab }} />}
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
            <TopPages sessions={sessions} />
            <Devices logins={logins} />
          </div>
          <h2 className="mt-6 text-base font-medium">Latest sign-in</h2>
          <Journey sessions={sessions.slice(0, 1)} ready={events.ready} linkPages />
          {sessions.length > 1 ? (
            <p className="mt-2 text-sm">
              <Link href={`${base}?tab=journey&days=${days}`} className="underline">See the whole journey</Link>
            </p>
          ) : null}
        </>
      ) : null}

      {tab === "journey" ? <Journey sessions={sessions} ready={events.ready} linkPages /> : null}

      {tab === "sessions" ? (
        <>
          {totals.open > 0 ? (
            <form action={endUserSessionsAction} className="mt-4 flex flex-wrap items-center gap-3">
              <input type="hidden" name="email" value={p.email} />
              <input type="hidden" name="tab" value="sessions" />
              <Button type="submit" variant="outline" size="sm">End every open session</Button>
              <span className="text-xs text-muted-foreground">
                Signs {p.name || p.email} out on every device within about 2 minutes. To stop them signing in again, turn access off on Access.
              </span>
            </form>
          ) : null}
          <SessionsTable sessions={sessions} mySid={mySid} end={endForm} />
        </>
      ) : null}

      {tab === "security" ? (
        <>
          {!events.ready ? (
            <p className={cn(card, "mt-3 p-4 text-sm text-muted-foreground")}>
              Failed sign-ins are not recorded yet. Run scripts/sql/user-events.sql once in the Supabase SQL editor.
            </p>
          ) : null}
          <SecurityList events={events.rows} ready={events.ready} />
        </>
      ) : null}

      {tab === "profile" ? (
        <form action={saveUserProfileAction} className={cn(card, "mt-4 grid gap-4 p-4")}>
          <input type="hidden" name="email" value={p.email} />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {PROFILE_FIELDS.filter((f) => f.key !== "about").map((f) => (
              <div key={f.key} className="grid gap-1.5">
                <Label htmlFor={`pf-${f.key}`}>{f.label}</Label>
                <Input id={`pf-${f.key}`} name={f.key} type={f.key === "joined" ? "date" : "text"} maxLength={f.max} defaultValue={profile[f.key] || ""} />
              </div>
            ))}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pf-about">Notes</Label>
            <Textarea id="pf-about" name="about" maxLength={400} rows={3} defaultValue={profile.about || ""} />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" className="w-fit">Save</Button>
            <span className="text-xs text-muted-foreground">
              {profile.updated_at ? `Last saved ${when(profile.updated_at)} by ${profile.updated_by}. ` : ""}
              Name, role and shop are set on <Link href="/access" className="underline">Access</Link>. The person can change their own phone, city and notes on My profile.
            </span>
          </div>
        </form>
      ) : null}
    </Shell>
  );
}
