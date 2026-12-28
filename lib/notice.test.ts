import { describe, expect, it } from "vitest";
import { checkNotice, hasEnded } from "@/lib/notice";

const TODAY = "2026-12-28";
const ok = { title: " Eid  holidays ", body: "Closed\r\nFriday ", pinned: true, ends_on: "" };

describe("checkNotice", () => {
  it("tidies the text and reads an empty end date as none", () => {
    expect(checkNotice(ok, TODAY)).toEqual({ ok: true, value: { title: "Eid holidays", body: "Closed\nFriday", pinned: true, ends_on: null } });
  });

  it("keeps at most one blank line in a row", () => {
    expect(checkNotice({ ...ok, body: "a\n\n \n\nb" }, TODAY)).toMatchObject({ value: { body: "a\n\nb" } });
  });

  it("accepts a notice that ends today", () => {
    expect(checkNotice({ ...ok, ends_on: TODAY }, TODAY).ok).toBe(true);
  });

  it.each([{ title: " " }, { title: "x".repeat(81) }, { body: "\n" }, { body: "x".repeat(301) }, { ends_on: "2026-12-27" }, { ends_on: "2027-02-30" }, { ends_on: "soon" }])(
    "refuses %o",
    (bad) => expect(checkNotice({ ...ok, ...bad }, TODAY).ok).toBe(false),
  );
});

it("a notice ends the day after its end date", () => {
  expect(hasEnded({ ends_on: TODAY }, TODAY)).toBe(false);
  expect(hasEnded({ ends_on: TODAY }, "2026-12-29")).toBe(true);
  expect(hasEnded({ ends_on: null }, TODAY)).toBe(false);
});
