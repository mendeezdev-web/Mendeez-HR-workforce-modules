import { CARD, NOTE_CARD } from "@/lib/constants";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { fileUrl } from "@/components/studio/image";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createProject } from "@/lib/actions/studio";
import { requireModule } from "@/lib/access";
import { listProjects, studioUsage } from "@/lib/records/studio";
import { studioLoadProblem } from "@/lib/services/studio-page";

export const dynamic = "force-dynamic";

export default async function StudioPage({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const email = await requireModule("creative");
  const q = await searchParams;
  let projects: Awaited<ReturnType<typeof listProjects>> | null = null;
  let usage: Awaited<ReturnType<typeof studioUsage>> | null = null;
  let error = "";
  try {
    [projects, usage] = await Promise.all([listProjects(), studioUsage()]);
  } catch (e) {
    error = studioLoadProblem(e);
  }

  return (
    <Shell
      title="Studio"
      email={email}
      info={<>One entry per video. Open it to pick frames from a reference video and remake each frame with a Mendeez model and a Mendeez outfit. Models are kept under Creative, Models.</>}
    >
      {error ? <p className={NOTE_CARD}>{error}</p> : null}
      {q.e ? <p className={NOTE_CARD}>Give the video a name before saving.</p> : null}
      {projects ? (
        <>
          <form action={createProject} className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 grid gap-3 sm:grid-cols-[18rem_1fr_auto] sm:items-end">
            <label className="grid gap-1 text-sm">
              Video name
              <Input name="title" required maxLength={120} placeholder="Winter kurta reel" />
            </label>
            <label className="grid gap-1 text-sm">
              Note (optional)
              <Input name="note" maxLength={500} placeholder="What it is for" />
            </label>
            <Button type="submit">New video</Button>
          </form>
          {usage ? <p className="mt-3 text-sm text-muted-foreground">AI pictures this month: {usage.used} of {usage.limit}.</p> : null}
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {projects.length === 0 ? (
              <li className="text-sm text-muted-foreground">No videos yet. Add the first one above.</li>
            ) : (
              projects.map((p) => (
                <li key={p.id}>
                  <Link href={`/creative/studio/${p.id}`} className={`${CARD} flex gap-3 text-sm hover:bg-muted/50`}>
                    {p.cover ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={fileUrl(p.cover)} alt="" loading="lazy" className="h-24 w-16 shrink-0 rounded-md bg-muted object-cover" />
                    ) : (
                      <div className="h-24 w-16 shrink-0 rounded-md bg-muted" />
                    )}
                    <div className="min-w-0">
                      <p className="font-medium">{p.title}</p>
                      {p.note ? <p className="text-muted-foreground">{p.note}</p> : null}
                      <p className="mt-1 text-muted-foreground">
                        {p.frames} {p.frames === 1 ? "frame" : "frames"} · {p.created_at.slice(0, 10)}
                      </p>
                    </div>
                  </Link>
                </li>
              ))
            )}
          </ul>
        </>
      ) : null}
    </Shell>
  );
}
