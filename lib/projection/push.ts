// The 15th-of-the-month push: next month's three network tiers (Low / Recommended / High) and the top shops, to the CEO's
// phone. Pure: takes the stored projection document and returns what to send, or null when there is no proposal.
import { fmtM } from "@/lib/projection/engine";

type Tier = { network: number; ecom?: number; stores: Record<string, number> };
type Proposal = {
  label: string;
  frozen: boolean;
  taken_on: string;
  tiers: { low: Tier; rec: Tier; high: Tier };
  already_approved: { retail_total?: number; by?: string } | null;
};
export type ProjectionDoc = { proposal: Proposal | null; stores: { code: string; name: string }[] };

export function fifteenthPush(doc: ProjectionDoc): { title: string; body: string } | null {
  const p = doc.proposal;
  if (!p || !p.tiers) return null;
  const t = p.tiers;
  const names: Record<string, string> = {};
  for (const s of doc.stores) names[s.code] = s.name;
  const top = Object.entries(t.rec.stores)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([code, v]) => `${(names[code] || code).replace(/ Mall.*$/, "")} ${fmtM(v)}`)
    .join(" · ");
  const already = p.already_approved
    ? `\nAlready approved: retail ${fmtM(p.already_approved.retail_total || 0)} by ${p.already_approved.by || "?"}`
    : "";
  const body =
    `Retail  Low ${fmtM(t.low.network)} · Rec ${fmtM(t.rec.network)} · High ${fmtM(t.high.network)}` +
    (t.rec.ecom != null ? `\nE-com  Low ${fmtM(t.low.ecom || 0)} · Rec ${fmtM(t.rec.ecom)} · High ${fmtM(t.high.ecom || 0)}` : "") +
    `\nTop shops (Rec): ${top}` +
    `\n${p.frozen ? "Frozen " + p.taken_on : "Live numbers"} · approve on the CEO page → Sales targets.` +
    already;
  return { title: `${p.label}: pick a target tier`, body };
}
