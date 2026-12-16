import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cronAuthorized } from "./auth";
import { asciiHeader } from "./notify";

const original = process.env.CRON_SECRET;

function req(authorization?: string) {
  return new Request("https://example.test/api/cron/x", authorization === undefined ? {} : { headers: { authorization } });
}

describe("cronAuthorized", () => {
  beforeEach(() => {
    process.env.CRON_SECRET = "test-secret-value";
  });
  afterEach(() => {
    if (original === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = original;
  });

  it("accepts the matching bearer token", () => {
    expect(cronAuthorized(req("Bearer test-secret-value"))).toBe(true);
  });

  it("refuses a wrong token, a missing header and a bare secret", () => {
    expect(cronAuthorized(req("Bearer wrong-value!!!!!"))).toBe(false);
    expect(cronAuthorized(req())).toBe(false);
    expect(cronAuthorized(req("test-secret-value"))).toBe(false);
  });

  it("fails closed when CRON_SECRET is not set, even for an empty header", () => {
    delete process.env.CRON_SECRET;
    expect(cronAuthorized(req("Bearer "))).toBe(false);
    expect(cronAuthorized(req("Bearer undefined"))).toBe(false);
  });
});

describe("asciiHeader", () => {
  it("replaces characters that HTTP headers cannot carry", () => {
    expect(asciiHeader("Mendeez - morning brief — Dec")).toBe("Mendeez - morning brief - Dec");
  });
});
