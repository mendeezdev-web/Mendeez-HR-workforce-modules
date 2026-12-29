// HR > Check-ins: who checked in and out on a day, where, for how long and what looked odd; the month's late check-ins
// as evidence (nothing here cuts pay); who has a staff login but did not check in; each person's own shop or office; and
// the office pins (shops use their photo-walk pin). Only for the people who see per-person pay (hrFullAccess):
// the page shows this tab to them only.
import { ATTENDANCE_RADIUS_M, SHOPS, STAFF_PASSWORD_MIN } from "@/lib/constants";
import type { AttendanceFlag, HrEmployee } from "@/lib/types";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PinHere } from "@/components/staff/pin-here";
import { byDay, hours } from "@/components/staff/my-records";
import { card } from "@/components/user-activity";
import { directory } from "@/lib/access";
import { deleteOfficeAction, resetStaffPasswordAction, saveOfficeAction, setPlaceAction } from "@/lib/actions/staff";
import { lateCheckIns } from "@/lib/hr/attendance";
import { getFiles, getLeaveDoc, getPolicy } from "@/lib/live/hr-docs";
import { allPlaces, attendanceOfMonth, attendanceOn, pktDay } from "@/lib/services/staff-attendance";
import { mayResetStaff, readStaffLogins } from "@/lib/services/staff-logins";
import { cn } from "@/lib/utils";

const ERRORS: Record<string, string> = {
  "hr-only": "Office pins are set by HR.",
  "pin-name": "Give the place a name.",
  "pin-coords": "The location is not valid. Use the button while standing inside, or type the numbers.",
  "pin-radius": "The radius must be between 30 and 1000 metres.",
  "reset-who": "HR can reset the password of a staff login only.",
  "short-password": `The password must be at least ${STAFF_PASSWORD_MIN} characters.`,
  "long-password": "The password is too long.",
  "no-login": "That login was not found, or has no mobile number.",
  place: "Pick a shop or an office from the list.",
  "place-own": "You cannot set your own shop or office. Ask the owner or another HR login.",
  busy: "Someone else was saving at the same moment. Try again.",
};

const FLAG_LABEL: Record<AttendanceFlag["k"], string> = { network: "New network", jump: "Jump in distance", shared: "Shared phone" };

function Flags({ flags }: { flags: AttendanceFlag[] }) {
  if (!flags.length) return <>–</>;
  return (
    <ul className="grid gap-1">
      {flags.map((f, i) => (
        <li key={i} className="text-xs"><Badge variant={f.k === "network" ? "secondary" : "destructive"}>{FLAG_LABEL[f.k] || f.k}</Badge> <span className="text-muted-foreground">{f.note}</span></li>
      ))}
    </ul>
  );
}

function hhmm(iso: string | null) {
  return iso ? new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" }) : "–";
}

export async function CheckIns({ me, day, e, ok, employees }: { me: string; day?: string; e?: string; ok?: string; employees: HrEmployee[] }) {
  const today = pktDay();
  const date = day && /^\d{4}-\d{2}-\d{2}$/.test(day) && day <= today ? day : today;
  const month = date.slice(0, 7);
  const [att, places, logins, monthRows, policy, files, leave] = await Promise.all([attendanceOn(date), allPlaces(), readStaffLogins(), attendanceOfMonth(month), getPolicy(), getFiles(), getLeaveDoc(month.slice(0, 4))]);
  const late = lateCheckIns(monthRows.rows, policy, files, leave.requests);
  const lateDays = new Map<string, number>();
  for (const l of late) lateDays.set(l.email, (lateDays.get(l.email) || 0) + 1);
  const flagged = monthRows.rows.filter((r) => r.flags?.length).length;
  const people = new Map(directory().map((p) => [p.email.toLowerCase(), p]));
  const emp = new Map(employees.map((x) => [String(x.id).trim(), x]));

  const byPerson = new Map<string, typeof att.rows>();
  for (const r of att.rows) byPerson.set(r.email, [...(byPerson.get(r.email) || []), r]);
  const lines = [...byPerson.entries()]
    .map(([email, rows]) => {
      const s = byDay(rows)[0];
      const p = people.get(email);
      return { email, name: p?.name || emp.get(rows[0].employee_id || "")?.name || email, s, flags: rows.flatMap((r) => r.flags || []) };
    })
    .sort((a, b) => (a.s.first || "").localeCompare(b.s.first || ""));
  const missing = Object.entries(logins)
    .filter(([email, l]) => l.mobile && !byPerson.has(email) && people.get(email)?.active)
    .map(([email, l]) => ({ email, name: people.get(email)?.name || email, emp: l.employee_id }));

  const nameOf = (email: string, id = "") => people.get(email)?.name || emp.get(id)?.name || email;
  const placeName = (id: string) => places.offices.find((o) => o.id === id)?.name || SHOPS.find((s) => s.code === id)?.name || "";
  // people who would check in here: a staff login, or anybody HR already gave a place or a payroll record
  const checkers = [...people.values()]
    .filter((p) => p.active && (p.role === "staff" || logins[p.email]?.place || logins[p.email]?.employee_id))
    .map((p) => ({ email: p.email, name: p.name || p.email, place: placeName(logins[p.email]?.place || p.shop) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const noPlace = checkers.filter((p) => !p.place);

  const myRole = people.get(me.toLowerCase())?.role || "";
  const resettable = [...people.values()].filter((p) => p.active && logins[p.email]?.mobile && mayResetStaff(myRole, p.role));

  return (
    <div className="mt-4 grid gap-4">
      {e && ERRORS[e] ? <p className={cn(card, "p-4 text-sm text-destructive")}>{ERRORS[e]}</p> : null}
      {ok === "pin" ? <p className={cn(card, "p-4 text-sm")}>Office pins saved.</p> : null}
      {ok === "place" ? <p className={cn(card, "p-4 text-sm")}>Saved. They can check in only there.</p> : null}
      {ok === "reset" ? <p className={cn(card, "p-4 text-sm")}>New password saved. Give it to the person; they can change it on My profile &gt; Security.</p> : null}

      <form className="flex flex-wrap items-end gap-3" action="/hr">
        <input type="hidden" name="tab" value="checkins" />
        <div className="grid gap-1.5">
          <Label htmlFor="ci-day">Day</Label>
          <Input id="ci-day" name="day" type="date" max={today} defaultValue={date} className="w-44" />
        </div>
        <Button type="submit" variant="outline">Show</Button>
        <span className="text-xs text-muted-foreground">
          Staff check in on My profile with their phone&apos;s fingerprint or Face ID, inside their own shop or office. New phones are approved on <Link href="/hr?tab=phones" className="underline">Phones</Link>. Logins are added on{" "}
          <Link href="/users/staff" className="underline">Users &gt; Staff logins</Link>.
        </span>
      </form>

      {!att.ready ? (
        <p className={cn(card, "p-4 text-sm")}>
          Check-in is not switched on yet: run scripts/sql/staff-attendance.sql once in the Supabase SQL editor.
        </p>
      ) : (
        <section className={cn(card, "p-4")}>
          <h2 className="text-sm font-medium">
            {lines.length} checked in on {new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}
          </h2>
          {lines.length ? (
            <Table className="mt-2">
              <TableHeader>
                <TableRow>
                  <TableHead>Person</TableHead>
                  <TableHead>In</TableHead>
                  <TableHead>Out</TableHead>
                  <TableHead>Hours</TableHead>
                  <TableHead>Where</TableHead>
                  <TableHead>To look at</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.map(({ email, name, s, flags }) => (
                  <TableRow key={email}>
                    <TableCell className="font-medium">{name}</TableCell>
                    <TableCell className="tabular-nums">{hhmm(s.first)}</TableCell>
                    <TableCell className="tabular-nums">{s.open ? <Badge variant="secondary">Still in</Badge> : hhmm(s.last)}</TableCell>
                    <TableCell className="tabular-nums">{hours(s.minutes)}</TableCell>
                    <TableCell className="text-muted-foreground">{s.place}</TableCell>
                    <TableCell className="whitespace-normal"><Flags flags={flags} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">Nobody checked in.</p>
          )}
          {!att.flagsReady ? <p className="mt-3 text-xs text-destructive">Warnings (new network, jump, shared phone) are not being kept yet: run supabase/migrations/0028_check_in_flags.sql once in the Supabase SQL editor.</p> : null}
          {missing.length ? (
            <p className="mt-3 text-xs text-muted-foreground">
              Did not check in ({missing.length}): {missing.map((m) => m.name).join(", ")}. Days off are not known to the app, so this includes people on leave or off.
            </p>
          ) : null}
        </section>
      )}

      {monthRows.ready ? (
        <section className={cn(card, "p-4")}>
          <h2 className="text-sm font-medium">Late check-ins in {new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric" })} ({late.length})</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Evidence for HR, newest first. No pay is cut for a late day. If a cut is right after you have spoken to the person, add it by hand on Pay items.
            {flagged ? ` ${flagged} check-in${flagged === 1 ? "" : "s"} or check-outs this month have a warning to look at.` : ""}
          </p>
          {late.length ? (
            <Table className="mt-2">
              <TableHeader>
                <TableRow><TableHead>Person</TableHead><TableHead>Day</TableHead><TableHead>Shift starts</TableHead><TableHead>Checked in</TableHead><TableHead className="text-right">Minutes late</TableHead><TableHead>Where</TableHead><TableHead>To look at</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {late.map((l) => (
                  <TableRow key={l.row.id}>
                    <TableCell className="font-medium">
                      {l.employee_id ? <Link href={`/hr/person/${encodeURIComponent(l.employee_id)}?tab=attendance&month=${month}`} className="hover:underline">{nameOf(l.email, l.employee_id)}</Link> : nameOf(l.email)}
                      <span className="block text-xs font-normal text-muted-foreground">{lateDays.get(l.email)} late this month</span>
                    </TableCell>
                    <TableCell><Link href={`/hr?tab=checkins&day=${l.day}`} className="hover:underline">{l.day}</Link></TableCell>
                    <TableCell className="tabular-nums">{l.shift}</TableCell>
                    <TableCell className="tabular-nums">{hhmm(l.at)}</TableCell>
                    <TableCell className="text-right tabular-nums">{l.mins}{l.very ? <span className="block text-xs text-amber-700">very late</span> : null}</TableCell>
                    <TableCell className="text-muted-foreground">{l.place}</TableCell>
                    <TableCell className="whitespace-normal"><Flags flags={l.row.flags || []} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : <p className="mt-2 text-sm text-muted-foreground">Nobody checked in late this month.</p>}
        </section>
      ) : null}

      <form action={setPlaceAction} className={cn(card, "grid gap-3 p-4")}>
        <h2 className="text-sm font-medium">Each person&apos;s own shop or office</h2>
        <p className="text-xs text-muted-foreground">A person checks in only at their own place. A login locked to a shop uses that shop until you set another here; everyone else needs one set.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="pl-email">Person</Label>
            <NativeSelect id="pl-email" name="email" required defaultValue="" className="w-full">
              <NativeSelectOption value="" disabled>Pick a person</NativeSelectOption>
              {[...people.values()].filter((p) => p.active && p.email !== me.toLowerCase()).map((p) => (
                <NativeSelectOption key={p.email} value={p.email}>{`${p.name || p.email}: ${placeName(logins[p.email]?.place || p.shop) || "not set"}`}</NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pl-place">Checks in at</Label>
            <NativeSelect id="pl-place" name="place" defaultValue="" className="w-full">
              <NativeSelectOption value="">The shop their login is locked to</NativeSelectOption>
              {places.offices.map((o) => <NativeSelectOption key={o.id} value={o.id}>{o.name}</NativeSelectOption>)}
              {SHOPS.map((s) => <NativeSelectOption key={s.code} value={s.code}>{s.name}</NativeSelectOption>)}
            </NativeSelect>
          </div>
        </div>
        <Button type="submit" className="w-fit">Save</Button>
        {noPlace.length ? <p className="text-xs text-destructive">No shop or office set, so they cannot check in ({noPlace.length}): {noPlace.map((p) => p.name).join(", ")}.</p> : null}
      </form>

      <section className={cn(card, "grid gap-3 p-4")}>
        <h2 className="text-sm font-medium">Where staff can check in</h2>
        <p className="text-xs text-muted-foreground">
          Shops use the pin set on the photo walk ({places.shops.length} shop{places.shops.length === 1 ? "" : "s"} pinned so far; a shop without a pin
          gets one on its first photo walk). Offices and the warehouse are added here. A check-in counts within the radius,
          plus up to 100 m of the phone&apos;s own GPS error.
        </p>
        {places.offices.length ? (
          <ul className="grid gap-2 text-sm">
            {places.offices.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {o.name}
                  <span className="block text-xs text-muted-foreground tabular-nums">
                    {o.lat.toFixed(5)}, {o.lng.toFixed(5)} · {o.radius} m
                  </span>
                </span>
                <form action={deleteOfficeAction}>
                  <input type="hidden" name="id" value={o.id} />
                  <Button type="submit" variant="outline" size="sm">Remove</Button>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No office is set yet, so only shops with a pin work.</p>
        )}
        <form action={saveOfficeAction} className="grid gap-3 border-t pt-3">
          <p className="text-sm font-medium">Add an office</p>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="grid gap-1.5">
              <Label htmlFor="of-name">Name</Label>
              <Input id="of-name" name="name" required maxLength={60} placeholder="Head office" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="of-lat">Latitude</Label>
              <Input id="of-lat" name="lat" required inputMode="decimal" placeholder="24.8" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="of-lng">Longitude</Label>
              <Input id="of-lng" name="lng" required inputMode="decimal" placeholder="67.0" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="of-radius">Radius (m)</Label>
              <Input id="of-radius" name="radius" type="number" min={30} max={1000} defaultValue={ATTENDANCE_RADIUS_M} />
            </div>
          </div>
          <PinHere latId="of-lat" lngId="of-lng" />
          <Button type="submit" className="w-fit">Add office</Button>
        </form>
      </section>

      {resettable.length ? (
        <form action={resetStaffPasswordAction} className={cn(card, "grid gap-3 p-4")}>
          <h2 className="text-sm font-medium">Reset a staff password</h2>
          <p className="text-xs text-muted-foreground">For someone who forgot theirs. Staff logins only. Every reset is logged.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="rs-email">Person</Label>
              <NativeSelect id="rs-email" name="email" required defaultValue="" className="w-full">
                <NativeSelectOption value="" disabled>Pick a person</NativeSelectOption>
                {resettable.map((p) => (
                  <NativeSelectOption key={p.email} value={p.email}>{`${p.name || p.email} (${logins[p.email].mobile})`}</NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rs-pw">New password</Label>
              <Input id="rs-pw" name="password" type="text" required minLength={STAFF_PASSWORD_MIN} autoComplete="off" />
            </div>
          </div>
          <Button type="submit" className="w-fit">Reset password</Button>
        </form>
      ) : null}
    </div>
  );
}
