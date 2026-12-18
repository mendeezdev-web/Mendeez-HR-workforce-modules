import { describe, expect, it } from "vitest";
import { decideSignIn, type SignInFacts } from "@/lib/sign-in-rules";
import { ipAllowed, parseGate } from "@/lib/services/network-gate";

const base: SignInFacts = { role: "techmaster", isOwnerEmail: false, method: "code", ip: "203.0.113.7", gate: null, requireKey: false, keys: 0 };

describe("network gate", () => {
  it("is open when nothing is set", () => {
    expect(ipAllowed("1.2.3.4", parseGate(""))).toBe(true);
    expect(ipAllowed("1.2.3.4", parseGate(undefined))).toBe(true);
  });
  it("allows listed addresses and ranges only, and reads a mapped IPv6 address", () => {
    const gate = parseGate("203.0.113.7, 198.51.100.0/24, 2001:db8::1");
    expect(ipAllowed("203.0.113.7", gate)).toBe(true);
    expect(ipAllowed("198.51.100.200", gate)).toBe(true);
    expect(ipAllowed("198.51.101.1", gate)).toBe(false);
    expect(ipAllowed("::ffff:203.0.113.7", gate)).toBe(true);
    expect(ipAllowed("2001:DB8::1", gate)).toBe(true);
    expect(ipAllowed("", gate)).toBe(false);
    expect(ipAllowed("999.1.1.1", gate)).toBe(false);
  });
});

describe("decideSignIn", () => {
  it("leaves everyone else alone", () => {
    expect(decideSignIn({ ...base, role: "finance", method: "password", ip: "9.9.9.9", gate: parseGate("1.1.1.1") })).toBe("go");
  });
  it("takes the password path away from the owner, the tech master and the CEO room", () => {
    for (const role of ["techmaster", "owner", "aisha"]) expect(decideSignIn({ ...base, role, method: "password" })).toBe("password");
    expect(decideSignIn({ ...base, role: "", isOwnerEmail: true, method: "password" })).toBe("password");
  });
  it("refuses a privileged login from outside the gate, before anything else", () => {
    expect(decideSignIn({ ...base, gate: parseGate("198.51.100.0/24"), keys: 1 })).toBe("network");
    expect(decideSignIn({ ...base, gate: parseGate("203.0.113.7"), keys: 0 })).toBe("go");
  });
  it("asks for the fingerprint step once a key is added, and can insist on a key", () => {
    expect(decideSignIn({ ...base, keys: 2 })).toBe("key");
    expect(decideSignIn({ ...base, requireKey: true })).toBe("needkey");
    expect(decideSignIn({ ...base, requireKey: true, keys: 1 })).toBe("key");
  });
});

describe("who may use a password", () => {
  it("everyone, unless the block is switched on", async () => {
    const { passwordOkFor } = await import("@/lib/sign-in-rules");
    expect(passwordOkFor("techmaster@mendeez.com", undefined, undefined)).toBe(true);
    expect(passwordOkFor("techmaster@mendeez.com", "false", "")).toBe(true);
    expect(passwordOkFor("techmaster@mendeez.com", "true", "")).toBe(false);
    expect(passwordOkFor("Ata@mendeez.com", "true", "ata@mendeez.com")).toBe(true);
  });
});

describe("a password kept on purpose", () => {
  it("is allowed only for a login named in PASSWORD_OK_EMAILS, and still passes the network gate and the key step", async () => {
    const { passwordAllowed } = await import("@/lib/sign-in-rules");
    expect(passwordAllowed("Ata@Mendeez.com", " ata@mendeez.com , xsatta@gmail.com")).toBe(true);
    expect(passwordAllowed("other@mendeez.com", "ata@mendeez.com")).toBe(false);
    expect(passwordAllowed("ata@mendeez.com", undefined)).toBe(false);
    expect(decideSignIn({ ...base, method: "password", passwordOk: true })).toBe("go");
    expect(decideSignIn({ ...base, method: "password", passwordOk: true, keys: 1 })).toBe("key");
    expect(decideSignIn({ ...base, method: "password", passwordOk: true, gate: parseGate("198.51.100.1") })).toBe("network");
  });
});
