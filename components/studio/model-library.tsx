"use client";

import { CARD, STUDIO_MODEL_IMAGES_MAX, STUDIO_QUALITIES } from "@/lib/constants";
import type { StudioModel, StudioQuality } from "@/lib/types";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { modelAction } from "@/lib/actions/studio";
import { fileUrl, generate, toJpeg, upload } from "@/components/studio/image";

function ModelCard({ model, quality }: { model: StudioModel; quality: StudioQuality }) {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const full = model.images.length >= STUDIO_MODEL_IMAGES_MAX;

  async function run(label: string, work: () => Promise<void>) {
    setBusy(label);
    setError("");
    try {
      await work();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not work. Try again.");
    } finally {
      setBusy("");
    }
  }

  async function act(what: "archive" | "remove-image" | "main-image", path = "") {
    const done = await modelAction(model.id, what, path);
    if (!done.ok) throw new Error(done.error);
  }

  function onFiles(files: FileList | null) {
    const list = Array.from(files || []);
    if (!list.length) return;
    void run("Saving…", async () => {
      for (const file of list) {
        const jpeg = await toJpeg(file);
        await upload(`kind=model&model=${model.id}`, jpeg.blob);
      }
    });
  }

  return (
    <li className={`${CARD} text-sm`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{model.name}</p>
          {model.description ? <p className="text-muted-foreground">{model.description}</p> : null}
        </div>
        <Button
          variant="ghost"
          size="sm"
          disabled={!!busy}
          onClick={() => {
            if (window.confirm(`Remove ${model.name} from the library? Pictures already made with this model stay.`)) void run("Removing…", () => act("archive"));
          }}
        >
          Remove model
        </Button>
      </div>

      {model.images.length === 0 ? (
        <p className="mt-3 text-muted-foreground">No picture yet. Make one with AI from the description, or upload photos.</p>
      ) : (
        <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {model.images.map((path, i) => (
            <li key={path}>
              <a href={fileUrl(path)} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={fileUrl(path)} alt={`${model.name}, picture ${i + 1}`} loading="lazy" className="aspect-[3/4] w-full rounded-md bg-muted object-cover" />
              </a>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                {i === 0 ? (
                  <span className="font-medium">Main picture</span>
                ) : (
                  <button type="button" className="underline underline-offset-2" disabled={!!busy} onClick={() => void run("Saving…", () => act("main-image", path))}>
                    Make main
                  </button>
                )}
                <button
                  type="button"
                  className="text-muted-foreground underline underline-offset-2"
                  disabled={!!busy}
                  onClick={() => {
                    if (window.confirm("Delete this picture?")) void run("Deleting…", () => act("remove-image", path));
                  }}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={!!busy || full} onClick={() => void run("Making the picture…", () => generate({ kind: "model", model: model.id, view: "portrait", quality }))}>
          {model.images.length ? "AI: another portrait" : "AI: make portrait"}
        </Button>
        {model.images.length ? (
          <Button size="sm" variant="outline" disabled={!!busy || full} onClick={() => void run("Making the picture…", () => generate({ kind: "model", model: model.id, view: "full", quality }))}>
            AI: full body
          </Button>
        ) : null}
        <Button size="sm" variant="outline" disabled={!!busy || full} onClick={() => picker.current?.click()}>
          Upload photos
        </Button>
        <input ref={picker} type="file" accept="image/*" multiple hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
        {busy ? <span className="text-muted-foreground" role="status">{busy}</span> : null}
      </div>
      {full ? <p className="mt-2 text-xs text-muted-foreground">This model has {STUDIO_MODEL_IMAGES_MAX} pictures, the most it keeps.</p> : null}
      {error ? <p className="mt-2 text-red-700" role="alert">{error}</p> : null}
    </li>
  );
}

export function ModelLibrary({ models }: { models: StudioModel[] }) {
  const [quality, setQuality] = useState<StudioQuality>("fast");
  if (models.length === 0) return <p className="mt-4 text-sm text-muted-foreground">No models yet. Add the first one above.</p>;
  return (
    <>
      <label className="mt-4 flex items-center gap-2 text-sm">
        AI quality
        <select className="h-8 rounded-md border bg-background px-2 text-sm" value={quality} onChange={(e) => setQuality(e.target.value as StudioQuality)}>
          {STUDIO_QUALITIES.map((q) => (
            <option key={q.key} value={q.key}>{q.label}</option>
          ))}
        </select>
      </label>
      <ul className="mt-3 grid gap-3 lg:grid-cols-2">
        {models.map((m) => (
          <ModelCard key={m.id} model={m} quality={quality} />
        ))}
      </ul>
    </>
  );
}
