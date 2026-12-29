import { describe, expect, it } from "vitest";
import { ROLE_IDS, SHOPS } from "@/lib/constants";
import { loginKind } from "@/lib/sign-in-rules";
import { sortLogins, withoutHashes } from "../scripts/wipe-head-office-passwords.mjs";

// The script that wipes head-office passwords runs outside the app, so it carries its own copy of the rule. Importing it
// runs nothing.
const OWNER = "owner@example.com";
type Row = { email: string; role: string; shop_code: string | null };
const rows: Row[] = [...ROLE_IDS, "unknown"].flatMap((role) => [
  { email: `${role}@example.com`, role, shop_code: null },
  { email: `${role}-shop@example.com`, role, shop_code: SHOPS[0].code },
]);

describe("which logins the wipe takes", () => {
  it("the same head-office logins as the app, and the owner", () => {
    const got = sortLogins(rows, OWNER, "");
    for (const r of rows) expect(got[loginKind(r.role, r.shop_code || "")].has(r.email), r.email).toBe(true);
    expect(got.head.has(OWNER)).toBe(true);
    expect(got.head.size + got.shop.size + got.staff.size).toBe(rows.length + 1);
  });

  it("never a shop, a staff login, or one the owner kept", () => {
    const got = sortLogins([...rows, { email: "Odd@Example.com", role: "finance", shop_code: "old-shop" }], OWNER, " Finance@example.com ");
    expect(got.shop.has("odd@example.com")).toBe(true);
    expect(got.kept.has("finance@example.com")).toBe(true);
    for (const e of ["outlet@example.com", "staff@example.com", "staff-shop@example.com", "finance@example.com", "odd@example.com"]) expect(got.head.has(e), e).toBe(false);
  });
});

describe("the mobile passwords", () => {
  it("go from head-office logins only; the number and the payroll link stay", () => {
    const doc = {
      "hr@example.com": { mobile: "03001234567", employee_id: "12", hash: "s1$a$b", pass_at: "x", updated_by: "y" },
      "finance@example.com": { mobile: "", employee_id: "13" },
      "03007654321@staff.mendeez.local": { mobile: "03007654321", employee_id: "14", hash: "s1$c$d" },
    };
    const before = structuredClone(doc);
    const { next, removed } = withoutHashes(doc, new Set(["hr@example.com", "finance@example.com"]));
    expect(removed).toBe(1);
    expect(next).toEqual({ ...before, "hr@example.com": { mobile: "03001234567", employee_id: "12", updated_by: "y" } });
    expect(doc).toEqual(before);
    expect(withoutHashes(undefined, new Set())).toEqual({ next: {}, removed: 0 });
  });
});
