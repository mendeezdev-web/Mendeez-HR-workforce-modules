// HR > Check-ins: who checked in and out on a day, where, and for how long; who has a staff login but did not check
// in; and the office pins (shops use their photo-walk pin). Only for the people who see per-person pay (hrFullAccess):
// the page shows this tab to them only.
import { ATTENDANCE_RADIUS_M, STAFF_PASSWORD_MIN } from "@/lib/constants";
import type { HrEmployee } from "@/lib/types";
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
import { deleteOfficeAction, resetStaffPasswordAction, saveOfficeAction } from "@/lib/actions/staff";
import { allPlaces, attendanceOn, pktDay } from "@/lib/services/staff-attendance";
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
  "no-login": "That login has no mobile number.",
  busy: "Someone else was saving at the same moment. Try again.",
};

function hhmm(iso: string | null) {
  return iso ? new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" }) : "–";
}

export async function CheckIns({ me, day, e, ok, employees }: { me: string; day?: string; e?: string; ok?: string; employees: HrEmployee[] }) {
  const today = pktDay();
  const date = day && /^\d{4}-\d{2}-\d{2}$/.test(day) && day <= today ? day : today;
  const [att, places, logins] = await Promise.all([attendanceOn(date), allPlaces(), readStaffLogins()]);
  const people = new Map(directory().map((p) => [p.email.toLowerCase(), p]));
  const emp = new Map(employees.map((x) => [String(x.id).trim(), x]));

  const byPerson = new Map<string, typeof att.rows>();
  for (const r of att.rows) byPerson.set(r.email, [...(byPerson.get(r.email) || []), r]);
  const lines = [...byPerson.entries()]
    .map(([email, rows]) => {
      const s = byDay(rows)[0];
      const p = people.get(email);
      return { email, name: p?.name || emp.get(rows[0].employee_id || "")?.name || email, s };
    })
    .sort((a, b) => (a.s.first || "").localeCompare(b.s.first || ""));
  const missing = Object.entries(logins)
    .filter(([email, l]) => l.mobile && !byPerson.has(email) && people.get(email)?.active)
    .map(([email, l]) => ({ email, name: people.get(email)?.name || email, emp: l.employee_id }));

  const myRole = people.get(me.toLowerCase())?.role || "";
  const resettable = [...people.values()].filter((p) => p.active && logins[p.email]?.mobile && mayResetStaff(myRole, p.role));

  return (
    <div className="mt-4 grid gap-4">
      {e && ERRORS[e] ? <p className={cn(card, "p-4 text-sm text-destructive")}>{ERRORS[e]}</p> : null}
      {ok === "pin" ? <p className={cn(card, "p-4 text-sm")}>Office pins saved.</p> : null}
      {ok === "reset" ? <p className={cn(card, "p-4 text-sm")}>New password saved. Give it to the person; they can change it on My profile &gt; Security.</p> : null}

      <form className="flex flex-wrap items-end gap-3" action="/hr">
        <input type="hidden" name="tab" value="checkins" />
        <div className="grid gap-1.5">
          <Label htmlFor="ci-day">Day</Label>
          <Input id="ci-day" name="day" type="date" max={today} defaultValue={date} className="w-44" />
        </div>
        <Button type="submit" variant="outline">Show</Button>
        <span className="text-xs text-muted-foreground">
          Staff check in on My profile with their phone&apos;s fingerprint or Face ID, inside a shop or office. Logins are added on{" "}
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
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.map(({ email, name, s }) => (
                  <TableRow key={email}>
                    <TableCell className="font-medium">{name}</TableCell>
                    <TableCell className="tabular-nums">{hhmm(s.first)}</TableCell>
                    <TableCell className="tabular-nums">{s.open ? <Badge variant="secondary">Still in</Badge> : hhmm(s.last)}</TableCell>
                    <TableCell className="tabular-nums">{hours(s.minutes)}</TableCell>
                    <TableCell className="text-muted-foreground">{s.place}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">Nobody checked in.</p>
          )}
          {missing.length ? (
            <p className="mt-3 text-xs text-muted-foreground">
              Did not check in ({missing.length}): {missing.map((m) => m.name).join(", ")}. Days off are not known to the app, so this includes people on leave or off.
            </p>
          ) : null}
        </section>
      )}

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
