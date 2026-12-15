import { COMPETITOR_DAYS, COMPETITORS_MAX } from "@/lib/constants";
import type { Competitor, CompetitorScan, CreativeIdea, IgAccount } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Field, Note } from "@/components/studio/ui";
import { addCompetitorAction, removeCompetitorAction, scanCompetitorsAction } from "@/lib/actions/competitors";
import { adLibraryLink } from "@/lib/api/ad-library";
import { competitorList, lastScan, scanGate } from "@/lib/services/competitors";

const num = new Intl.NumberFormat("en-PK");
const H3 = "mt-6 font-heading text-sm font-medium";
const OUT = buttonVariants({ variant: "link", size: "sm", className: "h-auto p-0" });

function pktTime(iso: string) {
  return new Date(Date.parse(iso) + 5 * 3600_000).toISOString().slice(0, 16).replace("T", " ") + " PKT";
}

function AccountRow({ a, us }: { a: IgAccount; us?: boolean }) {
  return (
    <TableRow className={us ? "bg-muted/50 font-medium" : undefined}>
      <TableCell>
        <a href={`https://www.instagram.com/${a.username}/`} target="_blank" rel="noreferrer" className="underline underline-offset-2">@{a.username}</a>
        {us ? <Badge variant="secondary" className="ml-2">us</Badge> : null}
      </TableCell>
      <TableCell className="text-right tabular-nums">{num.format(a.followers)}</TableCell>
      <TableCell className="text-right tabular-nums">{a.posts}</TableCell>
      <TableCell className="text-right tabular-nums">{a.perWeek}</TableCell>
      <TableCell className="text-right tabular-nums">{a.reels} / {a.carousels} / {a.photos}</TableCell>
      <TableCell className="text-right tabular-nums">{a.avgLikes == null ? "hidden" : num.format(a.avgLikes)}</TableCell>
      <TableCell className="text-right tabular-nums">{a.avgComments}</TableCell>
      <TableCell className="text-right tabular-nums">{a.per1k ?? "–"}</TableCell>
    </TableRow>
  );
}

function Ideas({ title, items }: { title: string; items: CreativeIdea[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h4 className="font-heading text-sm font-medium">{title}</h4>
      <ul className="mt-2 grid gap-2">
        {items.map((idea) => (
          <li key={idea.title}>
            <Card size="sm">
              <CardHeader>
                <CardTitle>{idea.title}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-1">
                <p>{idea.make}</p>
                {idea.why ? <p className="text-muted-foreground">Why: {idea.why}</p> : null}
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Competitors on Instagram and in the Meta Ad Library: the list of accounts, the last scan's comparison with us, their
 * best posts, the ads they run, and the AI's ideas for models, posts and videos. Shown in the CEO room's Creative tab
 * and on Creative, Competitors. `from` is the page it sits on, so its forms come back there; `message` is a problem
 * to show from the last form.
 */
export async function Competitors({ from, message }: { from: "/ceo/creative" | "/creative/competitors"; message?: string }) {
  let list: Competitor[] = [];
  let scan: CompetitorScan | null = null;
  let error = "";
  try {
    [list, scan] = await Promise.all([competitorList(), lastScan()]);
  } catch {
    error = "The competitor list could not be read. Reload the page to try again.";
  }
  const gate = scanGate();
  const fromField = <input type="hidden" name="from" value={from} />;
  const ads = scan?.ads ?? [];

  return (
    <section id="competitors" className="scroll-mt-16">
      {error ? <Note tone="problem">{error}</Note> : null}
      {message ? <Note tone="problem">{message}</Note> : null}

      <Card className="mt-3">
        <CardHeader>
          <CardTitle>Accounts to compare with</CardTitle>
          <CardDescription>
            {list.length} of {COMPETITORS_MAX}. Instagram accounts must be public business or creator accounts. Add the brand&apos;s Facebook Page to read its ads as well.
          </CardDescription>
          <CardAction>
            <form action={scanCompetitorsAction}>
              {fromField}
              <Button type="submit" disabled={!!gate || list.length === 0}>{scan ? "Scan again" : "Scan and write ideas"}</Button>
            </form>
          </CardAction>
        </CardHeader>
        <CardContent className="grid gap-4">
          {list.length ? (
            <ul className="flex flex-wrap gap-2">
              {list.map((c) => (
                <li key={c.username}>
                  <Badge variant="outline" className="h-auto gap-2 py-1 pr-1 pl-2.5 text-sm">
                    @{c.username}
                    <span className="text-muted-foreground">{c.pageId ? "ads on" : "no Facebook Page"}</span>
                    <form action={removeCompetitorAction}>
                      {fromField}
                      <input type="hidden" name="username" value={c.username} />
                      <Button type="submit" variant="ghost" size="xs" aria-label={`Remove ${c.username}`}>Remove</Button>
                    </form>
                  </Badge>
                </li>
              ))}
            </ul>
          ) : null}
          <form action={addCompetitorAction} className="grid gap-3 sm:grid-cols-[14rem_1fr_auto] sm:items-end">
            {fromField}
            <Field id="competitor-username" label="Instagram username">
              <Input id="competitor-username" name="username" required maxLength={80} placeholder="outfitters_pk" />
            </Field>
            <Field id="competitor-page" label="Facebook Page id or Ad Library link (optional)">
              <Input id="competitor-page" name="page" maxLength={400} placeholder="Paste the brand's Ad Library link, or its Page id" />
            </Field>
            <Button type="submit" variant="outline">Add</Button>
          </form>
        </CardContent>
        <CardFooter className="text-muted-foreground">
          {gate || (scan ? `Last scan ${pktTime(scan.at)}. A scan reads every account and takes a minute or two.` : "No scan yet. A scan reads every account and takes a minute or two.")}
        </CardFooter>
      </Card>

      {scan ? (
        <>
          {scan.failed.length ? <Note>Not read in the last scan: {scan.failed.map((f) => `@${f.username} (${f.error})`).join("; ")}</Note> : null}

          <h3 className={H3}>Last {COMPETITOR_DAYS} days on Instagram</h3>
          <Card className="mt-2 py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Account</TableHead>
                  <TableHead className="text-right">Followers</TableHead>
                  <TableHead className="text-right">Posts</TableHead>
                  <TableHead className="text-right">A week</TableHead>
                  <TableHead className="text-right">Reels / carousels / photos</TableHead>
                  <TableHead className="text-right">Likes a post</TableHead>
                  <TableHead className="text-right">Comments a post</TableHead>
                  <TableHead className="text-right">Reactions per 1,000 followers</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {scan.us ? <AccountRow a={scan.us} us /> : null}
                {scan.accounts.map((a) => (
                  <AccountRow key={a.username} a={a} />
                ))}
              </TableBody>
            </Table>
          </Card>
          {!scan.us ? <p className="mt-2 text-sm text-muted-foreground">Our own Instagram numbers could not be read in this scan.</p> : null}

          <h3 className={H3}>Their best posts</h3>
          <ul className="mt-2 grid gap-3">
            {scan.accounts.filter((a) => a.top.length).map((a) => (
              <li key={a.username}>
                <Card>
                  <CardHeader>
                    <CardTitle>@{a.username}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ul className="grid gap-4 sm:grid-cols-3">
                      {a.top.map((p) => (
                        <li key={p.permalink} className="flex gap-3">
                          {p.image ? (
                            // Instagram's picture addresses stop working after a while; scan again to renew them.
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={p.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-28 w-20 shrink-0 rounded-md bg-muted object-cover" />
                          ) : (
                            <div className="h-28 w-20 shrink-0 rounded-md bg-muted" />
                          )}
                          <div className="grid min-w-0 content-start gap-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant="secondary">{p.kind}</Badge>
                              <span className="text-muted-foreground">{p.at}</span>
                            </div>
                            <p className="tabular-nums">{p.likes == null ? "likes hidden" : `${num.format(p.likes)} likes`} · {num.format(p.comments)} comments</p>
                            <p className="line-clamp-3 text-muted-foreground">{p.caption}</p>
                            <a href={p.permalink} target="_blank" rel="noreferrer" className={`${OUT} justify-self-start`}>Open post</a>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {list.length ? (
        <>
          <h3 className={H3}>Their ads</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Meta&apos;s Ad Library gives this page only the ads that were also shown in the United Kingdom or the European Union. An ad shown only in Pakistan is not sent to us, so use &quot;Open in Ad Library&quot; to see everything a brand runs here.
          </p>
          <ul className="mt-2 grid gap-3">
            {list.map((c) => {
              const found = ads.find((a) => a.username === c.username);
              return (
                <li key={c.username}>
                  <Card>
                    <CardHeader>
                      <CardTitle>@{c.username}</CardTitle>
                      <CardDescription>
                        {!scan ? "Not scanned yet." : !found ? "Not in the last scan. Scan again." : found.error || (found.ads.length ? `${found.ads.length} ${found.ads.length === 1 ? "ad" : "ads"} running in the UK or EU, longest-running first.` : "No ads running in the UK or EU.")}
                      </CardDescription>
                      <CardAction>
                        <a href={adLibraryLink(c.pageId, c.username)} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })}>Open in Ad Library</a>
                      </CardAction>
                    </CardHeader>
                    {found?.ads.length ? (
                      <CardContent>
                        <ul className="grid gap-3 sm:grid-cols-2">
                          {found.ads.map((ad) => (
                            <li key={ad.id} className="grid content-start gap-1 rounded-lg border p-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge variant={ad.days >= 30 ? "default" : "secondary"}>Running {ad.days} {ad.days === 1 ? "day" : "days"}</Badge>
                                {ad.platforms.map((pl) => (
                                  <Badge key={pl} variant="outline">{pl}</Badge>
                                ))}
                              </div>
                              {ad.title ? <p className="font-medium">{ad.title}</p> : null}
                              <p className="line-clamp-4 text-muted-foreground">{ad.text || "This ad has no words, only a picture or video."}</p>
                              <a href={`https://www.facebook.com/ads/library/?id=${ad.id}`} target="_blank" rel="noreferrer" className={`${OUT} justify-self-start`}>See the ad</a>
                            </li>
                          ))}
                        </ul>
                      </CardContent>
                    ) : null}
                  </Card>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}

      {scan ? (
        <>
          <h3 className={H3}>Ideas from the comparison</h3>
          {scan.ideasError ? <Note>{scan.ideasError}</Note> : null}
          {scan.ideas ? (
            <>
              <Card className="mt-2">
                <CardContent className="grid gap-2">
                  <p>{scan.ideas.summary}</p>
                  {scan.ideas.gaps.length ? (
                    <ul className="list-disc pl-5">
                      {scan.ideas.gaps.map((g) => (
                        <li key={g}>{g}</li>
                      ))}
                    </ul>
                  ) : null}
                </CardContent>
              </Card>
              <div className="mt-4 grid gap-6 lg:grid-cols-3">
                <Ideas title="Models to add" items={scan.ideas.models} />
                <Ideas title="Posts to make" items={scan.ideas.posts} />
                <Ideas title="Videos to make" items={scan.ideas.videos} />
              </div>
              <p className="mt-3 text-sm text-muted-foreground">Written by AI from the numbers, posts and ads above. Use them as starting points; do not copy a competitor&apos;s post or ad.</p>
            </>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
