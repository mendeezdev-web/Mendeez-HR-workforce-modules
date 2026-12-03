"use client";

import { useEffect, useRef, useSyncExternalStore, type MouseEvent } from "react";
import { useFormStatus } from "react-dom";
import { LoaderCircle, LogIn } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";

/** Supabase emails one code per address per minute. "Resend code" waits this long so it is never pressed too early. */
const RESEND_WAIT_S = 60;

/**
 * `pending` turns true a few milliseconds after the submit, so a fast double click can send the form twice before the
 * button is disabled. This closes that gap: the first click that submits is let through, and later clicks are
 * cancelled until the request finishes.
 */
function useSubmitOnce(pending: boolean) {
  const submitted = useRef(false);
  useEffect(() => {
    if (!pending) submitted.current = false;
  }, [pending]);

  return (e: MouseEvent<HTMLElement>) => {
    if (submitted.current) e.preventDefault();
    // An invalid form (empty email) does not submit, so it must not take the one allowed submit.
    else if (e.currentTarget.closest("form")?.checkValidity()) submitted.current = true;
  };
}

export function LoginButton({ label = "Sign in", className }: { label?: string; className?: string }) {
  const { pending } = useFormStatus();
  const submitOnce = useSubmitOnce(pending);
  return (
    <Button type="submit" className={cn("h-10 w-full text-sm", className)} disabled={pending} onClick={submitOnce}>
      {pending ? <LoaderCircle className="animate-spin" /> : <LogIn />}
      {pending ? "Please wait" : label}
    </Button>
  );
}

// When the wait on "Resend code" ends, and which send it belongs to. This lives outside the component because the page
// rebuilds the button after a wrong code, and the wait must carry on rather than start again. Browser only.
const wait = { sent: "", until: 0 };

/** Seconds until "Resend code" opens. A new `sent` marker (a new code was sent) starts a fresh wait. */
function secondsLeft(sent: string) {
  if (wait.sent !== sent || !wait.until) {
    wait.sent = sent;
    wait.until = Date.now() + RESEND_WAIT_S * 1000;
  }
  return Math.max(0, Math.ceil((wait.until - Date.now()) / 1000));
}

function everyHalfSecond(tick: () => void) {
  const timer = setInterval(tick, 500);
  return () => clearInterval(timer);
}

/**
 * The "Resend code" link on the code screen. It counts down after each send and shows a spinner while it sends.
 * `sent` is the marker the login actions put in the URL for each code that is sent.
 */
export function ResendButton({ sent }: { sent: string }) {
  const { pending } = useFormStatus();
  const submitOnce = useSubmitOnce(pending);
  const left = useSyncExternalStore(
    everyHalfSecond,
    () => secondsLeft(sent),
    () => RESEND_WAIT_S,
  );

  const waiting = left > 0;
  return (
    <button
      type="submit"
      disabled={pending || waiting}
      onClick={submitOnce}
      className="inline-flex items-center gap-1.5 font-medium text-foreground tabular-nums underline underline-offset-4 hover:text-foreground/80 disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline"
    >
      {pending ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> : null}
      {pending ? "Sending" : waiting ? `Resend code in ${left}s` : "Resend code"}
    </button>
  );
}
