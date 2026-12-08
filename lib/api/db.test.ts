import { describe, expect, it } from "vitest";
import { selectPlan } from "./db";

describe("selectPlan", () => {
  it("pages a read with no limit", () => {
    expect(selectPlan("select=doc&order=id.asc")).toEqual({ paged: true, base: "select=doc&order=id.asc", want: Infinity });
  });

  it("pages a read whose limit is above one page, up to that limit", () => {
    expect(selectPlan("select=doc&order=id.asc&limit=20000")).toEqual({ paged: true, base: "select=doc&order=id.asc", want: 20000 });
  });

  it("reads one page or less in a single request", () => {
    expect(selectPlan("select=doc&id=eq.1&limit=1")).toEqual({ paged: false });
    expect(selectPlan("select=month,doc&limit=1000")).toEqual({ paged: false });
  });

  it("leaves a read that pages itself alone", () => {
    expect(selectPlan("select=id&order=id.desc&offset=20")).toEqual({ paged: false });
    expect(selectPlan("select=*&limit=1000&offset=3000")).toEqual({ paged: false });
  });
});
