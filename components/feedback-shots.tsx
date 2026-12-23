"use client";
// Screenshots on Feedback: pick pictures, or paste one (Ctrl+V / a phone's paste). Each is shrunk here to a JPEG of at
// most SIDE pixels and uploaded at once (app/api/feedback/shot); the form then sends only the stored paths, in the
// hidden input `name`. React resets the form after it is sent, and the list empties with it.
import { FEEDBACK_SHOTS_MAX } from "@/lib/constants";
import { useEffect, useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadingStatus } from "@/components/loading/loading-status";

type Shot = { key: string; preview: string; path: string };

const SIDE = 1600;

async function shrink(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), "image/jpeg", 0.82));
}

export function FeedbackShots({ name }: { name: string }) {
  const [shots, setShots] = useState<Shot[]>([]);
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  // kept in step by hand (not from render): slots used, uploaded or still uploading, and uploads in flight
  const count = useRef(0);
  const adding = useRef(0);

  async function add(files: Blob[]) {
    setError("");
    const room = FEEDBACK_SHOTS_MAX - count.current;
    const take = files.filter((f) => f.type.startsWith("image/")).slice(0, Math.max(0, room));
    if (files.length && !take.length) {
      setError(room <= 0 ? `At most ${FEEDBACK_SHOTS_MAX} screenshots.` : "That is not a picture.");
      return;
    }
    if (take.length < files.length && room > 0) setError(`Only ${FEEDBACK_SHOTS_MAX} screenshots fit; the rest were left out.`);
    count.current += take.length;
    adding.current += take.length;
    setBusy((n) => n + take.length);
    await Promise.all(
      take.map(async (file) => {
        try {
          const jpeg = await shrink(file);
          const res = await fetch("/api/feedback/shot", { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: jpeg });
          const out = (await res.json().catch(() => ({}))) as { ok?: boolean; path?: string; error?: string };
          if (!res.ok || !out.ok || !out.path) throw new Error(out.error || "The screenshot could not be added. Try again.");
          const path = out.path;
          setShots((list) => [...list, { key: path, preview: URL.createObjectURL(jpeg), path }]);
        } catch (e) {
          count.current -= 1;
          setError(e instanceof Error && e.message !== "encode" && e.message !== "no canvas" ? e.message : "That picture could not be read.");
        } finally {
          adding.current -= 1;
          setBusy((n) => n - 1);
        }
      }),
    );
  }

  function remove(key: string) {
    count.current -= 1;
    setShots((list) => {
      const gone = list.find((s) => s.key === key);
      if (gone) URL.revokeObjectURL(gone.preview);
      return list.filter((s) => s.key !== key);
    });
  }

  // Paste anywhere on the page; empty the list when the form is reset after sending.
  useEffect(() => {
    const form = box.current?.closest("form");
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith("image/"));
      if (!files.length) return;
      e.preventDefault();
      void add(files);
    };
    const onReset = () => {
      count.current = adding.current;
      setShots((list) => {
        list.forEach((s) => URL.revokeObjectURL(s.preview));
        return [];
      });
      setError("");
    };
    // a screenshot still uploading would be left out of the feedback: wait for it
    const onSubmit = (e: SubmitEvent) => {
      if (!adding.current) return;
      e.preventDefault();
      setError("Wait a moment: a screenshot is still being added.");
    };
    document.addEventListener("paste", onPaste);
    form?.addEventListener("reset", onReset);
    form?.addEventListener("submit", onSubmit);
    return () => {
      document.removeEventListener("paste", onPaste);
      form?.removeEventListener("reset", onReset);
      form?.removeEventListener("submit", onSubmit);
    };
  }, []);

  const full = shots.length + busy >= FEEDBACK_SHOTS_MAX;

  return (
    <div ref={box} className="grid gap-2">
      <input type="hidden" name={name} value={shots.map((s) => s.path).join(",")} readOnly />
      <Input
        ref={picker}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = [...(e.target.files || [])];
          e.target.value = "";
          void add(files);
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" disabled={full} onClick={() => picker.current?.click()}>
          <ImagePlus /> Add screenshot
        </Button>
        {busy ? (
          <LoadingStatus kind="work" text="Adding…" />
        ) : (
          <span className="text-sm text-muted-foreground">Up to {FEEDBACK_SHOTS_MAX}. You can also paste one (Ctrl+V).</span>
        )}
      </div>
      {shots.length ? (
        <ul className="flex flex-wrap gap-2">
          {shots.map((s) => (
            <li key={s.key} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.preview} alt="Screenshot to send" className="h-24 w-auto rounded-lg border object-cover" />
              <Button
                type="button"
                size="icon-xs"
                onClick={() => remove(s.key)}
                aria-label="Remove screenshot"
                className="absolute -top-2 -right-2 size-5 rounded-full border-0 bg-foreground text-background hover:bg-foreground/80 hover:text-background"
              >
                <X className="size-3" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <p className="text-sm text-red-700 dark:text-red-400">{error}</p> : null}
    </div>
  );
}
