import { APPROVAL_TYPES } from "@/lib/constants";
import { FieldSelect } from "@/components/field-select";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { SubmitMenu } from "@/components/submit-menu";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { decide, raise } from "@/lib/actions/approvals";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { listApprovals } from "@/lib/records/approvals";
import { requireModule } from "@/lib/access";
import { mayCancel, mayDecide } from "@/lib/approval-rules";
import type { Approval } from "@/lib/types";
import Link from "next/link";
import { approvesExpenses, waitingCount } from "@/lib/services/admin-expenses";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const label = Object.fromEntries(APPROVAL_TYPES.map((t) => [t.id, t.label]));

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ e?: string; page?: string; closed?: string }> }) {
  const email = await requireModule("approvals");
  const q = await searchParams;
  const mine = (raisedBy: string) => raisedBy.trim().toLowerCase() === email.trim().toLowerCase();
  const may = (a: Approval) => [
    ...(!mine(a.raisedBy) && mayDecide(email, a.type) ? [{ value: "approved", label: "Approve" }, { value: "rejected", label: "Reject", destructive: true }] : []),
    ...(mayCancel(email, a.raisedBy) ? [{ value: "cancelled", label: "Cancel" }] : []),
  ];
  const items = await listApprovals();
  // Ata Sb also approves the admin expense sheet (bug doc tab 78): show what is waiting there
  const expenses = approvesExpenses(email) ? await waitingCount() : null;
  const open = slicePage(items.filter((a) => a.status === "pending"), readPage(q.page));
  const closed = slicePage(items.filter((a) => a.status !== "pending"), readPage(q.closed));

  return (
    <Shell title="Approvals" email={email}>
      {expenses?.n ? (
        <Alert variant="warning" className="mb-3">
          <AlertDescription className="text-inherit">
            {expenses.n} admin {expenses.n === 1 ? "expense is" : "expenses are"} waiting for you (Rs {pkr.format(expenses.amount)}).{" "}
            <Link href="/admin-desk/expenses" className="font-medium underline">Open the expense sheet</Link>
          </AlertDescription>
        </Alert>
      ) : null}
      <ReadMore
        className="text-sm text-muted-foreground"
        lines={2}
        text="FOC, purchase orders, petty cash, and refunds are saved on this server. Approving a purchase order here does not change GTech. A refund needs a reason. Do not put a phone number in the note."
      />
      {q.e ? (
        <Card className="mt-4">
          <CardContent>
            {q.e === "own"
              ? "You raised that request, so someone else must approve or reject it. You can still cancel it."
              : q.e === "who"
              ? "That request is for someone else to decide. Nothing was changed."
              : "That request was not saved. A refund needs a reason, and a closed request cannot be decided again."}
          </CardContent>
        </Card>
      ) : null}
      <form action={raise} className="mt-4">
        <Card>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <FieldSelect name="type" defaultValue="foc" options={APPROVAL_TYPES.map((t) => ({ value: t.id, label: t.label }))} />
            <Input name="amount" inputMode="numeric" placeholder="Amount in Rs, optional" />
            <Input name="title" required placeholder="What needs a decision" className="sm:col-span-2" />
            <Input name="note" placeholder="Reason. Required for a refund." className="sm:col-span-2" />
            <Button className="w-fit sm:col-span-2" type="submit">Raise</Button>
          </CardContent>
        </Card>
      </form>
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Waiting · {open.total}</h2>
      <ul className="mt-2 grid gap-3">
        {open.total === 0 ? <li className="text-sm text-muted-foreground">Nothing waiting.</li> : open.rows.map((a) => (
          <li key={a.id}>
            <Card>
              <CardContent>
                <p className="font-medium">{a.title}</p>
                <p className="text-muted-foreground mt-1">{label[a.type]}{a.amount != null ? ` · Rs ${pkr.format(a.amount)}` : ""} · {a.raisedAt.slice(0, 10)}</p>
                {a.note ? <ReadMore className="mt-2" lines={2} text={a.note} /> : null}
                {may(a).length ? (
                  <form id={`approval-${a.id}`} action={decide} className="mt-3 flex flex-wrap items-center gap-2">
                    <input type="hidden" name="id" value={a.id} />
                    <Input name="note" placeholder="Decision note" className="w-56" />
                    <SubmitMenu form={`approval-${a.id}`} label="Decide" name="status" items={may(a)} />
                    {mine(a.raisedBy) ? <span className="text-xs text-muted-foreground">You raised this. Someone else must approve it.</span> : null}
                  </form>
                ) : (
                  <p className="mt-2 text-xs text-muted-foreground">Waiting for the person who approves this type.</p>
                )}
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
      <Pager {...open} href={(n) => pageHref("/approvals", { e: q.e, closed: q.closed }, n)} />
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Closed</h2>
      <ul className="mt-2 grid gap-2">
        {closed.rows.map((a) => (
          <li key={a.id}>
            <Card className="py-0">
              <CardContent className="px-4 py-3">
                <span className="font-medium">{a.title}</span>
                <span className="text-muted-foreground"> · {a.status}{a.amount != null ? ` · Rs ${pkr.format(a.amount)}` : ""}{a.decisionNote ? ` · ${a.decisionNote}` : ""}</span>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
      <Pager {...closed} href={(n) => pageHref("/approvals", { e: q.e, page: q.page }, n, "closed")} />
    </Shell>
  );
}
