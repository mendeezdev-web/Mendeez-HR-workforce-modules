import { NOTE_CARD } from "@/lib/constants";
import type { StudioModel, StudioUsage } from "@/lib/types";
import { Shell } from "@/components/shell";
import { ModelLibrary } from "@/components/studio/model-library";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createModel } from "@/lib/actions/studio";
import { requireModule } from "@/lib/access";
import { listModels, studioUsage } from "@/lib/records/studio";
import { studioLoadProblem } from "@/lib/services/studio-page";

export const dynamic = "force-dynamic";

export default async function ModelsPage({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const email = await requireModule("creative");
  const q = await searchParams;
  let models: StudioModel[] | null = null;
  let usage: StudioUsage | null = null;
  let error = "";
  try {
    [models, usage] = await Promise.all([listModels(), studioUsage()]);
  } catch (e) {
    error = studioLoadProblem(e);
  }

  return (
    <Shell
      title="Models"
      email={email}
      info={<>The Mendeez models. The AI reuses these faces in the Studio, so every post and video shows the same people. Make a model with AI from a description, or upload photos. Upload a real person only when they have agreed to it. The main picture and the next one are what the AI follows.</>}
    >
      {error ? <p className={NOTE_CARD}>{error}</p> : null}
      {q.e ? <p className={NOTE_CARD}>Give the model a name before saving.</p> : null}
      {models ? (
        <>
          <form action={createModel} className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 grid gap-3 sm:grid-cols-[14rem_1fr_auto] sm:items-end">
            <label className="grid gap-1 text-sm">
              Name
              <Input name="name" required maxLength={60} placeholder="Ali" />
            </label>
            <label className="grid gap-1 text-sm">
              Look (the AI makes the face from this)
              <Input name="description" maxLength={600} placeholder="Man, late 20s, short black hair, trimmed beard, wheatish skin, lean build" />
            </label>
            <Button type="submit">Add model</Button>
          </form>
          {usage ? <p className="mt-3 text-sm text-muted-foreground">AI pictures this month: {usage.used} of {usage.limit}.</p> : null}
          <ModelLibrary models={models} />
        </>
      ) : null}
    </Shell>
  );
}
