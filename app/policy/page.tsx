import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveRule } from "@/lib/actions/policy";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Shell } from "@/components/shell";
import { dbConfigured } from "@/lib/api/gtech";
import { policiesFor, policyChecks, policyDepts } from "@/lib/live/policies";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

export default async function PolicyPage({ searchParams }: { searchParams: Promise<{ dept?: string; e?: string; page?: string; check?: string }> }) {
  const email = await requireModule("policy");
  const q = await searchParams;
  const depts = await policyDepts();
  const dept = depts.find((d) => d.id === q.dept)?.id || depts[0]?.id || "";
  const docs = slicePage(dept ? await policiesFor(dept) : [], readPage(q.page));
  let checks = null as Awaited<ReturnType<typeof policyChecks>> | null;
  let checkError = "";
  if (!dbConfigured()) checkError = "Add the SQL login to run the live checks. The documents above do not need it.";
  else {
    try {
      checks = await policyChecks();
    } catch {
      checkError = "GTech did not answer, so the live checks are blank. The documents above are still the saved text.";
    }
  }

  return (
    <Shell title="Policies" email={email}>
      <p className="text-sm text-muted-foreground">
        The written rules, plus the live checks they name: till discount this month, returns over 5% of gross, B-grade on a shop floor, and perfume colours at four pieces or fewer. An edited rule is saved on this server and does not change the old file.
      </p>
      {q.e ? <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">The rule was not saved.</p> : null}
      <div className="mt-4">
        <NavMenu label="Department" items={depts.map((d) => ({ href: `/policy?dept=${d.id}`, label: d.name, current: d.id === dept }))} />
      </div>
      <ul className="mt-4 grid gap-3">
        {docs.rows.map((p) => (
          <li key={p.id} className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">
            <p className="font-medium">{p.title}</p>
            <p className="text-muted-foreground mt-1">{p.id} · {p.status}{p.gaps ? ` · ${p.gaps} unanswered` : ""}{p.edited ? " · edited here" : ""}</p>
            <p className="mt-2">{p.rule}</p>
            {p.detail.length ? <ul className="mt-2 list-disc pl-5 text-muted-foreground">{p.detail.map((line) => <li key={line}>{line}</li>)}</ul> : null}
            <form action={saveRule} className="mt-3 flex flex-wrap gap-2">
              <input type="hidden" name="dept" value={dept} />
              <input type="hidden" name="id" value={p.id} />
              <Input name="rule" defaultValue={p.rule} className="min-w-64 flex-1" />
              <Button type="submit">Save rule</Button>
            </form>
          </li>
        ))}
      </ul>
      <Pager {...docs} href={(n) => pageHref("/policy", { dept, e: q.e, check: q.check }, n)} />
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Live checks</h2>
      {checkError ? <p className="mt-2 text-sm text-muted-foreground">{checkError}</p> : null}
      {checks ? (
        <>
        <div className="mt-2 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Shop</TableHead><TableHead className="text-right">Till discount</TableHead><TableHead>Returns over 5%</TableHead><TableHead className="text-right">B-grade pieces</TableHead><TableHead className="text-right">Perfume at the floor</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {slicePage(checks, readPage(q.check)).rows.map((c) => (
                <TableRow key={c.shop}>
                  <TableCell>{c.shop}</TableCell>
                  <TableCell className="text-right">Rs {pkr.format(c.till)}</TableCell>
                  <TableCell>{c.returnsOver ? "Yes" : "No"}</TableCell>
                  <TableCell className="text-right">{c.bgrade}</TableCell>
                  <TableCell className="text-right">{c.perfumeLow}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <Pager {...slicePage(checks, readPage(q.check))} href={(n) => pageHref("/policy", { dept, e: q.e, page: q.page }, n, "check")} />
        </>
      ) : null}
    </Shell>
  );
}
