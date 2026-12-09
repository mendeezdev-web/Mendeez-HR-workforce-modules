import { SECTION_TITLE } from "@/lib/constants";
import Link from "next/link";
import { FallbackNote } from "@/components/fallback-note";
import { ReadMore } from "@/components/read-more";
import { fallbackFor } from "@/lib/live/fallback-state";
import { loadReturns } from "@/lib/live/ecom-returns";
import { Banner, DataTable, Kpi, Missing, Panel, int, money, pct, rsC } from "./common";

// the courier card's own state: why the PostEx or GTech part is not read, set by lib/live/rto-builder.ts
const COURIER_KEY = "courier_summary.json";

export async function ReturnsView({ cut }: { cut?: string }) {
  const d = await loadReturns();
  const r = d.report;
  const byCh = d.byChannel;
  const couriers = d.couriers;
  const courierNote = <FallbackNote text={fallbackFor(COURIER_KEY)} />;

  const courierPanel = couriers ? (
    <Panel title="Couriers · returns and money" sub={`every parcel from ${couriers.from} to ${couriers.to} · built ${couriers.generated} · last 3 months = ${couriers.recent_months.join(", ")}`}>
      <DataTable
        cols={[
          { label: "Courier" },
          { label: "Parcels sent", right: true },
          { label: "Return rate, all time", right: true },
          { label: "Return rate, last 3 months", right: true },
          { label: "Returns not posted in GTech", right: true },
          { label: "Not delivered, not returned", right: true },
          { label: "Cash collected", right: true },
          { label: "Paid to us", right: true },
          { label: "Still owed", right: true },
        ]}
        rows={couriers.couriers.map((c) => [
          <span key="c">
            <b>{c.courier}</b>
            <span className="block text-xs text-muted-foreground">
              {c.first} to {c.last}
            </span>
          </span>,
          int(c.dispatched),
          pct(c.return_rate),
          c.recent_return_rate == null ? <span key="n" className="text-muted-foreground">not used</span> : pct(c.recent_return_rate),
          c.returns_not_posted == null ? (
            <span key="pn" className="text-muted-foreground">not read</span>
          ) : c.returns_not_posted ? (
            <span key="p" className="text-amber-700">{int(c.returns_not_posted)}</span>
          ) : (
            "0"
          ),
          c.missing == null ? (
            <span key="m0" className="text-muted-foreground">not read</span>
          ) : c.missing ? (
            <span key="m">
              {int(c.missing)}
              <span className="block text-xs text-muted-foreground">{money(c.missing_value)}</span>
            </span>
          ) : (
            "0"
          ),
          money(c.cod_collected),
          c.paid == null ? (
            <span key="u" className="text-muted-foreground">not read</span>
          ) : (
            money(c.paid)
          ),
          c.still_owed == null ? (
            <span key="so" className="text-muted-foreground">not read</span>
          ) : c.still_owed ? (
            <span key="o" title={c.owed_basis} className="text-red-700">
              {money(c.still_owed)}
              <span className="block text-xs text-muted-foreground">
                {int(c.still_owed_parcels ?? 0)} parcels{c.courier !== "PostEx" && !c.paid_known ? " · unconfirmed" : ""}
              </span>
            </span>
          ) : (
            "0"
          ),
        ])}
      />
    </Panel>
  ) : (
    <div className="mt-4">
      <Missing name="Courier returns card" file="PostEx live read" />
    </div>
  );

  if (!r || !r.available) {
    return (
      <>
        {courierNote}
        <p className="mt-4 text-sm text-muted-foreground">Courier returns (RTO) and pre-dispatch cancellations: where they come from, what each fix is worth per month, and the other money sitting in the order flow.</p>
        {r && !r.available ? (
          <Banner tone="bad">
            <ReadMore text={`Returns report not available: ${r.reason || "no data yet"}`} lines={2} />
          </Banner>
        ) : (
          <div className="mt-4">
            <Missing name="Returns report" file="Shopify, PostEx and GTech live read" />
          </div>
        )}
        {courierPanel}
      </>
    );
  }

  const H = r.headline;
  const bl = H.universe_rto_pct ?? H.rto_pct;
  const cutKeys = Object.keys(r.cuts);
  const activeCut = cut && r.cuts[cut] ? cut : cutKeys[0];
  const cutData = activeCut ? r.cuts[activeCut] : undefined;
  const O = r.other;
  const W = r.window;

  return (
    <>
      {courierNote}
      <p className="mt-4 text-sm text-muted-foreground">
        Courier returns (RTO) and pre-dispatch cancellations: where they come from, what each fix is worth per month, and the other money sitting in the order flow.
      </p>

      <Banner tone="info">
        <ReadMore text={r.data_age_warning ?? ""} lines={2} className="font-bold" />
        <ReadMore text={r.scope_note ?? ""} lines={2} className="mt-1" />
      </Banner>

      <section className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Kpi
          label="Courier returns (RTO)"
          value={pct(bl)}
          sub={`settled parcels · ${r.headline.settled_window}`}
          tone={bl != null && bl > 16 ? "bad" : bl != null && bl < 13 ? "good" : "warn"}
        />
        <Kpi
          label="Latest settled month"
          value={H.latest_settled ? pct(H.latest_settled.rto_pct) : "—"}
          sub={H.latest_settled ? `${H.latest_settled.ym}${H.prior_settled ? ` · prior ${pct(H.prior_settled.rto_pct)}` : ""}` : "no settled month yet"}
        />
        <Kpi
          label="Parcels back · last 30 days"
          value={int(H.returns_last_30d_n)}
          tone="warn"
          sub={`≈ ${rsC(H.returns_last_30d_cost_pkr)} at Rs ${int(H.cost_per_return_pkr)} each${H.cost_basis === "ASSUMPTION" ? " · assumption" : ""}`}
        />
        <Kpi
          label="Prepaid share · 30 days"
          value={pct(H.prepaid_share_30d_pct)}
          sub={`${int(H.orders_30d_n ?? null)} orders · COD ${pct(H.cod_share_30d_pct ?? null)}`}
        />
        <Kpi
          label="Cancelled before dispatch · 30 days"
          value={pct(H.cancelled_30d_pct ?? null)}
          tone="dim"
          sub={`${int(H.cancelled_30d_n ?? null)} orders · Shopify cancellations`}
        />
      </section>

      {r.honesty?.length ? (
        <ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
          {r.honesty.map((h, i) => (
            <li key={i}>
              <ReadMore text={h} lines={2} />
            </li>
          ))}
        </ul>
      ) : null}

      {courierPanel}

      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        <Panel title="Levers · ranked by Rs per month" sub="upper bound if the segment returned at the reference rate · read the calculation before acting">
          {r.levers.length ? (
            <ul className="space-y-3 text-sm">
              {r.levers.map((l) => (
                <li key={l.rank} className="border-b border-foreground/10 pb-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <b>
                        {l.rank}. {l.title}
                      </b>
                      {l.low_n ? <span className="ml-2 text-xs text-muted-foreground">low n</span> : null}
                      <div className="text-xs text-muted-foreground">
                        {l.segment} · <b>{pct(l.rto_pct)}</b> vs {pct(l.reference_pct)} {l.reference} · {int(l.orders_per_month)} orders a month
                        {l.avoidable_returns_per_month != null ? ` · about ${l.avoidable_returns_per_month} returns avoidable` : ""}
                      </div>
                    </div>
                    <div className="whitespace-nowrap text-right">
                      <b>{rsC(l.rs_per_month_upper)}</b>
                      <div className="text-xs text-muted-foreground">per month · upper bound</div>
                    </div>
                  </div>
                  <div className="mt-1 text-xs">
                    → {l.action} {l.owner ? <span className="text-muted-foreground">({l.owner})</span> : null}
                  </div>
                  <ReadMore text={`Calculation: ${l.method ?? ""}`} lines={2} className="mt-1 text-[11px] text-muted-foreground" />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No segment returns more than the reference yet.</p>
          )}
          {r.levers_no_signal?.length ? <p className="mt-3 text-xs text-muted-foreground">Checked, no excess returns: {r.levers_no_signal.join(" · ")}</p> : null}
          <ReadMore text={r.levers_note ?? ""} lines={2} className="mt-2 text-xs text-muted-foreground" />
        </Panel>

        <Panel title="Riskiest segments" sub="channel × payment × customer · 50+ settled parcels · the view that separates who from where">
          {r.combos.length ? (
            <>
              <DataTable
                cols={[{ label: "Channel · payment · customer" }, { label: "Parcels", right: true }, { label: "RTO", right: true }]}
                rows={r.combos.map((c) => [c.label, int(c.n), pct(c.rto_pct)])}
              />
              <p className="mt-2 text-xs text-muted-foreground">Sorted worst first · final-click channel · settled parcels only.</p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Not enough settled parcels per segment yet.</p>
          )}
          {r.observations.map((o) => (
            <div key={o.title} className="mt-4 border-t border-foreground/10 pt-3 text-sm">
              <b>Observation · {o.title}</b>
              <ReadMore text={o.text ?? ""} lines={2} className="mt-1 text-xs text-muted-foreground" />
            </div>
          ))}
        </Panel>
      </div>

      <Panel
        title="Where returns come from"
        sub={`based on parcels dispatched ${W.universe.replace("..", " to ")} · ${int(W.joined_n)} joined to a Shopify order (${W.coverage_pct}%) · pick a cut`}
      >
        <nav className="mb-3 flex flex-wrap gap-1" aria-label="Returns cuts">
          {cutKeys.map((k) => (
            <Link
              key={k}
              href={`/ecom-report?view=returns&cut=${k}`}
              className={`rounded-full px-3 py-1 text-xs ring-1 ring-foreground/10 ${activeCut === k ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground"}`}
            >
              {r.cuts[k].label}
            </Link>
          ))}
        </nav>
        {cutData && cutData.rows.length ? (
          <>
            <DataTable
              cols={[
                { label: cutData.label },
                { label: "Settled parcels", right: true },
                { label: "Share", right: true },
                { label: "Returned", right: true },
                { label: "RTO", right: true },
                { label: "vs all", right: true },
                { label: "Avg order", right: true },
              ]}
              rows={cutData.rows.map((row) => {
                const d2 = row.rto_pct != null && bl != null ? Math.round((row.rto_pct - bl) * 10) / 10 : null;
                return [
                  <span key="l">
                    {row.label}
                    {row.low_n ? <span className="ml-2 text-xs text-muted-foreground">low n</span> : null}
                  </span>,
                  int(row.n),
                  row.share_pct == null ? "—" : `${row.share_pct}%`,
                  int(row.ret),
                  <b key="r" className={row.rto_pct != null && bl != null && row.rto_pct > bl + 3 ? "text-red-700" : row.rto_pct != null && bl != null && row.rto_pct < bl - 3 ? "text-emerald-700" : ""}>
                    {pct(row.rto_pct)}
                  </b>,
                  d2 == null ? "" : `${d2 > 0 ? "+" : ""}${d2} pts`,
                  money(row.avg_order),
                ];
              })}
            />
            {cutData.note ? <ReadMore text={`${cutData.note} ${r.cuts_note ?? ""}`} lines={2} className="mt-2 text-xs text-muted-foreground" /> : null}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Nothing to show for this cut.</p>
        )}
      </Panel>

      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        <Panel title="Returns by dispatch month" sub="courier RTO · hollow rows are months still maturing">
          <DataTable
            cols={[{ label: "Month" }, { label: "Parcels", right: true }, { label: "Returned", right: true }, { label: "RTO", right: true }, { label: "Settled" }]}
            rows={r.trend.map((t) => [t.ym, int(t.n), int(t.ret), pct(t.rto_pct), t.settled ? "yes" : <span key="s" className="text-muted-foreground">still maturing</span>])}
          />
          <p className="mt-2 text-xs text-muted-foreground">Parcels come back up to about 100 days after dispatch, so recent months read low until they settle.</p>
        </Panel>
        <Panel title="Cancelled before dispatch" sub="Shopify cancellations · a different leak from courier returns">
          {O.cancellations.by_month.length ? (
            <DataTable
              cols={[{ label: "Month" }, { label: "Orders", right: true }, { label: "Cancelled", right: true }, { label: "Share", right: true }]}
              rows={O.cancellations.by_month.map((m) => [m.ym, int(m.n), int(m.cancelled), <span key="p" className={(m.pct ?? 0) > 5 ? "text-red-700" : ""}>{pct(m.pct)}</span>])}
            />
          ) : (
            <p className="text-sm text-muted-foreground">No cancellation data.</p>
          )}
          {O.cancellations.reasons_90d.length ? (
            <ReadMore text={`Reasons, 90 days: ${O.cancellations.reasons_90d.map((x2) => `${x2.reason} ${int(x2.n)}`).join(" · ")}`} lines={2} className="mt-2 text-xs text-muted-foreground" />
          ) : null}
          <ReadMore text={O.cancellations.note ?? ""} lines={2} className="mt-2 text-xs text-muted-foreground" />
        </Panel>
      </div>

      {byCh ? (
        <Panel title="Courier returns by acquisition channel" sub={`${byCh.universe_window} · ${int(byCh.universe_n)} parcels · ${byCh.coverage_pct}% joined to a Shopify order`}>
          <DataTable
            cols={[{ label: "Channel" }, { label: "Parcels", right: true }, { label: "Returned", right: true }, { label: "RTO", right: true }, { label: "Share of parcels", right: true }]}
            rows={byCh.by_channel.map((c) => [
              c.channel + (c.low_n ? " · low n" : ""),
              int(c.n),
              int(c.ret),
              pct(c.rto_pct),
              c.share_pct == null ? "—" : `${c.share_pct}%`,
            ])}
          />
          <ReadMore text={byCh.channel_rule ?? ""} lines={2} className="mt-2 text-xs text-muted-foreground" />
          <ReadMore text={byCh.caveat ?? ""} lines={2} className="mt-1 text-xs text-muted-foreground" />
        </Panel>
      ) : (
        <div className="mt-4">
          <Missing name="RTO by channel" file="Shopify and PostEx live read" />
        </div>
      )}

      <h2 className={SECTION_TITLE}>Other optimisations · last 30 days</h2>
      <section className="mt-2 grid gap-3 lg:grid-cols-2">
        <Panel title="Free-delivery line" sub={`threshold ${money(O.free_shipping.threshold_pkr)}`}>
          <p className="text-sm">
            <b>{int(O.free_shipping.orders_n)}</b> of {int(O.free_shipping.orders_30d_n)} orders ({pct(O.free_shipping.share_pct)}) landed within {money(O.free_shipping.band_pkr)} under it, about {money(O.free_shipping.avg_gap_pkr)} short on average.
          </p>
          <p className="mt-1 text-sm">
            If half of them crossed: <b>+{rsC(O.free_shipping.upside_if_half_cross_pkr)} a month</b> of merchandise.
          </p>
          <ReadMore text={O.free_shipping.note ?? ""} lines={2} className="mt-2 text-xs text-muted-foreground" />
        </Panel>
        <Panel title="Discounts · 30 days">
          <p className="text-sm">
            <b>{pct(O.discounts.orders_with_code_pct)}</b> of orders used a code · {pct(O.discounts.orders_discounted_pct)} discounted at all · rate <b>{pct(O.discounts.discount_rate_pct)}</b> of merchandise ({rsC(O.discounts.discount_pkr)}).
          </p>
          {O.discounts.top_codes.length ? (
            <p className="mt-1 text-sm">
              Top codes: {O.discounts.top_codes.slice(0, 5).map((c) => `${c.code} ${int(c.n)} (${rsC(c.disc_pkr)})`).join(" · ")}
            </p>
          ) : null}
          {O.discounts.auto_only_n ? <p className="mt-1 text-sm">{int(O.discounts.auto_only_n)} orders discounted with no code (automatic offers).</p> : null}
          <ReadMore text={O.discounts.note ?? ""} lines={2} className="mt-2 text-xs text-muted-foreground" />
        </Panel>
        <Panel title="Prepaid and repeat by month" sub="not cancelled · repeat = the customer had ordered before">
          <DataTable
            cols={[{ label: "Month" }, { label: "Orders", right: true }, { label: "Prepaid", right: true }, { label: "Repeat", right: true }]}
            rows={O.prepaid_by_month.map((m, i) => [m.ym, int(m.n), pct(m.prepaid_pct), pct(O.repeat_by_month[i]?.repeat_pct ?? null)])}
          />
        </Panel>
        <Panel title="Average order · 30 days" sub="merchandise after discounts, before the delivery fee">
          <p className="text-sm">
            COD <b>{money(O.aov.cod)}</b> · prepaid <b>{money(O.aov.prepaid)}</b>
          </p>
          <p className="mt-1 text-sm">
            first order <b>{money(O.aov.first_order)}</b> · repeat <b>{money(O.aov.repeat)}</b> · all <b>{money(O.aov.all)}</b>
          </p>
        </Panel>
      </section>
    </>
  );
}
