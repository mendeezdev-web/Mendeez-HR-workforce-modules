import { describe, expect, it } from "vitest";
import { assertAuthSecret, readConfig, signInSettingProblems } from "@/lib/config";

const GOOD_SECRET = "a-secret-of-sixteen-plus-chars";

describe("assertAuthSecret", () => {
  it("rejects an empty or missing secret", () => {
    expect(() => assertAuthSecret("")).toThrow(/AUTH_SECRET must be set/);
  });

  it("rejects a secret shorter than 16 characters", () => {
    expect(() => assertAuthSecret("short")).toThrow(/at least 16 characters/);
  });

  it("accepts a secret of 16 characters or more", () => {
    expect(assertAuthSecret(GOOD_SECRET)).toBe(GOOD_SECRET);
  });
});

describe("readConfig", () => {
  it("does not require AUTH_SECRET, so the owner email still reads without it", () => {
    expect(readConfig({ LOGIN_EMAIL: "owner@example.com" }).ownerEmail).toBe("owner@example.com");
  });

  it("normalises the owner email to lowercase and trims it", () => {
    expect(readConfig({ LOGIN_EMAIL: "  Owner@Example.COM " }).ownerEmail).toBe("owner@example.com");
  });

  it("leaves the owner email empty when it is not set", () => {
    expect(readConfig({ AUTH_SECRET: GOOD_SECRET }).ownerEmail).toBe("");
  });

  it("reports production only when NODE_ENV is production", () => {
    expect(readConfig({ NODE_ENV: "production" }).isProduction).toBe(true);
    expect(readConfig({ NODE_ENV: "development" }).isProduction).toBe(false);
  });

  it("returns no database config when the SQL Server settings are incomplete", () => {
    expect(readConfig({ DB_HOST: "10.0.0.5", DB_USER: "u" }).db).toBeNull();
  });

  it("keeps the database defaults: no encryption, trust the certificate, port 1433", () => {
    const db = readConfig({ DB_HOST: "10.0.0.5", DB_USER: "u", DB_PASSWORD: "p" }).db;
    expect(db).toEqual({
      host: "10.0.0.5",
      port: 1433,
      user: "u",
      password: "p",
      encrypt: false,
      trustServerCertificate: true,
      tlsLegacy: false,
    });
  });

  it("turns the legacy TLS handshake on only when DB_TLS_LEGACY is true", () => {
    const base = { DB_HOST: "h", DB_USER: "u", DB_PASSWORD: "p" };
    expect(readConfig({ ...base, DB_TLS_LEGACY: "true" }).db?.tlsLegacy).toBe(true);
    expect(readConfig(base).db?.tlsLegacy).toBe(false);
  });

  it("turns encryption on only when DB_ENCRYPT is true", () => {
    const base = { DB_HOST: "h", DB_USER: "u", DB_PASSWORD: "p" };
    expect(readConfig({ ...base, DB_ENCRYPT: "true" }).db?.encrypt).toBe(true);
    expect(readConfig({ ...base, DB_ENCRYPT: "false" }).db?.encrypt).toBe(false);
  });

  it("can require certificate checks with DB_TRUST_SERVER_CERT=false", () => {
    const base = { DB_HOST: "h", DB_USER: "u", DB_PASSWORD: "p" };
    expect(readConfig({ ...base, DB_TRUST_SERVER_CERT: "false" }).db?.trustServerCertificate).toBe(false);
    expect(readConfig({ ...base, DB_TRUST_SERVER_CERT: " FALSE " }).db?.trustServerCertificate).toBe(false);
  });

  it("keeps trusting the certificate for any value other than false", () => {
    const base = { DB_HOST: "h", DB_USER: "u", DB_PASSWORD: "p" };
    for (const value of ["1", "0", "yes", "true", ""]) {
      expect(readConfig({ ...base, DB_TRUST_SERVER_CERT: value }).db?.trustServerCertificate).toBe(true);
    }
  });

  it("reads a valid DB_PORT", () => {
    const base = { DB_HOST: "h", DB_USER: "u", DB_PASSWORD: "p" };
    expect(readConfig({ ...base, DB_PORT: "2433" }).db?.port).toBe(2433);
  });

  it("treats an invalid DB_PORT as not configured instead of passing NaN on", () => {
    const base = { DB_HOST: "h", DB_USER: "u", DB_PASSWORD: "p" };
    for (const port of ["1433x", "abc", "0", "65536", "-1", "14.5"]) {
      expect(readConfig({ ...base, DB_PORT: port }).db).toBeNull();
    }
  });
});

describe("sign-in settings", () => {
  it("are strict where that is safe, and off where they need a decision", () => {
    expect(readConfig({})).toMatchObject({ blockHeadOfficePassword: true, shopPasswordUntil: "", accessTeam: "", accessAud: "", accessRequired: false, tokenSealKey: "" });
  });
  it("give head-office passwords back only for exactly false", () => {
    expect(readConfig({ BLOCK_ADMIN_PASSWORD: " False " }).blockHeadOfficePassword).toBe(false);
    for (const v of ["", "true", "no", "0", "off"]) expect(readConfig({ BLOCK_ADMIN_PASSWORD: v }).blockHeadOfficePassword, v).toBe(true);
  });
  it("take a real date only", () => {
    expect(readConfig({ SHOP_PASSWORD_UNTIL: "2027-01-31" }).shopPasswordUntil).toBe("2027-01-31");
    for (const v of ["31-01-2027", "2027-02-31", "soon"]) expect(readConfig({ SHOP_PASSWORD_UNTIL: v }).shopPasswordUntil, v).toBe("");
  });
  it("read the Access team in the ways people write it, and no other host", () => {
    for (const v of ["mendeez", "Mendeez.cloudflareaccess.com", "https://mendeez.cloudflareaccess.com/"]) expect(readConfig({ CF_ACCESS_TEAM: v }).accessTeam, v).toBe("mendeez.cloudflareaccess.com");
    for (const v of ["evil.example.com", "mendeez.cloudflareaccess.com.evil.com", "a/b"]) expect(readConfig({ CF_ACCESS_TEAM: v }).accessTeam, v).toBe("");
  });
  it("name what is set but does not work, never its value", () => {
    expect(signInSettingProblems({})).toEqual([]);
    const said = signInSettingProblems({ SHOP_PASSWORD_UNTIL: "soon", CF_ACCESS_TEAM: "x y", CF_ACCESS_REQUIRED: "true", TOKEN_SEAL_KEY: "tooshort" });
    expect(said).toHaveLength(4);
    expect(said.join(" ")).not.toMatch(/tooshort/);
  });
});
