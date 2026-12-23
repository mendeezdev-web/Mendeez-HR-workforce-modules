"use client";
// The stock count form, kept on the phone while it is typed (bug doc tab 77). A refused or failed submit brings the page
// back and React clears the form, so every number typed was lost and the count had to be done again. Each number is
// kept in this browser's storage as it is typed and put back whenever the form is cleared or the page opens again, and
// a card left blank is caught here, before anything is sent. The draft is per shop, day and step (count or recount);
// drafts of other days are dropped when the form opens.
import { useEffect, useRef, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";

const PREFIX = "mz-count|";

type Field = HTMLInputElement;

function fieldsOf(form: HTMLFormElement): Field[] {
  return Array.from(form.querySelectorAll<Field>('input[name^="n|"], input[name^="s|"]'));
}

function readDraft(key: string): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(key);
    const doc = raw ? JSON.parse(raw) : null;
    return doc && typeof doc === "object" ? (doc as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** The cards with a blank box: a card of sizes needs every size, any other card its one number. */
function blankCards(form: HTMLFormElement): Field[] {
  const byCard = new Map<string, Field[]>();
  for (const f of fieldsOf(form)) {
    const id = f.name.split("|")[1];
    byCard.set(id, [...(byCard.get(id) || []), f]);
  }
  const out: Field[] = [];
  for (const list of byCard.values()) {
    const blank = list.find((f) => f.value.trim() === "");
    if (blank) out.push(blank);
  }
  return out;
}

export function CountDraftForm({
  action,
  store,
  date,
  step,
  className,
  children,
}: {
  action: (formData: FormData) => Promise<void>;
  store: string;
  date: string;
  step: string;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLFormElement>(null);
  const [blank, setBlank] = useState(0);
  const key = `${PREFIX}${store}|${date}|${step}`;

  useEffect(() => {
    const form = ref.current;
    if (!form) return;
    try {
      const mine = `${PREFIX}${store}|`;
      for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(mine) && !k.startsWith(`${mine}${date}|`)) window.localStorage.removeItem(k);
      }
    } catch {
      /* storage blocked: the form still works, without the kept copy */
    }
    const restore = () => {
      const draft = readDraft(key);
      for (const f of fieldsOf(form)) if (f.value === "" && draft[f.name] != null) f.value = draft[f.name];
    };
    const save = () => {
      const draft: Record<string, string> = {};
      for (const f of fieldsOf(form)) if (f.value.trim() !== "") draft[f.name] = f.value.trim();
      try {
        window.localStorage.setItem(key, JSON.stringify(draft));
      } catch {
        /* storage full or blocked */
      }
    };
    // React clears the form after its action: put the numbers back once the clearing is done
    const onReset = () => window.setTimeout(restore, 0);
    restore();
    form.addEventListener("input", save);
    form.addEventListener("reset", onReset);
    return () => {
      form.removeEventListener("input", save);
      form.removeEventListener("reset", onReset);
    };
  }, [key, store, date]);

  return (
    <form
      ref={ref}
      action={action}
      className={className}
      onSubmit={(e) => {
        const left = blankCards(e.currentTarget);
        setBlank(left.length);
        if (left.length) {
          e.preventDefault();
          left[0].focus();
          left[0].scrollIntoView({ block: "center", behavior: "smooth" });
        }
      }}
    >
      {blank ? (
        <Alert variant="error" className="col-span-full">
          <AlertDescription className="text-inherit">
            {blank === 1 ? "1 card still has" : `${blank} cards still have`} a blank box. Fill it in (type 0 if there are none), then submit again. Nothing you typed is lost.
          </AlertDescription>
        </Alert>
      ) : null}
      {children}
    </form>
  );
}
