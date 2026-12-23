"use client";

import { STUDIO_CAMERAS, STUDIO_FREE_VIDEO_URL, STUDIO_MOVES, STUDIO_VIDEO_MODELS } from "@/lib/constants";
import type { StudioClip, StudioClipStatus } from "@/lib/types";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Chips, Field } from "@/components/studio/ui";
import { Input } from "@/components/ui/input";
import { clipAction } from "@/lib/actions/studio";
import { fileUrl } from "@/components/studio/image";
import { clipPrompt } from "@/lib/services/studio-prompt";

/** How often the screen asks where a clip stands while it is being made. */
const CHECK_MS = 8000;

const WAITING: Record<Exclude<StudioClipStatus, "done" | "failed">, string> = {
  queued: "Waiting in the video service's queue…",
  running: "The video service is making the clip. This takes a few minutes…",
  saving: "Saving the finished clip…",
};

export type ClipSettings = { model: string; seconds: number; resolution: string };

/** What a clip is expected to cost, from the model's list price. The service's own price is used when it is asked for. */
export function clipPrice(s: ClipSettings): number {
  const model = STUDIO_VIDEO_MODELS.find((m) => m.key === s.model);
  return model ? model.usdPerSecond * s.seconds * (s.resolution === "480p" ? 0.5 : 1) : 0;
}

/** Step 3 for one frame: turn its chosen picture into a moving clip, and the clips already made. */
export function ClipPanel({ frameId, frameNo, title, clips, settings, blocked, pictureHref }: { frameId: string; frameNo: number; title: string; clips: StudioClip[]; settings: ClipSettings; /** Why a clip cannot be made now, or "". */ blocked: string; /** Download address of the picture the clip starts from. */ pictureHref: string }) {
  const router = useRouter();
  const [movement, setMovement] = useState<string>(STUDIO_MOVES[0].key);
  const [camera, setCamera] = useState<string>(STUDIO_CAMERAS[0].key);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [seen, setSeen] = useState<Record<string, StudioClipStatus>>({});
  const [copied, setCopied] = useState(false);

  const statusOf = (c: StudioClip) => seen[c.id] ?? c.status;
  const pending = clips.filter((c) => c.status !== "done" && c.status !== "failed").map((c) => c.id).join(",");

  // While a clip is being made, ask where it stands every few seconds. When it ends, reload the page data to show it.
  useEffect(() => {
    if (!pending) return;
    let stopped = false;
    const timer = setInterval(async () => {
      for (const id of pending.split(",")) {
        try {
          const res = await fetch(`/api/creative/clip?id=${id}`, { credentials: "same-origin", cache: "no-store" });
          const body = (await res.json()) as { ok?: boolean; status?: StudioClipStatus };
          if (stopped || !body.ok || !body.status) continue;
          setSeen((s) => (s[id] === body.status ? s : { ...s, [id]: body.status! }));
          if (body.status === "done" || body.status === "failed") router.refresh();
        } catch {
          // A missed check is fine: the next one asks again.
        }
      }
    }, CHECK_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [pending, router]);

  async function make() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/creative/clip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ frame: frameId, ...settings, movement, camera, note }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !body.ok) setError(body.error || "The clip could not be started. Try again.");
      else router.refresh();
    } catch {
      setError("The clip could not be started. Try again.");
    } finally {
      setBusy(false);
    }
  }

  /** Copies the same words the dashboard would send, for making the clip in another tool. */
  async function copyDirection() {
    try {
      await navigator.clipboard.writeText(clipPrompt(movement, camera, note));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError("The direction could not be copied. Allow clipboard access and try again.");
    }
  }

  async function remove(id: string) {
    if (!window.confirm("Delete this clip?")) return;
    const done = await clipAction(id, "remove").catch(() => ({ ok: false as const, error: "That did not work. Try again." }));
    if (!done.ok) setError(done.error);
    router.refresh();
  }

  const base = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "video";
  const price = clipPrice(settings);

  return (
    <div className="grid gap-3">
      <div>
        <p className="font-heading font-medium">Clip</p>
        <p className="text-xs text-muted-foreground">A few seconds of video that starts from the picture in use. Pick how the model and the camera move.</p>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="grid content-start gap-1.5">
          <p className="text-sm leading-none font-medium">Model movement</p>
          <Chips label="Model movement" options={STUDIO_MOVES} value={movement} onPick={setMovement} />
        </div>
        <div className="grid content-start gap-1.5">
          <p className="text-sm leading-none font-medium">Camera movement</p>
          <Chips label="Camera movement" options={STUDIO_CAMERAS} value={camera} onPick={setCamera} />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <Field id={`${frameId}-clip-note`} label="Anything else (optional)">
          <Input id={`${frameId}-clip-note`} value={note} maxLength={400} placeholder="Wind in the fabric, people passing behind" onChange={(e) => setNote(e.target.value)} />
        </Field>
        <Button disabled={busy || !!blocked} onClick={() => void make()}>
          {busy ? <LoaderCircle className="animate-spin" aria-hidden /> : null}
          {busy ? "Starting…" : `Make clip${price && !blocked ? ` (about $${price.toFixed(2)})` : ""}`}
        </Button>
      </div>
      {blocked ? <p className="text-xs text-muted-foreground">{blocked}</p> : null}
      {error ? <p className="text-destructive" role="alert">{error}</p> : null}

      <div className="grid gap-2 rounded-lg bg-muted/60 p-3 text-xs">
        <p>
          <span className="font-medium">Free way, outside the dashboard.</span>{" "}
          <span className="text-muted-foreground">Download the picture, open Google Flow, start a video from the picture and paste the direction. The clip stays on your computer.</span>
        </p>
        <div className="flex flex-wrap gap-2">
          <a className={buttonVariants({ variant: "outline", size: "xs" })} href={pictureHref}>1. Download picture</a>
          <Button variant="outline" size="xs" onClick={() => void copyDirection()}>{copied ? "Copied" : "2. Copy direction"}</Button>
          <a className={buttonVariants({ variant: "outline", size: "xs" })} href={STUDIO_FREE_VIDEO_URL} target="_blank" rel="noreferrer">3. Open Google Flow</a>
        </div>
      </div>

      {clips.length ? (
        <ul className="flex flex-wrap gap-4">
          {clips.map((c, n) => {
            const status = statusOf(c);
            const what = [STUDIO_MOVES.find((m) => m.key === c.movement)?.label, STUDIO_CAMERAS.find((x) => x.key === c.camera)?.label, `${c.seconds} s`].filter(Boolean).join(" · ");
            return (
              <li key={c.id} className="grid w-56 content-start gap-1 text-xs">
                {status === "done" && c.path ? (
                  <video src={fileUrl(c.path)} poster={fileUrl(c.take_path)} controls loop muted playsInline preload="none" className="w-full rounded-md bg-black" />
                ) : (
                  <div className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={fileUrl(c.take_path)} alt="" loading="lazy" className="w-full rounded-md bg-muted opacity-50" />
                    {/* a light passes over the picture while the clip is on its way */}
                    {status !== "failed" ? <div className="skeleton absolute inset-0 rounded-md" aria-hidden /> : null}
                    <p className={`absolute inset-x-2 bottom-2 flex items-start gap-1.5 rounded-md bg-background/90 p-2 ${status === "failed" ? "text-destructive" : ""}`} role="status">
                      {status !== "failed" ? <LoaderCircle className="mt-0.5 size-3 shrink-0 animate-spin" aria-hidden /> : null}
                      {status === "failed" ? c.error || "The clip could not be made." : status === "done" ? "Saving the finished clip…" : WAITING[status]}
                    </p>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={status === "done" ? "secondary" : status === "failed" ? "destructive" : "outline"}>Clip {n + 1}{status === "done" ? "" : status === "failed" ? " failed" : " in progress"}</Badge>
                </div>
                <p className="text-muted-foreground">{what}</p>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {status === "done" && c.path ? <a className={buttonVariants({ variant: "link", size: "xs", className: "h-auto p-0" })} href={fileUrl(c.path, `${base}-frame-${String(frameNo).padStart(2, "0")}-clip-${n + 1}.mp4`)}>Download</a> : null}
                  {status === "done" || status === "failed" ? <Button variant="link" size="xs" className="h-auto p-0 text-muted-foreground" onClick={() => void remove(c.id)}>Delete</Button> : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
