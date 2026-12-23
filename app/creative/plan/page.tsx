import { Info } from "@/components/info";
import { AD_SIGNALS, CREATIVE_FORMATS, CREATIVE_STATUSES, PLAN_STATUS_LABEL, PLAN_TABS, SIGNAL_LABEL } from "@/lib/constants";
import type { CreativePlan, PlanTab, WeekJob, WeekView } from "@/lib/types";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { FallbackNote } from "@/components/fallback-note";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { addFreestyleJob, addFromEngineJob, addRequestJob, editJobAction, markShootDoneAction, saveSettingsAction, setJobStatus } from "@/lib/actions/creative-plan";
import { getCreativeWeek } from "@/lib/live/creative-jobs";
import { fallbackFor } from "@/lib/live/fallback-state";
import { isApprover } from "@/lib/live/shopify-publish";
import { LinkTabs } from "@/components/link-tabs";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");
const rs = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

const TAB_KEYS: string[] = PLAN_TABS.map((t) => t.key);

// every form posts the tab it sits on, so the save brings the user back to the same tab
function TabField({ tab }: { tab: PlanTab }) {
  return <input type="hidden" name="tab" value={tab} />;
}

function LiveLine({ live }: { live: WeekJob["live"] }) {
  if (!live) return null;
  if (live.missing) return <div className="text-xs text-red-700">Not in the stock feed</div>;
  const flag = live.out_of_stock ? " · out of stock" : live.low_stock ? " · low stock" : "";
  const price = live.now_price != null ? ` · Rs ${rs.format(live.now_price)}${live.offer ? ` (${live.offer})` : ""}` : "";
  return (
    <div className={`text-xs ${live.out_of_stock ? "text-red-700" : live.low_stock ? "text-amber-700" : "text-muted-foreground"}`}>
      {num.format(live.online + live.shops_units)} in stock ({num.format(live.online)} online, {num.format(live.shops_units)} in shops){flag}{price}
    </div>
  );
}

// the design's first Shopify photo beside the job, as in the legacy app; a design without one says it needs a shoot
function Thumb({ job, big = false }: { job: WeekJob; big?: boolean }) {
  const size = big ? "h-28 w-24" : "h-20 w-16";
  const raw = job.live?.image;
  // Shopify's CDN resizes on request: ask for a thumbnail, not the full product photo
  const url = raw && /^https:\/\/cdn\.shopify\.com\//.test(raw) ? `${raw}${raw.includes("?") ? "&" : "?"}width=${big ? 240 : 160}` : raw;
  if (url) return <img src={url} alt="" loading="lazy" className={`${size} shrink-0 rounded-md bg-muted object-cover`} />;
  const label = job.design ? (job.needs_shoot ? "No image, needs a shoot" : "No image") : "Your idea";
  return <div className={`${size} flex shrink-0 items-center justify-center rounded-md bg-muted p-1 text-center text-[10px] leading-tight text-muted-foreground`}>{label}</div>;
}

function Mark({ job, tab }: { job: WeekJob; tab: PlanTab }) {
  return (
    <form action={setJobStatus} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={job.id} />
      <TabField tab={tab} />
      <NativeSelect name="status" defaultValue={job.status} className="[&>select]:h-9">
        {CREATIVE_STATUSES.map((s) => (
          <NativeSelectOption key={s} value={s}>{PLAN_STATUS_LABEL[s]}</NativeSelectOption>
        ))}
      </NativeSelect>
      <Input name="link" placeholder="Link once posted" className="h-9 w-48" />
      <Input name="note" placeholder="Note" className="h-9 w-40" />
      <Button type="submit" size="sm">Save</Button>
    </form>
  );
}

function Edit({ job, tab }: { job: WeekJob; tab: PlanTab }) {
  return (
    <form action={editJobAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={job.id} />
      <TabField tab={tab} />
      <Input name="order" type="number" min={1} max={200} defaultValue={job.order} className="h-9 w-20" />
      <Input name="due" type="date" defaultValue={job.due ?? ""} className="h-9 w-40" />
      <Label className="gap-1 text-xs leading-normal font-normal text-muted-foreground">
        <Checkbox name="drop" /> Drop
      </Label>
      <Button type="submit" size="sm" variant="outline">Update</Button>
    </form>
  );
}

const isAdJob = (j: WeekJob) => AD_SIGNALS.has(j.signal);

function Pill({ status, ad = false }: { status: string; ad?: boolean }) {
  const tone = status === "posted" ? "text-emerald-700" : status === "skipped" ? "text-muted-foreground" : status === "todo" ? "text-amber-700" : "text-blue-700";
  const label = ad && status === "made" ? "Ready for Usman" : ad && status === "posted" ? "Live in the ads" : PLAN_STATUS_LABEL[status] || status;
  return <span className={`text-sm font-medium ${tone}`}>{label}</span>;
}

// one-tap buttons, same wording and rules as the legacy app: each one saves with one click through setJobStatus
function QuickMarks({ job, tab, className = "" }: { job: WeekJob; tab: PlanTab; className?: string }) {
  if (job.dropped || job.status === "posted" || job.status === "skipped") return null;
  const ad = isAdJob(job);
  const tap = (status: string, label: string, variant: "outline" | "default") => (
    <form action={setJobStatus}>
      <input type="hidden" name="id" value={job.id} />
      <input type="hidden" name="status" value={status} />
      <TabField tab={tab} />
      <Button type="submit" size="sm" variant={variant}>{label}</Button>
    </form>
  );
  return (
    <div className={`flex flex-wrap gap-2 ${className}`}>
      {!ad && job.needs_shoot && job.status === "todo" ? tap("shot", "Mark shot", "outline") : null}
      {ad ? (
        job.status !== "made" ? tap("made", "Made - send to Usman", "default") : tap("posted", "It is live", "default")
      ) : (
        <>
          {job.status !== "made" ? tap("made", "Mark made", "outline") : null}
          {tap("posted", "Mark posted", "default")}
        </>
      )}
    </div>
  );
}

function TabBar({ active }: { active: PlanTab }) {
  return (
    <LinkTabs
      label="Creative plan tabs"
      items={PLAN_TABS.map((t) => ({ href: t.key === "today" ? "/creative/plan" : `/creative/plan?tab=${t.key}`, label: t.label, current: t.key === active }))}
    />
  );
}

function TodayTab({ week }: { week: WeekView }) {
  const t = week.feed.totals;
  return (
    <>
      <section className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Jobs this week</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(week.jobs.length)}</p>
            <p className="mt-1 text-sm text-muted-foreground">{num.format(week.openCount)} still open</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Designs in stock</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(t.designs ?? 0)}</p>
            <p className="mt-1 text-sm text-muted-foreground">{num.format(t.with_image ?? 0)} with image · {num.format(t.without_image ?? 0)} without</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">On offer</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(t.on_offer ?? 0)}</p>
            <p className="mt-1 text-sm text-muted-foreground">{num.format(t.new_arrivals ?? 0)} new arrivals</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Shoot list</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(week.feed.shoot_list.length)}</p>
            <p className="mt-1 text-sm text-muted-foreground">designs that need a shoot</p>
          </CardContent>
        </Card>
      </section>

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Today&apos;s top three</h2>
      {week.todayTop.length ? (
        <section className="mt-2 grid gap-3 md:grid-cols-3">
          {week.todayTop.map((j) => (
            <Card key={j.id} className="text-base">
              <CardContent>
                <div className="flex gap-3">
                  <Thumb job={j} big />
                  <div className="min-w-0">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">{SIGNAL_LABEL[j.signal] ?? j.signal} · due {j.due ?? "—"}</p>
                    <p className="mt-1 font-medium">{j.desc}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{j.format} · {j.channel}</p>
                  </div>
                </div>
                {j.message ? <ReadMore text={j.message} lines={2} className="mt-2 text-sm" /> : null}
                <LiveLine live={j.live} />
                <p className="mt-2"><Pill status={j.status} ad={isAdJob(j)} /></p>
                <QuickMarks job={j} tab="today" className="mt-2" />
              </CardContent>
            </Card>
          ))}
        </section>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">Nothing open today. Look at This week or the Shoot list.</p>
      )}
    </>
  );
}

function WeekTab({ week, editor }: { week: WeekView; editor: boolean }) {
  return (
    <>
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">This week&apos;s jobs</h2>
      <Card className="mt-2 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>#</TableHead>
                <TableHead>Due</TableHead>
                <TableHead>Signal</TableHead>
                <TableHead>Picture</TableHead>
                <TableHead>Job</TableHead>
                <TableHead>Format</TableHead>
                <TableHead>Channel</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Mark</TableHead>
                {editor ? <TableHead>Edit</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {week.jobs.map((j) => (
                <TableRow key={j.id} className={j.dropped ? "opacity-50" : undefined}>
                  <TableCell className="tabular-nums">{j.order}</TableCell>
                  <TableCell className="whitespace-nowrap">{j.due ?? "—"}</TableCell>
                  <TableCell>{SIGNAL_LABEL[j.signal] ?? j.signal}</TableCell>
                  <TableCell><Thumb job={j} /></TableCell>
                  <TableCell>
                    <div>{j.desc}</div>
                    {j.message ? <ReadMore text={j.message} lines={2} className="mt-1 text-xs text-muted-foreground" /> : null}
                    {j.adset?.name ? <div className="text-xs">For ad set {j.adset.name}</div> : null}
                    {j.why ? <div className="text-xs text-muted-foreground">{j.why}</div> : null}
                    {j.notes.length ? <ReadMore text={`Note: ${j.notes[j.notes.length - 1].text}`} lines={2} className="mt-1 text-xs" /> : null}
                    <LiveLine live={j.live} />
                    {j.went_live?.length ? (
                      <div className="mt-1 text-xs text-emerald-700">
                        Went live: {j.went_live.map((a) => `${a.name} (Rs ${rs.format(a.spend_7d)} in 7 days${a.roas != null ? `, ROAS ${a.roas}` : ""})`).join(" · ")}
                      </div>
                    ) : isAdJob(j) && j.status === "made" ? (
                      <div className="mt-1 text-xs text-muted-foreground">{j.adset?.id ? "Not live in the ad set yet. " : ""}It is with Usman.</div>
                    ) : j.adset && (j.status === "made" || j.status === "posted") ? (
                      <div className="mt-1 text-xs text-muted-foreground">No new ad in this ad set yet.</div>
                    ) : null}
                    {j.offer_text ? <div className="text-xs">Offer: {j.offer_text}</div> : null}
                    {j.links.length ? (
                      <div className="text-xs">{j.links.map((l) => <a key={l} href={l} className="mr-2 underline" target="_blank" rel="noreferrer">link</a>)}</div>
                    ) : null}
                  </TableCell>
                  <TableCell>{j.format}</TableCell>
                  <TableCell className="text-muted-foreground">{j.channel}</TableCell>
                  <TableCell><Pill status={j.status} ad={isAdJob(j)} /></TableCell>
                  <TableCell><QuickMarks job={j} tab="week" className="mb-2" /><Mark job={j} tab="week" /></TableCell>
                  {editor ? <TableCell><Edit job={j} tab="week" /></TableCell> : null}
                </TableRow>
              ))}
              {week.jobs.length === 0 ? (
                <TableRow><TableCell colSpan={editor ? 10 : 9} className="text-muted-foreground">No jobs yet this week.</TableCell></TableRow>
              ) : null}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {editor ? (
        <div className="mt-6 grid gap-3 lg:grid-cols-2">
          <form action={addFromEngineJob}>
            <Card className="h-full">
              <CardContent className="grid gap-2">
                <TabField tab="week" />
                <p className="text-sm font-medium">Add a job from the engine list</p>
                <NativeSelect name="candidate_id" required className="w-full [&>select]:h-9" defaultValue="">
                  <NativeSelectOption value="" disabled>Pick a design</NativeSelectOption>
                  {week.candidates.map((c) => (
                    <NativeSelectOption key={c.id} value={c.id}>{c.desc} · {SIGNAL_LABEL[c.signal] ?? c.signal}</NativeSelectOption>
                  ))}
                </NativeSelect>
                <div className="flex flex-wrap gap-2">
                  <NativeSelect name="format" defaultValue="grid post" className="[&>select]:h-9">
                    {CREATIVE_FORMATS.map((f) => <NativeSelectOption key={f} value={f}>{f}</NativeSelectOption>)}
                  </NativeSelect>
                  <Input name="due" type="date" className="h-9 w-44" />
                </div>
                <Input name="channel" placeholder="Channel (optional)" />
                <Input name="message" placeholder="Caption or angle (optional)" />
                <div><Button type="submit" size="sm">Add job</Button></div>
              </CardContent>
            </Card>
          </form>

          <form action={saveSettingsAction}>
            <Card className="h-full">
              <CardContent className="grid gap-2">
                <TabField tab="week" />
                <p className="text-sm font-medium">Plan settings</p>
                <Label className="text-xs leading-normal font-normal text-muted-foreground">Jobs a week (3 to 40)</Label>
                <Input name="week_jobs" type="number" min={3} max={40} defaultValue={week.settings.week_jobs} className="h-9 w-28" />
                <Label className="text-xs leading-normal font-normal text-muted-foreground">Brand notes for the creative</Label>
                <Textarea name="brand_notes" rows={4} defaultValue={week.settings.brand_notes} className="field-sizing-fixed" />
                <div><Button type="submit" size="sm">Save settings</Button></div>
                <p className="text-xs text-muted-foreground"><Info label="How this works">A new week size applies to next week&apos;s plan. This week is only edited, never rebuilt.</Info></p>
              </CardContent>
            </Card>
          </form>
        </div>
      ) : null}

      <div className="mt-6 grid gap-3 lg:grid-cols-2">
        <form action={addFreestyleJob}>
          <Card className="h-full">
            <CardContent className="grid gap-2">
              <TabField tab="week" />
              <p className="text-sm font-medium">Add your own idea</p>
              <Input name="title" required placeholder="What is it?" />
              <div className="flex flex-wrap gap-2">
                <NativeSelect name="format" defaultValue="grid post" className="[&>select]:h-9">
                  {CREATIVE_FORMATS.map((f) => <NativeSelectOption key={f} value={f}>{f}</NativeSelectOption>)}
                </NativeSelect>
                <Input name="due" type="date" className="h-9 w-44" />
              </div>
              <Input name="message" placeholder="Caption or angle (optional)" />
              <div><Button type="submit" size="sm">Add idea</Button></div>
            </CardContent>
          </Card>
        </form>

        <form action={addRequestJob}>
          <Card className="h-full">
            <CardContent className="grid gap-2">
              <TabField tab="week" />
              <p className="text-sm font-medium">Ask for an ad</p>
              <p className="text-xs text-muted-foreground">Goes to the top of the list for the team.</p>
              <Input name="title" required placeholder="Ad needed" />
              <Input name="adset" placeholder="Ad set it is for (optional)" />
              <Input name="offer" placeholder="Offer, if any (optional)" />
              <div className="flex flex-wrap gap-2">
                <NativeSelect name="format" defaultValue="static ad" className="[&>select]:h-9">
                  {CREATIVE_FORMATS.map((f) => <NativeSelectOption key={f} value={f}>{f}</NativeSelectOption>)}
                </NativeSelect>
                <Input name="due" type="date" className="h-9 w-44" />
              </div>
              <Input name="message" placeholder="Notes (optional)" />
              <div><Button type="submit" size="sm">Send ask</Button></div>
            </CardContent>
          </Card>
        </form>
      </div>
    </>
  );
}

function ShootTab({ plan, shotSet, page }: { plan: CreativePlan; shotSet: Set<string>; page: number }) {
  const shoots = slicePage(plan.shoot_list, page);
  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground"><Info label="How this works">Sellable designs with <b>no product photo anywhere</b>, biggest piles first. Shoot these; once the photos are on Shopify the engine can use them.</Info></p>
      <Card className="mt-2 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Design</TableHead>
                <TableHead>Category</TableHead>
                <TableHead className="text-right">Units</TableHead>
                <TableHead className="text-right">Online</TableHead>
                <TableHead>Offer</TableHead>
                <TableHead className="text-right">Colours</TableHead>
                <TableHead className="text-right">Score</TableHead>
                <TableHead>Shot</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shoots.rows.map((s) => (
                <TableRow key={s.design}>
                  <TableCell>{s.desc || s.design}</TableCell>
                  <TableCell className="text-muted-foreground">{s.cat}</TableCell>
                  <TableCell className="text-right tabular-nums">{num.format(s.units)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num.format(s.online)}</TableCell>
                  <TableCell>{s.offer ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.colours}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.score}</TableCell>
                  <TableCell>
                    {shotSet.has(s.design) ? (
                      <Pill status="shot" />
                    ) : (
                      <form action={markShootDoneAction}>
                        <input type="hidden" name="design" value={s.design} />
                        <TabField tab="shoot" />
                        <Button type="submit" size="sm" variant="outline">Mark shot</Button>
                      </form>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Pager {...shoots} href={(n) => pageHref("/creative/plan", { tab: "shoot" }, n)} />
    </>
  );
}

function RulesTab({ plan }: { plan: CreativePlan }) {
  const R = plan.rules || ({} as CreativePlan["rules"]);
  const F = R.formulas || {};
  const mix = Object.entries(R.mix || {})
    .map(([k, v]) => `${Math.round(v * 100)}% ${(SIGNAL_LABEL[k] ?? k).toLowerCase()}`)
    .join(", ");
  const reasons: [string, string][] = [
    ["ad_need", "The ads need it"],
    ["story", "Story"],
    ["clear_it", "Clear it"],
    ["ride_it", "Selling fast"],
    ["new_arrival", "New arrival"],
    ["category_push", "Category push"],
    ["refresh_it", "From winning ads"],
    ["push_it", "Push now"],
    ["flight_prep", "Campaign prep"],
    ["shoot", "Shoot list"],
  ];
  const cats = plan.categories || [];
  return (
    <section className="mt-4">
      <Card>
        <CardContent>
          <h2 className="text-sm font-medium">How the engine picks</h2>
          <p className="mt-2 text-sm">
            Every Monday it builds {R.week_jobs ?? "—"} jobs: {mix || "—"}. No more than {Math.round((R.max_share_one_category || 0) * 100)}% of a week from one category. A design is not featured again within {R.no_repeat_days ?? "—"} days. Two jobs a day Monday to Saturday, shoots first so the photos exist before the post. Stock on every card is live: a sold-out design is flagged, not hidden.
          </p>
          <div className="mt-4 grid gap-3">
            {reasons.filter(([k]) => F[k]).map(([k, label]) => (
              <p key={k} className="text-sm"><b>{label}:</b> <span className="text-muted-foreground">{F[k]}</span></p>
            ))}
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            Feed built {plan.generated} · stock as of {plan.stock_as_of} · product photos synced {String(plan.images_synced || "").slice(0, 10) || "—"}.
          </p>
          {cats.length ? (
            <p className="mt-2 text-xs text-muted-foreground">
              Categories: {cats.slice(0, 8).map((c) => `${c.cat} ${num.format(c.units)}u${c.cover_months ? ` (${c.cover_months} mo)` : ""}`).join(" · ")}
            </p>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}

function DoneTab({ jobs }: { jobs: WeekJob[] }) {
  return (
    <>
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Done</h2>
      <p className="mt-2 text-sm text-muted-foreground">What went out, newest first. Posted jobs only, with their links.</p>
      {jobs.length ? (
        <Card className="mt-2 py-0">
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Job</TableHead>
                  <TableHead>Week</TableHead>
                  <TableHead>Posted</TableHead>
                  <TableHead>By</TableHead>
                  <TableHead>Link</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jobs.map((j) => (
                  <TableRow key={j.id}>
                    <TableCell>
                      <div className="flex gap-3">
                        <Thumb job={j} />
                        <div>
                          <div>{j.desc}</div>
                          {isAdJob(j) ? <div className="text-xs text-muted-foreground">Live in the ads</div> : null}
                          {j.notes.length ? <ReadMore text={`Note: ${j.notes[j.notes.length - 1].text}`} lines={2} className="mt-1 text-xs text-muted-foreground" /> : null}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{j.week}</TableCell>
                    <TableCell className="whitespace-nowrap">{j.posted_at ?? j.status_at ?? "—"}</TableCell>
                    <TableCell className="text-muted-foreground">{j.status_by ?? "—"}</TableCell>
                    <TableCell>
                      {j.links.length ? (
                        <div className="text-xs">{j.links.map((l) => <a key={l} href={l} className="mr-2 underline" target="_blank" rel="noreferrer">{isAdJob(j) ? "open file" : "open post"}</a>)}</div>
                      ) : <span className="text-muted-foreground">—</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">Nothing posted yet.</p>
      )}
    </>
  );
}

export default async function CreativePlanPage({ searchParams }: { searchParams: Promise<{ page?: string; e?: string; tab?: string }> }) {
  const email = await requireModule("creative");
  const q = await searchParams;
  const tab: PlanTab = q.tab && TAB_KEYS.includes(q.tab) ? (q.tab as PlanTab) : "today";
  const editor = isApprover(email);
  const week = await getCreativeWeek({ editor });

  if (!week) {
    return (
      <Shell title="Creative plan" email={email}>
        <p className="mt-4 text-sm text-muted-foreground">The live feed could not be built right now. Check the Shopify and GTech connections, then reload.</p>
      </Shell>
    );
  }

  const plan = week.feed;
  const shotSet = new Set(week.shotDesigns);

  return (
    <Shell title="Creative plan" email={email}>
      <FallbackNote text={fallbackFor("creative-plan")} />
      <p className="text-sm text-muted-foreground"><Info label="How this works">What the creative should make this week and why, from stock, offers and live ad sets. Units and public prices only, never cost or margin. Mark a job as you go.</Info></p>
      <p className="mt-2 text-xs text-muted-foreground">
        Week of {week.week} · feed generated {plan.generated} · stock as of {plan.stock_as_of}
      </p>
      {plan.note ? <ReadMore text={plan.note} lines={2} className="mt-2 text-xs text-amber-700" /> : null}
      {q.e ? (
        <Alert variant="error" className="mt-4">
          <AlertDescription className="text-inherit">{q.e}</AlertDescription>
        </Alert>
      ) : null}

      <TabBar active={tab} />

      {tab === "today" ? <TodayTab week={week} /> : null}
      {tab === "week" ? <WeekTab week={week} editor={editor} /> : null}
      {tab === "shoot" ? <ShootTab plan={plan} shotSet={shotSet} page={readPage(q.page)} /> : null}
      {tab === "done" ? <DoneTab jobs={week.done} /> : null}
      {tab === "rules" ? <RulesTab plan={plan} /> : null}
    </Shell>
  );
}
