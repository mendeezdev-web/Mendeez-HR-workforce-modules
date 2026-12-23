"use client";

import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";

/**
 * A studio picture that shows a loading tile until the file has arrived, and a "try again" tile when it fails.
 * Give it `key={src}` so a changed picture starts loading afresh: without that the browser keeps showing the old
 * picture until the new one is in, which looks as if nothing changed.
 */
export function Picture({ src, alt, className, frameClassName, lazy = false }: { src: string; alt: string; className?: string; /** Size of the tile while the picture is loading or failed. */ frameClassName?: string; lazy?: boolean }) {
  const [state, setState] = useState<"loading" | "ok" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  return (
    <span className={cn("relative block overflow-hidden rounded-[inherit]", state !== "ok" && frameClassName)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        key={attempt}
        // A picture already in the browser's store can finish before this screen listens for it.
        ref={(el) => {
          if (el?.complete && el.naturalWidth > 0) setState("ok");
        }}
        src={src}
        alt={alt}
        loading={lazy ? "lazy" : undefined}
        onLoad={() => setState("ok")}
        onError={() => setState("failed")}
        className={cn(className, state !== "ok" && "absolute inset-0 opacity-0")}
      />
      {state === "loading" ? (
        <span className="absolute inset-0 grid animate-pulse place-items-center bg-muted" role="status" aria-label="Loading the picture">
          <LoaderCircle className="size-5 animate-spin text-muted-foreground" aria-hidden />
        </span>
      ) : null}
      {state === "failed" ? (
        <Button
          type="button"
          variant="ghost"
          className="absolute inset-0 grid h-full w-full place-items-center rounded-[inherit] border-0 bg-muted p-2 text-center text-xs font-normal whitespace-normal text-muted-foreground underline hover:bg-muted hover:text-muted-foreground"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setState("loading");
            setAttempt((n) => n + 1);
          }}
        >
          Did not load. Press to try again.
        </Button>
      ) : null}
    </span>
  );
}
