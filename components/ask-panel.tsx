"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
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
    <section className="mt-8 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4">
      <h2 className="text-sm font-medium">Ask the assistant</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        It answers from the numbers on this screen, up to the moment you ask. Nothing you type or get back is saved.
      </p>
      <form onSubmit={ask} className="mt-3 space-y-2">
        <Textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={1500}
          placeholder="Ask a question about these numbers"
          rows={3}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={busy || !question.trim()}>
            {busy ? "Asking…" : "Ask"}
          </Button>
          {examples.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setQuestion(item)}
              className="rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
            >
              {item}
            </button>
          ))}
        </div>
      </form>
      {error ? <p className="mt-3 text-sm">{error}</p> : null}
      {answer ? <p className="mt-3 whitespace-pre-wrap text-sm">{answer}</p> : null}
    </section>
  );
}
