// Profit per Rs 1 of ads, last 14 days. Port of the legacy renderTrendChart (Chart.js) as a plain SVG so it
// needs no chart library and renders on the server. Lines: 7-day rolling delivered POAS, daily delivered POAS,
// the target floor and break-even. Bars: ad spend on the right axis.

import type { CSSProperties } from "react";
import { B, H, L, R, T, W } from "@/lib/constants";
import type { PoasPoint } from "@/lib/types";

export function PoasTrendChart({ series, floor, breakeven }: { series: PoasPoint[]; floor: number | null; breakeven: number | null }) {
  const n = series.length;
  const pw = W - L - R;
  const ph = H - T - B;
  const ratios = series.flatMap((r) => [r.delivered_poas, r.delivered_poas_7d]).filter((v): v is number => v != null);
  const yMax = Math.max(1, ...ratios, floor ?? 0) * 1.1;
  const spendMax = Math.max(1, ...series.map((r) => r.spend)) * 1.15;
  const band = pw / Math.max(n, 1);
  const xAt = (i: number) => (n <= 1 ? L + pw / 2 : L + (i * pw) / (n - 1));
  const yAt = (v: number) => T + ph - (v / yMax) * ph;
  const barH = (v: number) => (v / spendMax) * ph;
  const every = Math.max(1, Math.ceil(n / 7));

  // Break the line where a point is missing (the rolling series has no value for the first 6 days).
  function path(get: (r: PoasPoint) => number | null) {
    let d = "";
    let pen = false;
    series.forEach((r, i) => {
      const v = get(r);
      if (v == null) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${xAt(i).toFixed(1)},${yAt(v).toFixed(1)} `;
      pen = true;
    });
    return d.trim();
  }

  const yTicks = [0, yMax / 2, yMax];
  const spendLabel = (v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : `${Math.round(v)}`);

  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1"><span className="inline-block h-0.5 w-4 bg-amber-600" />Profit per Rs 1 (7-day rolling)</span>
        <span className="inline-flex items-center gap-1"><span className="inline-block h-0.5 w-4 border-t border-dashed border-slate-400" />Daily</span>
        <span className="inline-flex items-center gap-1"><span className="inline-block h-0.5 w-4 border-t border-dashed border-red-600" />Target floor {floor != null ? `${floor.toFixed(2)}×` : "—"}</span>
        <span className="inline-flex items-center gap-1"><span className="inline-block h-0.5 w-4 border-t border-dotted border-slate-500" />Break-even {breakeven != null ? `${breakeven.toFixed(2)}×` : "—"}</span>
        <span className="inline-flex items-center gap-1"><span className="inline-block h-2 w-3 bg-sky-300/60" />Ad spend (right axis)</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Profit per Rs 1 of ads over the last 14 days">
        {yTicks.map((v) => (
          <g key={`y${v}`}>
            <line x1={L} x2={W - R} y1={yAt(v)} y2={yAt(v)} stroke="currentColor" strokeOpacity={0.1} />
            <text x={L - 6} y={yAt(v) + 4} textAnchor="end" className="fill-current text-[10px] text-muted-foreground">{`${v.toFixed(1)}×`}</text>
            <text x={W - R + 6} y={yAt(v) + 4} textAnchor="start" className="fill-current text-[10px] text-muted-foreground">{`Rs ${spendLabel((v / yMax) * spendMax)}`}</text>
          </g>
        ))}
        {series.map((r, i) => (
          <rect
            key={`b${r.date}`}
            x={xAt(i) - band * 0.35}
            y={T + ph - barH(r.spend)}
            width={band * 0.7}
            height={Math.max(0, barH(r.spend))}
            className="chart-grow-y fill-sky-300"
            style={{ "--i": i } as CSSProperties}
            fillOpacity={0.45}
          >
            <title>{`${r.date} · spend Rs ${Math.round(r.spend).toLocaleString("en-PK")}`}</title>
          </rect>
        ))}
        {/* one group, so the four lines are uncovered together across the plot */}
        <g className="chart-wipe">
          {floor != null ? <line x1={L} x2={W - R} y1={yAt(floor)} y2={yAt(floor)} stroke="#dc2626" strokeOpacity={0.7} strokeDasharray="6 4" /> : null}
          {breakeven != null ? <line x1={L} x2={W - R} y1={yAt(breakeven)} y2={yAt(breakeven)} stroke="#64748b" strokeDasharray="2 3" /> : null}
          <path d={path((r) => r.delivered_poas)} fill="none" stroke="#94a3b8" strokeDasharray="3 3" strokeWidth={1.25} />
          <path d={path((r) => r.delivered_poas_7d)} fill="none" className="stroke-amber-700" strokeWidth={2.25} />
        </g>
        {series.map((r, i) =>
          r.delivered_poas_7d == null ? null : <circle key={`p${r.date}`} cx={xAt(i)} cy={yAt(r.delivered_poas_7d)} r={2.5} className="chart-fade fill-amber-700" />,
        )}
        {series.map((r, i) =>
          i % every === 0 || i === n - 1 ? (
            <text key={`x${r.date}`} x={xAt(i)} y={H - 8} textAnchor="middle" className="fill-current text-[10px] text-muted-foreground">
              {r.date.slice(5)}
            </text>
          ) : null,
        )}
      </svg>
    </div>
  );
}
