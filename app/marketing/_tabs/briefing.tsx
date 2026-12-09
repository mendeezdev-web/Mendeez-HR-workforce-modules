import { CARD } from "@/lib/constants";
import { regenerateBriefing } from "@/lib/actions/marketing-briefing";
import { anthropicConfigured } from "@/lib/api/anthropic";
import { canOpen } from "@/lib/access";
import { briefingBlocks, dateLabel, splitBold } from "@/lib/marketing/briefing-rules";
import { briefingFor } from "@/lib/live/marketing-briefing";
import { addDay } from "@/lib/marketing/pulse-rules";
import { pktToday } from "@/lib/services/dates";
import { Button } from "@/components/ui/button";

const ERRORS: Record<string, string> = {
  key: "Add ANTHROPIC_API_KEY to mendeez-live/.env.local, then restart. Nothing is written without it.",
  orders: "Shopify orders did not answer, so today's briefing cannot be written. Try again in a minute.",
  changed: "Someone else wrote today's briefing at the same moment. Reload to see it.",
  failed: "The briefing did not write. Try again in a minute.",
};

function Inline({ text }: { text: string }) {
  return (
    <>
      {splitBold(text).map((part, i) => (part.bold ? <strong key={i}>{part.text}</strong> : <span key={i}>{part.text}</span>))}
    </>
  );
}

/** The day's briefing: written from live numbers the first time it is opened, then stored. */
export async function BriefingTab({ email, ok, error }: { email: string; ok?: string; error?: string }) {
  if (!canOpen(email, "marketing")) {
    return <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">The briefing is not open to this login.</p>;
  }
  const today = pktToday();
  const notice = ok ? "Written again from today's numbers." : error ? ERRORS[error] ?? ERRORS.failed : "";
  let entry: Awaited<ReturnType<typeof briefingFor>> | null = null;
  let failure = "";
  if (!anthropicConfigured()) failure = ERRORS.key;
  else {
    try {
      entry = await briefingFor(today);
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      failure = ERRORS[code === "no-orders" ? "orders" : code === "changed" ? "changed" : "failed"];
    }
  }
  const generated = entry
    ? new Date(entry.generated_at).toLocaleString("en-PK", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "";

  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground">
        Written from yesterday&apos;s numbers, the first time it is opened each day, then kept. Meta and inventory are not part of it yet unless they are connected.
      </p>
      {notice ? <p className={`mt-4 rounded-md px-3 py-2 text-sm ${ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{notice}</p> : null}
      {failure ? <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">{failure}</p> : null}
      {entry ? (
        <article className={`${CARD} mt-4 text-sm leading-relaxed`}>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            Numbers for {dateLabel(addDay(today, -1))} · written {generated} PKT
          </p>
          <div className="mt-3 space-y-3">
            {briefingBlocks(entry.text).map((block, i) => {
              if (block.kind === "h1") return <h2 key={i} className="text-lg font-semibold"><Inline text={block.text} /></h2>;
              if (block.kind === "h2") return <h3 key={i} className="text-base font-medium"><Inline text={block.text} /></h3>;
              if (block.kind === "li") return <p key={i} className="pl-4"><span aria-hidden>• </span><Inline text={block.text} /></p>;
              return <p key={i}><Inline text={block.text} /></p>;
            })}
          </div>
        </article>
      ) : null}
      {anthropicConfigured() ? (
        <form action={regenerateBriefing} className="mt-4">
          <Button type="submit" variant="outline" size="sm">Write it again</Button>
        </form>
      ) : null}
    </>
  );
}
