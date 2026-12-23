"use client";

import { Info } from "@/components/info";
import { LoadingStatus } from "@/components/loading/loading-status";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";

// Asks the assistant about one department. The question and answer live in this component only; nothing is saved.
export function AskPanel({ dept, examples }: { dept: "finance" | "planning"; examples: string[] }) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function ask(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = question.trim();
    if (!text || busy) return;
    setBusy(true);
    setError("");
    setAnswer("");
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ dept, message: text }),
      });
      const body = (await res.json().catch(() => ({}))) as { answer?: string; error?: string };
      if (res.ok && body.answer) setAnswer(body.answer);
      else setError(body.error || "The assistant did not answer. Try again in a moment.");
    } catch {
      setError("The assistant did not answer. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-8">
      <Card>
        <CardContent>
          <h2 className="text-sm font-medium">Ask the assistant{" "}<Info>It answers from the numbers on this screen, up to the moment you ask. Nothing you type or get back is saved.</Info></h2>
          <form onSubmit={ask} className="mt-3 space-y-2">
            <Textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              maxLength={1500}
              placeholder="Ask a question about these numbers"
              rows={3}
              className="field-sizing-fixed"
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" disabled={busy || !question.trim()}>
                {busy ? "Asking…" : "Ask"}
              </Button>
              {examples.map((item) => (
                <Button
                  key={item}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setQuestion(item)}
                  className="h-auto shrink justify-start py-1 text-left text-xs font-normal whitespace-normal text-muted-foreground"
                >
                  {item}
                </Button>
              ))}
            </div>
          </form>
          {busy ? <LoadingStatus kind="work" text="Reading the numbers and writing an answer…" className="mt-3" /> : null}
          {error ? <p className="mt-3 text-sm">{error}</p> : null}
          {answer ? <p className="mt-3 whitespace-pre-wrap text-sm">{answer}</p> : null}
        </CardContent>
      </Card>
    </section>
  );
}
