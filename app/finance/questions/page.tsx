import { QUESTION_ERRORS, QUESTION_ORDER } from "@/lib/constants";
import type { QuestionErrorCode, QuestionRow } from "@/lib/types";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { directory, requireModule } from "@/lib/access";
import { answerQuestion, askQuestion, withdrawQuestion } from "@/lib/actions/finance-questions";
import { questionView } from "@/lib/finance/questions";
import { listQuestions } from "@/lib/records/questions";
import { FinanceNav } from "../_nav";

export const dynamic = "force-dynamic";

const STATUS_CLASS: Record<string, string> = {
  answered: "text-emerald-700",
  open: "text-amber-700",
  sent: "text-amber-700",
  queued: "text-amber-700",
  failed: "text-red-700",
  blocked: "text-red-700",
  withdrawn: "text-muted-foreground",
};

const OK: Record<string, string> = { asked: "Question added.", answered: "Answer saved.", withdrawn: "Question withdrawn." };

// The questions register: questions to owners and the answers, kept against the question. Finance module only.
export default async function QuestionsPage({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string; q?: string }> }) {
  const email = await requireModule("finance");
  const q = await searchParams;
  let rows: QuestionRow[] | null = null;
  try {
    rows = await listQuestions();
  } catch {
    rows = null;
  }
  const sorted = (rows ?? []).slice().sort((a, b) => {
    const sa = QUESTION_ORDER[a.status] ?? 9;
    const sb = QUESTION_ORDER[b.status] ?? 9;
    return sa - sb || Number(a.id) - Number(b.id);
  });
  const count = (s: string) => sorted.filter((r) => r.status === s).length;
  const error = q.e && q.e in QUESTION_ERRORS ? QUESTION_ERRORS[q.e as QuestionErrorCode] : "";
  const people = directory().filter((p) => p.active && !p.shop);

  return (
    <Shell title="Finance: questions" email={email}>
      <FinanceNav active="questions" />
      <p className="mt-3 text-sm text-muted-foreground">
        Questions to the people who own a number, with their answers kept against the question. Earlier questions went out through Aisha on
        WhatsApp; here you add the question and record the answer, and nothing is sent.
        {rows ? ` ${sorted.length} questions: ${count("answered")} answered, ${count("open") + count("sent") + count("queued")} waiting, ${count("failed") + count("blocked")} not delivered.` : ""}
      </p>
      {q.ok && OK[q.ok] ? <p className="mt-3 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{OK[q.ok]}</p> : null}
      {error ? <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
      {!rows ? <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">The register could not be read from the database.</p> : null}

      {rows ? (
        <>
          <form id="ask" action={askQuestion} className="mt-4 grid gap-3 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10 sm:grid-cols-3">
            <p className="text-sm font-medium sm:col-span-3">Ask a question</p>
            <div className="grid gap-1">
              <Label htmlFor="q-to">To</Label>
              <NativeSelect id="q-to" name="to_email" required defaultValue="">
                <NativeSelectOption value="">Choose a person</NativeSelectOption>
                {people.map((p) => (
                  <NativeSelectOption key={p.email} value={p.email}>{p.name || p.email}</NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="q-topic">Topic</Label>
              <Input id="q-topic" name="topic" maxLength={80} placeholder="e.g. finance definitions" />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="q-context">Where it came from</Label>
              <Input id="q-context" name="context" maxLength={300} placeholder="screen, document or meeting" />
            </div>
            <div className="grid gap-1 sm:col-span-3">
              <Label htmlFor="q-text">Question</Label>
              <Textarea id="q-text" name="text" rows={3} minLength={10} maxLength={2000} required />
            </div>
            <div>
              <Button type="submit">Add question</Button>
            </div>
          </form>

          <div className="mt-4 grid gap-3">
            {sorted.map((r) => {
              const v = questionView(r.doc);
              const open = v.status !== "answered" && v.status !== "withdrawn";
              return (
                <section key={r.id} id={`q-${r.id}`} className={`rounded-xl bg-card p-4 text-card-foreground ring-1 ${q.q === r.id ? "ring-foreground/40" : "ring-foreground/10"}`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                    <p>
                      <span className="font-medium">Q{r.id}</span> to {v.to}
                      {v.topic ? <span className="text-muted-foreground"> · {v.topic}</span> : null}
                      {v.asked_by ? <span className="text-muted-foreground"> · asked by {v.asked_by}</span> : null}
                    </p>
                    <span className={`text-xs uppercase tracking-wide ${STATUS_CLASS[v.status] ?? ""}`}>{v.status}</span>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-sm">{v.text}</p>
                  {v.reason ? <p className="mt-1 text-xs text-red-700">{v.reason}</p> : null}
                  {v.sent ? <p className="mt-1 text-xs text-muted-foreground">Sent {v.sent.slice(0, 16).replace("T", " ")}</p> : null}
                  {v.answer ? (
                    <div className="mt-3 rounded-md bg-muted/50 p-3 text-sm">
                      <p className="whitespace-pre-wrap">{v.answer}</p>
                      {v.answered ? <p className="mt-1 text-xs text-muted-foreground">{v.answered}</p> : null}
                    </div>
                  ) : null}
                  {open ? (
                    <details className="mt-3 text-sm">
                      <summary className="cursor-pointer text-muted-foreground">Record the answer</summary>
                      <form action={answerQuestion} className="mt-2 grid gap-2">
                        <input type="hidden" name="id" value={r.id} />
                        <input type="hidden" name="version" value={String(r.version)} />
                        <Textarea name="answer" rows={3} maxLength={4000} required aria-label={`Answer to Q${r.id}`} />
                        <div className="flex gap-2">
                          <Button type="submit">Save answer</Button>
                        </div>
                      </form>
                      <form action={withdrawQuestion} className="mt-2">
                        <input type="hidden" name="id" value={r.id} />
                        <input type="hidden" name="version" value={String(r.version)} />
                        <Button type="submit" variant="outline">Withdraw question</Button>
                      </form>
                    </details>
                  ) : null}
                </section>
              );
            })}
          </div>
        </>
      ) : null}
    </Shell>
  );
}
