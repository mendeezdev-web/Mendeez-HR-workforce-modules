import { CARD, MARKETING_TABLE_WRAP, SECTION } from "@/lib/constants";
import Link from "next/link";
import { runMonthlyReport } from "@/lib/actions/marketing-monthly";
import { anthropicConfigured } from "@/lib/api/anthropic";
import { canOpen } from "@/lib/access";
import { splitBold } from "@/lib/marketing/briefing-rules";
import { monthOf, previousMonth, reportBlocks } from "@/lib/marketing/monthly-rules";
import { readMonthlyDoc } from "@/lib/live/marketing-monthly";
import { pktToday } from "@/lib/services/dates";
import { Button } from "@/components/ui/button";

const ERRORS: Record<string, string> = {
  "missing-key": "Add ANTHROPIC_API_KEY to mendeez-live/.env.local, then restart. Nothing is written without it.",
  "bad-month": "Pick a month in the form.",
  "not-finished": "That month is not finished yet. Pick a month before this one.",
  "no-orders": "Shopify orders did not answer, so the report cannot be written. Try again in a minute.",
  incomplete: "The Shopify daily feed does not have every day of that month, so the report is not written. Pick a more recent month.",
  changed: "Someone else saved a report at the same moment. Try again.",
  failed: "The report did not write. Try again in a minute.",
};

function Inline({ text }: { text: string }) {
  return (
    <>
      {splitBold(text).map((part, i) => (part.bold ? <strong key={i}>{part.text}</strong> : <span key={i}>{part.text}</span>))}
    </>
  );
}

/** The monthly performance report: written on demand for a finished month, then stored. Marketing module only. */
export async function MonthlyTab({ email, m, ok, error }: { email: string; m?: string; ok?: string; error?: string }) {
  if (!canOpen(email, "marketing")) {
    return <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">The monthly report is not open to this login.</p>;
  }
  const doc = await readMonthlyDoc();
  const stored = Object.values(doc.reports).sort((a, b) => (a.month < b.month ? 1 : -1));
  const selected = stored.find((r) => r.month === m) ?? stored[0] ?? null;
  const lastFinished = previousMonth(monthOf(pktToday()));
  const notice = ok ? "Report written and stored." : error ? ERRORS[error] ?? ERRORS.failed : "";

  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground">
        A written report for one finished month, from placed Shopify orders. Meta is blank for a past month, because Meta is read for the current month only. Nothing runs on a schedule; write it when you need it.
      </p>

      {notice ? <p className={`mt-4 rounded-md px-3 py-2 text-sm ${ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{notice}</p> : null}

      {anthropicConfigured() ? (
        <form action={runMonthlyReport} className={`${CARD} mt-4 flex flex-wrap items-end gap-3 text-sm`}>
          <label>
            <span className="block text-muted-foreground mb-1">Month</span>
            <input type="month" name="month" defaultValue={lastFinished} max={lastFinished} className="h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm" />
          </label>
          <Button type="submit">Write report</Button>
          <span className="text-muted-foreground">Writing again replaces the stored report for that month.</span>
        </form>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">{ERRORS["missing-key"]}</p>
      )}

      <h2 className={SECTION}>Stored reports</h2>
      {stored.length ? (
        <ul className="mt-2 flex flex-wrap gap-2 text-sm">
          {stored.map((r) => (
            <li key={r.month}>
              <Link href={`/marketing?view=monthly&m=${r.month}`} className={`rounded-md px-3 py-1 ring-1 ring-foreground/10 ${selected?.month === r.month ? "bg-muted font-medium" : ""}`}>
                {r.label}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">No report is stored yet.</p>
      )}

      {selected ? (
        <article className={`${CARD} mt-4 text-sm leading-relaxed`}>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            {selected.label} · written {new Date(selected.generated_at).toLocaleString("en-PK", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} PKT
          </p>
          <div className="mt-3 space-y-3">
            {reportBlocks(selected.text).map((block, i) => {
              if (block.kind === "h1") return <h2 key={i} className="text-lg font-semibold"><Inline text={block.text} /></h2>;
              if (block.kind === "h2") return <h3 key={i} className="text-base font-semibold"><Inline text={block.text} /></h3>;
              if (block.kind === "h3") return <h4 key={i} className="text-sm font-semibold"><Inline text={block.text} /></h4>;
              if (block.kind === "li") return <p key={i} className="pl-4"><span aria-hidden>• </span><Inline text={block.text} /></p>;
              if (block.kind === "table")
                return (
                  <div key={i} className={MARKETING_TABLE_WRAP}>
                    <table className="w-full text-sm">
                      <thead>
                        <tr>{block.header.map((h, j) => <th key={j} className="px-3 py-2 text-left font-medium">{h}</th>)}</tr>
                      </thead>
                      <tbody>
                        {block.rows.map((row, r) => (
                          <tr key={r} className="border-t">
                            {row.map((c, j) => <td key={j} className="px-3 py-2 tabular-nums"><Inline text={c} /></td>)}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              return <p key={i}><Inline text={block.text} /></p>;
            })}
          </div>
        </article>
      ) : null}
    </>
  );
}
