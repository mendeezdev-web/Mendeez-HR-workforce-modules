"use client";

import { STUDIO_BACKGROUND_IDEAS, STUDIO_BLANK_SHAPES, STUDIO_FRAMES_MAX, STUDIO_POSE_IDEAS, STUDIO_QUALITIES, STUDIO_VIDEO_MODELS, STUDIO_VIDEO_RESOLUTIONS, STUDIO_VIDEO_SECONDS } from "@/lib/constants";
import type { StudioAd, StudioFrame, StudioFrameSettings, StudioModel, StudioProduct, StudioQuality, StudioUsage, StudioVideoState } from "@/lib/types";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Check, ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react";
import { LoadingStatus } from "@/components/loading/loading-status";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Chips, Field } from "@/components/studio/ui";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { addBlankFrame, findProducts, frameAction, saveFrame } from "@/lib/actions/studio";
import { ClipPanel, clipPrice } from "@/components/studio/clip-panel";
import { fileUrl, generate, outfitSrc, toJpeg, upload } from "@/components/studio/image";
import { Picture } from "@/components/studio/picture";
import { PhotoAd } from "@/components/studio/photo-ad";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/** A text-sized action inside a card: a shadcn link button without its padding. */
const TEXT_LINK = "h-auto p-0";
/** One step of the frame buttons under the video, in seconds (a frame of a 30 fps video). */
const STEP_S = 1 / 30;
/** The small tags over a storyboard picture. */
const TAG = "h-auto rounded border-0 px-1 py-0 text-[10px] font-normal";

function fromFrame(f: StudioFrame): StudioFrameSettings {
  return { model_id: f.model_id, outfit_url: f.outfit_url, outfit_title: f.outfit_title, direction: f.direction, background: f.background };
}

function fileName(title: string, n: number, path: string) {
  const base = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "video";
  return `${base}-frame-${String(n).padStart(2, "0")}.${path.split(".").pop()}`;
}

/** Step 1: the reference video plays from this computer; each grabbed frame is saved to the storyboard. */
function Grabber({ projectId, full, onAdded }: { projectId: string; full: boolean; onAdded: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const videoPicker = useRef<HTMLInputElement>(null);
  const picturePicker = useRef<HTMLInputElement>(null);
  const [src, setSrc] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [shape, setShape] = useState<string>(STUDIO_BLANK_SHAPES[0].key);

  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);

  async function save(work: () => Promise<string>) {
    setBusy(true);
    setMessage("Saving…");
    try {
      setMessage(await work());
      onAdded();
    } catch (e) {
      setMessage(e instanceof Error && e.message !== "no picture" ? e.message : "Play the video until a picture shows, then grab again.");
    } finally {
      setBusy(false);
    }
  }

  function grab() {
    const v = video.current;
    if (!v) return;
    v.pause();
    void save(async () => {
      const jpeg = await toJpeg(v);
      await upload(`kind=frame&project=${projectId}&w=${jpeg.width}&h=${jpeg.height}`, jpeg.blob);
      return `Frame at ${v.currentTime.toFixed(1)} s saved.`;
    });
  }

  function addPictures(files: FileList | null) {
    const list = Array.from(files || []);
    if (!list.length) return;
    void save(async () => {
      for (const file of list) {
        const jpeg = await toJpeg(file);
        await upload(`kind=frame&project=${projectId}&w=${jpeg.width}&h=${jpeg.height}`, jpeg.blob);
      }
      return list.length === 1 ? "Picture added." : `${list.length} pictures added.`;
    });
  }

  function addBlank() {
    void save(async () => {
      const done = await addBlankFrame(projectId, shape);
      if (!done.ok) throw new Error(done.error);
      return "Frame added. Pick a model and an outfit below, or describe the picture.";
    });
  }

  function step(by: number) {
    const v = video.current;
    if (!v) return;
    v.pause();
    v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + by));
  }

  return (
    <Card className="mt-3">
      <CardHeader>
        <CardTitle>1. Frames</CardTitle>
        <CardDescription>Grab frames from a reference video, add pictures, or let the AI create a shot with no reference. A video plays from this computer; only the frames you grab are saved.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant={src ? "outline" : "default"} onClick={() => videoPicker.current?.click()}>
          {src ? "Open another video" : "Open reference video"}
        </Button>
        <Button size="sm" variant="outline" disabled={busy || full} onClick={() => picturePicker.current?.click()}>
          Add pictures instead
        </Button>
        <Input
          ref={videoPicker}
          type="file"
          accept="video/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              setSrc(URL.createObjectURL(file));
              setMessage("");
            }
            e.target.value = "";
          }}
        />
        <Input ref={picturePicker} type="file" accept="image/*" multiple hidden onChange={(e) => { addPictures(e.target.files); e.target.value = ""; }} />
        <span className="flex items-center gap-1.5 rounded-lg border p-1">
          <NativeSelect size="sm" aria-label="Shape of the picture made without a reference" value={shape} onChange={(e) => setShape(e.target.value)}>
            {STUDIO_BLANK_SHAPES.map((s) => (
              <NativeSelectOption key={s.key} value={s.key}>{s.label}</NativeSelectOption>
            ))}
          </NativeSelect>
          <Button size="sm" variant="outline" disabled={busy || full} onClick={addBlank}>Create without a reference</Button>
        </span>
        {full ? <span className="text-muted-foreground">This ad has {STUDIO_FRAMES_MAX} frames, the most it keeps.</span> : null}
      </div>
      {src ? (
        <div>
          <video
            ref={video}
            src={src}
            controls
            muted
            playsInline
            className="max-h-[60vh] max-w-full rounded-md bg-black"
            onError={() => setMessage("This browser cannot play that file. Save it as MP4 (H.264) and open it again.")}
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => step(-STEP_S)}>Back one frame</Button>
            <Button size="sm" variant="outline" onClick={() => step(STEP_S)}>Forward one frame</Button>
            <Button size="sm" disabled={busy || full} onClick={grab}>Grab this frame</Button>
          </div>
        </div>
      ) : null}
      {message ? (
        <p className="flex items-center gap-1.5 text-muted-foreground" role="status">
          {busy ? <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden /> : null}
          {message}
        </p>
      ) : null}
      </CardContent>
    </Card>
  );
}

/** Pick the outfit from the website's products. */
function ProductPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (url: string, title: string) => void }) {
  const [term, setTerm] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [products, setProducts] = useState<StudioProduct[]>([]);

  async function search() {
    setBusy(true);
    setNote("");
    try {
      const found = await findProducts(term);
      if (!found.ok) setNote(found.error);
      else {
        setProducts(found.products);
        if (!found.products.length) setNote(term.trim().length < 2 ? "Type at least 2 letters." : "No product with pictures matches that.");
      }
    } catch {
      setNote("Shopify did not answer. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Pick the outfit</DialogTitle>
          <DialogDescription>Search the website products, then press the picture that shows the garment best. A plain front view works best.</DialogDescription>
        </DialogHeader>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void search(); }}>
          <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Product name or code" autoFocus />
          <Button type="submit" disabled={busy}>{busy ? "Searching…" : "Search"}</Button>
        </form>
        {busy ? <LoadingStatus kind="work" text="Searching the website products…" /> : null}
        {note ? <p className="text-muted-foreground" role="status">{note}</p> : null}
        <ul className="grid gap-4">
          {products.map((p) => (
            <li key={p.title + p.images[0]}>
              <p className="font-medium">{p.title}</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {p.images.map((url) => (
                  <Button key={url} type="button" variant="ghost" onClick={() => onPick(url, p.title)} className="h-auto rounded-md border-0 p-0 ring-1 ring-foreground/10 hover:bg-transparent hover:ring-2 hover:ring-foreground/40" aria-label={`Use this picture of ${p.title}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`${url}${url.includes("?") ? "&" : "?"}width=240`} alt="" loading="lazy" className="h-32 w-24 rounded-md bg-muted object-cover" />
                  </Button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

/** How long a picture has been in the making. A picture usually takes about a minute. */
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(since);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.round((now - since) / 1000));
  return <p className="text-xs text-muted-foreground tabular-nums">{seconds} s. It usually takes about a minute.</p>;
}

export function FrameStudio({ projectId, title, frames, models, usage, video, ads }: { projectId: string; title: string; frames: StudioFrame[]; models: StudioModel[]; usage: StudioUsage; video: StudioVideoState; /** The photo ads saved for this entry. */ ads: StudioAd[] }) {
  const router = useRouter();
  const [quality, setQuality] = useState<StudioQuality>("fast");
  const [edits, setEdits] = useState<Record<string, StudioFrameSettings>>({});
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pickFor, setPickFor] = useState("");
  /** The frame being worked on. Empty means the first one. */
  const [sel, setSel] = useState("");
  /** When each frame's picture was asked for, to show how long it has been. */
  const [started, setStarted] = useState<Record<string, number>>({});
  const workspace = useRef<HTMLDivElement>(null);
  /** True from an action finishing until the page shows its result, so the old picture is never shown as if it were new. */
  const [refreshing, startRefresh] = useTransition();
  /** The frame whose result the page is being reloaded for. */
  const [waitFor, setWaitFor] = useState("");
  const refresh = (frameId = "") => {
    setWaitFor(frameId);
    startRefresh(() => router.refresh());
  };
  const videoModels = STUDIO_VIDEO_MODELS.filter((m) => video?.models.includes(m.key));
  const [clip, setClip] = useState<{ model: string; seconds: number; resolution: string }>({ model: videoModels[0]?.key ?? "", seconds: 5, resolution: "720p" });
  const clipModel = videoModels.find((m) => m.key === clip.model);
  const videoLeft = video ? video.limitUsd - video.spentUsd : 0;
  /** Why no clip can be made now, for every frame alike. */
  const clipBlocked = !video
    ? "Clips are not set up yet: run scripts/sql/creative-studio-clips.sql once in the Supabase SQL editor."
    : !clipModel
      ? "No video service is connected. Add HIGGSFIELD_API_KEY (or ARK_API_KEY for Seedance direct) to the app's settings."
      : clipPrice(clip) > videoLeft
        ? `This month's video limit of $${video.limitUsd} is used up ($${video.spentUsd.toFixed(2)} spent).`
        : "";
  const [allNote, setAllNote] = useState("");
  const outfitPicker = useRef<HTMLInputElement>(null);
  const outfitFor = useRef("");
  const anyBusy = Object.values(busy).some(Boolean);

  const current = (f: StudioFrame) => edits[f.id] ?? fromFrame(f);
  /** Enough is picked to make the picture. A frame without a reference can also start from words alone. */
  const ready = (s: StudioFrameSettings, f: StudioFrame) => !!(s.model_id || s.outfit_url || (!f.ref_path && (s.background.trim() || s.direction.trim())));
  const mark = (id: string, label: string) => setBusy((b) => ({ ...b, [id]: label }));
  const fail = (id: string, text: string) => setErrors((e) => ({ ...e, [id]: text }));

  /** Changes what is picked for a frame. `keep` also saves it now (pickers save at once, typed text saves when the field is left). */
  function change(f: StudioFrame, patch: Partial<StudioFrameSettings>, keep = false) {
    const next = { ...current(f), ...patch };
    setEdits((e) => ({ ...e, [f.id]: next }));
    if (keep) void persist(f.id, next);
  }

  async function persist(id: string, settings: StudioFrameSettings) {
    const done = await saveFrame(id, settings).catch(() => ({ ok: false as const, error: "That could not be saved. Try again." }));
    fail(id, done.ok ? "" : done.error);
  }

  async function act(f: StudioFrame, label: string, what: Parameters<typeof frameAction>[1], arg = "") {
    mark(f.id, label);
    setStarted((t) => ({ ...t, [f.id]: 0 }));
    fail(f.id, "");
    try {
      const done = await frameAction(f.id, what, arg);
      if (!done.ok) fail(f.id, done.error);
      refresh(f.id);
    } catch {
      fail(f.id, "That did not work. Try again.");
    } finally {
      mark(f.id, "");
    }
  }

  async function make(f: StudioFrame): Promise<boolean> {
    mark(f.id, "Making the picture…");
    setStarted((t) => ({ ...t, [f.id]: Date.now() }));
    fail(f.id, "");
    try {
      await generate({ kind: "take", frame: f.id, quality, ...current(f) });
      refresh(f.id);
      return true;
    } catch (e) {
      fail(f.id, e instanceof Error ? e.message : "The picture could not be made. Try again.");
      setStarted((t) => ({ ...t, [f.id]: 0 }));
      return false;
    } finally {
      mark(f.id, "");
    }
  }

  async function makeMissing() {
    const todo = frames.filter((f) => f.takes.length === 0 && ready(current(f), f));
    if (!todo.length) {
      setAllNote("Nothing to make: every frame has a picture, or has no model and outfit picked yet.");
      return;
    }
    let made = 0;
    for (const [i, f] of todo.entries()) {
      setAllNote(`Making picture ${i + 1} of ${todo.length}…`);
      setSel(f.id);
      if (await make(f)) made++;
    }
    setAllNote(made === todo.length ? `${made} ${made === 1 ? "picture" : "pictures"} made.` : `${made} of ${todo.length} made. The frames that failed say why.`);
  }

  async function giveToAll(f: StudioFrame) {
    const s = current(f);
    mark(f.id, "Saving…");
    try {
      const done = await saveFrame(f.id, s, true);
      if (!done.ok) fail(f.id, done.error);
      else {
        setEdits((e) => Object.fromEntries(frames.map((x) => [x.id, { ...(e[x.id] ?? fromFrame(x)), model_id: s.model_id, outfit_url: s.outfit_url, outfit_title: s.outfit_title }])));
        refresh(f.id);
      }
    } catch {
      fail(f.id, "That could not be saved. Try again.");
    } finally {
      mark(f.id, "");
    }
  }

  async function uploadOutfit(files: FileList | null) {
    const file = files?.[0];
    const f = frames.find((x) => x.id === outfitFor.current);
    if (!file || !f) return;
    mark(f.id, "Saving the outfit photo…");
    fail(f.id, "");
    try {
      const jpeg = await toJpeg(file);
      const saved = await upload(`kind=outfit&frame=${f.id}`, jpeg.blob);
      change(f, { outfit_url: saved.path || "", outfit_title: file.name.replace(/\.[^.]+$/, "").slice(0, 80) }, true);
    } catch (e) {
      fail(f.id, e instanceof Error ? e.message : "The photo could not be saved. Try again.");
    } finally {
      mark(f.id, "");
    }
  }

  function downloadChosen() {
    const list = frames.flatMap((f, i) => {
      const take = f.takes.find((t) => t.id === f.chosen_take);
      return take ? [{ href: fileUrl(take.path, fileName(title, i + 1, take.path)) }] : [];
    });
    list.forEach((item, i) => {
      setTimeout(() => {
        const a = document.createElement("a");
        a.href = item.href;
        a.download = "";
        document.body.appendChild(a);
        a.click();
        a.remove();
      }, i * 400);
    });
  }

  const pickFrame = frames.find((f) => f.id === pickFor);
  const chosenCount = frames.filter((f) => f.takes.some((t) => t.id === f.chosen_take)).length;
  const hasPicture = (f: StudioFrame) => f.takes.length > 0;
  const hasClip = (f: StudioFrame) => (video?.clips ?? []).some((c) => c.frame_id === f.id && c.status === "done");
  const pictureCount = frames.filter(hasPicture).length;
  const clipCount = frames.filter(hasClip).length;
  const selected = frames.find((f) => f.id === sel) ?? frames[0];
  const selIndex = selected ? frames.indexOf(selected) : -1;
  const selectedId = selected?.id ?? "";

  // Left and right arrow keys move between frames, unless the person is typing or using the reference video.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (target?.closest("input, textarea, select, video, [role=dialog]")) return;
      const at = frames.findIndex((f) => f.id === selectedId);
      const next = frames[at + (e.key === "ArrowLeft" ? -1 : 1)];
      if (next) setSel(next.id);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [frames, selectedId]);

  /** The frame to work on next, and what to do there. */
  const todoPicture = frames.find((f) => !hasPicture(f));
  const todoClip = !clipBlocked ? frames.find((f) => !hasClip(f)) : undefined;
  const next = !frames.length
    ? { text: "Start by adding the first frame below: from a reference video, from a picture, or with no reference.", frame: undefined }
    : todoPicture
      ? { text: `Next: make the picture for frame ${frames.indexOf(todoPicture) + 1}.`, frame: todoPicture }
      : todoClip
        ? { text: `Next: make the clip for frame ${frames.indexOf(todoClip) + 1}.`, frame: todoClip }
        : { text: clipBlocked ? "Every frame has its picture. Make the photo ad or the clip under each frame." : "Every frame has a picture and a clip. Download the photo ads and the clips.", frame: undefined };
  const steps = [
    { label: "Frames", value: `${frames.length}`, done: frames.length > 0 },
    { label: "Pictures", value: `${pictureCount} of ${frames.length}`, done: frames.length > 0 && pictureCount === frames.length },
    { label: "Clips", value: `${clipCount} of ${frames.length}`, done: frames.length > 0 && clipCount === frames.length },
  ];

  return (
    <>
      <Card size="sm" className="mt-3">
        <CardContent className="grid gap-3">
          <ol className="grid grid-cols-3 gap-2">
            {steps.map((step, n) => (
              <li key={step.label} className={`rounded-lg border p-2.5 ${step.done ? "border-transparent bg-muted" : ""}`}>
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className={`grid size-4 place-items-center rounded-full text-[10px] font-medium ${step.done ? "bg-foreground text-background" : "border"}`}>{step.done ? <Check className="size-3" aria-hidden /> : n + 1}</span>
                  {step.label}
                  {step.done ? <span className="sr-only">done</span> : null}
                </p>
                <p className="mt-0.5 font-heading text-lg font-medium tabular-nums">{step.value}</p>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <p role="status">{next.text}</p>
            {next.frame && next.frame.id !== selectedId ? (
              <Button size="sm" variant="outline" onClick={() => { setSel(next.frame.id); workspace.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>
                Go to frame {frames.indexOf(next.frame) + 1}
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Grabber projectId={projectId} full={frames.length >= STUDIO_FRAMES_MAX} onAdded={() => refresh()} />

      <section className="mt-6 text-sm">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="font-heading text-base font-medium">2. New pictures</h2>
          <div className="flex flex-wrap items-end gap-2">
            <Field id="studio-quality" label="AI quality">
              <NativeSelect id="studio-quality" value={quality} onChange={(e) => setQuality(e.target.value as StudioQuality)}>
                {STUDIO_QUALITIES.map((q) => (
                  <NativeSelectOption key={q.key} value={q.key}>{q.label}</NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Button variant="outline" disabled={anyBusy || frames.length === 0} onClick={() => void makeMissing()}>Make all missing</Button>
            <Button variant="outline" disabled={chosenCount === 0} onClick={downloadChosen}>Download chosen ({chosenCount})</Button>
          </div>
        </div>
        <p className="mt-1 text-muted-foreground">
          AI pictures this month: {usage.used} of {usage.limit}. A new model and a new outfit together use two, and up to four when a try has to be repeated.{allNote ? ` ${allNote}` : ""}
        </p>
        {models.length === 0 ? <p className="mt-1 text-muted-foreground">There are no models yet. Add them under Creative, Models, then pick one here.</p> : null}

        {frames.length === 0 ? (
          <p className="mt-3 text-muted-foreground">No frames yet. Add the first one above.</p>
        ) : (
          <>
            <ol className="mt-3 flex gap-2 overflow-x-auto p-1" aria-label="Storyboard">
              {frames.map((f, i) => {
                const take = f.takes.find((t) => t.id === f.chosen_take) ?? f.takes[f.takes.length - 1];
                const on = f.id === selectedId;
                return (
                  <li key={f.id} className="shrink-0">
                    <Button
                      type="button"
                      variant="ghost"
                      aria-current={on ? "true" : undefined}
                      aria-label={`Frame ${i + 1}${take ? ", has a picture" : ", no picture yet"}${hasClip(f) ? ", has a clip" : ""}`}
                      onClick={() => setSel(f.id)}
                      className={`relative block h-auto w-20 overflow-hidden rounded-lg border-0 p-0 font-normal whitespace-normal transition-shadow hover:bg-transparent focus-visible:ring-2 focus-visible:ring-ring ${on ? "ring-2 ring-foreground" : "ring-1 ring-foreground/10 hover:ring-foreground/40"}`}
                    >
                      {take || f.ref_path ? (
                        <Picture key={take ? take.path : f.ref_path} src={fileUrl(take ? take.path : f.ref_path)} alt="" lazy frameClassName="h-28 w-20" className={`h-28 w-20 bg-muted object-cover ${take ? "" : "opacity-60 grayscale"}`} />
                      ) : (
                        <span className="grid h-28 w-20 place-items-center bg-muted text-[10px] text-muted-foreground">No reference</span>
                      )}
                      <Badge variant="secondary" className={`${TAG} absolute top-1 left-1 bg-background/90 font-medium text-foreground tabular-nums`}>{i + 1}</Badge>
                      {busy[f.id] || (refreshing && waitFor === f.id) ? (
                        <span className="absolute inset-0 grid place-items-center bg-background/60"><LoaderCircle className="size-5 animate-spin" aria-hidden /></span>
                      ) : null}
                      <span className="absolute inset-x-1 bottom-1 flex gap-1">
                        {errors[f.id] ? <Badge variant="secondary" className={`${TAG} bg-destructive text-white`}>Problem</Badge> : null}
                        {take ? <Badge variant="secondary" className={`${TAG} bg-background/90 text-foreground`}>Picture</Badge> : null}
                        {hasClip(f) ? <Badge variant="secondary" className={`${TAG} bg-foreground text-background`}>Clip</Badge> : null}
                      </span>
                    </Button>
                  </li>
                );
              })}
            </ol>
            <p className="mt-1 text-xs text-muted-foreground">Press a frame to work on it. The left and right arrow keys move between frames.</p>

            {selected ? (() => {
              const f = selected;
              const i = selIndex;
              const s = current(f);
              const chosen = f.takes.find((t) => t.id === f.chosen_take) ?? f.takes[f.takes.length - 1];
              const working = busy[f.id] || (refreshing && waitFor === f.id ? "Loading…" : "");
              const making = !!started[f.id] && !!working;
              return (
                <Card className="mt-3 scroll-mt-4" ref={workspace}>
                  <CardContent className="grid gap-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Button variant="outline" size="icon-sm" aria-label="Previous frame" disabled={i === 0} onClick={() => setSel(frames[i - 1].id)}><ChevronLeft aria-hidden /></Button>
                        <p className="font-heading text-base font-medium tabular-nums">Frame {i + 1} of {frames.length}</p>
                        <Button variant="outline" size="icon-sm" aria-label="Next frame" disabled={i === frames.length - 1} onClick={() => setSel(frames[i + 1].id)}><ChevronRight aria-hidden /></Button>
                      </div>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                        <Button variant="link" size="xs" className={TEXT_LINK} disabled={!!working || i === 0} onClick={() => void act(f, "Moving…", "up")}>Move earlier</Button>
                        <Button variant="link" size="xs" className={TEXT_LINK} disabled={!!working || i === frames.length - 1} onClick={() => void act(f, "Moving…", "down")}>Move later</Button>
                        <Button
                          variant="link"
                          size="xs"
                          className={`${TEXT_LINK} text-muted-foreground`}
                          disabled={!!working}
                          onClick={() => {
                            if (window.confirm(`Delete frame ${i + 1} and the pictures made for it?`)) void act(f, "Deleting…", "remove");
                          }}
                        >
                          Delete frame
                        </Button>
                      </div>
                    </div>

                    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
                      <div className="grid content-start gap-3">
                        <div className={`grid gap-3 ${f.ref_path ? "grid-cols-2" : ""}`}>
                          {f.ref_path ? (
                          <figure className="grid content-start gap-1">
                            <figcaption className="text-xs text-muted-foreground">Reference</figcaption>
                            <a href={fileUrl(f.ref_path)} target="_blank" rel="noreferrer">
                              <Picture key={f.ref_path} src={fileUrl(f.ref_path)} alt={`Reference for frame ${i + 1}`} frameClassName="min-h-64 rounded-lg" className="max-h-[26rem] w-full rounded-lg bg-muted object-contain" />
                            </a>
                          </figure>
                          ) : null}
                          <figure className="grid content-start gap-1">
                            <figcaption className="text-xs text-muted-foreground">New picture</figcaption>
                            {making ? (
                              <div className="skeleton grid min-h-48 place-items-center rounded-lg p-4 text-center" role="status">
                                <div className="relative z-10 grid justify-items-center gap-2">
                                  <LoaderCircle className="size-6 animate-spin" aria-hidden />
                                  <p>{working.startsWith("Making") ? "Making the picture…" : "Picture made. Loading it…"}</p>
                                  {working.startsWith("Making") ? <Elapsed since={started[f.id]} /> : null}
                                </div>
                              </div>
                            ) : chosen ? (
                              <a href={fileUrl(chosen.path)} target="_blank" rel="noreferrer">
                                <Picture key={chosen.path} src={fileUrl(chosen.path)} alt={`New picture for frame ${i + 1}`} frameClassName="min-h-64 rounded-lg" className="max-h-[26rem] w-full rounded-lg bg-muted object-contain" />
                              </a>
                            ) : (
                              <div className="grid min-h-48 place-items-center rounded-lg border border-dashed p-4 text-center text-muted-foreground">{f.ref_path ? "Pick a model and an outfit, then press Make picture. It shows here." : "No reference: the AI composes this shot. Pick a model and an outfit, describe the place and pose, then press Make picture."}</div>
                            )}
                          </figure>
                        </div>
                        {chosen ? (
                          <>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {[chosen.model_name, chosen.outfit_title, chosen.quality === "best" ? "Best" : "Fast"].filter(Boolean).map((tag) => (
                                <Badge key={tag} variant="secondary" className="max-w-full truncate">{tag}</Badge>
                              ))}
                              <a className={buttonVariants({ variant: "link", size: "xs", className: `${TEXT_LINK} ml-2` })} href={fileUrl(chosen.path, fileName(title, i + 1, chosen.path))}>Download</a>
                              <Button
                                variant="link"
                                size="xs"
                                className={`${TEXT_LINK} ml-2 text-muted-foreground`}
                                disabled={!!working}
                                onClick={() => {
                                  if (window.confirm("Delete this picture?")) void act(f, "Deleting…", "remove-take", chosen.id);
                                }}
                              >
                                Delete picture
                              </Button>
                            </div>
                            {f.takes.length > 1 ? (
                              <div>
                                <p className="text-xs text-muted-foreground">All {f.takes.length} tries. Press one to use it.</p>
                                <div className="mt-1 flex flex-wrap gap-2">
                                  {f.takes.map((t, n) => (
                                    <Button key={t.id} type="button" variant="ghost" disabled={!!working} aria-pressed={t.id === chosen.id} aria-label={`Use picture ${n + 1}`} onClick={() => void act(f, "Saving…", "choose", t.id)} className={`h-auto rounded-md border-0 p-0 hover:bg-transparent disabled:opacity-100 ${t.id === chosen.id ? "ring-2 ring-foreground" : "ring-1 ring-foreground/10 hover:ring-foreground/40"}`}>
                                      <Picture key={t.path} src={fileUrl(t.path)} alt="" lazy frameClassName="h-20 w-14" className="h-20 w-14 rounded-md bg-muted object-cover" />
                                    </Button>
                                  ))}
                                </div>
                              </div>
                            ) : null}
                          </>
                        ) : null}
                      </div>

                      <div className="grid content-start gap-4">
                        <div className="grid gap-1.5">
                          <p className="text-sm leading-none font-medium">Model</p>
                          <div role="group" aria-label="Model" className="flex flex-wrap gap-1.5">
                            {[{ id: "", name: "Keep the person", image: "", usable: true }, ...models.map((m) => ({ id: m.id, name: m.name, image: m.images[0] ?? "", usable: m.images.length > 0 }))].map((m) => {
                              const on = (s.model_id || "") === m.id;
                              return (
                                <Button
                                  key={m.id || "keep"}
                                  type="button"
                                  variant={on ? "default" : "outline"}
                                  size="xs"
                                  disabled={!m.usable}
                                  aria-pressed={on}
                                  title={m.usable ? undefined : "This model has no picture yet. Add one under Creative, Models."}
                                  onClick={() => change(f, { model_id: m.id || null }, true)}
                                  // a model with no picture stays hoverable, so the reason in its title can still be read
                                  className={`h-auto shrink gap-1.5 rounded-full py-1 pr-3 font-normal whitespace-normal disabled:pointer-events-auto ${m.image ? "pl-1" : "pl-3"}`}
                                >
                                  {m.image ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={fileUrl(m.image)} alt="" className="size-7 rounded-full bg-muted object-cover" />
                                  ) : null}
                                  {m.name}{m.usable ? "" : " (no picture yet)"}
                                </Button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid gap-1.5">
                          <p className="text-sm leading-none font-medium">Outfit</p>
                          <div className="flex items-center gap-3">
                            {s.outfit_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={outfitSrc(s.outfit_url)} alt="" className="h-20 w-16 shrink-0 rounded-md bg-muted object-cover" />
                            ) : null}
                            <div className="grid min-w-0 gap-1.5">
                              <p className={s.outfit_url ? "truncate" : "text-muted-foreground"}>{s.outfit_url ? s.outfit_title || "Uploaded photo" : "Keep the clothes in the frame"}</p>
                              <div className="flex flex-wrap gap-1.5">
                                <Button variant="outline" size="xs" onClick={() => setPickFor(f.id)}>Pick from website</Button>
                                <Button variant="outline" size="xs" disabled={!!working} onClick={() => { outfitFor.current = f.id; outfitPicker.current?.click(); }}>Upload photo</Button>
                                {s.outfit_url ? <Button variant="ghost" size="xs" onClick={() => change(f, { outfit_url: "", outfit_title: "" }, true)}>Clear</Button> : null}
                              </div>
                            </div>
                          </div>
                        </div>

                        <Field id={`${f.id}-background`} label="Background">
                          <Input id={`${f.id}-background`} value={s.background} maxLength={300} placeholder={f.ref_path ? "Empty keeps the same background" : "Empty lets the AI choose the place"} onChange={(e) => change(f, { background: e.target.value })} onBlur={() => void persist(f.id, current(f))} />
                          <Chips label="Background ideas" options={STUDIO_BACKGROUND_IDEAS.map((idea) => ({ key: idea, label: idea }))} onPick={(idea) => change(f, { background: idea }, true)} />
                        </Field>
                        <Field id={`${f.id}-direction`} label="Pose and direction">
                          <Textarea id={`${f.id}-direction`} value={s.direction} maxLength={600} placeholder={f.ref_path ? "Empty keeps the exact pose" : "Describe the shot: full body, walking, looking at the camera"} onChange={(e) => change(f, { direction: e.target.value })} onBlur={() => void persist(f.id, current(f))} />
                          <Chips
                            label="Pose ideas"
                            options={STUDIO_POSE_IDEAS.map((idea) => ({ key: idea, label: idea }))}
                            onPick={(idea) => {
                              if (s.direction.includes(idea)) return;
                              change(f, { direction: (s.direction.trim() ? `${s.direction.trim().replace(/[,.]$/, "")}, ${idea}` : idea).slice(0, 600) }, true);
                            }}
                          />
                        </Field>

                        <div className="grid gap-2">
                          <Button size="lg" disabled={!!working || !ready(s, f)} onClick={() => void make(f)}>
                            {/* while a picture is being made the tile above already spins */}
                            {working && !making ? <LoaderCircle className="animate-spin" aria-hidden /> : null}
                            {working ? working : f.takes.length ? "Make again" : "Make picture"}
                          </Button>
                          {frames.length > 1 ? (
                            <Button variant="outline" disabled={!!working || !ready(s, f)} onClick={() => void giveToAll(f)}>Use this model and outfit for all frames</Button>
                          ) : null}
                        </div>
                        {!ready(s, f) ? <p className="text-xs text-muted-foreground">{f.ref_path ? "Pick a model or an outfit to make the picture." : "Pick a model or an outfit, or describe the picture, to make it."}</p> : null}
                        {errors[f.id] ? <p className="text-destructive" role="alert">{errors[f.id]}</p> : null}
                      </div>
                    </div>

                    {chosen ? (
                      <Tabs defaultValue="photo" className="gap-4">
                        <Separator />
                        <div className="flex flex-wrap items-center gap-3">
                          <p className="font-heading font-medium">3. Make the ad</p>
                          <TabsList>
                            <TabsTrigger value="photo" className="px-3">Photo ad</TabsTrigger>
                            <TabsTrigger value="video" className="px-3">Video clip</TabsTrigger>
                          </TabsList>
                        </div>
                        <TabsContent value="photo">
                          <PhotoAd key={chosen.path} frameId={f.id} saved={ads.filter((a) => a.frame_id === f.id)} src={fileUrl(chosen.path)} fileBase={fileName(title, i + 1, chosen.path).replace(/\.[^.]+$/, "")} product={chosen.outfit_title} />
                        </TabsContent>
                        <TabsContent value="video" className="grid gap-3">
                        {video && videoModels.length ? (
                          <Card size="sm" className="bg-muted/60 ring-0">
                          <CardContent className="flex flex-wrap items-end gap-x-4 gap-y-3">
                            <p className="self-center font-heading font-medium">Clip settings</p>
                            <Field id="clip-model" label="Video model">
                              <NativeSelect id="clip-model" value={clip.model} onChange={(e) => setClip((c) => ({ ...c, model: e.target.value }))}>
                                {videoModels.map((m) => (
                                  <NativeSelectOption key={m.key} value={m.key}>{m.label}</NativeSelectOption>
                                ))}
                              </NativeSelect>
                            </Field>
                            <Field id="clip-seconds" label="Length">
                              <NativeSelect id="clip-seconds" value={clip.seconds} onChange={(e) => setClip((c) => ({ ...c, seconds: Number(e.target.value) }))}>
                                {STUDIO_VIDEO_SECONDS.filter((n) => !clipModel || (n >= clipModel.minSeconds && n <= clipModel.maxSeconds)).map((n) => (
                                  <NativeSelectOption key={n} value={n}>{n} seconds</NativeSelectOption>
                                ))}
                              </NativeSelect>
                            </Field>
                            <Field id="clip-size" label="Size">
                              <NativeSelect id="clip-size" value={clip.resolution} onChange={(e) => setClip((c) => ({ ...c, resolution: e.target.value }))}>
                                {STUDIO_VIDEO_RESOLUTIONS.map((r) => (
                                  <NativeSelectOption key={r} value={r}>{r}</NativeSelectOption>
                                ))}
                              </NativeSelect>
                            </Field>
                            <Badge variant="secondary" className="self-center">Video this month: ${video.spentUsd.toFixed(2)} of ${video.limitUsd}</Badge>
                          </CardContent>
                          </Card>
                        ) : null}
                        <ClipPanel key={f.id} frameId={f.id} frameNo={i + 1} title={title} clips={(video?.clips ?? []).filter((c) => c.frame_id === f.id)} settings={clip} blocked={clipBlocked} pictureHref={fileUrl(chosen.path, fileName(title, i + 1, chosen.path))} />
                        </TabsContent>
                      </Tabs>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })() : null}
          </>
        )}
      </section>

      <Input ref={outfitPicker} type="file" accept="image/*" hidden onChange={(e) => { void uploadOutfit(e.target.files); e.target.value = ""; }} />
      <ProductPicker
        open={!!pickFrame}
        onClose={() => setPickFor("")}
        onPick={(url, name) => {
          if (pickFrame) change(pickFrame, { outfit_url: url, outfit_title: name }, true);
          setPickFor("");
        }}
      />
    </>
  );
}
