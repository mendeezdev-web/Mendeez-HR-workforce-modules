import { DEFAULT_POOLS } from "@/lib/constants";
import type { Pools, StoredPlan } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule } from "@/lib/access";
import { lockPushPlan, setPushPlanStatus } from "@/lib/actions/push";
import { checkPushInput, getPushView, runAllocator, withExpiry } from "@/lib/live/push-plan";
import { entriesOf, parsePush } from "@/lib/push-params";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");
const POOLS: { id: keyof Pools; label: string; key: "rn" | "b5" | "b3" | "sale" | "b2g1" }[] = [
  { id: "rn", label: "Red November tables", key: "rn" },
  { id: "b5", label: "5% bonus", key: "b5" },
  { id: "b3", label: "3% bonus", key: "b3" },
  { id: "sale", label: "Sale %", key: "sale" },
  { id: "b2g1", label: "B2G1", key: "b2g1" },
];

const STATUS_LABEL: Record<string, string> = {
  ok: "Fits",
  capped: "Stopped at physical max",
  "over-max": "Over physical max",
  "over-ceiling": "Over working ceiling",
};

type SP = Record<string, string | string[] | undefined>;

export default async function PushPage({ searchParams }: { searchParams: Promise<SP> }) {
  const email = await requireModule("planning");
  const q = await searchParams;
  const entries = entriesOf(q);
  const input = parsePush(entries);
  const building = q.build === "1";
  const hasParams = entries.length > 0;
  const view = await getPushView(email);

  let built: ReturnType<typeof runAllocator> | null = null;
  let buildError = "";
  if (building) {
    const checked = checkPushInput({ requests: input.requests, pools: input.pools, tol: input.tol });
    if (!checked.ok) buildError = checked.error;
    else built = runAllocator(view.model, view.redOverMax, checked.value);
  }
  const poolOn = (id: keyof Pools) => (hasParams ? input.pools[id] : DEFAULT_POOLS[id]);
  const tolValue = String(Math.round(input.tol * 100));
  const notice = typeof q.locked === "string" ? q.locked : "";
  const warn = typeof q.w === "string" ? q.w : "";
  const err = typeof q.e === "string" ? q.e : "";
  const updated = typeof q.updated === "string" ? q.updated : "";

  return (
    <Shell title="Push to shops" email={email}>
      <ReadMore
        className="text-sm text-muted-foreground"
        lines={2}
        text="Type the pieces each shop should get. The plan fills each number from the Factory pool in complete size runs, split by the shop's own category sales. Nothing here writes to GTech until a warehouse transfer is raised from the plan."
      />
      {view.errors.length ? <p className="mt-3 text-sm">Some feeds did not answer: {view.errors.join("; ")}.</p> : null}
      {notice ? <p className="mt-3 rounded-xl bg-card p-3 text-sm ring-1 ring-foreground/10">Locked as {notice}.{warn ? ` Notes: ${warn}` : ""}</p> : null}
      {updated ? <p className="mt-3 rounded-xl bg-card p-3 text-sm ring-1 ring-foreground/10">Updated {updated}.</p> : null}
      {err ? <p className="mt-3 rounded-xl bg-card p-3 text-sm ring-1 ring-foreground/10">{err}</p> : null}
      {buildError ? <p className="mt-3 rounded-xl bg-card p-3 text-sm ring-1 ring-foreground/10">{buildError}</p> : null}

      <form method="get" action="/planning/push" className="mt-4 space-y-3">
        <input type="hidden" name="build" value="1" />
        <div className="overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Shop</TableHead>
                <TableHead className="text-right">On hand</TableHead>
                <TableHead className="text-right">On the way</TableHead>
                <TableHead className="text-right">Working ceiling</TableHead>
                <TableHead className="text-right">Physical max</TableHead>
                <TableHead className="text-right">Room</TableHead>
                <TableHead>Pieces to send</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {view.shops.map((s) => (
                <TableRow key={s.code}>
                  <TableCell>{s.name}<span className="block text-muted-foreground">{s.code}</span></TableCell>
                  <TableCell className="text-right tabular-nums">{num.format(s.onhand)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num.format(s.incoming)}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.wc ? num.format(s.wc) : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.pmax ? num.format(s.pmax) : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.room == null ? "—" : num.format(s.room)}</TableCell>
                  <TableCell>
                    <input
                      name={`r_${s.code}`}
                      type="number"
                      min={0}
                      max={1000}
                      step={5}
                      defaultValue={input.requests[s.code] ?? ""}
                      placeholder="0"
                      className="w-24 rounded-md border bg-background px-2 py-1 text-sm"
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        <div className="flex flex-wrap items-center gap-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">
          {POOLS.map((p) => (
            <label key={p.id} className="flex items-center gap-1">
              <input type="checkbox" name="pool" value={p.id} defaultChecked={poolOn(p.id)} />
              {p.label} <span className="text-muted-foreground">({num.format(view.pools[p.key])} pcs)</span>
            </label>
          ))}
          <label className="flex items-center gap-1">
            Tolerance
            <select name="tol" defaultValue={tolValue} className="rounded-md border bg-background px-1 py-1">
              {[5, 10, 15, 20].map((t) => (
                <option key={t} value={t / 100}>±{t}%</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1">
            Note
            <input name="note" defaultValue={input.note} maxLength={200} className="w-64 rounded-md border bg-background px-2 py-1" />
          </label>
          <Button type="submit">Build plan</Button>
        </div>
      </form>
      <p className="mt-2 text-sm text-muted-foreground">
        Factory pool: {num.format(view.pools.units)} pieces on discounted or bonus designs. Stock as of {view.stockAsOf ? view.stockAsOf.slice(0, 16) : "—"}.
        {view.canEdit ? "" : " You can read this screen. Planning or an admin locks a plan."}
      </p>

      {built ? (
        <section className="mt-6">
          <h2 className="text-sm font-medium">Preview</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {num.format(built.result.totals.units)} pieces in {num.format(built.result.totals.lines)} pick lines.
            {built.redOnly ? " Red Rs tables only." : ` Tolerance ±${Math.round(built.result.tol * 100)}%.`}
            {built.result.truncated ? " The breadth pass hit its guard, so a shop may be short." : ""}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3">
            {built.result.shops.map((s) => (
              <div key={s.code} className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">{s.name}</p>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  {num.format(s.allocated)} <span className="text-sm text-muted-foreground">/ {num.format(s.requested)}</span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {s.sets} sets · {s.colourways} colours · {STATUS_LABEL[s.status]}
                  {s.shortfall ? ` · short: ${s.shortfall}` : ""}
                </p>
              </div>
            ))}
          </div>
          <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Shop</TableHead>
                  <TableHead>Design</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Colour · size</TableHead>
                  <TableHead className="text-right">Units</TableHead>
                  <TableHead>Offer</TableHead>
                  <TableHead>Why</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {built.result.lines.slice(0, 300).map((l) => (
                  <TableRow key={`${l.shop}-${l.barcode}`}>
                    <TableCell>{l.shop_name}</TableCell>
                    <TableCell>{l.design}<span className="block text-muted-foreground">{l.desc || l.item}</span></TableCell>
                    <TableCell>{l.cat}</TableCell>
                    <TableCell>{l.colour} <strong>{l.size}</strong><span className="block text-muted-foreground">{l.barcode}</span></TableCell>
                    <TableCell className="text-right tabular-nums">{l.units}</TableCell>
                    <TableCell>{l.offer || <span className="text-muted-foreground">full price</span>}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{l.why}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {built.result.lines.length > 300 ? <p className="mt-2 text-sm text-muted-foreground">Showing 300 of {num.format(built.result.lines.length)} lines. The locked plan keeps all of them.</p> : null}

          {view.canEdit && built.result.lines.length ? (
            <form action={lockPushPlan} className="mt-4 flex flex-wrap items-end gap-3">
              {Object.entries(input.requests).map(([code, n]) => (
                <input key={code} type="hidden" name={`r_${code}`} value={n} />
              ))}
              {POOLS.filter((p) => input.pools[p.id]).map((p) => (
                <input key={p.id} type="hidden" name="pool" value={p.id} />
              ))}
              <input type="hidden" name="tol" value={built.input.tol} />
              <input type="hidden" name="note" value={input.note} />
              <input type="hidden" name="expect" value={built.result.totals.units} />
              <Button type="submit">Lock plan</Button>
              <span className="text-sm text-muted-foreground">
                Locking re-checks every line against the current stock. It refuses if the total has moved since this preview.
              </span>
            </form>
          ) : null}
        </section>
      ) : null}

      <section className="mt-8">
        <h2 className="text-sm font-medium">Locked plans</h2>
        {!view.plans.length ? (
          <p className="mt-2 text-sm text-muted-foreground">No plan has been locked yet.</p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Plan</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Shops</TableHead>
                  <TableHead className="text-right">Pieces</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.plans.map((p) => (
                  <PlanRow key={p.id} plan={withExpiry(p)} canEdit={view.canEdit} />
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <p className="mt-6 text-sm">
        <Link href="/planning" className="underline">Back to Planning</Link>
      </p>
    </Shell>
  );
}

function PlanRow({ plan, canEdit }: { plan: StoredPlan; canEdit: boolean }) {
  const shops = Object.values(plan.summary.shops).map((s) => `${s.name} ${num.format(s.allocated)}/${num.format(s.requested)}`).join(", ");
  const open = plan.status === "locked" || plan.status === "expired";
  return (
    <TableRow>
      <TableCell>
        {plan.id}
        <span className="block text-muted-foreground">{plan.at} · {plan.by.split("@")[0]}{plan.status === "locked" ? ` · expires ${plan.expires_at.slice(0, 10)}` : ""}</span>
        {plan.note ? <span className="block text-muted-foreground">{plan.note}</span> : null}
      </TableCell>
      <TableCell>{plan.status}</TableCell>
      <TableCell className="text-sm">{shops}</TableCell>
      <TableCell className="text-right tabular-nums">
        {num.format(plan.summary.total_units)}
        <span className="block text-muted-foreground">{num.format(plan.summary.lines)} lines</span>
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <a href={`/planning/push/csv?id=${encodeURIComponent(plan.id)}`} className="underline">CSV</a>
          {canEdit && open ? (
            <>
              <form action={setPushPlanStatus}>
                <input type="hidden" name="id" value={plan.id} />
                <input type="hidden" name="status" value="done" />
                <button type="submit" className="rounded-md border px-2 py-1">Done, transfer raised</button>
              </form>
              <form action={setPushPlanStatus}>
                <input type="hidden" name="id" value={plan.id} />
                <input type="hidden" name="status" value="cancelled" />
                <button type="submit" className="rounded-md border px-2 py-1">Cancel</button>
              </form>
            </>
          ) : null}
        </div>
      </TableCell>
    </TableRow>
  );
}
