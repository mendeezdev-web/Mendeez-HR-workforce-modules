// Parity of the shop request book (the Admin and IT desk's list): the new dashboard's rules against the live dashboard's
// (finance-dashboard/api/_lib/requests.js). Cutover plan step 2: the same data must give the same numbers in both.
//
//  1. Invented cases, with live's answers saved in fixtures/requests-cases.json (always runs, safe in CI).
//  2. The live dashboard's real files (opt in): PARITY_LIVE_DIR=<path to finance-dashboard> npx vitest run lib/parity
//     reads data/app/shop_requests.json, photo_walk_defects.json and requests_config.json from there and runs live's
//     own code on them. Nothing is written to that folder.
//
// DIFFERENCES lists what the two are KNOWN to do differently, each with its reason. A difference not listed here fails.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assembleBook, requestSettings } from "@/lib/request-rules";
import cases from "@/lib/parity/fixtures/requests-cases.json";
import { runLive } from "@/lib/parity/live-requests-runner.mjs";

type Summary = {
  counts: Record<string, number>;
  places: { code: string; open: number; overdue: number; urgent: number; done: number; spend: number }[];
  rows: { id: string; status: string; overdue: boolean; looksFixed: boolean; backlog: boolean; priority: string; category: string; code: string; age: number }[];
};

/** Known differences, by what is compared. Empty means the two agree on everything compared. */
export const DIFFERENCES: Record<string, string> = {};

function newSummary(input: { stored: Record<string, unknown>[]; defects: Record<string, unknown>[]; cfgRaw: Record<string, unknown>; today: string; all: boolean }): Summary {
  const { sla, before } = requestSettings(input.cfgRaw);
  const book = assembleBook(input.stored, input.defects, sla, before, input.today, input.all, null);
  return {
    counts: book.counts,
    places: book.places.map((p) => ({ code: p.code, open: p.open, overdue: p.overdue, urgent: p.urgent, done: p.done, spend: p.spend })),
    rows: book.rows.map((r) => ({ id: r.id, status: r.status, overdue: r.overdue, looksFixed: r.looksFixed, backlog: r.backlog, priority: r.priority, category: r.category, code: r.code, age: r.age })),
  };
}

/** The same comparison for every input: what differs between live's answer and the new one, by name. */
export function compare(live: Summary, now: Summary): string[] {
  const out: string[] = [];
  for (const k of Object.keys(live.counts)) if (live.counts[k] !== now.counts[k]) out.push(`counts.${k}: live ${live.counts[k]}, new ${now.counts[k]}`);
  const liveRows = new Map(live.rows.map((r) => [r.id, r]));
  const nowRows = new Map(now.rows.map((r) => [r.id, r]));
  for (const id of liveRows.keys()) if (!nowRows.has(id)) out.push(`row ${id}: in live, missing in new`);
  for (const id of nowRows.keys()) if (!liveRows.has(id)) out.push(`row ${id}: in new, missing in live`);
  for (const [id, a] of liveRows) {
    const b = nowRows.get(id);
    if (!b) continue;
    for (const f of ["status", "overdue", "looksFixed", "backlog", "priority", "category", "code", "age"] as const) if (a[f] !== b[f]) out.push(`row ${id} ${f}: live ${a[f]}, new ${b[f]}`);
  }
  const common = live.rows.map((r) => r.id).filter((id) => nowRows.has(id));
  const order = now.rows.map((r) => r.id).filter((id) => liveRows.has(id));
  if (common.join() !== order.join()) out.push("order of rows differs");
  const nowPlaces = new Map(now.places.map((p) => [p.code, p]));
  for (const p of live.places) {
    const q = nowPlaces.get(p.code);
    if (!q) { out.push(`place ${p.code}: missing in new`); continue; }
    for (const f of ["open", "overdue", "urgent", "done", "spend"] as const) if (p[f] !== q[f]) out.push(`place ${p.code} ${f}: live ${p[f]}, new ${q[f]}`);
  }
  return out;
}

const unexpected = (diffs: string[]) => diffs.filter((d) => !Object.keys(DIFFERENCES).some((k) => d.startsWith(k)));

describe("request book parity: invented cases against live's answers", () => {
  for (const c of cases.cases) {
    it(c.name, () => {
      const now = newSummary({ stored: c.stored as never, defects: c.defects as never, cfgRaw: c.cfgRaw, today: c.today, all: c.all });
      const diffs = unexpected(compare(c.expected as Summary, now));
      const missing = (c as { knownMissingInNew?: string[] }).knownMissingInNew;
      // a known difference is pinned exactly: live lists these rows, the new book does not, and nothing else differs
      if (missing) expect(diffs.filter((d) => /in live, missing in new/.test(d)).map((d) => d.split(" ")[1].replace(":", ""))).toEqual(missing);
      expect(missing ? diffs.filter((d) => !/^(counts\.|row .* in live, missing in new)/.test(d) && !/^place /.test(d)) : diffs).toEqual([]);
    });
  }
});

const liveDir = process.env.PARITY_LIVE_DIR;
describe.skipIf(!liveDir)("request book parity: the live dashboard's real files", () => {
  const read = (f: string) => JSON.parse(fs.readFileSync(path.join(liveDir as string, "data/app", f), "utf8"));
  for (const today of ["2026-12-18", new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10)]) {
    for (const all of [false, true]) {
      it(`${today}, ${all ? "every closed request" : "closed 60 days"}`, async () => {
        const input = { stored: read("shop_requests.json").requests || [], defects: read("photo_walk_defects.json").defects || [], cfgRaw: read("requests_config.json"), today, all };
        const live = (await runLive(liveDir, input)) as Summary;
        expect(unexpected(compare(live, newSummary(input)))).toEqual([]);
      });
    }
  }
});
