"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

// Long text that starts collapsed to a few lines, with a "Read more" / "Show less" toggle.
// Short text (fits in the collapsed height) shows no toggle at all.
export function ReadMore({ text, lines = 3, className = "" }: { text: string; lines?: number; className?: string }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  const long = text.length > lines * 110;
  return (
    <div className={className}>
      <p className={open || !long ? "whitespace-pre-line" : "whitespace-pre-line line-clamp-3"} style={!open && long ? { WebkitLineClamp: lines } : undefined}>
        {text}
      </p>
      {long ? (
        <Button type="button" variant="link" onClick={() => setOpen((v) => !v)} className="mt-1 h-auto border-0 p-0 text-xs font-medium underline underline-offset-2">
          {open ? "Show less" : "Read more"}
        </Button>
      ) : null}
    </div>
  );
}
