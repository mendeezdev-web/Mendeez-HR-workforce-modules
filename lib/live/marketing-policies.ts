import { dbDelete, dbInsert, dbSelect } from "@/lib/api/db";
import { readAppConfig } from "@/lib/live/app-config";
import { policiesFor } from "@/lib/live/policies";

// The marketing policy tab. Rules and saved edits come from the shared policies helper, the same
// source as the Policy page. The unanswered questions (gaps) are read from the app_config row `policy_marketing` here.
//
// Nothing on this tab changes a policy. Every answer or change is saved as a PENDING record in the
// app_policy_changes table. A person reviews it later.

export type PolicyGap = { index: number; field: string; prompt: string; answered: boolean };

export type MarketingPolicy = {
  id: string;
  title: string;
  status: string;
  version: number;
  rule: string;
  detail: string[];
  edited: string;
  gaps: PolicyGap[];
};

type RawGap = { field?: unknown; prompt?: unknown; answer?: unknown };
type RawPolicy = { id?: unknown; version?: unknown; gaps?: RawGap[] };

async function rawPolicies(): Promise<RawPolicy[]> {
  const j = await readAppConfig<{ policies?: RawPolicy[] }>("policy_marketing");
  return j?.policies ?? [];
}

export async function marketingPolicies(): Promise<MarketingPolicy[]> {
  const raw = new Map<string, RawPolicy>();
  for (const p of await rawPolicies()) raw.set(String(p.id ?? ""), p);

  return (await policiesFor("marketing")).map((doc) => {
    const r = raw.get(doc.id);
    const gaps = (r?.gaps ?? []).map((g, index) => ({
      index,
      field: String(g.field ?? ""),
      prompt: String(g.prompt ?? ""),
      answered: g.answer != null && String(g.answer).trim() !== "",
    }));
    return {
      id: doc.id,
      title: doc.title,
      status: doc.status,
      version: Number(r?.version) || 1,
      rule: doc.rule,
      detail: doc.detail,
      edited: doc.edited,
      gaps,
    };
  });
}

// Saves a proposed change as pending. Returns the new record id.
export async function proposePolicyChange(policyId: string, change: string, by: string): Promise<string> {
  if (!(await marketingPolicies()).some((p) => p.id === policyId)) throw new Error("That policy is not in the marketing file.");
  const text = change.trim();
  if (text.length < 10) throw new Error("Describe the change in at least 10 characters.");
  if (text.length > 4000) throw new Error("Keep the change under 4,000 characters.");

  const now = new Date().toISOString();
  const id = `${policyId}-${Date.now().toString(36)}`;
  await dbInsert("app_policy_changes", [
    {
      id,
      policy_id: policyId,
      change: text,
      proposed_by_email: by,
      proposed_at: now,
      status: "pending_ai_review",
      ai_review: null,
      decision: null,
      decided_by: null,
      decided_at: null,
    },
  ]);
  // Keep the newest 2000 proposals, as the file did. Rows past the 2000th are removed.
  const old = await dbSelect<{ id: string }>("app_policy_changes", "select=id&order=proposed_at.desc,id.desc&offset=2000");
  if (old.length) {
    const list = old.map((r) => `"${r.id.replace(/"/g, '\\"')}"`).join(",");
    await dbDelete("app_policy_changes", `id=in.(${encodeURIComponent(list)})`);
  }
  return id;
}
