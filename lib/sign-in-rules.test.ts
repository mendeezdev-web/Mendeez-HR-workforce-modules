import { describe, expect, it } from "vitest";
import { decideSignIn, loginKind, mayUsePassword, type PasswordFacts, type SignInFacts } from "@/lib/sign-in-rules";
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
  it("asks no more of everyone else than a right code, or a password they may use", () => {
    const other = { ...base, role: "finance", ip: "9.9.9.9", gate: parseGate("1.1.1.1") };
    expect(decideSignIn(other)).toBe("go");
    expect(decideSignIn({ ...other, method: "password", passwordOk: true })).toBe("go");
    expect(decideSignIn({ ...other, method: "password" })).toBe("password");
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

describe("which kind of login it is", () => {
  it("staff and shops are named by role or shop; everyone else is head office", () => {
    expect(loginKind("staff", "")).toBe("staff");
    expect(loginKind("staff", "00100010001")).toBe("staff");
    expect(loginKind("outlet", "")).toBe("shop");
    expect(loginKind("area_manager", "00100010001")).toBe("shop");
    for (const role of ["owner", "techmaster", "aisha", "finance", "hr", "area_manager", "agency", "auditor", ""]) expect(loginKind(role, ""), role).toBe("head");
    // a shop code on one of the highest logins does not loosen its rule
    expect(loginKind("techmaster", "00100010001")).toBe("head");
    expect(loginKind("staff", "", true)).toBe("head");
  });
});

describe("who may use a password or a mobile number", () => {
  const facts: PasswordFacts = { kind: "head", privileged: false, path: "password", blockHeadOffice: true, named: false, shopUntil: "", today: "2026-12-29" };

  it("head office may not, on either path", () => {
    expect(mayUsePassword(facts)).toBe(false);
    expect(mayUsePassword({ ...facts, path: "mobile" })).toBe(false);
  });
  it("a login the owner named keeps the password, not the mobile path", () => {
    expect(mayUsePassword({ ...facts, named: true })).toBe(true);
    expect(mayUsePassword({ ...facts, named: true, path: "mobile" })).toBe(false);
  });
  it("switching the block off gives head office both back, and the highest logins the password only", () => {
    const off = { ...facts, blockHeadOffice: false };
    expect(mayUsePassword(off)).toBe(true);
    expect(mayUsePassword({ ...off, path: "mobile" })).toBe(true);
    expect(mayUsePassword({ ...off, privileged: true })).toBe(true);
    expect(mayUsePassword({ ...off, privileged: true, path: "mobile" })).toBe(false);
  });
  it("shops may until the end of the date that was set, and for good while none is", () => {
    for (const path of ["password", "mobile"] as const) {
      const shop = { ...facts, kind: "shop" as const, path };
      expect(mayUsePassword(shop)).toBe(true);
      expect(mayUsePassword({ ...shop, shopUntil: "2026-12-29" })).toBe(true);
      expect(mayUsePassword({ ...shop, shopUntil: "2026-12-28" })).toBe(false);
    }
  });
  it("staff always may: most have no email a code could reach", () => {
    expect(mayUsePassword({ ...facts, kind: "staff", path: "mobile", shopUntil: "2020-01-01" })).toBe(true);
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
