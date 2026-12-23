import { Info } from "@/components/info";
import { BRIEFING_ERRORS } from "@/lib/constants";
import { regenerateBriefing } from "@/lib/actions/marketing-briefing";
import { geminiConfigured } from "@/lib/api/gemini";
import { canOpen } from "@/lib/access";
import { briefingBlocks, dateLabel, splitBold } from "@/lib/marketing/briefing-rules";
import { briefingFor } from "@/lib/live/marketing-briefing";
import { addDay } from "@/lib/marketing/pulse-rules";
import { pktToday } from "@/lib/services/dates";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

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
    return (
      <Card className="mt-4">
        <CardContent>
          <p>The briefing is not open to this login.</p>
        </CardContent>
      </Card>
    );
  }
  const today = pktToday();
  const notice = ok ? "Written again from today's numbers." : error ? BRIEFING_ERRORS[error] ?? BRIEFING_ERRORS.failed : "";
  let entry: Awaited<ReturnType<typeof briefingFor>> | null = null;
  let failure = "";
  if (!geminiConfigured()) failure = BRIEFING_ERRORS.key;
  else {
    try {
      entry = await briefingFor(today);
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      failure = BRIEFING_ERRORS[code === "no-orders" ? "orders" : code === "changed" ? "changed" : "failed"];
    }
  }
  const generated = entry
    ? new Date(entry.generated_at).toLocaleString("en-PK", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "";

  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground"><Info label="How this works">Written from yesterday&apos;s numbers, the first time it is opened each day, then kept. Meta and inventory are not part of it yet unless they are connected.</Info></p>
      {notice ? (
        <Alert variant={ok ? "success" : "error"} className="mt-4">
          <AlertDescription className="text-inherit">{notice}</AlertDescription>
        </Alert>
      ) : null}
      {failure ? (
        <Card className="mt-4">
          <CardContent>
            <p>{failure}</p>
          </CardContent>
        </Card>
      ) : null}
      {entry ? (
        <article className="mt-4">
          <Card>
            <CardContent className="leading-relaxed">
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
            </CardContent>
          </Card>
        </article>
      ) : null}
      {geminiConfigured() ? (
        <form action={regenerateBriefing} className="mt-4">
          <Button type="submit" variant="outline" size="sm">Write it again</Button>
        </form>
      ) : null}
    </>
  );
}
