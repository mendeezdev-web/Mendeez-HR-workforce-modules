import { PLAN_STATUS_LABEL } from "@/lib/constants";
import type { CeoPipelineView, CeoStudioView } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { Competitors } from "@/components/studio/competitors";
import { fileUrl } from "@/components/studio/image";
import { Note, SectionTitle, Stat } from "@/components/studio/ui";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { canOpen, requireModule } from "@/lib/access";
import { ceoPipeline, ceoStudio } from "@/lib/live/ceo-creative";
import { studioLoadProblem } from "@/lib/services/studio-page";
import { CeoTabs } from "../_tabs";

export const dynamic = "force-dynamic";
// The competitor scan (several Instagram reads, then the AI) runs inside its form's request on this page.
export const maxDuration = 300;

/** "ali.khan@mendeez.com" -> "ali.khan" */
function who(email: string) {
  return email.split("@")[0];
}

function day(iso: string) {
  return new Date(Date.parse(iso) + 5 * 3600_000).toISOString().slice(0, 10);
}

export default async function CeoCreativePage({ searchParams }: { searchParams: Promise<{ cx?: string }> }) {
  const email = await requireModule("ceo");
  const canStudio = canOpen(email, "creative");
  const q = await searchParams;

  let studio: CeoStudioView | null = null;
  let studioError = "";
  let pipeline: CeoPipelineView | null = null;
  let pipelineError = "";
  await Promise.all([
    ceoStudio().then((v) => { studio = v; }, (e) => { studioError = studioLoadProblem(e); }),
    ceoPipeline().then(
      (v) => {
        pipeline = v;
        if (!v) pipelineError = "The creative plan is not available right now, so the pipeline and the posted list cannot be shown.";
      },
      () => { pipelineError = "The creative plan could not be read. Reload the page to try again."; },
    ),
  ]);
  // The assignments above happen inside callbacks, which the type checker does not follow.
  const s = studio as CeoStudioView | null;
  const p = pipeline as CeoPipelineView | null;

  return (
    <Shell
      title="CEO"
      email={email}
      info={<>What the creative team is building, what is in this week&apos;s pipeline, and what has been posted. This page only shows the work: nothing here waits for approval. Posted means the team marked the job as posted in Creative, Plan. The competitor part at the bottom reads public Instagram posts and Meta&apos;s Ad Library, and has the AI write ideas from the comparison.</>}
    >
      <CeoTabs current="/ceo/creative" />

      {studioError ? <Note tone="problem">{studioError}</Note> : null}
      {pipelineError ? <Note>{pipelineError}</Note> : null}

      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {p ? <Stat label="Posted this week" value={String(p.postedThisWeek)} sub={`${p.postedThisMonth} this month`} /> : null}
        {p ? <Stat label="In the pipeline" value={String(p.open.length)} sub={`${p.open.filter((j) => j.late).length} past their date`} /> : null}
        {s ? <Stat label="AI pictures this month" value={String(s.picturesThisMonth)} sub={`${s.adsThisMonth} photo ${s.adsThisMonth === 1 ? "ad" : "ads"} saved · limit ${s.pictureLimit}`} /> : null}
        {s?.video ? <Stat label="AI clips this month" value={String(s.video.clipsThisMonth)} sub={`about $${s.video.spentUsd.toFixed(2)} of $${s.video.limitUsd}`} /> : null}
      </div>

      {s ? (
        <>
          <SectionTitle>Being built in the Studio</SectionTitle>
          {s.videos.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">Nothing has been started in the Studio yet.</p>
          ) : (
            <ul className="mt-2 grid gap-3">
              {s.videos.map((v) => (
                <li key={v.id}>
                  <Card>
                    <CardHeader>
                      <CardTitle>{v.title}</CardTitle>
                      <CardDescription>
                        {who(v.by)} · started {day(v.started)} · last worked on {day(v.lastWork)}
                        {v.note ? ` · ${v.note}` : ""}
                      </CardDescription>
                      {canStudio ? (
                        <CardAction>
                          <Link href={`/creative/studio/${v.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>Open in Studio</Link>
                        </CardAction>
                      ) : null}
                    </CardHeader>
                    <CardContent className="grid gap-3">
                      <div className="flex flex-wrap gap-2">
                        {v.frames === 0 ? (
                          <Badge variant="outline">No frames yet</Badge>
                        ) : (
                          <>
                            <Badge variant={v.pictured === v.frames ? "default" : "secondary"}>{v.pictured} of {v.frames} frames pictured</Badge>
                            <Badge variant={v.ads.length ? "default" : "secondary"}>{v.ads.length} photo {v.ads.length === 1 ? "ad" : "ads"} saved</Badge>
                            <Badge variant="secondary">{v.clipsDone} {v.clipsDone === 1 ? "clip" : "clips"} finished</Badge>
                            {v.clipsMaking ? <Badge variant="outline">{v.clipsMaking} being made</Badge> : null}
                          </>
                        )}
                      </div>
                      {v.ads.length ? (
                        <div className="grid gap-1">
                          <p className="text-xs text-muted-foreground">Finished photo ads</p>
                          <div className="flex gap-2 overflow-x-auto pb-1">
                            {v.ads.map((ad) => (
                              <a key={ad.path} href={fileUrl(ad.path)} target="_blank" rel="noreferrer" className="shrink-0" title={`${ad.headline || "Photo ad"} (${ad.size})`}>
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={fileUrl(ad.path)} alt={`Photo ad from ${v.title}: ${ad.headline || ad.size}`} loading="lazy" className="h-64 w-auto rounded-md bg-muted" />
                              </a>
                            ))}
                          </div>
                        </div>
                      ) : null}
                      {v.pictures.length || v.clips.length ? <p className="text-xs text-muted-foreground">Pictures and clips</p> : null}
                      {v.pictures.length || v.clips.length ? (
                        <div className="flex gap-2 overflow-x-auto pb-1">
                          {v.clips.map((c) => (
                            <video key={c.path} src={fileUrl(c.path)} poster={fileUrl(c.poster)} controls loop muted playsInline preload="none" className="h-56 shrink-0 rounded-md bg-black" />
                          ))}
                          {v.pictures.map((path) => (
                            <a key={path} href={fileUrl(path)} target="_blank" rel="noreferrer" className="shrink-0">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={fileUrl(path)} alt={`Picture from ${v.title}`} loading="lazy" className="h-56 w-auto rounded-md bg-muted" />
                            </a>
                          ))}
                        </div>
                      ) : null}
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>
          )}
          {s.totalVideos > s.videos.length ? <p className="mt-2 text-sm text-muted-foreground">Showing the {s.videos.length} most recently worked on, of {s.totalVideos}.</p> : null}

          <SectionTitle>Models</SectionTitle>
          {s.models.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">No models have been made yet.</p>
          ) : (
            <ul className="mt-2 flex flex-wrap gap-3 text-sm">
              {s.models.map((m) => (
                <li key={m.name} className="w-24 text-center">
                  {m.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={fileUrl(m.image)} alt="" loading="lazy" className="aspect-[3/4] w-full rounded-md bg-muted object-cover" />
                  ) : (
                    <div className="aspect-[3/4] w-full rounded-md bg-muted" />
                  )}
                  <p className="mt-1 truncate">{m.name}</p>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}

      {p ? (
        <>
          <SectionTitle>Pipeline, week of {p.week}</SectionTitle>
          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="To do" value={String(p.counts.todo)} />
            <Stat label="Shot" value={String(p.counts.shot)} />
            <Stat label="Made" value={String(p.counts.made)} />
            <Stat label="Posted" value={String(p.counts.posted)} />
          </div>
          {p.open.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">Nothing is open in this week&apos;s plan.</p>
          ) : (
            <ul className="mt-3 grid gap-2">
              {p.open.map((j) => (
                <li key={j.id}>
                  <Card size="sm">
                    <CardContent className="flex items-center gap-3">
                      {j.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={j.image} alt="" loading="lazy" className="h-12 w-9 shrink-0 rounded bg-muted object-cover" />
                      ) : (
                        <div className="h-12 w-9 shrink-0 rounded bg-muted" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{j.what}</p>
                        <p className="truncate text-muted-foreground">{[j.format, j.channel].filter(Boolean).join(" · ")}</p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <Badge variant={j.status === "todo" ? "outline" : "secondary"}>{PLAN_STATUS_LABEL[j.status] ?? j.status}</Badge>
                        {j.due ? <Badge variant={j.late ? "destructive" : "ghost"}>{j.late ? "Was due " : "Due "}{j.due}</Badge> : null}
                      </div>
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>
          )}

          <SectionTitle>Posted</SectionTitle>
          {p.byFormat.length ? (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">This month:</span>
              {p.byFormat.map((f) => (
                <Badge key={f.format} variant="secondary">{f.count} {f.format}</Badge>
              ))}
            </div>
          ) : null}
          {p.posted.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">Nothing has been marked as posted yet.</p>
          ) : (
            <ul className="mt-2 grid gap-2 sm:grid-cols-2">
              {p.posted.map((j) => (
                <li key={j.id}>
                  <Card size="sm">
                    <CardContent className="flex items-center gap-3">
                      {j.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={j.image} alt="" loading="lazy" className="h-12 w-9 shrink-0 rounded bg-muted object-cover" />
                      ) : (
                        <div className="h-12 w-9 shrink-0 rounded bg-muted" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{j.what}</p>
                        <p className="truncate text-muted-foreground">{[j.format, j.channel, j.on].filter(Boolean).join(" · ")}</p>
                      </div>
                      {j.link ? <a href={j.link} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })}>Open post</a> : null}
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}

      <SectionTitle>Competitors</SectionTitle>
      <Competitors from="/ceo/creative" message={q.cx} />
    </Shell>
  );
}
