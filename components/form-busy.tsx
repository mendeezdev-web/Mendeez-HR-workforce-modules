"use client";

import { useEffect } from "react";
import { useFormStatus } from "react-dom";

/**
 * The loading mark inside a submit button. While the form it sits in is being saved it renders a small spinner, and
 * the styles in globals.css dim the button and stop a second press. Buttons from components/ui/button get it on
 * their own when they are type="submit"; a plain <button type="submit"> puts <FormBusy /> after its label.
 */
export function FormBusy() {
  const { pending } = useFormStatus();
  return pending ? <span data-busy="" aria-hidden /> : null;
}

/** How long a pressed button keeps its spinner when the page does not change (a file download, a new tab). */
const NATIVE_BUSY_MS = 8000;

/**
 * Loading for forms the browser sends itself (Search, Find, Filter, Show: plain GET forms). React never reports those
 * as pending, so this marks the pressed button until the next page arrives. It also remembers which button was
 * pressed, so a form with two buttons spins only the one that was used. Mounted once in the root layout.
 */
export function SubmitWatcher() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const clear = () => {
      clearTimeout(timer);
      document.querySelectorAll("[data-loading]").forEach((el) => el.removeAttribute("data-loading"));
    };
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target instanceof HTMLFormElement ? e.target : null;
      const button =
        e.submitter ?? form?.querySelector<HTMLElement>('button[type="submit"], button:not([type]), input[type="submit"]');
      document.querySelectorAll("[data-pressed]").forEach((el) => el.removeAttribute("data-pressed"));
      if (!button) return;
      button.setAttribute("data-pressed", "");
      // Wait one tick: by then React has cancelled the submits it handles itself (server actions, onSubmit handlers),
      // and the browser has already collected the form values, so marking the button cannot drop its value.
      setTimeout(() => {
        if (e.defaultPrevented || form?.target === "_blank") return;
        clear();
        button.setAttribute("data-loading", "");
        timer = setTimeout(clear, NATIVE_BUSY_MS);
      }, 0);
    };
    document.addEventListener("submit", onSubmit);
    window.addEventListener("pageshow", clear);
    return () => {
      document.removeEventListener("submit", onSubmit);
      window.removeEventListener("pageshow", clear);
      clearTimeout(timer);
    };
  }, []);
  return null;
}
