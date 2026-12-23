"use client";

import { useEffect } from "react";
import { useFormStatus } from "react-dom";
import { NAV_END, NAV_START } from "@/components/loading/events";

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
      // the top bar started for this press stops with it (a file download never changes the page)
      window.dispatchEvent(new Event(NAV_END));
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
        // Search, Filter and Show forms are a page change too: run the top bar for them.
        // (the attribute, not form.method: a field named "method" would hide the property)
        const method = e.submitter?.getAttribute("formmethod") || form?.getAttribute("method") || "get";
        if (method.toLowerCase() === "get") window.dispatchEvent(new CustomEvent(NAV_START));
      }, 0);
    };
    // Only a page brought back by Back or Forward: the first "pageshow" of a streaming page can arrive after the next
    // click, and would stop the bar for it.
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) clear();
    };
    document.addEventListener("submit", onSubmit);
    window.addEventListener("pageshow", onShow);
    return () => {
      document.removeEventListener("submit", onSubmit);
      window.removeEventListener("pageshow", onShow);
      clearTimeout(timer);
    };
  }, []);
  return null;
}
