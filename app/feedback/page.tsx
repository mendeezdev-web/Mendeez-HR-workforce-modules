import { FEEDBACK_KINDS, FEEDBACK_MESSAGES, FEEDBACK_STATUSES } from "@/lib/constants";
import type { Feedback, FeedbackKind } from "@/lib/types";
import Link from "next/link";
import { Bug, CircleHelp, Lightbulb, MessageSquare, Mic, Send, Workflow, type LucideIcon } from "lucide-react";
import { Shell } from "@/components/shell";
import { LinkTabs } from "@/components/link-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
const ICON: Record<FeedbackKind, LucideIcon> = { bug: Bug, flow: Workflow, idea: Lightbulb, question: CircleHelp, other: MessageSquare };
const TINT: Record<FeedbackKind, string> = {
  bug: "bg-red-500/15 text-red-600 dark:text-red-400",
  flow: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  idea: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  question: "bg-sky-500/15 text-sky-600 dark:text-sky-400",
  other: "bg-foreground/10 text-muted-foreground",
};

function when(iso: string) {
  const d = new Date(Date.parse(iso) + 5 * 3_600_000);
  const day = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return `${day}, ${d.toISOString().slice(11, 16)}`;
}

function StatusBadge({ status }: { status: Feedback["status"] }) {
  const variant = status === "new" ? "default" : status === "done" ? "secondary" : status === "no" ? "destructive" : "outline";
  return <Badge variant={variant} className="h-6 px-2.5 text-xs">{STATUS[status]}</Badge>;
}

function Tile({ label, value, detail, tone }: { label: string; value: number; detail: string; tone?: string }) {
  return (
    <Card>
      <CardContent>
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</p>
        <p className={cn("mt-1 text-3xl font-semibold tabular-nums", tone)}>{value}</p>
        <p className="mt-1 text-xs text-muted-foreground sm:text-sm">{detail}</p>
      </CardContent>
    </Card>
  );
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
    rows = await listFeedback(email, admin);
  } catch (e) {
    readError = userMessage(e, "Feedback could not be read.");
  }
  const me = email.toLowerCase();
  const mine = rows.filter((r) => r.email.toLowerCase() === me);
  const open = rows.filter((r) => OPEN.has(r.status));
  const listed = show === "open" ? open : show === "closed" ? rows.filter((r) => !OPEN.has(r.status)) : mine;
  const everyone = admin && show !== "mine";
  const message = FEEDBACK_MESSAGES[sp.ok || sp.e || ""];

  return (
    <Shell title="Feedback" email={email} info={<>Tell the team about any problem with the app or how it works, what you need, or ask a question. Type it, or record a voice note in any language and it is written out in English. Add screenshots to show what you see. {admin ? "You see everyone's feedback and answer it here." : "You see your own feedback here, with the answer when it comes."}</>}>
      {message ? (
        <p className={cn("rounded-lg px-4 py-3 text-sm font-medium", message[0] ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-red-500/15 text-red-700 dark:text-red-300")}>{message[1]}</p>
      ) : null}

      {admin && !readError ? (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <Tile label="Open" value={open.length} detail="New, seen or being worked on" />
          <Tile label="New" value={rows.filter((r) => r.status === "new").length} detail="Nobody has looked yet" tone={rows.some((r) => r.status === "new") ? "text-primary" : undefined} />
          <Tile label="Problems" value={open.filter((r) => r.kind === "bug" || r.kind === "flow").length} detail="Open: not working or confusing" tone={open.some((r) => r.kind === "bug") ? "text-red-600 dark:text-red-400" : undefined} />
          <Tile label="Closed" value={rows.length - open.length} detail="Done or declined, last 4 months" />
        </div>
      ) : null}

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,30rem)_minmax(0,1fr)]">
        <Card className="xl:sticky xl:top-4">
          <CardHeader>
            <CardTitle className="text-lg">Send feedback</CardTitle>
            <CardDescription>What went wrong, what was hard, or what you need. The team reads every one.</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={sendFeedbackAction} className="grid gap-5">
              <fieldset className="grid gap-2">
                <legend className="mb-2 text-sm font-medium">What is it?</legend>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {FEEDBACK_KINDS.map((k) => {
                    const Icon = ICON[k.key];
                    return (
                      <label
                        key={k.key}
                        className="flex cursor-pointer items-center gap-3 sm:last:odd:col-span-2 rounded-lg border bg-background px-3 py-3 text-sm transition-colors hover:bg-muted has-checked:border-primary has-checked:bg-primary/10 has-focus-visible:ring-2 has-focus-visible:ring-ring/50"
                      >
                        <input type="radio" name="kind" value={k.key} required className="sr-only" />
                        <span className={cn("grid size-8 flex-none place-items-center rounded-md", TINT[k.key])}><Icon className="size-4" /></span>
                        <span className="font-medium">{k.label}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div className="grid gap-2">
                <Label htmlFor="fb-text" className="text-sm">Tell us</Label>
                <input type="hidden" name="voice" id="fb-voice" defaultValue="" />
                <Textarea id="fb-text" name="text" required minLength={5} maxLength={2000} rows={6} className="min-h-36 text-base md:text-sm" placeholder="What happened, what you expected, or what you need" />
                <FeedbackVoice target="fb-text" languageField="fb-voice" />
              </div>

              <div className="grid gap-2">
                <Label className="text-sm">Screenshots (optional)</Label>
                <FeedbackShots name="shots" />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="fb-page" className="text-sm">Which page (optional)</Label>
                <Input id="fb-page" name="page" defaultValue={from} maxLength={200} placeholder="/outlets/audit" className="h-10" />
              </div>

              <Button type="submit" className="h-11 w-full text-base"><Send /> Send feedback</Button>
            </form>
          </CardContent>
        </Card>

        <section className="min-w-0">
          {admin ? (
            <LinkTabs
              label="Which feedback"
              className="mt-0"
              items={[
                { href: "/feedback", label: `Open (${open.length})`, current: show === "open" },
                { href: "/feedback?show=closed", label: `Done or declined (${rows.length - open.length})`, current: show === "closed" },
                { href: "/feedback?show=mine", label: `Mine (${mine.length})`, current: show === "mine" },
              ]}
            />
          ) : (
            <h2 className="text-lg font-semibold">Your feedback</h2>
          )}

          {readError ? <p className="mt-4 rounded-lg bg-red-500/15 px-4 py-3 text-sm text-red-700 dark:text-red-300">Feedback could not be read. Nothing is lost; reload in a minute. ({readError.slice(0, 160)})</p> : null}
          {!readError && listed.length === 0 ? (
            <Card className="mt-4">
              <CardContent className="grid place-items-center gap-2 py-12 text-center">
                <MessageSquare className="size-8 text-muted-foreground" />
                <p className="font-medium">{show === "open" ? "Nothing open" : "Nothing here yet"}</p>
                <p className="text-sm text-muted-foreground">{show === "open" ? "New feedback from anyone shows up here." : "Feedback you send shows up here, with the team's reply."}</p>
              </CardContent>
            </Card>
          ) : null}

          <ul className="mt-4 grid gap-4">
            {listed.map((f) => {
              const Icon = ICON[f.kind] || MessageSquare;
              return (
                <li key={f.id}>
                  <Card>
                    <CardContent className="grid gap-4">
                      <div className="flex items-start gap-3">
                        <span className={cn("grid size-10 flex-none place-items-center rounded-lg", TINT[f.kind])}><Icon className="size-5" /></span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-base font-semibold">{KIND[f.kind]}</span>
                            <StatusBadge status={f.status} />
                            {f.voice ? <Badge variant="outline" className="h-6 px-2.5 text-xs"><Mic /> Voice{f.voice !== "English" ? `, ${f.voice}` : ""}</Badge> : null}
                          </div>
                          <p className="mt-0.5 text-sm text-muted-foreground">
                            {everyone ? <span className="font-medium text-foreground">{f.name}</span> : null}
                            {everyone ? " · " : ""}
                            {when(f.at)}
                            {f.page ? <> · {/^\/(?!\/)/.test(f.page) ? <Link href={f.page} className="underline underline-offset-2 hover:text-foreground">{f.page}</Link> : f.page}</> : null}
                          </p>
                        </div>
                      </div>

                      <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{f.text}</p>

                      {f.shots?.length ? (
                        <div className="flex flex-wrap gap-3">
                          {f.shots.map((p, i) => {
                            const src = `/api/feedback/shot?p=${encodeURIComponent(p)}`;
                            return (
                              <a key={p} href={src} target="_blank" rel="noreferrer" title="Open full size" className="overflow-hidden rounded-lg ring-1 ring-foreground/10 transition hover:ring-foreground/30">
                                {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route, already shrunk */}
                                <img src={src} alt={`Screenshot ${i + 1}`} loading="lazy" className="h-44 w-auto max-w-full object-cover" />
                              </a>
                            );
                          })}
                        </div>
                      ) : null}

                      {f.reply && !everyone ? (
                        <div className="rounded-lg border-l-4 border-primary bg-muted/60 px-4 py-3">
                          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Reply from the team{f.reply_at ? ` · ${when(f.reply_at)}` : ""}</p>
                          <p className="mt-1 text-[15px] leading-relaxed whitespace-pre-wrap">{f.reply}</p>
                        </div>
                      ) : null}

                      {everyone ? (
                        <form action={answerFeedbackAction} className="-mx-4 -mb-4 grid gap-3 border-t bg-muted/40 px-4 py-4 sm:grid-cols-[13rem_1fr_auto] sm:items-start">
                          <input type="hidden" name="month" value={monthOf(f)} />
                          <input type="hidden" name="id" value={f.id} />
                          <input type="hidden" name="back" value={show === "open" ? "" : show} />
                          <NativeSelect name="status" defaultValue={f.status} aria-label="Status" className="h-10 w-full">
                            {FEEDBACK_STATUSES.map((s) => <NativeSelectOption key={s.key} value={s.key}>{s.label}</NativeSelectOption>)}
                          </NativeSelect>
                          <Textarea name="reply" defaultValue={f.reply || ""} maxLength={1000} rows={2} placeholder="Reply (the sender sees it)" className="bg-background" />
                          <Button type="submit" className="h-10 px-5">Save</Button>
                        </form>
                      ) : null}
                    </CardContent>
                  </Card>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </Shell>
  );
}
