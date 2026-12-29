import { PROFILE_FIELDS, SESSION_COOKIE } from "@/lib/constants";
import Link from "next/link";
import { cookies } from "next/headers";
import { Shell } from "@/components/shell";
import { LinkTabs } from "@/components/link-tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/password-input";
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
import { passwordOpenFor } from "@/lib/services/password-rule";
import { eventsOf, loginsOf, sessionViews } from "@/lib/services/user-activity";
import { profileOf } from "@/lib/services/user-profiles";
import { cn } from "@/lib/utils";
import { CheckIn } from "@/components/staff/check-in";
import { MyAttendance, MyLeave, MyPay, PhoneKeys } from "@/components/staff/my-records";
import { changeMyPasswordAction } from "@/lib/actions/staff";
import { myPay } from "@/lib/live/my-pay";
import { MyLeaveRequests } from "@/components/staff/my-leave";
import { Flash } from "@/components/hr/people-ui";
import { payslip, standingItems } from "@/lib/hr/pay";
import { getLeaveDoc, getPayDoc, getPolicy, getRecurring } from "@/lib/live/hr-docs";
import { employeeOf } from "@/lib/live/hr-people";
import { attendanceOf, openCheckIn, pktDay } from "@/lib/services/staff-attendance";
import { staffLoginOf } from "@/lib/services/staff-logins";
import { checkInPhone, passkeysOf, signsInWithKeys } from "@/lib/services/staff-passkeys";

export const dynamic = "force-dynamic";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "attendance", label: "Check in" },
  { id: "pay", label: "My pay" },
  { id: "leave", label: "My leave" },
  { id: "journey", label: "My activity" },
  { id: "sessions", label: "Sign-ins" },
  { id: "security", label: "Security" },
] as const;

const ERRORS: Record<string, string> = {
  end: "The sessions could not be ended. Try again.",
  busy: "Your details could not be saved just now. Try again.",
  "pw-match": "The two passwords are not the same.",
  "short-password": "The password must be at least 6 characters.",
  "long-password": "The password is too long.",
  "no-login": "Your login has no mobile number yet. Ask HR to add it.",
};

const OKS: Record<string, string> = {
  pw: "Your mobile password is changed.",
  removed: "The phone was removed. If you add it again, HR approves it before it checks you in.",
};

function requestTime() {
  return Date.now();
}

function hhmm(iso: string) {
  return new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" });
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
  const staff = await staffLoginOf(email);
  // Staff land on Check in; everyone else on Overview.
  const tab = TABS.some((t) => t.id === sp.tab) ? sp.tab! : staff ? "attendance" : "overview";
  const days = readDays(sp.days);
  const since = new Date(now - days * 86_400_000);

  const monthStart = `${pktDay().slice(0, 8)}01`;
  const [logins, events, profile, keys, att, pay] = await Promise.all([
    loginsOf(email, since),
    eventsOf(email, since),
    profileOf(email),
    tab === "attendance" || tab === "leave" ? passkeysOf(email) : Promise.resolve([]),
    tab === "attendance" || tab === "leave"
      ? attendanceOf(email, tab === "leave" ? `${monthStart.slice(0, 4)}-01-01` : monthStart).catch(() => ({ ready: true, rows: [] }))
      : Promise.resolve({ ready: true, rows: [] }),
    tab === "pay" || tab === "leave" ? myPay(staff?.employee_id || "") : Promise.resolve(null),
  ]);
  const empId = staff?.employee_id?.trim() || "";
  const year = Number(pktDay().slice(0, 4));
  const [policy, leaveDoc, emp] = tab === "leave" && empId ? await Promise.all([getPolicy(), getLeaveDoc(year), employeeOf(empId)]) : [null, null, null];
  // HR's pay items for the latest cycle, on top of the payroll file
  const latest = pay && pay.ok ? pay.rows[0] : undefined;
  const [payDoc, standing] = tab === "pay" && latest ? await Promise.all([getPayDoc(latest.period), getRecurring()]) : [null, null];
  const slip = latest && payDoc && standing
    ? payslip(latest.period, empId, { gross: latest.e.gross, net: latest.e.net, penalty: latest.e.penalty, loan: latest.e.loan, advance: latest.e.advance, ot_amount: latest.e.ot_amount }, payDoc.items, standingItems(standing, empId, latest.period))
    : null;
  const open = openCheckIn(att.rows);
  const sessions = sessionViews(logins, events.rows, now);
  const totals = personTotals(logins, sessions, events.rows, now);
  const jar = await cookies();
  const mySid = readSessionId(jar.get(SESSION_COOKIE)?.value);
  const others = sessions.filter((s) => s.open && s.id && s.id !== mySid);
  const error = sp.e && ERRORS[sp.e] ? ERRORS[sp.e] : "";
  const okText = sp.ok ? OKS[sp.ok] || "Saved." : "";
  const selfFields = PROFILE_FIELDS.filter((f) => f.self);

  return (
    <Shell title="My profile" email={email} info={<>Your account: your details, where you are signed in, what you opened and when, and any failed sign-ins on your email. Only you and the people who run Users see this.</>}>
      {error ? <p className={cn(card, "p-4 text-sm text-destructive")}>{error}</p> : null}
      {okText && OKS[sp.ok || ""] ? <p className={cn(card, "p-4 text-sm")}>{okText}</p> : null}
      {(!sp.e || !ERRORS[sp.e]) && (!sp.ok || !OKS[sp.ok]) ? <Flash e={sp.e} ok={sp.ok} /> : null}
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
        {tab === "attendance" || tab === "pay" || tab === "leave" ? null : <RangeTabs path="/profile" days={days} keep={{ tab }} />}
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

      {tab === "attendance" ? (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <section className={cn(card, "grid gap-3 p-4")}>
            <h2 className="text-sm font-medium">Check in and out</h2>
            <p className="text-xs text-muted-foreground">
              Works only inside your own shop or office, with the one phone HR approved for you. Your location, network and
              phone are kept with each check-in, and HR sees if something looks odd.
            </p>
            <CheckIn
              keys={keys.length}
              phone={checkInPhone(keys).state}
              ready={att.ready}
              checkedIn={open ? { place: open.place_name || open.place, time: hhmm(open.at) } : null}
            />
          </section>
          <PhoneKeys keys={keys} signsIn={signsInWithKeys(email)} />
          <div className="lg:col-span-2">
            <MyAttendance rows={att.rows} ready={att.ready} title="This month" />
          </div>
        </div>
      ) : null}

      {tab === "pay" ? (
        <>
          <MyPay pay={pay} linked={!!staff?.employee_id} />
          {slip && (slip.adds.length || slip.cuts.length) ? (
            <section className={cn(card, "mt-4 p-4")}>
              <h2 className="text-sm font-medium">Added by HR on top of the file, {slip.period}</h2>
              <ul className="mt-2 grid gap-1 text-sm">
                {[...slip.adds, ...slip.cuts].map((i) => (
                  <li key={i.id} className="flex justify-between gap-3">
                    <span>{i.type}{i.note ? <span className="block text-xs text-muted-foreground">{i.note}</span> : null}</span>
                    <span className={cn("tabular-nums", i.kind === "cut" ? "text-destructive" : "text-emerald-700 dark:text-emerald-400")}>{i.kind === "cut" ? "−" : "+"}Rs {Math.round(i.amount).toLocaleString("en-PK")}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-sm font-medium">Net after these: Rs {Math.round(slip.net ?? 0).toLocaleString("en-PK")}</p>
            </section>
          ) : null}
        </>
      ) : null}

      {tab === "leave" ? (
        <>
          {policy && leaveDoc && emp && !emp.left ? (
            <MyLeaveRequests doc={leaveDoc} policy={policy} employeeId={empId} joined={emp.e.doj} email={email} year={year} />
          ) : (
            <p className={cn(card, "mt-4 p-4 text-sm text-muted-foreground")}>HR has not linked your login to your employee record yet, so leave cannot be asked here. Ask HR.</p>
          )}
          <h2 className="mt-6 text-sm font-medium">From the payroll file and your check-ins</h2>
          <MyLeave pay={pay} linked={!!staff?.employee_id} rows={att.rows} ready={att.ready} />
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
          {staff?.mobile && passwordOpenFor(email, "mobile") ? (
            <form action={changeMyPasswordAction} className={cn(card, "mt-4 grid max-w-md gap-3 p-4")}>
              <h2 className="text-sm font-medium">Mobile sign-in password</h2>
              <p className="text-xs text-muted-foreground">You sign in with {staff.mobile} and this password.</p>
              <div className="grid gap-1.5">
                <Label htmlFor="pw-new">New password</Label>
                <PasswordInput id="pw-new" name="password" minLength={6} required autoComplete="new-password" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="pw-confirm">New password again</Label>
                <PasswordInput id="pw-confirm" name="confirm" minLength={6} required autoComplete="new-password" />
              </div>
              <Button type="submit" size="sm" className="w-fit">Change password</Button>
            </form>
          ) : null}
        </>
      ) : null}
    </Shell>
  );
}
