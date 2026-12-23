import { useEffect, useRef, useState } from "react";

// React resets a `<form action>` once it has saved. A native box goes back to how it was drawn, but Base UI keeps its
// own state, so it would show one thing while the form sends another. Put `ref` on the control (or what holds it) and
// `round` in its key: it is then drawn again after its form is reset.
export function useRedrawOnReset<T extends Element>() {
  const ref = useRef<T>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    // on the document, so a box tied to a form with form= is covered too
    const onReset = (e: Event) => {
      const input = ref.current instanceof HTMLInputElement ? ref.current : ref.current?.querySelector("input");
      // "reset" fires before the fields are cleared, so draw again just after
      if (input && input.form === e.target) setTimeout(() => setRound((n) => n + 1), 0);
    };
    document.addEventListener("reset", onReset);
    return () => document.removeEventListener("reset", onReset);
  }, []);
  return [ref, round] as const;
}
