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
import { videoState } from "@/lib/services/studio-video";

export const dynamic = "force-dynamic";

export default async function StudioVideoPage({ params }: { params: Promise<{ id: string }> }) {
  const email = await requireModule("creative");
  const { id } = await params;
  if (!STUDIO_ID.test(id)) notFound();

  let loaded: { project: NonNullable<Awaited<ReturnType<typeof getProject>>>; frames: Awaited<ReturnType<typeof listFrames>>; models: Awaited<ReturnType<typeof listModels>>; usage: Awaited<ReturnType<typeof studioUsage>>; video: Awaited<ReturnType<typeof videoState>> } | null = null;
  let error = "";
  try {
    const project = await getProject(id);
    if (project) {
      const [frames, models, usage, video] = await Promise.all([listFrames(id), listModels(), studioUsage(), videoState(id)]);
      loaded = { project, frames, models, usage, video };
    }
  } catch (e) {
    error = studioLoadProblem(e);
  }
  if (!loaded && !error) notFound();

  return (
    <Shell
      title={loaded ? loaded.project.title : "Studio"}
      email={email}
      info={<>Step 1: open the reference video and grab the frames you want (the video stays on this computer, only the frames are saved). Step 2: for each frame pick a model and an outfit, say what to change, and make the new picture. Make it again until it is right, then turn it into a moving clip (step 3) and download the clips for the edit. Use a reference only for pose, timing and camera: always change the model, the outfit and the place.</>}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <Link href="/creative/studio" className={buttonVariants({ variant: "outline", size: "sm" })}>All videos</Link>
        {loaded ? (
          <form action={deleteProject}>
            <input type="hidden" name="id" value={loaded.project.id} />
            <Button type="submit" variant="ghost" size="sm">Remove this video</Button>
          </form>
        ) : null}
      </div>
      {error ? <Note tone="problem">{error}</Note> : null}
      {loaded ? <FrameStudio projectId={loaded.project.id} title={loaded.project.title} frames={loaded.frames} models={loaded.models} usage={loaded.usage} video={loaded.video} /> : null}
    </Shell>
  );
}
