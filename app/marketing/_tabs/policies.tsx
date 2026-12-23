import { Info } from "@/components/info";
import type { MarketingPolicy } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Disclosure } from "@/components/disclosure";
import { Textarea } from "@/components/ui/textarea";
import { answerPolicyGapAction, proposePolicyChangeAction } from "@/lib/actions/marketing";
import { marketingPolicies } from "@/lib/live/marketing-policies";
import { Notice } from "./ui";

export async function PoliciesTab({ ok, error }: { ok?: string; error?: string }) {
  const rows = await marketingPolicies();
  const open = rows.reduce((n, p) => n + p.gaps.filter((g) => !g.answered).length, 0);

  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground"><Info label="How this works">The marketing policies in force. Same source as the Policy page. Nothing here goes live by itself: an answer or a change is saved as a pending proposal for approval.</Info></p>
      <Notice ok={ok} error={error} />
      {open > 0 ? (
        <p className="mt-3 text-sm text-amber-700">
          {open} question{open === 1 ? "" : "s"} waiting on marketing.
        </p>
      ) : null}
      {rows.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">No marketing policy saved yet. Save it on the Policy page (app_config key policy_marketing).</p> : null}
      <div className="mt-4 grid gap-3">
        {rows.map((p) => (
          <PolicyCard key={p.id} p={p} />
        ))}
      </div>
    </>
  );
}

function PolicyCard({ p }: { p: MarketingPolicy }) {
  const unanswered = p.gaps.filter((g) => !g.answered);
  return (
    <Card className="text-base">
      <CardContent>
        <p className="font-medium">
          {p.title} <span className="text-xs text-muted-foreground">{p.id} · {p.status} · v{p.version}{p.edited ? " · edited on the Policy page" : ""}</span>
        </p>
        <p className="mt-2 text-sm">{p.rule || "No rule written yet."}</p>
        {p.detail.length ? (
          <ul className="mt-2 list-disc pl-5 text-xs text-muted-foreground">
            {p.detail.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : null}

        {unanswered.map((g) => (
          <form key={g.index} action={answerPolicyGapAction} className="mt-3">
            <input type="hidden" name="policy_id" value={p.id} />
            <input type="hidden" name="index" value={g.index} />
            <Card size="sm" className="rounded-lg ring-amber-500/40">
              <CardContent className="grid gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">Waiting on marketing</p>
                <p className="text-sm font-medium">{g.field}</p>
                <p className="text-xs text-muted-foreground">{g.prompt}</p>
                <Textarea name="answer" rows={2} placeholder="Answer in a sentence. It is sent for approval, not published." />
                <div>
                  <Button type="submit" size="sm">
                    Send answer for approval
                  </Button>
                </div>
              </CardContent>
            </Card>
          </form>
        ))}

        <Disclosure summary="Propose a change" className="mt-3" triggerClassName="py-0 text-xs font-medium text-muted-foreground hover:text-foreground hover:no-underline" contentClassName="px-1 pt-2 pb-1">
          <form action={proposePolicyChangeAction} className="grid gap-2">
            <input type="hidden" name="policy_id" value={p.id} />
            <Textarea name="change" rows={3} placeholder="Describe what should change and why. Nothing changes until it is approved." />
            <div>
              <Button type="submit" size="sm" variant="outline">
                Send proposal
              </Button>
            </div>
          </form>
        </Disclosure>
      </CardContent>
    </Card>
  );
}
