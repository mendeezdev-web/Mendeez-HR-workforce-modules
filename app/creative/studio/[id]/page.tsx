import { STUDIO_ID } from "@/lib/constants";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { FrameStudio } from "@/components/studio/frame-studio";
import { Note } from "@/components/studio/ui";
import { Button, buttonVariants } from "@/components/ui/button";
import { deleteProject } from "@/lib/actions/studio";
import { requireModule } from "@/lib/access";
import { getProject, listFrames, listModels, studioUsage } from "@/lib/records/studio";
import { studioLoadProblem } from "@/lib/services/studio-page";
import { listProjectAds } from "@/lib/records/studio-ads";
import { videoState } from "@/lib/services/studio-video";

export const dynamic = "force-dynamic";

export default async function StudioVideoPage({ params }: { params: Promise<{ id: string }> }) {
  const email = await requireModule("creative");
  const { id } = await params;
  if (!STUDIO_ID.test(id)) notFound();

  let loaded: { project: NonNullable<Awaited<ReturnType<typeof getProject>>>; frames: Awaited<ReturnType<typeof listFrames>>; models: Awaited<ReturnType<typeof listModels>>; usage: Awaited<ReturnType<typeof studioUsage>>; video: Awaited<ReturnType<typeof videoState>>; ads: Awaited<ReturnType<typeof listProjectAds>> } | null = null;
  let error = "";
  try {
    const project = await getProject(id);
    if (project) {
      // Saved photo ads: when their list cannot be read the rest of the page still works.
      const [frames, models, usage, video, ads] = await Promise.all([listFrames(id), listModels(), studioUsage(), videoState(id), listProjectAds(id).catch(() => [])]);
      loaded = { project, frames, models, usage, video, ads };
    }
  } catch (e) {
    error = studioLoadProblem(e);
  }
  if (!loaded && !error) notFound();

  return (
    <Shell
      title={loaded ? loaded.project.title : "Studio"}
      email={email}
      info={<>Step 1: add frames, from a reference video (it stays on this computer, only the frames are saved), from pictures, or with no reference. Step 2: for each frame pick a model and an outfit, say what to change, and make the picture. Make it again until it is right. Step 3: finish it as a photo ad (size, headline, price, button, logo) or turn it into a moving clip. Use a reference only for pose, timing and camera: always change the model, the outfit and the place.</>}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <Link href="/creative/studio" className={buttonVariants({ variant: "outline", size: "sm" })}>All ads</Link>
        {loaded ? (
          <form action={deleteProject}>
            <input type="hidden" name="id" value={loaded.project.id} />
            <Button type="submit" variant="ghost" size="sm">Remove this ad</Button>
          </form>
        ) : null}
      </div>
      {error ? <Note tone="problem">{error}</Note> : null}
      {loaded ? <FrameStudio projectId={loaded.project.id} title={loaded.project.title} frames={loaded.frames} models={loaded.models} usage={loaded.usage} video={loaded.video} ads={loaded.ads} /> : null}
    </Shell>
  );
}
