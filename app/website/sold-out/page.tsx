import type { SoldOutLinks } from "@/lib/types";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { pickSoldOutPageAction } from "@/lib/actions/website";
import { requireWebsiteJobs } from "@/lib/access";
import { WEBSITE_NEW_DAYS } from "@/lib/constants";
import { soldOutLinks } from "@/lib/live/website";
import { isCeoApprover } from "@/lib/powers";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export default async function SoldOutLinksPage({ searchParams }: { searchParams: Promise<{ page?: string; ok?: string; error?: string }> }) {
  const email = await requireWebsiteJobs();
  const q = await searchParams;
  const ata = isCeoApprover(email);
  let data: SoldOutLinks | null = null;
  try {
    data = await soldOutLinks();
  } catch (e) {
    console.error("[website] sold-out links:", e instanceof Error ? e.message : e);
  }
  const list = data ? slicePage(data.rows, readPage(q.page)) : null;
  const choose = data?.rows.filter((r) => !r.from).length ?? 0;
  const targets = data?.targets ?? [];

  return (
    <Shell title="Sold-out links" email={email} info={<>A product that is gone sends people to its category page instead of an error page. This lists the sold-out products that have no such link yet. Read from Shopify and GTech, up to 15 minutes old.</>}>
      <Alert><AlertDescription className="text-inherit">This page only shows. The links are made by the Monday job on Ata&apos;s laptop. A page Ata chooses here is saved in this app, and goes to the store only when that job moves here.</AlertDescription></Alert>
      {q.ok ? <Alert variant="success" className="mt-4"><AlertDescription className="text-inherit">{q.ok}</AlertDescription></Alert> : null}
      {q.error ? <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">{q.error}</AlertDescription></Alert> : null}
      {!data || !list ? (
        <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">Shopify or GTech could not be read. Try again in a minute.</AlertDescription></Alert>
      ) : (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {[
              ["Without a link", data.rows.length, "Active in Shopify, not on the website, no stock in GTech"],
              ["Need a choice", choose, "The links already made do not say which category fits"],
              ["Already linked", data.linked, `Sold-out products that have one. The store holds ${data.links} such links in all`],
            ].map(([label, n, text]) => (
              <Card key={label}><CardContent><p className="text-sm text-muted-foreground">{label}</p><p className="font-heading text-2xl font-semibold tabular-nums">{n}</p><p className="text-xs text-muted-foreground">{text}</p></CardContent></Card>
            ))}
          </div>
          {data.fresh ? <p className="mt-3 text-sm text-muted-foreground">{data.fresh} more were made in the last {WEBSITE_NEW_DAYS} days. They are left out: they may be waiting for their first stock.</p> : null}
          {!data.rows.length ? <p className="mt-6 text-sm text-muted-foreground">Every sold-out product has a link.</p> : (
            <Card className="mt-4 py-0">
              <CardContent className="px-0">
                <Table>
                  <TableHeader>
                    <TableRow><TableHead>Product</TableHead><TableHead>Type</TableHead><TableHead>Made</TableHead><TableHead>Would go to</TableHead>{ata ? <TableHead>Choose the page</TableHead> : null}</TableRow>
                  </TableHeader>
                  <TableBody>
                    {list.rows.map((r) => (
                      <TableRow key={r.handle}>
                        <TableCell className="whitespace-normal">{r.title}<div className="text-xs text-muted-foreground">{r.handle}</div></TableCell>
                        <TableCell>{r.cat || "None"}</TableCell>
                        <TableCell className="whitespace-nowrap">{r.created}</TableCell>
                        <TableCell>
                          {r.target ? r.target : <Badge variant="outline" className="text-amber-700">Needs a choice</Badge>}
                          {r.from === "ata" ? <div className="text-xs text-muted-foreground">Chosen by Ata</div> : null}
                        </TableCell>
                        {ata ? (
                          <TableCell>
                            <form action={pickSoldOutPageAction} className="flex items-center gap-2">
                              <input type="hidden" name="product" value={r.handle} />
                              <NativeSelect name="target" size="sm" defaultValue={r.target} required aria-label={`Category page for ${r.title}`}>
                                <option value="" disabled>Choose</option>
                                {targets.map((t) => <option key={t} value={t}>{t}</option>)}
                              </NativeSelect>
                              <Button type="submit" variant="outline" size="sm">Save</Button>
                            </form>
                          </TableCell>
                        ) : null}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
          <Pager {...list} href={(n) => pageHref("/website/sold-out", {}, n)} />
        </>
      )}
    </Shell>
  );
}
