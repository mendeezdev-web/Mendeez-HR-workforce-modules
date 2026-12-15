import Link from "next/link";
import { Shell } from "@/components/shell";
import { fileUrl } from "@/components/studio/image";
import { Field, Note } from "@/components/studio/ui";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
      info={<>One entry per ad, photo or video. Open it to add frames, make each picture with a Mendeez model and a Mendeez outfit, then finish it as a photo ad or turn it into video clips. Models are kept under Creative, Models.</>}
    >
      {error ? <Note tone="problem">{error}</Note> : null}
      {q.e ? <Note tone="problem">Give the ad a name before saving.</Note> : null}
      {projects ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>New ad</CardTitle>
              <CardDescription>For a photo ad or a video ad. Add frames, make the pictures with a Mendeez model and outfit, then finish each as a photo ad or a clip.</CardDescription>
            </CardHeader>
            <CardContent>
              <form action={createProject} className="grid gap-3 sm:grid-cols-[18rem_1fr_auto] sm:items-end">
                <Field id="video-title" label="Ad name">
                  <Input id="video-title" name="title" required maxLength={120} placeholder="Winter polo, photo and reel" />
                </Field>
                <Field id="video-note" label="Note (optional)">
                  <Input id="video-note" name="note" maxLength={500} placeholder="What it is for" />
                </Field>
                <Button type="submit">New ad</Button>
              </form>
            </CardContent>
          </Card>
          {usage ? <Badge variant="secondary" className="mt-3">AI pictures this month: {usage.used} of {usage.limit}</Badge> : null}
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {projects.length === 0 ? (
              <li className="text-sm text-muted-foreground">No ads yet. Add the first one above.</li>
            ) : (
              projects.map((p) => (
                <li key={p.id}>
                  <Link href={`/creative/studio/${p.id}`} className="block rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                    <Card className="h-full transition-colors hover:bg-muted/50">
                      <CardContent className="flex gap-3">
                        {p.cover ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={fileUrl(p.cover)} alt="" loading="lazy" className="h-24 w-16 shrink-0 rounded-md bg-muted object-cover" />
                        ) : (
                          <div className="h-24 w-16 shrink-0 rounded-md bg-muted" />
                        )}
                        <div className="grid min-w-0 content-start gap-1">
                          <p className="font-heading font-medium">{p.title}</p>
                          {p.note ? <p className="text-muted-foreground">{p.note}</p> : null}
                          <div className="flex flex-wrap gap-1.5">
                            <Badge variant="secondary">{p.frames} {p.frames === 1 ? "frame" : "frames"}</Badge>
                            <Badge variant="outline">{p.created_at.slice(0, 10)}</Badge>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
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
