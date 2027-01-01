"use client";

import { useFormStatus } from "react-dom";

const TRANSCRIPT = "The agents are reading the transcript: one writes the summary, one finds what has to be done, one picks who it is for, one checks it against what was said. This can take a minute or two. Keep this page open.";

/** Says what is going on while the agents work, which takes longer than any other save. Sits inside the form. */
export function AgentsBusy({ text = TRANSCRIPT }: { text?: string }) {
  const { pending } = useFormStatus();
  if (!pending) return null;
  return (
    <p role="status" className="text-sm text-muted-foreground">
      {text}
    </p>
  );
}
