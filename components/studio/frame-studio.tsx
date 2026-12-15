"use client";

import { STUDIO_FRAMES_MAX, STUDIO_QUALITIES, STUDIO_VIDEO_MODELS, STUDIO_VIDEO_RESOLUTIONS, STUDIO_VIDEO_SECONDS } from "@/lib/constants";
import type { StudioFrame, StudioFrameSettings, StudioModel, StudioProduct, StudioQuality, StudioUsage, StudioVideoState } from "@/lib/types";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Field } from "@/components/studio/ui";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { findProducts, frameAction, saveFrame } from "@/lib/actions/studio";
import { ClipPanel, clipPrice } from "@/components/studio/clip-panel";
import { fileUrl, generate, outfitSrc, toJpeg, upload } from "@/components/studio/image";

/** A text-sized action inside a card: a shadcn link button without its padding. */
const TEXT_LINK = "h-auto p-0";
/** One step of the frame buttons under the video, in seconds (a frame of a 30 fps video). */
const STEP_S = 1 / 30;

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

  function step(by: number) {
    const v = video.current;
    if (!v) return;
    v.pause();
    v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + by));
  }

  return (
    <Card className="mt-3">
      <CardHeader>
        <CardTitle>1. Reference frames</CardTitle>
        <CardDescription>The video plays from this computer. Only the frames you grab are saved.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant={src ? "outline" : "default"} onClick={() => videoPicker.current?.click()}>
          {src ? "Open another video" : "Open reference video"}
        </Button>
        <Button size="sm" variant="outline" disabled={busy || full} onClick={() => picturePicker.current?.click()}>
          Add pictures instead
        </Button>
        <input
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
        <input ref={picturePicker} type="file" accept="image/*" multiple hidden onChange={(e) => { addPictures(e.target.files); e.target.value = ""; }} />
        {full ? <span className="text-muted-foreground">This video has {STUDIO_FRAMES_MAX} frames, the most it keeps.</span> : null}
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
      {message ? <p className="text-muted-foreground" role="status">{message}</p> : null}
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
        {note ? <p className="text-muted-foreground" role="status">{note}</p> : null}
        <ul className="grid gap-4">
          {products.map((p) => (
            <li key={p.title + p.images[0]}>
              <p className="font-medium">{p.title}</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {p.images.map((url) => (
                  <button key={url} type="button" onClick={() => onPick(url, p.title)} className="rounded-md ring-1 ring-foreground/10 hover:ring-2 hover:ring-foreground/40" aria-label={`Use this picture of ${p.title}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`${url}${url.includes("?") ? "&" : "?"}width=240`} alt="" loading="lazy" className="h-32 w-24 rounded-md bg-muted object-cover" />
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

export function FrameStudio({ projectId, title, frames, models, usage, video }: { projectId: string; title: string; frames: StudioFrame[]; models: StudioModel[]; usage: StudioUsage; video: StudioVideoState }) {
  const router = useRouter();
  const [quality, setQuality] = useState<StudioQuality>("fast");
  const [edits, setEdits] = useState<Record<string, StudioFrameSettings>>({});
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pickFor, setPickFor] = useState("");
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
  const ready = (s: StudioFrameSettings) => !!(s.model_id || s.outfit_url);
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
    fail(f.id, "");
    try {
      const done = await frameAction(f.id, what, arg);
      if (!done.ok) fail(f.id, done.error);
      router.refresh();
    } catch {
      fail(f.id, "That did not work. Try again.");
    } finally {
      mark(f.id, "");
    }
  }

  async function make(f: StudioFrame): Promise<boolean> {
    mark(f.id, "Making the picture… this takes about a minute");
    fail(f.id, "");
    try {
      await generate({ kind: "take", frame: f.id, quality, ...current(f) });
      router.refresh();
      return true;
    } catch (e) {
      fail(f.id, e instanceof Error ? e.message : "The picture could not be made. Try again.");
      return false;
    } finally {
      mark(f.id, "");
    }
  }

  async function makeMissing() {
    const todo = frames.filter((f) => f.takes.length === 0 && ready(current(f)));
    if (!todo.length) {
      setAllNote("Nothing to make: every frame has a picture, or has no model and outfit picked yet.");
      return;
    }
    let made = 0;
    for (const [i, f] of todo.entries()) {
      setAllNote(`Making picture ${i + 1} of ${todo.length}…`);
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
        router.refresh();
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

  return (
    <>
      <Grabber projectId={projectId} full={frames.length >= STUDIO_FRAMES_MAX} onAdded={() => router.refresh()} />

      <section className="mt-6 text-sm">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="font-heading text-base font-medium">2. New frames</h2>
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
          AI pictures this month: {usage.used} of {usage.limit}.{allNote ? ` ${allNote}` : ""}
        </p>
        {models.length === 0 ? <p className="mt-1 text-muted-foreground">There are no models yet. Add them under Creative, Models, then pick one here.</p> : null}

        {video && videoModels.length ? (
          <Card size="sm" className="mt-3">
            <CardContent className="flex flex-wrap items-end gap-x-4 gap-y-3">
              <p className="self-center font-heading font-medium">3. Clips</p>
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

        {frames.length === 0 ? (
          <p className="mt-3 text-muted-foreground">No frames yet. Open the reference video above and grab the first one.</p>
        ) : (
          <ol className="mt-3 grid gap-3">
            {frames.map((f, i) => {
              const s = current(f);
              const model = models.find((m) => m.id === s.model_id);
              const chosen = f.takes.find((t) => t.id === f.chosen_take) ?? f.takes[f.takes.length - 1];
              const working = busy[f.id] || "";
              return (
                <li key={f.id}>
                  <Card>
                  <CardContent className="grid gap-4 lg:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)]">
                  <div>
                    <p className="font-heading font-medium">Frame {i + 1}</p>
                    <a href={fileUrl(f.ref_path)} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={fileUrl(f.ref_path)} alt={`Reference for frame ${i + 1}`} loading="lazy" className="mt-1 w-full max-w-36 rounded-md bg-muted" />
                    </a>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                      <Button variant="link" size="xs" className={TEXT_LINK} disabled={!!working || i === 0} onClick={() => void act(f, "Moving…", "up")}>Up</Button>
                      <Button variant="link" size="xs" className={TEXT_LINK} disabled={!!working || i === frames.length - 1} onClick={() => void act(f, "Moving…", "down")}>Down</Button>
                      <Button
                        variant="link"
                        size="xs"
                        className={`${TEXT_LINK} text-muted-foreground`}
                        disabled={!!working}
                        onClick={() => {
                          if (window.confirm(`Delete frame ${i + 1} and the pictures made for it?`)) void act(f, "Deleting…", "remove");
                        }}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>

                  <div className="grid content-start gap-3">
                    <Field id={`${f.id}-model`} label="Model">
                      <div className="flex items-center gap-2">
                        {model?.images[0] ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={fileUrl(model.images[0])} alt="" className="size-8 shrink-0 rounded-full bg-muted object-cover" />
                        ) : null}
                        <NativeSelect id={`${f.id}-model`} className="w-full" value={s.model_id || ""} onChange={(e) => change(f, { model_id: e.target.value || null }, true)}>
                          <NativeSelectOption value="">Keep the person in the frame</NativeSelectOption>
                          {models.map((m) => (
                            <NativeSelectOption key={m.id} value={m.id} disabled={m.images.length === 0}>
                              {m.name}{m.images.length === 0 ? " (no picture yet)" : ""}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                      </div>
                    </Field>

                    <div className="grid gap-1.5">
                      <p className="text-sm leading-none font-medium">Outfit</p>
                      <div className="flex items-center gap-3">
                        {s.outfit_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={outfitSrc(s.outfit_url)} alt="" className="h-16 w-12 shrink-0 rounded-md bg-muted object-cover" />
                        ) : null}
                        <div className="min-w-0">
                          <p className={s.outfit_url ? "truncate" : "text-muted-foreground"}>{s.outfit_url ? s.outfit_title || "Uploaded photo" : "Keep the clothes in the frame"}</p>
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                            <Button variant="link" size="xs" className={TEXT_LINK} onClick={() => setPickFor(f.id)}>Pick from website</Button>
                            <Button variant="link" size="xs" className={TEXT_LINK} disabled={!!working} onClick={() => { outfitFor.current = f.id; outfitPicker.current?.click(); }}>Upload photo</Button>
                            {s.outfit_url ? <Button variant="link" size="xs" className={`${TEXT_LINK} text-muted-foreground`} onClick={() => change(f, { outfit_url: "", outfit_title: "" }, true)}>Clear</Button> : null}
                          </div>
                        </div>
                      </div>
                    </div>

                    <Field id={`${f.id}-background`} label="Background">
                      <Input id={`${f.id}-background`} value={s.background} maxLength={300} placeholder="Empty keeps a similar place. Or: old Lahore street at sunset" onChange={(e) => change(f, { background: e.target.value })} onBlur={() => void persist(f.id, current(f))} />
                    </Field>
                    <Field id={`${f.id}-direction`} label="Pose and direction">
                      <Textarea id={`${f.id}-direction`} value={s.direction} maxLength={600} placeholder="Empty keeps the pose. Or: looking left, one hand in pocket" onChange={(e) => change(f, { direction: e.target.value })} onBlur={() => void persist(f.id, current(f))} />
                    </Field>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button disabled={!!working || !ready(s)} onClick={() => void make(f)}>{f.takes.length ? "Make again" : "Make picture"}</Button>
                      {frames.length > 1 ? (
                        <Button variant="outline" disabled={!!working || !ready(s)} onClick={() => void giveToAll(f)}>Use this model and outfit for all frames</Button>
                      ) : null}
                    </div>
                    {!ready(s) ? <p className="text-xs text-muted-foreground">Pick a model or an outfit to make the picture.</p> : null}
                    {working ? <p className="text-muted-foreground" role="status">{working}</p> : null}
                    {errors[f.id] ? <p className="text-destructive" role="alert">{errors[f.id]}</p> : null}
                  </div>

                  <div>
                    {chosen ? (
                      <>
                        <a href={fileUrl(chosen.path)} target="_blank" rel="noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={fileUrl(chosen.path)} alt={`New picture for frame ${i + 1}`} loading="lazy" className="max-h-[28rem] w-auto max-w-full rounded-md bg-muted" />
                        </a>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {[chosen.model_name, chosen.outfit_title, chosen.quality === "best" ? "Best" : "Fast"].filter(Boolean).map((tag) => (
                            <Badge key={tag} variant="secondary" className="max-w-full truncate">{tag}</Badge>
                          ))}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                          <a className={buttonVariants({ variant: "link", size: "xs", className: TEXT_LINK })} href={fileUrl(chosen.path, fileName(title, i + 1, chosen.path))}>Download</a>
                          <Button
                            variant="link"
                            size="xs"
                            className={`${TEXT_LINK} text-muted-foreground`}
                            disabled={!!working}
                            onClick={() => {
                              if (window.confirm("Delete this picture?")) void act(f, "Deleting…", "remove-take", chosen.id);
                            }}
                          >
                            Delete
                          </Button>
                        </div>
                        {f.takes.length > 1 ? (
                          <>
                            <p className="mt-3 text-xs text-muted-foreground">All {f.takes.length} pictures. Press one to use it.</p>
                            <div className="mt-1 flex flex-wrap gap-2">
                              {f.takes.map((t, n) => (
                                <button key={t.id} type="button" disabled={!!working} aria-pressed={t.id === chosen.id} aria-label={`Use picture ${n + 1}`} onClick={() => void act(f, "Saving…", "choose", t.id)} className={`rounded-md ${t.id === chosen.id ? "ring-2 ring-foreground" : "ring-1 ring-foreground/10 hover:ring-foreground/40"}`}>
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={fileUrl(t.path)} alt="" loading="lazy" className="h-20 w-14 rounded-md bg-muted object-cover" />
                                </button>
                              ))}
                            </div>
                          </>
                        ) : null}
                      </>
                    ) : (
                      <div className="grid h-full min-h-32 place-items-center rounded-md border border-dashed p-4 text-center text-muted-foreground">The new picture shows here.</div>
                    )}
                  </div>
                  {chosen ? (
                    <ClipPanel frameId={f.id} frameNo={i + 1} title={title} clips={(video?.clips ?? []).filter((c) => c.frame_id === f.id)} settings={clip} blocked={clipBlocked} />
                  ) : null}
                  </CardContent>
                  </Card>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <input ref={outfitPicker} type="file" accept="image/*" hidden onChange={(e) => { void uploadOutfit(e.target.files); e.target.value = ""; }} />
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
