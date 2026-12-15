import type { StudioModel, StudioUsage } from "@/lib/types";
import { Shell } from "@/components/shell";
import { ModelLibrary } from "@/components/studio/model-library";
import { Field, Note } from "@/components/studio/ui";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
      {error ? <Note tone="problem">{error}</Note> : null}
      {q.e ? <Note tone="problem">Give the model a name before saving.</Note> : null}
      {models ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>New model</CardTitle>
              <CardDescription>Describe the look and the AI makes the face, or add the model and upload photos.</CardDescription>
            </CardHeader>
            <CardContent>
              <form action={createModel} className="grid gap-3 sm:grid-cols-[14rem_1fr_auto] sm:items-end">
                <Field id="model-name" label="Name">
                  <Input id="model-name" name="name" required maxLength={60} placeholder="Ali" />
                </Field>
                <Field id="model-look" label="Look">
                  <Input id="model-look" name="description" maxLength={600} placeholder="Man, late 20s, short black hair, trimmed beard, wheatish skin, lean build" />
                </Field>
                <Button type="submit">Add model</Button>
              </form>
            </CardContent>
          </Card>
          {usage ? <Badge variant="secondary" className="mt-3">AI pictures this month: {usage.used} of {usage.limit}</Badge> : null}
          <ModelLibrary models={models} />
        </>
      ) : null}
    </Shell>
  );
}
