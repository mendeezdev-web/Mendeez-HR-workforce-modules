import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DayStatePill, Empty, Notice, PersonCell, Pill, Stat, StatGrid, TableCard, count, dayText } from "@/components/workforce/ui";
import { requireModule } from "@/lib/access";
import { pktToday } from "@/lib/hr/leave";
import { dayBoard } from "@/lib/live/workforce";
import { shiftText } from "@/lib/workforce/shifts";

export const dynamic = "force-dynamic";

type Search = { e?: string; ok?: string; q?: string; dept?: string; branch?: string; shift?: string; login?: string; page?: string };

function requestTime() {
  return Date.now();
}

export default async function EmployeesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const email = await requireModule("workforce");
  const q = await searchParams;
  const now = requestTime();
  const board = await dayBoard(pktToday(now), now);
  const depts = [...new Set(board.people.map((p) => p.department).filter(Boolean))].sort();
  const branches = [...new Set(board.people.map((p) => p.branch).filter(Boolean))].sort();
  const find = (q.q || "").trim().toLowerCase();
  const lines = board.lines.filter(
    (l) =>
      (!find || [l.person.name, l.person.id, l.person.designation, l.person.email, l.person.profile.phone || ""].some((v) => v.toLowerCase().includes(find))) &&
      (!q.dept || l.person.department === q.dept) &&
      (!q.branch || l.person.branch === q.branch) &&
      (!q.shift || (q.shift === "none" ? !l.person.shift : l.person.shift?.id === q.shift)) &&
      (!q.login || (q.login === "none" ? !l.person.email : !!l.person.email)),
  );
  const page = slicePage(lines, readPage(q.page));
  const keep = { q: q.q, dept: q.dept, branch: q.branch, shift: q.shift, login: q.login };

  return (
    <Shell title="Employees" email={email} info={<>Everyone on the latest payroll file who has not left. A person&apos;s pay and HR file stay on the HR screen; this is who they are, where they work and how their day is going.</>}>
      <Notice e={q.e} ok={q.ok} />
      {!board.ok ? (
        <Alert variant="warning" className="mb-4">
          <AlertDescription className="text-inherit">The staff list could not be read: {board.reason}</AlertDescription>
        </Alert>
      ) : null}
      <StatGrid className="xl:grid-cols-4">
        <Stat label="Employees" value={count(board.people.length)} />
        <Stat label="Departments" value={count(depts.length)} />
        <Stat label="With a login" value={count(board.people.filter((p) => p.email).length)} sub="They get tasks, alerts and meetings" />
        <Stat label="With a shift" value={count(board.people.filter((p) => p.shift).length)} sub="Their attendance is worked out" />
      </StatGrid>

      <form method="get" className="mt-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Input name="q" defaultValue={q.q} placeholder="Name, ID, job or phone" aria-label="Search employees" className="lg:col-span-2" />
        <NativeSelect name="dept" defaultValue={q.dept || ""} className="w-full" aria-label="Department">
          <NativeSelectOption value="">All departments</NativeSelectOption>
          {depts.map((d) => <NativeSelectOption key={d} value={d}>{d}</NativeSelectOption>)}
        </NativeSelect>
        <NativeSelect name="branch" defaultValue={q.branch || ""} className="w-full" aria-label="Branch">
          <NativeSelectOption value="">All branches</NativeSelectOption>
          {branches.map((d) => <NativeSelectOption key={d} value={d}>{d}</NativeSelectOption>)}
        </NativeSelect>
        <NativeSelect name="shift" defaultValue={q.shift || ""} className="w-full" aria-label="Shift">
          <NativeSelectOption value="">Any shift</NativeSelectOption>
          {board.settings.shifts.map((s) => <NativeSelectOption key={s.id} value={s.id}>{s.name}</NativeSelectOption>)}
          <NativeSelectOption value="none">No shift set</NativeSelectOption>
        </NativeSelect>
        <div className="flex gap-2">
          <NativeSelect name="login" defaultValue={q.login || ""} className="w-full" aria-label="Login">
            <NativeSelectOption value="">Login or not</NativeSelectOption>
            <NativeSelectOption value="yes">Has a login</NativeSelectOption>
            <NativeSelectOption value="none">No login linked</NativeSelectOption>
          </NativeSelect>
          <Button type="submit" variant="outline">Apply</Button>
        </div>
      </form>

      {page.total ? (
        <TableCard className="mt-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Employee</TableHead>
                <TableHead>ID</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead>Shift</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead>Login</TableHead>
                <TableHead>Today</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {page.rows.map((l) => (
                <TableRow key={l.person.id}>
                  <TableCell><PersonCell name={l.person.name} sub={l.person.designation} href={`/workforce/employees/${encodeURIComponent(l.person.id)}`} /></TableCell>
                  <TableCell className="text-muted-foreground tabular-nums">{l.person.id}</TableCell>
                  <TableCell>{l.person.department || "–"}</TableCell>
                  <TableCell className="text-muted-foreground">{l.person.branch || "–"}</TableCell>
                  <TableCell>{l.person.shift ? <span title={shiftText(l.person.shift)}>{l.person.shift.name}</span> : <span className="text-muted-foreground">None</span>}</TableCell>
                  <TableCell className="text-muted-foreground tabular-nums">{l.person.joined ? dayText(l.person.joined.slice(0, 10)).replace(/^\w+ /, "") + " " + l.person.joined.slice(0, 4) : "–"}</TableCell>
                  <TableCell>{l.person.email ? <Pill tone="good">Linked</Pill> : <Pill tone="muted">None</Pill>}</TableCell>
                  <TableCell><DayStatePill state={l.verdict.state} lateMins={l.verdict.lateMins} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableCard>
      ) : (
        <Empty title={board.people.length ? "Nobody matches these filters" : "No employees yet"} className="mt-4">
          {board.people.length ? "Clear a filter to see more people." : "The list comes from the payroll file. Upload one on HR and the people on it show here."}
        </Empty>
      )}
      <Pager {...page} href={(n) => pageHref("/workforce/employees", keep, n)} />
      <p className="mt-2 text-xs text-muted-foreground">A login is linked to an employee on Users, Staff logins, by their employee ID.</p>
    </Shell>
  );
}
