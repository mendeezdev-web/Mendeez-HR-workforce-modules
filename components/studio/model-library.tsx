"use client";

import { STUDIO_MODEL_IMAGES_MAX, STUDIO_QUALITIES } from "@/lib/constants";
import type { StudioModel, StudioQuality } from "@/lib/types";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { LoaderCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Field } from "@/components/studio/ui";
import { modelAction } from "@/lib/actions/studio";
import { fileUrl, generate, toJpeg, upload } from "@/components/studio/image";
import { Picture } from "@/components/studio/picture";

function ModelCard({ model, quality }: { model: StudioModel; quality: StudioQuality }) {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const [doing, setBusy] = useState("");
  const [error, setError] = useState("");
  /** True from an action finishing until the page shows its result, so the card never looks unchanged. */
  const [refreshing, startRefresh] = useTransition();
  /** What the last action was, kept while the page reloads. */
  const [last, setLast] = useState("");
  const busy = doing || (refreshing ? (last.startsWith("Making") ? "Picture made. Loading it…" : "Loading…") : "");
  const adding = doing.startsWith("Making") || doing.startsWith("Saving") || (refreshing && (last.startsWith("Making") || last.startsWith("Saving")));
  const full = model.images.length >= STUDIO_MODEL_IMAGES_MAX;

  async function run(label: string, work: () => Promise<void>) {
    setBusy(label);
    setLast(label);
    setError("");
    try {
      await work();
      startRefresh(() => router.refresh());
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
    <li>
      <Card className="h-full">
        <CardHeader>
          <CardTitle>{model.name}</CardTitle>
          {model.description ? <CardDescription>{model.description}</CardDescription> : null}
          <CardAction>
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
          </CardAction>
        </CardHeader>
        <CardContent className="grid gap-3">
          {model.images.length === 0 && !adding ? (
            <p className="text-muted-foreground">No picture yet. Make one with AI from the description, or upload photos.</p>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {model.images.map((path, i) => (
                <li key={path} className="grid content-start gap-1">
                  <a href={fileUrl(path)} target="_blank" rel="noreferrer">
                    <Picture src={fileUrl(path)} alt={`${model.name}, picture ${i + 1}`} lazy frameClassName="aspect-[3/4] w-full rounded-md" className="aspect-[3/4] w-full rounded-md bg-muted object-cover" />
                  </a>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    {i === 0 ? (
                      <Badge variant="secondary">Main picture</Badge>
                    ) : (
                      <Button variant="link" size="xs" className="h-auto p-0" disabled={!!busy} onClick={() => void run("Saving…", () => act("main-image", path))}>
                        Make main
                      </Button>
                    )}
                    <Button
                      variant="link"
                      size="xs"
                      className="h-auto p-0 text-muted-foreground"
                      disabled={!!busy}
                      onClick={() => {
                        if (window.confirm("Delete this picture?")) void run("Deleting…", () => act("remove-image", path));
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                </li>
              ))}
              {adding ? (
                <li className="grid content-start gap-1" role="status">
                  <div className="skeleton grid aspect-[3/4] w-full place-items-center rounded-md">
                    <LoaderCircle className="relative z-10 size-5 animate-spin text-muted-foreground" aria-hidden />
                  </div>
                  <p className="text-xs text-muted-foreground">{busy}</p>
                </li>
              ) : null}
            </ul>
          )}
          {full ? <p className="text-xs text-muted-foreground">This model has {STUDIO_MODEL_IMAGES_MAX} pictures, the most it keeps.</p> : null}
          {error ? <p className="text-destructive" role="alert">{error}</p> : null}
        </CardContent>
        <CardFooter className="mt-auto flex-wrap gap-2">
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
          <Input ref={picker} type="file" accept="image/*" multiple hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
          {busy ? (
            <span className="flex items-center gap-1.5 text-muted-foreground" role="status">
              {/* a picture being added has its own spinner in the tile above */}
              {adding ? null : <LoaderCircle className="size-4 animate-spin" aria-hidden />}
              {busy}
            </span>
          ) : null}
        </CardFooter>
      </Card>
    </li>
  );
}

export function ModelLibrary({ models }: { models: StudioModel[] }) {
  const [quality, setQuality] = useState<StudioQuality>("fast");
  if (models.length === 0) return <p className="mt-4 text-sm text-muted-foreground">No models yet. Add the first one above.</p>;
  return (
    <>
      <Field id="model-quality" label="AI quality" className="mt-4 w-fit">
        <NativeSelect id="model-quality" value={quality} onChange={(e) => setQuality(e.target.value as StudioQuality)}>
          {STUDIO_QUALITIES.map((q) => (
            <NativeSelectOption key={q.key} value={q.key}>{q.label}</NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <ul className="mt-3 grid gap-3 lg:grid-cols-2">
        {models.map((m) => (
          <ModelCard key={m.id} model={m} quality={quality} />
        ))}
      </ul>
    </>
  );
}
