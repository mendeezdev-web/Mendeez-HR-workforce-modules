import { describe, expect, it } from "vitest";
import type { Task, WfReview } from "@/lib/types";
import { cleanCriteria, cleanScores, isTaskFor, latestReviews, monthsBack, reviewScore, taskMonth, taskPeople, taskStats, teamStats } from "@/lib/workforce/performance";

const task = (more: Partial<Task>): Task => ({ owner: "a@example.test", assignees: [], status: "todo", due: "", at: "2027-01-02T06:00:00Z", completedAt: "", ...more } as Task);
const TODAY = "2027-01-20";

describe("whose task it is", () => {
  it("is for the person it is assigned to and the others on it", () => {
    const t = task({ owner: "A@example.test", assignees: ["b@example.test", "a@example.test"] });
    expect(taskPeople(t)).toEqual(["a@example.test", "b@example.test"]);
    expect(isTaskFor(t, "B@example.test")).toBe(true);
    expect(isTaskFor(t, "c@example.test")).toBe(false);
    expect(isTaskFor(t, "")).toBe(false);
  });
  it("counts in the month it is due, else the Pakistan month it was made", () => {
    expect(taskMonth(task({ due: "2027-02-03" }))).toBe("2027-02");
    expect(taskMonth(task({ at: "2026-12-31T20:00:00Z" }))).toBe("2027-01");
  });
});

describe("the task figures", () => {
  const tasks = [
    task({ status: "done", due: "2027-01-10", completedAt: "2027-01-10T18:00:00Z" }),
    task({ status: "done", due: "2027-01-10", completedAt: "2027-01-10T20:00:00Z" }), // 01:00 on the 11th in Pakistan: late
    task({ status: "done" }),
    task({ status: "doing", due: "2027-01-15" }),
    task({ status: "todo", due: "2027-01-25" }),
    task({ status: "cancelled", due: "2027-01-05" }),
    task({ owner: "b@example.test", assignees: ["a@example.test"], status: "todo" }),
    task({ owner: "b@example.test", status: "done" }),
  ];
  it("counts one person's work, leaving cancelled tasks out of the rate", () => {
    expect(taskStats(tasks, "a@example.test", TODAY)).toEqual({ assigned: 7, completed: 3, pending: 3, overdue: 1, cancelled: 1, rate: 50, on_time: 50 });
  });
  it("gives no rate where there is nothing to rate", () => {
    expect(taskStats(tasks, "z@example.test", TODAY)).toMatchObject({ assigned: 0, rate: null, on_time: null });
  });
  it("counts everyone together", () => {
    expect(teamStats(tasks, TODAY)).toMatchObject({ assigned: 8, completed: 4, pending: 3, overdue: 1, cancelled: 1, rate: 57 });
  });
});

describe("a manager's evaluation", () => {
  const criteria = [{ id: "quality", name: "Quality", weight: 3 }, { id: "team", name: "Teamwork", weight: 1 }];
  it("weighs the criteria, and leaves out one without a score", () => {
    expect(reviewScore({ quality: 5, team: 3 }, criteria)).toBe(4.5);
    expect(reviewScore({ team: 3 }, criteria)).toBe(3);
    expect(reviewScore({ quality: 9 }, criteria)).toBeNull();
    expect(reviewScore({}, criteria)).toBeNull();
  });
  it("keeps whole scores 1 to 5 for criteria that exist", () => {
    expect(cleanScores({ quality: "4", team: "6", other: "3" }, criteria)).toEqual({ quality: 4 });
    expect(cleanScores({ quality: "2.5", team: 1 }, criteria)).toEqual({ team: 1 });
  });
  it("tidies the criteria", () => {
    expect(cleanCriteria([{ name: " Quality of work ", weight: 30 }, { name: "", weight: 2 }, { name: "Quality of work", weight: 0 }])).toEqual([
      { id: "quality-of-work", name: "Quality of work", weight: 10 },
      { id: "quality-of-work-2", name: "Quality of work", weight: 1 },
    ]);
    expect(cleanCriteria(Array.from({ length: 20 }, (_, i) => ({ name: `C${i}`, weight: 1 })))).toHaveLength(12);
  });
  it("takes the latest evaluation of each person", () => {
    const r = (id: string, employee_id: string, at: string) => ({ id, employee_id, at } as WfReview);
    const latest = latestReviews([r("b", "1", "2027-01-09T00:00:00Z"), r("a", "1", "2027-01-03T00:00:00Z"), r("c", "2", "2027-01-05T00:00:00Z")]);
    expect(latest.get("1")?.id).toBe("b");
    expect(latest.get("2")?.id).toBe("c");
  });
  it("lists the months back, oldest first", () => {
    expect(monthsBack("2027-02", 4)).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });
});
