import { beforeEach, describe, expect, it, vi } from "vitest";

// The module guard decides who may open a screen. These tests drive canOpen, the rule every page and server action
// relies on, with a fixed user table in place of Supabase.

type Row = { email: string; full_name: string; role: string; shop_code: string | null; active: boolean };

const rows: Row[] = [];

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: () => undefined })) }));
vi.mock("@/lib/access-store", () => ({
  usersSnapshot: () => rows,
  refreshAccess: async () => {},
  isSignInAllowed: () => false,
}));

const { canOpen, homeFor, shopLock } = await import("@/lib/access");
const { ROLES } = await import("@/lib/access-roles");

const OUTLET_SHOP = "00100010001";

beforeEach(() => {
  rows.length = 0;
  rows.push(
    { email: "outlet@example.com", full_name: "Outlet", role: "outlet", shop_code: OUTLET_SHOP, active: true },
    { email: "finance@example.com", full_name: "Finance", role: "finance", shop_code: null, active: true },
    { email: "manager@example.com", full_name: "Manager", role: "manager", shop_code: null, active: false },
    { email: "unknown-role@example.com", full_name: "Odd", role: "not-a-role", shop_code: null, active: true },
    { email: "outlet-no-shop@example.com", full_name: "Stray", role: "outlet", shop_code: null, active: true },
  );
  vi.stubEnv("LOGIN_EMAIL", "owner@example.com");
});

describe("canOpen: role screens", () => {
  it("lets a finance user open finance and denies a screen outside the role", () => {
    expect(canOpen("finance@example.com", "finance")).toBe(true);
    expect(canOpen("finance@example.com", "outlets")).toBe(false);
  });

  it("denies everything to an inactive person, even with a valid role", () => {
    expect(canOpen("manager@example.com", "finance")).toBe(false);
  });

  it("denies everything to a role the app does not know (fails closed)", () => {
    expect(canOpen("unknown-role@example.com", "finance")).toBe(false);
    expect(canOpen("unknown-role@example.com", "outlets")).toBe(false);
  });

  it("denies everything to people who are not in the table", () => {
    expect(canOpen("stranger@example.com", "outlets")).toBe(false);
  });
});

describe("canOpen: shop-locked outlet logins", () => {
  it("lets an outlet login open its own outlet screens", () => {
    expect(canOpen("outlet@example.com", "outlets")).toBe(true);
    expect(shopLock("outlet@example.com")).toBe(OUTLET_SHOP);
  });

  it("never lets a shop-locked login open head-office screens, whatever its role says", () => {
    expect(canOpen("outlet@example.com", "finance")).toBe(false);
    expect(canOpen("outlet@example.com", "ceo")).toBe(false);
    expect(canOpen("outlet@example.com", "retail")).toBe(false);
  });

  it("opens nothing for an outlet role without a shop", () => {
    expect(canOpen("outlet-no-shop@example.com", "outlets")).toBe(false);
    expect(canOpen("outlet-no-shop@example.com", "tasks")).toBe(false);
  });

  it("sends a shop-locked login to its own shop as its home page", () => {
    expect(homeFor("outlet@example.com")).toBe(`/outlets?shop=${OUTLET_SHOP}`);
  });
});

describe("canOpen: the owner", () => {
  it("opens head-office screens from the owner's email, which is not in the table", () => {
    expect(canOpen("owner@example.com", "finance")).toBe(true);
    expect(canOpen("owner@example.com", "access")).toBe(true);
  });

  it("does not open the CEO room (aisha) through the owner's list", () => {
    expect(canOpen("owner@example.com", "aisha")).toBe(false);
  });
});

describe("role table", () => {
  it("gives the access-management screen to the tech master role only", () => {
    const withAccess = Object.entries(ROLES)
      .filter(([, role]) => (role.modules as readonly string[]).includes("access"))
      .map(([id]) => id);
    expect(withAccess).toEqual(["techmaster"]);
  });

  it("gives the CEO room (aisha) to the Aisha and tech master roles only", () => {
    const withAisha = Object.entries(ROLES)
      .filter(([, role]) => (role.modules as readonly string[]).includes("aisha"))
      .map(([id]) => id)
      .sort();
    expect(withAisha).toEqual(["aisha", "techmaster"]);
  });
});
