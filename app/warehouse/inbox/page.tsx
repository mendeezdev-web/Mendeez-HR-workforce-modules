import { DEMAND_ADMIN_ROLES, DEMAND_ERROR_TEXT, READ_ONLY_ROLES, INBOX_KINDS, INBOX_KIND_LABEL, INBOX_STATUS, INBOX_VIEWS, INBOX_VIEW_LABEL } from "@/lib/constants";
import { InboxItems } from "@/components/inbox-items";
import { NavMenu } from "@/components/nav-menu";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { ReadMore } from "@/components/read-more";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { canOpen, person } from "@/lib/access";
import { decideDemand } from "@/lib/actions/warehouse";
import { requireUser } from "@/lib/session";
import { getWarehouseInbox, inboxHref, inboxShops } from "@/lib/live/warehouse-inbox";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");

function when(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "—";
  return new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function tone(status: string) {
  if (status === "declined") return "text-red-700";
  if (status === "approved" || status === "on_way" || status === "received") return "text-emerald-700";
  if (status === "requested") return "text-amber-700";
  return "text-muted-foreground";
}

export default async function WarehouseInboxPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; kind?: string; shop?: string; q?: string; page?: string; e?: string }>;
}) {
  const email = await requireUser();
  const raw = await searchParams;
  const data = await getWarehouseInbox(raw);
  const canDecide = canOpen(email, "warehouse") && !READ_ONLY_ROLES.has(person(email)?.role || "");
  const canClose = DEMAND_ADMIN_ROLES.has(person(email)?.role || "");
  const flag = raw.e === "moved" ? "Request updated." : raw.e ? DEMAND_ERROR_TEXT[raw.e] ?? "" : "";
  const rows = slicePage(data.rows, readPage(raw.page));
  const query = { view: data.view === "open" ? undefined : data.view, kind: data.kind === "all" ? undefined : data.kind, shop: data.shop || undefined, q: data.q || undefined };

  return (
    <Shell title="Demand inbox" email={email}>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`What the shops have asked the warehouse to send. Pending verification still needs the barcode, colour, size, and quantity checked. Verified means print the picking list and mark it on the way when it leaves. On the way waits for the shop to confirm it arrived. The advice is pieces and how fast that shop sells the design. Cost is not on this page. Verify, not approve, on the way and received are set from the buttons on each request.${data.stockAt ? ` Stock as of ${when(data.stockAt.slice(0, 10))}.` : ""}`}
      />
      {data.error ? (
        <Card className="mt-4">
          <CardContent>{data.error}</CardContent>
        </Card>
      ) : null}
      {flag ? (
        <Alert variant={raw.e === "moved" ? "success" : "error"} className="mt-4">
          <AlertDescription className="text-inherit">{flag}</AlertDescription>
        </Alert>
      ) : null}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Pending verification</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.pending)}</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Verified</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.verified)}</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">On the way</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.moving)}</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Completed, 30 days</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.done)}</p></CardContent></Card>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <NavMenu label="Show" items={INBOX_VIEWS.map((view) => ({ href: inboxHref({ view, kind: data.kind, shop: data.shop }), label: INBOX_VIEW_LABEL[view], current: data.view === view }))} />
        <NavMenu label="Kind" items={INBOX_KINDS.map((kind) => ({ href: inboxHref({ view: data.view, kind, shop: data.shop }), label: INBOX_KIND_LABEL[kind], current: data.kind === kind }))} />
        <NavMenu label="Shop" items={[{ href: inboxHref({ view: data.view, kind: data.kind, shop: "" }), label: "All shops", current: !data.shop }, ...inboxShops().map((shop) => ({ href: inboxHref({ view: data.view, kind: data.kind, shop: shop.code }), label: shop.name, current: data.shop === shop.code }))]} />
      </div>
      <form action="/warehouse/inbox" className="mt-3 flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value={data.view} />
        {data.kind !== "all" ? <input type="hidden" name="kind" value={data.kind} /> : null}
        {data.shop ? <input type="hidden" name="shop" value={data.shop} /> : null}
        <Label className="leading-normal font-normal">Search <Input name="q" defaultValue={data.q} placeholder="Shop, design, colour, barcode" className="w-auto" /></Label>
        <Button type="submit" variant="outline">Search</Button>
      </form>
      <p className="mt-3 text-sm text-muted-foreground">{rows.total} in this view.</p>
      <div className="mt-3 flex flex-col gap-3">
        {rows.rows.map((row) => (
          <Card key={row.id}>
            <CardContent>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-base font-medium">
                    <span>{row.shop}</span>
                    <span className="font-normal text-muted-foreground">#{row.id}</span>
                    {row.urgent ? <Badge variant="destructive">Urgent</Badge> : null}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {row.kind === "stock" ? `Stock · ${num.format(row.items.length)} ${row.items.length === 1 ? "design" : "designs"}` : "Supplies"} · {num.format(row.asked)} {row.asked === 1 ? "piece" : "pieces"} asked · {when(row.created)}
                  </p>
                  {row.kind === "stock" ? null : <p className="mt-1 text-sm">{row.title}{row.detail ? <span className="text-muted-foreground"> · {row.detail}</span> : null}</p>}
                  {row.note ? <ReadMore className="mt-1 text-sm" lines={2} text={`Note: ${row.note}`} /> : null}
                  {row.repeats ? <p className="mt-1 text-sm text-muted-foreground">Asked {row.repeats} other time{row.repeats === 1 ? "" : "s"} in 60 days.</p> : null}
                </div>
                <div className="flex flex-col items-end gap-1">
                  <Badge variant="outline" className={tone(row.status)}>{INBOX_STATUS[row.status] || row.status}</Badge>
                  <p className="flex gap-2 text-sm">
                    <a href={`/warehouse/inbox/export?id=${row.id}`} className="underline">Download (CSV)</a>
                    <a href={`/warehouse/inbox/export?id=${row.id}&format=xlsx`} className="underline">Excel</a>
                  </p>
                </div>
              </div>
              {row.items.length ? <InboxItems id={row.id} items={row.items} /> : null}
              {canDecide && (row.status === "requested" || row.status === "approved" || row.status === "on_way") ? (
                <div className="mt-3 grid gap-3 border-t pt-3 sm:grid-cols-2">
                  {row.status === "requested" ? (
                    <>
                      <form action={decideDemand} className="flex items-center gap-2">
                        <input type="hidden" name="id" value={row.id} />
                        <input type="hidden" name="seen" value={row.version} />
                        <input type="hidden" name="to" value="approved" />
                        <Button type="submit" size="sm">Verify</Button>
                      </form>
                      <form action={decideDemand} className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="id" value={row.id} />
                        <input type="hidden" name="seen" value={row.version} />
                        <input type="hidden" name="to" value="declined" />
                        <Input name="note" required maxLength={240} placeholder="Reason for not approving" aria-label={`Reason for not approving #${row.id}`} className="w-64" />
                        <Button type="submit" variant="outline" size="sm">Not approve</Button>
                      </form>
                    </>
                  ) : null}
                  {row.status === "approved" ? (
                    <form action={decideDemand} className="flex flex-wrap items-center gap-2">
                      <input type="hidden" name="id" value={row.id} />
                      <input type="hidden" name="seen" value={row.version} />
                      <input type="hidden" name="to" value="on_way" />
                      <Input name="ref" maxLength={60} placeholder="Dispatch reference" aria-label={`Dispatch reference for #${row.id}`} className="w-56" />
                      <Button type="submit" size="sm">Mark on the way</Button>
                    </form>
                  ) : null}
                  {row.status === "on_way" ? (
                    canClose ? (
                      <form action={decideDemand} className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="id" value={row.id} />
                        <input type="hidden" name="seen" value={row.version} />
                        <input type="hidden" name="to" value="received" />
                        <Input name="note" maxLength={240} placeholder="Why you are closing it for the shop" aria-label={`Why #${row.id} is closed for the shop`} className="w-64" />
                        <Button type="submit" variant="outline" size="sm">Close for the shop</Button>
                      </form>
                    ) : (
                      <p className="text-sm text-muted-foreground">Waiting for the shop to confirm it arrived.</p>
                    )
                  ) : null}
                  {row.status === "requested" || row.status === "approved" ? (
                    <form action={decideDemand} className="flex flex-wrap items-center gap-2">
                      <input type="hidden" name="id" value={row.id} />
                      <input type="hidden" name="seen" value={row.version} />
                      <input type="hidden" name="to" value="cancelled" />
                      <Input name="note" maxLength={240} placeholder="Why it is cancelled (optional)" aria-label={`Why #${row.id} is cancelled`} className="w-64" />
                      <Button type="submit" variant="outline" size="sm">Cancel request</Button>
                    </form>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>
        ))}
        {!rows.total ? (
          <Card>
            <CardContent className="text-muted-foreground">Nothing in this view.</CardContent>
          </Card>
        ) : null}
      </div>
      <Pager {...rows} href={(n) => pageHref("/warehouse/inbox", query, n)} />
    </Shell>
  );
}
