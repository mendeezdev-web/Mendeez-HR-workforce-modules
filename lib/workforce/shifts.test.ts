import { describe, expect, it } from "vitest";
import type { WfDay, WfPerson, WfShift } from "@/lib/types";
import { boardFor, isHoliday, monthOf, onLeaveOn } from "@/lib/workforce/board";
import { cleanShift, cleanTime, dayCounts, dayVerdict, minutesOf, pktDayOf, shiftMinutes, shiftMoment, shiftOf, shiftText } from "@/lib/workforce/shifts";

// 4 January 2027 is a Monday. Pakistan is five hours ahead of UTC, so 10:00 there is 05:00Z.
const MON = "2027-01-04";
const at = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00+05:00`);
const day: WfShift = { id: "day", name: "Day", start: "10:00", end: "19:00", days: [1, 2, 3, 4, 5, 6], grace_mins: 15, active: true };
const night: WfShift = { id: "night", name: "Night", start: "22:00", end: "06:00", days: [1, 2, 3, 4, 5], grace_mins: 10, active: true };

describe("times", () => {
  it("reads HH:MM and nothing else", () => {
    expect(minutesOf("09:05")).toBe(545);
    expect(minutesOf("24:00")).toBeNull();
    expect(cleanTime("9:05")).toBe("09:05");
    expect(cleanTime("9:5")).toBe("");
  });
  it("runs a night shift into the next day", () => {
    expect(shiftMinutes(day)).toBe(540);
    expect(shiftMinutes(night)).toBe(480);
    expect(shiftText(night)).toBe("22:00 to 06:00 next day");
  });
  it("gives the Pakistan date of an instant", () => {
    expect(pktDayOf(Date.parse("2027-01-03T20:00:00Z"))).toBe(MON);
  });
});

describe("shiftOf", () => {
  const settings = { shifts: [day, night, { ...day, id: "old", active: false }], assign: { "7": "night", "8": "old" }, default_shift: "day" };
  it("uses the person's own shift, else the default", () => {
    expect(shiftOf(settings, "7")?.id).toBe("night");
    expect(shiftOf(settings, "1")?.id).toBe("day");
  });
  it("gives nothing for a shift that was switched off, or with no default", () => {
    expect(shiftOf(settings, "8")).toBeNull();
    expect(shiftOf({ ...settings, default_shift: "" }, "1")).toBeNull();
  });
});

describe("shiftMoment: when location may be read", () => {
  const phase = (s: WfShift | null, d: string, t: string) => shiftMoment(s, at(d, t), 30).phase;
  it("is early in the run-up, on during the shift, and nothing else reads location", () => {
    expect(phase(day, MON, "09:00")).toBe("before");
    expect(phase(day, MON, "09:31")).toBe("early");
    expect(phase(day, MON, "10:00")).toBe("on");
    expect(phase(day, MON, "18:59")).toBe("on");
    expect(phase(day, MON, "19:00")).toBe("after");
  });
  it("is off on a day the shift does not run, and for a person without a shift", () => {
    expect(phase(day, "2027-01-03", "12:00")).toBe("off");
    expect(phase(null, MON, "12:00")).toBe("off");
  });
  it("keeps a night shift on after midnight, under the day it began", () => {
    const m = shiftMoment(night, at("2027-01-05", "01:00"), 30);
    expect(m.phase).toBe("on");
    expect(m.day).toBe(MON);
    // Friday night runs into Saturday, though Saturday is not a working day
    expect(shiftMoment(night, at("2027-01-09", "03:00"), 30).phase).toBe("on");
    expect(shiftMoment(night, at("2027-01-09", "23:00"), 30).phase).toBe("off");
  });
});

describe("dayVerdict: the automatic sign-in and sign-out", () => {
  const verdict = (more: Partial<Parameters<typeof dayVerdict>[0]>) => dayVerdict({ shift: day, day: MON, nowMs: at(MON, "12:00"), seenMs: [], earlyMins: 30, ...more });
  it("signs in at the first sighting, on time within the grace", () => {
    const v = verdict({ seenMs: [at(MON, "11:30"), at(MON, "10:10")] });
    expect(v).toMatchObject({ state: "on_time", inMs: at(MON, "10:10"), outMs: null, lateMins: 0 });
  });
  it("counts a sighting in the run-up, and ignores one before it", () => {
    expect(verdict({ seenMs: [at(MON, "09:40")] }).state).toBe("on_time");
    expect(verdict({ seenMs: [at(MON, "09:00")] }).state).toBe("waiting");
  });
  it("is late past the grace, with the minutes", () => {
    expect(verdict({ seenMs: [at(MON, "10:40")] })).toMatchObject({ state: "late", lateMins: 40 });
  });
  it("signs out at the end of the shift, and not before", () => {
    const v = verdict({ seenMs: [at(MON, "10:00")], nowMs: at(MON, "19:30") });
    expect(v.outMs).toBe(at(MON, "19:00"));
  });
  it("says upcoming, waiting, then not seen, and never absent", () => {
    expect(verdict({ nowMs: at(MON, "08:00") }).state).toBe("upcoming");
    expect(verdict({}).state).toBe("waiting");
    expect(verdict({ nowMs: at(MON, "20:00") }).state).toBe("not_seen");
  });
  it("puts a holiday, a day off and leave before anything that was seen", () => {
    const seenMs = [at(MON, "10:00")];
    expect(verdict({ seenMs, holiday: true }).state).toBe("holiday");
    expect(verdict({ seenMs, onLeave: true }).state).toBe("leave");
    expect(verdict({ day: "2027-01-03", seenMs }).state).toBe("off");
    expect(verdict({ shift: null }).state).toBe("no_shift");
  });
  it("counts a day", () => {
    const counts = dayCounts([verdict({ seenMs: [at(MON, "10:00")] }), verdict({ seenMs: [at(MON, "11:00")] }), verdict({}), verdict({ onLeave: true }), verdict({ shift: null })]);
    expect(counts).toMatchObject({ expected: 3, signedIn: 2, late: 1, waiting: 1, leave: 1, noShift: 1 });
  });
});

describe("cleanShift", () => {
  const ok = { name: " Evening ", start: "14:00", end: "23:00", days: [5, 1, 1, 9], grace_mins: 500 };
  it("tidies a shift", () => {
    expect(cleanShift(ok)).toEqual({ id: "evening", name: "Evening", start: "14:00", end: "23:00", days: [1, 5], grace_mins: 120, active: true });
  });
  it("refuses one without a name, a time, a length or a day", () => {
    expect(typeof cleanShift({ ...ok, name: " " })).toBe("string");
    expect(typeof cleanShift({ ...ok, start: "2pm" })).toBe("string");
    expect(typeof cleanShift({ ...ok, end: "14:00" })).toBe("string");
    expect(typeof cleanShift({ ...ok, days: [] })).toBe("string");
  });
});

describe("the board", () => {
  const person = (id: string, email = ""): WfPerson => ({ id, email, shift: day } as WfPerson);
  const row = (employee_id: string, more: Partial<WfDay>): WfDay => ({ employee_id, day: MON, first_in_at: null, last_in_at: null, last_at: null, last_inside: false, pings: 0, outside: 0, ...more } as WfDay);
  const iso = (t: string) => new Date(at(MON, t)).toISOString();
  const lines = boardFor({
    people: [person("1"), person("2", "b@example.test"), person("3"), person("4")],
    day: MON,
    nowMs: at(MON, "20:00"),
    earlyMins: 30,
    days: [row("1", { first_in_at: iso("10:05"), last_in_at: iso("18:00"), last_at: iso("18:30"), last_inside: false, pings: 9, outside: 2 }), row("3", { day: "2027-01-05", first_in_at: iso("10:00") })],
    checkIns: [{ employee_id: "", email: "B@example.test", kind: "in", at: iso("10:50"), day: MON }, { employee_id: "3", email: "", kind: "out", at: iso("10:00"), day: MON }],
    onLeave: new Set(["4"]),
    holiday: false,
  });
  it("signs a person in from a location reading at their place", () => {
    expect(lines[0]).toMatchObject({ pings: 9, outside: 2, lastInside: false, checkedIn: false });
    expect(lines[0].verdict).toMatchObject({ state: "on_time", outMs: at(MON, "19:00") });
  });
  it("signs a person in from their fingerprint check-in, matched by login", () => {
    expect(lines[1].checkedIn).toBe(true);
    expect(lines[1].verdict).toMatchObject({ state: "late", lateMins: 50 });
  });
  it("uses only the rows of the day, and only check-ins, not check-outs", () => {
    expect(lines[2].verdict.state).toBe("not_seen");
    expect(lines[2].lastAtMs).toBeNull();
  });
  it("keeps a person on leave on leave, and counts the run of days", () => {
    expect(lines[3].verdict.state).toBe("leave");
    expect(monthOf(lines)).toEqual({ worked: 2, onTime: 1, late: 1, notSeen: 1, leave: 1, lateMins: 50, seenRate: 67 });
    expect(monthOf([]).seenRate).toBeNull();
  });
  it("reads approved whole-day leave and holidays", () => {
    const leave = [
      { employee_id: "1", status: "approved", half: false, from: MON, to: "2027-01-06" },
      { employee_id: "2", status: "pending", half: false, from: MON, to: MON },
      { employee_id: "3", status: "approved", half: true, from: MON, to: MON },
    ] as unknown as Parameters<typeof onLeaveOn>[0];
    expect([...onLeaveOn(leave, "2027-01-05")]).toEqual(["1"]);
    expect([...onLeaveOn(leave, "2027-01-07")]).toEqual([]);
    expect(isHoliday({ holidays: [{ date: MON }] } as Parameters<typeof isHoliday>[0], MON)).toBe(true);
  });
});
