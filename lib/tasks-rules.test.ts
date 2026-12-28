import { describe, expect, it } from "vitest";
import { baseOrder, cleanNewTask, completedAfter, mayTask, taskKpis } from "@/lib/tasks-rules";
import type { Task } from "@/lib/types";

const t = (o: Partial<Task>): Task => ({ id: "1", title: "x", team: "finance", owner: "a@example.test", due: "", priority: "medium", status: "todo", at: "2026-12-01T00:00:00.000Z", completedAt: "", ...o }) as Task;
const NOW = Date.parse("2026-12-20T07:00:00Z");

describe("cleanNewTask", () => {
  const ok = { title: " Do it ", team: "Finance", owner: " A@Example.test ", due: "2026-12-25", priority: "HIGH" };
  it("trims and lower-cases", () => {
    expect(cleanNewTask(ok)).toMatchObject({ title: "Do it", team: "finance", owner: "a@example.test", priority: "high", status: "todo", response_type: "none" });
  });
  it("refuses a missing title, owner, unknown team or priority, bad status", () => {
    expect(cleanNewTask({ ...ok, title: " " })).toBeNull();
    expect(cleanNewTask({ ...ok, owner: "" })).toBeNull();
    expect(cleanNewTask({ ...ok, team: "nope" })).toBeNull();
    expect(cleanNewTask({ ...ok, priority: "urgent" })).toBeNull();
    expect(cleanNewTask({ ...ok, status: "later" })).toBeNull();
  });
  it("keeps a due date only as YYYY-MM-DD and cuts the title at 200", () => {
    expect(cleanNewTask({ ...ok, due: "next week" })?.due).toBe("");
    expect(cleanNewTask({ ...ok, title: "a".repeat(300) })?.title).toHaveLength(200);
  });
});

describe("mayTask", () => {
  const task = { owner: "a@example.test", createdBy: "b@example.test", assignedBy: "" };
  it("shares the whole list with head office", () => expect(mayTask(task, "z@example.test", "")).toBe(true));
  it("gives a shop login only what it was given or made", () => {
    expect(mayTask(task, "A@example.test", "001")).toBe(true);
    expect(mayTask(task, "b@example.test", "001")).toBe(true);
    expect(mayTask(task, "z@example.test", "001")).toBe(false);
    expect(mayTask(task, "", "001")).toBe(false);
  });
});

describe("completedAfter", () => {
  it("sets on done, keeps an earlier time, clears otherwise", () => {
    expect(completedAfter("done", "", "NOW")).toBe("NOW");
    expect(completedAfter("done", "EARLIER", "NOW")).toBe("EARLIER");
    expect(completedAfter("todo", "EARLIER", "NOW")).toBe("");
  });
});

describe("baseOrder", () => {
  it("oldest first, ties by numeric id", () => {
    const rows = [t({ id: "10" }), t({ id: "9" }), t({ id: "2", at: "2026-11-01T00:00:00.000Z" })];
    expect(baseOrder(rows).map((r) => r.id)).toEqual(["2", "9", "10"]);
  });
});

describe("taskKpis", () => {
  it("counts overdue, statuses, done in 30 days and mine", () => {
    const rows = [
      t({ id: "1", due: "2026-12-01" }),
      t({ id: "2", status: "doing", owner: "me@example.test" }),
      t({ id: "3", status: "blocked" }),
      t({ id: "4", status: "done", due: "2026-12-01", completedAt: "2026-12-10T00:00:00Z" }),
      t({ id: "5", status: "done", completedAt: "2026-10-01T00:00:00Z" }),
    ];
    expect(taskKpis(rows, "ME@example.test", NOW)).toEqual({ overdue: 1, todo: 1, doing: 1, blocked: 1, done: 1, mine: 1 });
  });
});
