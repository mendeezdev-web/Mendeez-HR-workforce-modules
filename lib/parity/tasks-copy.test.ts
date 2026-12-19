import { describe, expect, it } from "vitest";
import * as c from "./tasks-copy.mjs";

const live = (o: Record<string, unknown> = {}) => ({ id: 7, title: "Close books", description: "d", assigned_to: "A@Example.test", assigned_by: "B@Example.test", department: "Finance", due_date: "", priority: "high", status: "todo", notes: "", response_type: "short", sheet_url: "", answer: "", answered_at: "", created_at: "2026-12-01T05:00:00Z", ...o });

describe("tasks copy", () => {
  it("maps a live task to a row", () => {
    const r = c.liveTaskToRow(live());
    expect(r).toMatchObject({ id: "7", team: "finance", owner: "a@example.test", assigned_by: "b@example.test", due: "", at: "2026-12-01T05:00:00.000Z", completed_at: null, response_type: "short" });
    expect(c.refusal(r)).toBe("");
  });
  it("refuses what the table would", () => {
    expect(c.refusal(c.liveTaskToRow(live({ department: "legal" })))).toMatch(/department/);
    expect(c.refusal(c.liveTaskToRow(live({ status: "paused" })))).toMatch(/status/);
    expect(c.refusal(c.liveTaskToRow(live({ title: "" })))).toMatch(/title/);
  });
  it("plans insert / same / conflict and is idempotent", () => {
    const a = c.liveTaskToRow(live()), b = c.liveTaskToRow(live({ id: 8 }));
    expect(c.planTaskImport([a, b], []).insert).toHaveLength(2);
    const p = c.planTaskImport([a, b], [c.normaliseRow(a)]);
    expect(p.insert.map((r: { id: string }) => r.id)).toEqual(["8"]);
    expect(p.same).toEqual(["7"]);
    expect(c.planTaskImport([a], [{ ...c.normaliseRow(a), title: "changed" }]).conflict).toEqual(["7"]);
  });
  it("fingerprints independent of order, and the way back round-trips", () => {
    const rows = [c.liveTaskToRow(live()), c.liveTaskToRow(live({ id: 8, status: "done", completed_at: "2026-12-05T00:00:00Z" }))];
    expect(c.tasksFingerprint(rows)).toBe(c.tasksFingerprint([...rows].reverse()));
    const back = c.rowsToLiveFile(rows);
    expect(back.next_id).toBe(9);
    expect(c.tasksFingerprint(back.tasks.map(c.liveTaskToRow))).toBe(c.tasksFingerprint(rows));
  });
  it("guards: exact url, zero conflicts, typed count", () => {
    const ok = { targetUrl: "https://x", envUrl: "https://x", confirmCount: "3", toInsert: 3, conflicts: 0, refused: 0 };
    expect(c.checkTaskWriteGuards(ok).ok).toBe(true);
    expect(c.checkTaskWriteGuards({ ...ok, confirmCount: "2" }).ok).toBe(false);
    expect(c.checkTaskWriteGuards({ ...ok, targetUrl: "https://y" }).ok).toBe(false);
    expect(c.checkTaskWriteGuards({ ...ok, conflicts: 1 }).ok).toBe(false);
    expect(c.checkTaskWriteGuards({ ...ok, conflicts: null }).ok).toBe(false);
    expect(c.checkTaskWriteGuards({ ...ok, toInsert: 0, confirmCount: "0" }).ok).toBe(false);
  });
});
