import { describe, expect, it } from "vitest";
import { cleanLink, cleanPeople, cleanTranscript, editsMeeting, inMeeting, invitedEmails, meetingMinutes, meetingStatus, meetingTimes, monthWeeks, playsHere, seesRecording, shiftMonth } from "@/lib/workforce/meetings";

const m = { host: "Host@example.test", created_by: "maker@example.test", people: ["a@example.test"], teams: ["Finance"], starts_at: "2027-01-04T05:00:00.000Z", ends_at: "2027-01-04T06:00:00.000Z", cancelled: false };

describe("a meeting", () => {
  it("is upcoming, ongoing, completed or cancelled", () => {
    expect(meetingStatus(m, Date.parse("2027-01-04T04:59:00Z"))).toBe("upcoming");
    expect(meetingStatus(m, Date.parse("2027-01-04T05:30:00Z"))).toBe("ongoing");
    expect(meetingStatus(m, Date.parse("2027-01-04T06:00:00Z"))).toBe("completed");
    expect(meetingStatus({ ...m, cancelled: true }, 0)).toBe("cancelled");
  });
  it("takes its times from the form in Pakistan time", () => {
    expect(meetingTimes("2027-01-04", "10:00", 60)).toEqual({ starts_at: m.starts_at, ends_at: m.ends_at });
    expect(meetingMinutes(m)).toBe(60);
    expect(meetingTimes("2027-01-04", "10:00", 2)).toBeNull();
    expect(meetingTimes("4 Jan", "10:00", 60)).toBeNull();
    expect(meetingTimes("2027-01-04", "25:00", 60)).toBeNull();
  });
  it("includes the host, the maker, the invited and an invited department", () => {
    expect(inMeeting(m, "host@example.test")).toBe(true);
    expect(inMeeting(m, "A@example.test")).toBe(true);
    expect(inMeeting(m, "x@example.test", "finance")).toBe(true);
    expect(inMeeting(m, "x@example.test", "Marketing")).toBe(false);
    expect(inMeeting(m, "")).toBe(false);
  });
  it("is changed by its host, its maker and the people who run Workforce", () => {
    expect(editsMeeting(m, "host@example.test", false)).toBe(true);
    expect(editsMeeting(m, "a@example.test", false)).toBe(false);
    expect(editsMeeting(m, "a@example.test", true)).toBe(true);
  });
  it("alerts the host, the invited and the logins of an invited department, once each", () => {
    const roster = [{ email: "F@example.test", department: "finance" }, { email: "", department: "Finance" }, { email: "m@example.test", department: "Marketing" }, { email: "a@example.test", department: "Finance" }];
    expect(invitedEmails(m, roster).sort()).toEqual(["a@example.test", "f@example.test", "host@example.test"]);
  });
});

describe("a recording", () => {
  it("opens for a manager, for a person it was shared with, and for the meeting when shared with its people", () => {
    expect(seesRecording({ share: "managers", shared_with: [] } as never, true, "a@example.test", true)).toBe(true);
    expect(seesRecording({ share: "managers", shared_with: [] } as never, true, "a@example.test", false)).toBe(false);
    expect(seesRecording({ share: "people", shared_with: [] } as never, true, "a@example.test", false)).toBe(true);
    expect(seesRecording({ share: "people", shared_with: [] } as never, false, "z@example.test", false)).toBe(false);
    expect(seesRecording({ share: "managers", shared_with: ["Z@example.test"] } as never, false, "z@example.test", false)).toBe(true);
  });
  it("is kept only as an https link without a password in it", () => {
    expect(cleanLink(" https://example.test/rec/1 ")).toBe("https://example.test/rec/1");
    expect(cleanLink("http://example.test/rec")).toBe("");
    expect(cleanLink("javascript:alert(1)")).toBe("");
    expect(cleanLink("https://user:pw@example.test/rec")).toBe("");
    expect(cleanLink("not a link")).toBe("");
  });
  it("plays on the page only when it is a media file", () => {
    expect(playsHere("https://example.test/a/meeting.mp4")).toBe(true);
    expect(playsHere("https://example.test/share/abc")).toBe(false);
  });
});

describe("the form's lists", () => {
  it("keeps known emails once each", () => {
    expect(cleanPeople(["A@example.test, b@example.test\nnot-an-email", "a@example.test"])).toEqual(["a@example.test", "b@example.test"]);
    expect(cleanPeople(["a@example.test b@example.test"], new Set(["b@example.test"]))).toEqual(["b@example.test"]);
  });
  it("lays a month out in weeks, Monday first", () => {
    const weeks = monthWeeks("2027-01");
    expect(weeks[0][0]).toEqual({ day: "2026-12-28", inMonth: false });
    expect(weeks[0][4]).toEqual({ day: "2027-01-01", inMonth: true });
    expect(weeks).toHaveLength(5);
    expect(weeks.flat().filter((d) => d.inMonth)).toHaveLength(31);
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  });
});

describe("cleanTranscript", () => {
  it("drops the cue numbers and time lines of a caption file", () => {
    const vtt = "WEBVTT\r\n\r\n1\r\n00:00:01.000 --> 00:00:04.000\r\nAli: I will send the report by Friday.\r\n\r\n2\r\n00:00:05,000 --> 00:00:08,000\r\nSara: Thanks.\r\n";
    expect(cleanTranscript(vtt, 1000)).toBe("Ali: I will send the report by Friday.\n\nSara: Thanks.");
  });
  it("keeps plain text and cuts it at the limit", () => {
    expect(cleanTranscript("  We agreed on 3 shops.  ", 1000)).toBe("We agreed on 3 shops.");
    expect(cleanTranscript("abcdef", 4)).toBe("abcd");
  });
});
