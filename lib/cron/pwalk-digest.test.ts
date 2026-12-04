import { describe, expect, it } from "vitest";
import { buildDigest } from "./pwalk-digest";
import type { Defect } from "@/lib/records/photo-defects";
import type { WalkDoc } from "@/lib/records/photo-walk";

const DATE = "2026-12-04";
const DHA = "00100010001";
const BADAR = "00100010002";

function walk(store: string, over: Partial<WalkDoc> = {}): WalkDoc {
  return {
    id: `PW-${store}-${DATE}`,
    role: "manager",
    store,
    store_name: "",
    date: DATE,
    by: "a@x",
    by_name: "a",
    started_at: "2026-12-04 10:00:00",
    gps: { lat: null, lng: null, acc: null, dist_m: null, flag: "ok" },
    plan: ["facade"],
    stations: {},
    status: "open",
    ...over,
  } as WalkDoc;
}

describe("buildDigest", () => {
  it("counts walked, in progress and not started shops, and leads with AI failures", () => {
    const done = walk(DHA, {
      status: "done",
      finished_at: "2026-12-04 10:30:00",
      stations: {
        facade: {
          key: "facade",
          status: "done",
          attempts: [],
          final: {
            at: "", by: "", photo_id: "", bytes: 0, hash: "", ai_error: null, dup: null, retake_reason: null, reference: null, rechecks: [],
            verdict: {
              subject_ok: true, subject_seen: "", usable: true, live: true,
              scores: { cleanliness: 4, lighting: 4, presentation: 4, order: 4 },
              issues: [{ severity: "critical", category: "safety", text: "Exit blocked" }],
              rechecks: [], text_read: "", faces: false, vs_reference: null, changes: [], confidence: null, notes: "",
            },
          },
        },
      },
    });
    const broken = walk(BADAR, {
      stations: {
        facade: { key: "facade", status: "done", attempts: [], final: { at: "", by: "", photo_id: "", bytes: 0, hash: "", verdict: null, ai_error: "The check could not run.", dup: null, retake_reason: null, reference: null, rechecks: [] } },
      },
    });

    const digest = buildDigest(DATE, [done, broken], [], "2026-12-04 17:00:00");

    expect(digest.summary.walked).toBe(1);
    expect(digest.summary.in_progress).toBe(1);
    expect(digest.summary.not_walked).toBe(7);
    expect(digest.summary.critical).toBe(1);
    expect(digest.summary.ai_unread).toBe(1);
    expect(digest.line.startsWith("⚠ PICTURES NOT ANALYSED: 1 of 2")).toBe(true);
    expect(digest.line).toContain("CRITICAL: DHA Cricket Stadium (facade: Exit blocked)");
  });

  it("counts open defects, defects older than a week, and defects seen still there three times", () => {
    const old: Defect = {
      id: "D-001-0001", store: DHA, date: "2026-11-20", walk_id: null, source: "ai", station: "facade", severity: "high",
      category: "maintenance", text: "Sign light out", photo: null, status: "open", opened_at: "2026-11-20T00:00:00Z", opened_by: "x",
      last_seen: DATE, seen_count: 3, seen: [], recurrence_of: null, recurrences: 0,
    };
    const digest = buildDigest(DATE, [], [old], "2026-12-04 17:00:00");
    const dha = digest.shops.find((s) => s.code === DHA);
    expect(dha?.open_defects).toBe(1);
    expect(dha?.defects_over_7d).toBe(1);
    expect(dha?.red_defects).toBe(1);
    expect(digest.line).toContain("1 defects older than 7 days");
    expect(digest.line).toContain("1 seen still-there 3+ times");
  });

  it("flags a shop that finished after its due time", () => {
    const late = walk(DHA, { status: "done", finished_at: "2026-12-04 18:00:00" });
    const digest = buildDigest(DATE, [late], [], "2026-12-04 18:00:00");
    expect(digest.shops.find((s) => s.code === DHA)?.late).toBe(true);
    expect(digest.line).toContain("late: DHA");
  });
});

describe("buildDigest: the ASM visit", () => {
  it("says who was visited today, and flags shops not visited in seven days", () => {
    const visitToday = walk(DHA, { role: "asm", id: `PWA-${DHA}-${DATE}`, status: "done", finished_at: "2026-12-04 11:00:00" });
    const oldVisit = walk(BADAR, { role: "asm", id: `PWA-${BADAR}-2026-11-20`, date: "2026-11-20", status: "done" });
    const digest = buildDigest(DATE, [visitToday, oldVisit], [], "2026-12-04 17:00:00");
    expect(digest.line).toContain("ASM visit today: DHA");
    expect(digest.shops.find((s) => s.code === DHA)?.asm_visited_today).toBe(true);
    expect(digest.shops.find((s) => s.code === BADAR)?.last_visit).toBe("2026-11-20");
    expect(digest.shops.find((s) => s.code === BADAR)?.visit_due).toBe(true);
    expect(digest.line).toContain("not visited in 7 days");
  });
});
