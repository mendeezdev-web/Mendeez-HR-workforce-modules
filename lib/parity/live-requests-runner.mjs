// Runs the LIVE dashboard's own request-book rules (finance-dashboard/api/_lib/requests.js, read only) on a set of stored
// requests and walk findings, and reduces what it answers to the fields the new dashboard also computes. Used by
// scripts/parity/gen-requests-fixtures.mjs (to write the committed synthetic cases) and by the opt-in real-data check in
// lib/parity/requests-parity.test.ts. Nothing here writes to the live folder.
import { pathToFileURL } from "node:url";
import path from "node:path";

/** `liveDir` is the finance-dashboard folder. */
export async function runLive(liveDir, { stored, defects, cfgRaw, today, all = false }) {
  const mod = await import(pathToFileURL(path.join(liveDir, "api/_lib/requests.js")).href);
  const cfg = mod.config(cfgRaw || {});
  const hq = { email: "parity@example.test", name: "Parity", store: null, hq: true, staff: false, manage: true, approve: true, raise: [] };
  const out = mod.board({ requests: stored }, defects, hq, cfg, { today, all });
  return {
    counts: {
      open: out.counts.open, fresh: out.counts.new, assigned: out.counts.assigned, overdue: out.counts.overdue,
      urgent: out.counts.urgent, backlog: out.counts.backlog, fixed: out.counts.looks_fixed, approvals: out.counts.approvals_waiting,
      done: out.counts.done_month, spend: out.counts.spend_month,
    },
    places: out.by_store.map((b) => ({ code: b.store_code, open: b.open, overdue: b.overdue, urgent: b.urgent, done: b.done_month, spend: b.spend_month })),
    rows: out.requests.map((r) => ({
      id: r.id, status: r.status, overdue: r.overdue, looksFixed: r.looks_fixed, backlog: r.backlog, priority: r.priority,
      category: r.category, code: r.store_code, age: r.age_days, source: r.source,
    })),
  };
}
