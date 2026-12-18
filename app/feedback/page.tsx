import { FEEDBACK_KINDS, FEEDBACK_MESSAGES, FEEDBACK_STATUSES } from "@/lib/constants";
import type { Feedback } from "@/lib/types";
import { Shell } from "@/components/shell";
import { LinkTabs } from "@/components/link-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { answerFeedbackAction, sendFeedbackAction } from "@/lib/actions/feedback";
import { requireUser } from "@/lib/session";
import { listFeedback, monthOf, readsAllFeedback } from "@/lib/services/feedback";
import { userMessage } from "@/lib/services/errors";
import { cn } from "@/lib/utils";
import { FeedbackVoice } from "@/components/feedback-voice";
import { FeedbackShots } from "@/components/feedback-shots";

export const dynamic = "force-dynamic";

const KIND = Object.fromEntries(FEEDBACK_KINDS.map((k) => [k.key, k.label]));
const STATUS = Object.fromEntries(FEEDBACK_STATUSES.map((s) => [s.key, s.label]));
const OPEN = new Set(["new", "seen", "doing"]);

function when(iso: string) {
  return new Date(Date.parse(iso) + 5 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");
}

function StatusBadge({ status }: { status: Feedback["status"] }) {
  const variant = status === "new" ? "default" : status === "done" ? "secondary" : status === "no" ? "destructive" : "outline";
  return <Badge variant={variant}>{STATUS[status]}</Badge>;
}

// Feedback: every login can say what is wrong, ask for something, or ask a question, and sees the answers to their own.
// Admins (the Users screen) see everyone's, newest first, and answer each one.
export default async function FeedbackPage({ searchParams }: { searchParams: Promise<{ from?: string; ok?: string; e?: string; show?: string }> }) {
  const email = await requireUser();
  const sp = await searchParams;
  const admin = readsAllFeedback(email);
  const show = admin && sp.show === "mine" ? "mine" : admin && sp.show === "closed" ? "closed" : admin ? "open" : "mine";
  const from = String(sp.from || "").startsWith("/") && !String(sp.from).startsWith("/feedback") ? String(sp.from).slice(0, 200) : "";

  let rows: Feedback[] = [];
  let readError = "";
  try {
    rows = await listFeedback(email, admin && show !== "mine");
  } catch (e) {
    readError = userMessage(e, "Feedback could not be read.");
  }
  const listed = show === "open" ? rows.filter((r) => OPEN.has(r.status)) : show === "closed" ? rows.filter((r) => !OPEN.has(r.status)) : rows;
  const message = FEEDBACK_MESSAGES[sp.ok || sp.e || ""];
  const openCount = admin && show !== "mine" ? rows.filter((r) => OPEN.has(r.status)).length : 0;

  return (
    <Shell title="Feedback" email={email} info={<>Tell the team about any problem with the app or how it works, what you need, or ask a question. Type it, or record a voice note in any language and it is written out in English. Add screenshots to show what you see. {admin ? "You see everyone's feedback and answer it here." : "You see your own feedback here, with the answer when it comes."}</>}>
      {message ? <p className={cn("rounded-md px-3 py-2 text-sm", message[0] ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700")}>{message[1]}</p> : null}

      <Card className="mt-4 max-w-3xl">
        <CardHeader>
          <CardTitle className="text-base">Send feedback</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={sendFeedbackAction} className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="fb-kind">What is it?</Label>
                <NativeSelect id="fb-kind" name="kind" required defaultValue="">
                  <NativeSelectOption value="" disabled>Pick one</NativeSelectOption>
                  {FEEDBACK_KINDS.map((k) => <NativeSelectOption key={k.key} value={k.key}>{k.label}</NativeSelectOption>)}
                </NativeSelect>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="fb-page">Which page (optional)</Label>
                <Input id="fb-page" name="page" defaultValue={from} maxLength={200} placeholder="/outlets/audit" />
              </div>
            </div>
            <input type="hidden" name="voice" id="fb-voice" defaultValue="" />
            <FeedbackVoice target="fb-text" languageField="fb-voice" />
            <div className="grid gap-1.5">
              <Label htmlFor="fb-text">Tell us (or record a voice note above)</Label>
              <Textarea id="fb-text" name="text" required minLength={5} maxLength={2000} rows={5} placeholder="What happened, what you expected, or what you need" />
            </div>
            <FeedbackShots name="shots" />
            <Button type="submit" className="w-fit">Send</Button>
          </form>
        </CardContent>
      </Card>

      {admin ? (
        <LinkTabs
          label="Which feedback"
          className="mt-8"
          items={[
            { href: "/feedback", label: `Open${show !== "mine" ? ` (${openCount})` : ""}`, current: show === "open" },
            { href: "/feedback?show=closed", label: "Done or declined", current: show === "closed" },
            { href: "/feedback?show=mine", label: "Mine", current: show === "mine" },
          ]}
        />
      ) : (
        <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Your feedback</h2>
      )}

      {readError ? <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">Feedback could not be read. Nothing is lost; reload in a minute. ({readError.slice(0, 160)})</p> : null}
      {!readError && listed.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">{show === "open" ? "Nothing open." : "Nothing here yet."}</p> : null}

      <ul className="mt-3 grid max-w-3xl gap-3">
        {listed.map((f) => (
          <li key={f.id}>
            <Card size="sm">
              <CardContent className="grid gap-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={f.status} />
                  <span className="font-medium">{KIND[f.kind]}</span>
                  <span className="text-muted-foreground">· {when(f.at)}{admin && show !== "mine" ? ` · ${f.name}` : ""}{f.page ? ` · ${f.page}` : ""}{f.voice ? ` · voice note${f.voice !== "English" ? `, ${f.voice}` : ""}` : ""}</span>
                </div>
                <p className="whitespace-pre-wrap">{f.text}</p>
                {f.shots?.length ? (
                  <div className="flex flex-wrap gap-2">
                    {f.shots.map((p, i) => {
                      const src = `/api/feedback/shot?p=${encodeURIComponent(p)}`;
                      return (
                        <a key={p} href={src} target="_blank" rel="noreferrer" title="Open full size">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={src} alt={`Screenshot ${i + 1}`} loading="lazy" className="h-28 w-auto rounded-md border object-cover hover:opacity-90" />
                        </a>
                      );
                    })}
                  </div>
                ) : null}
                {f.reply && !(admin && show !== "mine") ? (
                  <p className="rounded-md bg-muted px-3 py-2 whitespace-pre-wrap"><span className="font-medium">Reply:</span> {f.reply}</p>
                ) : null}
                {admin && show !== "mine" ? (
                  <form action={answerFeedbackAction} className="grid gap-2 border-t pt-2 sm:grid-cols-[12rem_1fr_auto] sm:items-start">
                    <input type="hidden" name="month" value={monthOf(f)} />
                    <input type="hidden" name="id" value={f.id} />
                    <input type="hidden" name="back" value={show === "open" ? "" : show} />
                    <NativeSelect name="status" defaultValue={f.status} aria-label="Status">
                      {FEEDBACK_STATUSES.map((s) => <NativeSelectOption key={s.key} value={s.key}>{s.label}</NativeSelectOption>)}
                    </NativeSelect>
                    <Textarea name="reply" defaultValue={f.reply || ""} maxLength={1000} rows={2} placeholder="Reply (the sender sees it)" />
                    <Button type="submit" size="sm" variant="outline">Save</Button>
                  </form>
                ) : null}
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    </Shell>
  );
}
