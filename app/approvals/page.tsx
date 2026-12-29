import Link from "next/link";
import { FieldSelect } from "@/components/field-select";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { SlipField } from "@/components/cash-forms";
import { SubmitMenu } from "@/components/submit-menu";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { person, requireModule } from "@/lib/access";
import { decide, raise, signOffPoAction } from "@/lib/actions/approvals";
import { APPROVER_LABEL, mayCancel, mayDecide, mayRaise, maySee, waitingFor } from "@/lib/approval-rules";
import { APPROVAL_ERRORS, APPROVAL_OKS, APPROVAL_TYPES } from "@/lib/constants";
import { isPayApprover } from "@/lib/hr/pay-control";
import { getChanges } from "@/lib/live/hr-changes";
import { getPendingPos, type PendingPo } from "@/lib/live/pending-pos";
import { isCeoApprover } from "@/lib/powers";
import { listApprovals } from "@/lib/records/approvals";
import { approvesExpenses, waitingCount } from "@/lib/services/admin-expenses";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const label = Object.fromEntries(APPROVAL_TYPES.map((t) => [t.id, t.label]));
const nameOf = (email: string) => (email === "gtech" ? "GTech" : person(email)?.name || email.split("@")[0]);

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string; page?: string; closed?: string }> }) {
  const email = await requireModule("approvals");
  const q = await searchParams;
  const me = { email, role: person(email)?.role || "" };
  const ata = isCeoApprover(email);
  const all = await listApprovals();
  const items = all.filter((a) => maySee(a, me));
  // Ata Sb also approves the admin expense sheet (bug doc tab 78): show what is waiting there
  const expenses = approvesExpenses(email) ? await waitingCount(email) : null;
  const hrWaits = isPayApprover(email) ? (await getChanges()).filter((r) => r.status === "waiting" || r.unfinished).length : 0;
  const signed = new Set(all.filter((a) => a.status !== "cancelled").map((a) => a.gtechPo).filter(Boolean));
  const pos: PendingPo[] | null = ata ? await getPendingPos().then((rows) => rows.filter((p) => !signed.has(p.po)), () => null) : [];
  const open = slicePage(items.filter((a) => a.status === "pending"), readPage(q.page));
  const closed = slicePage(items.filter((a) => a.status !== "pending"), readPage(q.closed));
  const types = APPROVAL_TYPES.filter((t) => mayRaise(t.id, me));

  return (
    <Shell title="Approvals" email={email}>
      {approvesExpenses(email) && !expenses ? <Alert variant="error" className="mb-3"><AlertDescription className="text-inherit">The admin expense sheets could not be read, so what waits there is not shown. Reload in a minute.</AlertDescription></Alert> : null}
      {expenses?.n ? (
        <Alert variant="warning" className="mb-3">
          <AlertDescription className="text-inherit">
            {expenses.n} admin {expenses.n === 1 ? "expense is" : "expenses are"} waiting for you (Rs {pkr.format(expenses.amount)}).{" "}
            <Link href="/admin-desk/expenses" className="font-medium underline">Open the expense sheet</Link>
          </AlertDescription>
        </Alert>
      ) : null}
      {hrWaits ? (
        <Alert variant="warning" className="mb-3">
          <AlertDescription className="text-inherit">
            {hrWaits} HR pay or leave {hrWaits === 1 ? "change waits" : "changes wait"} for Ata or finance.{" "}
            <Link href="/hr?tab=changes" className="font-medium underline">Open Pay approvals</Link>
          </AlertDescription>
        </Alert>
      ) : null}
      <ReadMore
        className="text-sm text-muted-foreground"
        lines={2}
        text="You see the requests you raised and the ones you approve. Ata approves free products. Ata approves a purchase order first, then the finance head. The finance head approves petty cash top-ups, and production approves refunds. Approving a purchase order here does not change GTech. Do not put a phone number in the note."
      />
      {q.e ? <Card className="mt-4"><CardContent>{APPROVAL_ERRORS[q.e] || APPROVAL_ERRORS.save}</CardContent></Card> : null}
      {q.ok && APPROVAL_OKS[q.ok] ? <Card className="mt-4"><CardContent>{APPROVAL_OKS[q.ok]}</CardContent></Card> : null}
      <form action={raise} className="mt-4">
        <Card>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <FieldSelect name="type" defaultValue={types[0]?.id} options={types.map((t) => ({ value: t.id, label: t.label }))} />
            <Input name="amount" inputMode="numeric" placeholder="Amount in Rs, optional" />
            <Input name="title" required placeholder="What needs a decision" className="sm:col-span-2" />
            <Input name="note" placeholder="Reason. Required for a refund." className="sm:col-span-2" />
            <SlipField label="Photo. Required for a refund." />
            <Button className="w-fit sm:col-span-2" type="submit">Raise</Button>
          </CardContent>
        </Card>
      </form>

      {ata ? (
        <>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Purchase orders to sign off{pos ? ` · ${pos.length}` : ""}</h2>
          {pos === null ? <p className="mt-2 text-sm text-muted-foreground">GTech did not answer, so the orders waiting there are not shown.</p> : null}
          {pos?.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">None waiting in GTech from the last 60 days.</p> : null}
          <ul className="mt-2 grid gap-3">
            {(pos ?? []).map((p) => (
              <li key={p.po}>
                <Card>
                  <CardContent>
                    <p className="font-medium">{p.po} · {p.supplier}</p>
                    <p className="mt-1 text-muted-foreground">
                      {pkr.format(p.pieces)} pieces · {p.designs} design{p.designs === 1 ? "" : "s"} · {p.currency === "PKR" ? "Rs" : p.currency} {pkr.format(p.value)} · {p.date}, {p.ageDays} day{p.ageDays === 1 ? "" : "s"} ago{p.by ? ` · by ${p.by}` : ""}
                    </p>
                    <form id={`po-${p.po}`} action={signOffPoAction} className="mt-3 flex flex-wrap items-center gap-2">
                      <input type="hidden" name="po" value={p.po} />
                      <Input name="note" placeholder="Note" className="w-56" />
                      <SubmitMenu form={`po-${p.po}`} label="Decide" name="status" items={[{ value: "approved", label: "Approve, send to finance" }, { value: "rejected", label: "Reject", destructive: true }]} />
                    </form>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Waiting · {open.total}</h2>
      <ul className="mt-2 grid gap-3">
        {open.total === 0 ? <li className="text-sm text-muted-foreground">Nothing waiting.</li> : open.rows.map((a) => {
          const choices = [
            ...(mayDecide(a, me) ? [{ value: "approved", label: "Approve" }, { value: "rejected", label: "Reject", destructive: true }] : []),
            ...(mayCancel(a, me) ? [{ value: "cancelled", label: "Cancel" }] : []),
          ];
          return (
            <li key={a.id}>
              <Card>
                <CardContent>
                  <p className="font-medium">{a.title}</p>
                  <p className="text-muted-foreground mt-1">{label[a.type]}{a.amount != null ? ` · Rs ${pkr.format(a.amount)}` : ""} · {a.raisedAt.slice(0, 10)} · from {nameOf(a.raisedBy)}</p>
                  {a.note ? <ReadMore className="mt-2" lines={2} text={a.note} /> : null}
                  {a.evidence.map((_, n) => <a key={n} href={`/api/approvals/evidence?id=${encodeURIComponent(a.id)}&n=${n}`} target="_blank" rel="noreferrer" className="mt-2 mr-3 inline-block text-sm underline">Open the photo</a>)}
                  <p className="mt-2 text-xs text-muted-foreground">
                    {a.firstBy ? `Approved by ${nameOf(a.firstBy)} on ${a.firstAt.slice(0, 10)}. ` : ""}Waiting for {APPROVER_LABEL[waitingFor(a)]}.
                  </p>
                  {choices.length ? (
                    <form id={`approval-${a.id}`} action={decide} className="mt-3 flex flex-wrap items-center gap-2">
                      <input type="hidden" name="id" value={a.id} />
                      <Input name="note" placeholder="Decision note" className="w-56" />
                      <SubmitMenu form={`approval-${a.id}`} label="Decide" name="status" items={choices} />
                    </form>
                  ) : null}
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ul>
      <Pager {...open} href={(n) => pageHref("/approvals", { closed: q.closed }, n)} />
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Closed</h2>
      <ul className="mt-2 grid gap-2">
        {closed.rows.map((a) => (
          <li key={a.id}>
            <Card className="py-0">
              <CardContent className="px-4 py-3">
                <span className="font-medium">{a.title}</span>
                <span className="text-muted-foreground"> · {a.status}{a.decidedBy ? ` by ${nameOf(a.decidedBy)}` : ""}{a.firstBy ? ` (first ${nameOf(a.firstBy)})` : ""}{a.amount != null ? ` · Rs ${pkr.format(a.amount)}` : ""}{a.decisionNote ? ` · ${a.decisionNote}` : ""}</span>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
      <Pager {...closed} href={(n) => pageHref("/approvals", { page: q.page }, n, "closed")} />
    </Shell>
  );
}
