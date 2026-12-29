import { SHOPS, STAFF_PASSWORD_MIN } from "@/lib/constants";
import type { StaffLogin } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { roleLabel } from "@/components/user-activity";
import { directory, requireModule } from "@/lib/access";
import { resetStaffKeysAction, saveStaffLoginAction } from "@/lib/actions/staff";
import { getHr } from "@/lib/live/hr";
import { shopByCode } from "@/lib/shops";
import { userKey } from "@/lib/services/auth";
import { isStaffEmail, readStaffLogins } from "@/lib/services/staff-logins";
import { passkeyCounts } from "@/lib/services/staff-passkeys";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  "bad-mobile": "Enter a Pakistani mobile number, like 0300 1234567.",
  "mobile-taken": "Another login already has that mobile number.",
  "short-password": `The password must be at least ${STAFF_PASSWORD_MIN} characters.`,
  "long-password": "The password is too long.",
  "no-name": "Enter the person's name.",
  "id-taken": "That employee ID is already linked to another login.",
  unknown: "That login was not found.",
  busy: "Someone else was saving at the same moment. Try again.",
  "outlet-needs-shop": "Pick a shop.",
};

const OKS: Record<string, string> = {
  added: "Staff login added. Give the person their mobile number and password: they sign in on the Mobile number tab.",
  keys: "Their phones are removed. They add the new phone themselves on My profile > Check in, and HR approves it on HR > Phones.",
};

// Users > Staff logins: who signs in by mobile number, and which HR employee record each login reads its pay and
// leave from. Accounts are added here; an
// existing login's number and password are never changed here.
export default async function StaffLoginsPage({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  const me = await requireModule("users");
  const sp = await searchParams;
  const [logins, keys, hr] = await Promise.all([readStaffLogins({ fresh: true }).catch(() => ({}) as Record<string, StaffLogin>), passkeyCounts(), getHr()]);
  const people = directory();
  const employees = hr.ok ? hr.data.employees : [];
  const empName = new Map(employees.map((e) => [String(e.id).trim(), e]));
  const listed = people
    .filter((p) => logins[p.email.toLowerCase()] || p.role === "staff")
    .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email));
  const error = sp.e ? ERRORS[sp.e] || "That was not saved." : "";
  const okText = sp.ok ? OKS[sp.ok] || "Saved." : "";

  return (
    <Shell
      title="Staff logins"
      email={me}
      info={
        <>
          Staff sign in with their mobile number and a password, then check in and out with their phone&apos;s fingerprint
          or Face ID at their shop or the office, and see their own pay and leave on My profile. The employee ID links the
          login to their row in the payroll HR uploads.
        </>
      }
    >
      <p className="text-sm">
        <Link href="/users" className="text-muted-foreground hover:underline">← All users</Link>
      </p>
      {error ? <Card className="mt-3"><CardContent className="text-destructive">{error}</CardContent></Card> : null}
      {okText ? <Card className="mt-3"><CardContent>{okText}</CardContent></Card> : null}
      {!hr.ok ? <Card className="mt-3"><CardContent className="text-muted-foreground">The payroll is not available, so employee IDs cannot be checked: {hr.reason}</CardContent></Card> : null}

      <datalist id="employees">
        {employees.map((e) => (
          <option key={e.id} value={e.id}>{`${e.name} · ${e.designation || ""} · ${e.branch || e.department || ""}`}</option>
        ))}
      </datalist>

      <div className="mt-4 max-w-2xl">
        <form action={saveStaffLoginAction}>
          <Card className="h-full">
            <CardContent className="grid gap-3">
              <h2 className="text-sm font-medium">Add a staff login</h2>
              <p className="text-xs text-muted-foreground">For someone without a work email. They sign in with this mobile number.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="n-name">Name</Label>
                  <Input id="n-name" name="name" required maxLength={80} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="n-mobile">Mobile number</Label>
                  <Input id="n-mobile" name="mobile" type="tel" required placeholder="0300 1234567" />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="n-emp">Employee ID (payroll)</Label>
                  <Input id="n-emp" name="employee_id" list="employees" maxLength={30} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="n-shop">Shop</Label>
                  <NativeSelect id="n-shop" name="shop" defaultValue="" className="w-full">
                    <NativeSelectOption value="">Head office / none</NativeSelectOption>
                    {SHOPS.map((s) => (
                      <NativeSelectOption key={s.code} value={s.code}>{s.name}</NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>
                <div className="grid gap-1.5 sm:col-span-2">
                  <Label htmlFor="n-pw">First password</Label>
                  <Input id="n-pw" name="password" type="text" required minLength={STAFF_PASSWORD_MIN} autoComplete="off" />
                  <span className="text-xs text-muted-foreground">They can change it on My profile &gt; Security.</span>
                </div>
              </div>
              <Button type="submit" className="w-fit">Add staff login</Button>
            </CardContent>
          </Card>
        </form>
      </div>

      <section className="mt-4">
        <Card>
          <CardContent>
            <h2 className="text-sm font-medium">{listed.length} staff login{listed.length === 1 ? "" : "s"}</h2>
            {!listed.length ? (
              <p className="mt-2 text-sm text-muted-foreground">None yet. Add the first one above.</p>
            ) : (
              <Table className="mt-2">
                <TableHeader>
                  <TableRow>
                    <TableHead>Person</TableHead>
                    <TableHead>Mobile</TableHead>
                    <TableHead>Payroll record</TableHead>
                    <TableHead>Phones</TableHead>
                    <TableHead>Change</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {listed.map((p) => {
                    const s = logins[p.email.toLowerCase()] || { mobile: "", employee_id: "" };
                    const emp = s.employee_id ? empName.get(s.employee_id.trim()) : undefined;
                    const back = "/users/staff";
                    return (
                      <TableRow key={p.email} className="align-top">
                        <TableCell>
                          <Link href={`/users/${userKey(p.email)}`} className="font-medium hover:underline">{p.name || p.email}</Link>
                          <span className="block text-xs text-muted-foreground">
                            {roleLabel(p.role)}
                            {p.shop ? ` · ${shopByCode(p.shop)?.name || p.shop}` : ""}
                            {isStaffEmail(p.email) ? "" : ` · ${p.email}`}
                          </span>
                          {!p.active ? <Badge variant="destructive" className="mt-1">Access off</Badge> : null}
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {s.mobile || "–"}
                          <span className="block text-xs text-muted-foreground">{s.hash ? "Password set" : "No password"}</span>
                        </TableCell>
                        <TableCell>
                          {s.employee_id ? (
                            <>
                              <span className="tabular-nums">{s.employee_id}</span>
                              <span className={cn("block text-xs", emp ? "text-muted-foreground" : "text-destructive")}>
                                {emp ? `${emp.name}${emp.branch ? ` · ${emp.branch}` : ""}` : hr.ok ? "Not in the latest payroll" : ""}
                              </span>
                            </>
                          ) : (
                            <span className="text-muted-foreground">Not linked</span>
                          )}
                        </TableCell>
                        <TableCell className="tabular-nums">{keys[p.email.toLowerCase()] || 0}</TableCell>
                        <TableCell>
                          {keys[p.email.toLowerCase()] ? (
                              <form action={resetStaffKeysAction} className="mt-2">
                                <input type="hidden" name="email" value={p.email} />
                                <input type="hidden" name="back" value={back} />
                                <Button type="submit" size="sm" variant="outline">Remove their phones</Button>
                              </form>
                            ) : null}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              A forgotten password is reset by HR on HR &gt; Check-ins, and HR links a login to its payroll record on the person&apos;s page. To stop someone signing in, turn their access off on <Link href="/access" className="underline">Access</Link>. Check-ins are on HR &gt; Check-ins.
            </p>
          </CardContent>
        </Card>
      </section>
    </Shell>
  );
}
