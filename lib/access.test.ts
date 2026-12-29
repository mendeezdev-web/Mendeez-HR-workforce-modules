import { beforeEach, describe, expect, it, vi } from "vitest";

// The module guard decides who may open a screen. These tests drive canOpen, the rule every page and server action
// relies on, with a fixed user table in place of Supabase.

type Row = {
  email: string;
  full_name: string;
  role: string;
  shop_code: string | null;
  active: boolean;
  territory?: string | null;
};

const rows: Row[] = [];

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: () => undefined })) }));
vi.mock("@/lib/access-store", () => ({
  usersSnapshot: () => rows,
  refreshAccess: async () => {},
  isSignInAllowed: () => false,
}));

const { canOpen, homeFor, shopLock, shopScopeOf } = await import("@/lib/access");
const { MODULES, ROLES, SHOPS } = await import("@/lib/constants");

const OUTLET_SHOP = "00100010001";
const ALL = SHOPS.map((s) => s.code);
const TERRITORIES = {
  south: { label: "South", shops: ALL.slice(0, 4) },
  central: { label: "Central", shops: ALL.slice(4) },
};

beforeEach(() => {
  rows.length = 0;
  rows.push(
    { email: "outlet@example.com", full_name: "Outlet", role: "outlet", shop_code: OUTLET_SHOP, active: true },
    { email: "finance@example.com", full_name: "Finance", role: "finance", shop_code: null, active: true },
    { email: "manager@example.com", full_name: "Manager", role: "manager", shop_code: null, active: false },
    { email: "unknown-role@example.com", full_name: "Odd", role: "not-a-role", shop_code: null, active: true },
    { email: "outlet-no-shop@example.com", full_name: "Stray", role: "outlet", shop_code: null, active: true },
    { email: "asm@example.com", full_name: "ASM", role: "area_manager", shop_code: null, active: true },
    { email: "south@example.com", full_name: "South RM", role: "regional_manager", shop_code: null, active: true, territory: "south" },
    { email: "central@example.com", full_name: "Central RM", role: "regional_manager", shop_code: null, active: true, territory: "central" },
    { email: "rm-no-territory@example.com", full_name: "Stray RM", role: "regional_manager", shop_code: null, active: true },
    { email: "rm-inactive@example.com", full_name: "Left RM", role: "regional_manager", shop_code: null, active: false, territory: "south" },
  );
  vi.stubEnv("LOGIN_EMAIL", "owner@example.com");
});

// The four roles the access gate is checked against: outlet (one shop), area manager (all outlets),
// regional manager (own territory) and finance (head office, all shops).
describe("four-role check: screens and rows", () => {
  it("outlet: opens its outlet screens and sees its own shop only", () => {
    expect(canOpen("outlet@example.com", "outlets")).toBe(true);
    expect(canOpen("outlet@example.com", "approvals")).toBe(false);
    expect(shopScopeOf("outlet@example.com", TERRITORIES)).toEqual({ all: false, shops: [OUTLET_SHOP] });
  });

  it("area manager: opens approvals and sees every outlet", () => {
    expect(canOpen("asm@example.com", "approvals")).toBe(true);
    expect(canOpen("asm@example.com", "finance")).toBe(false);
    expect(shopScopeOf("asm@example.com", TERRITORIES).all).toBe(true);
  });

  it("regional manager: opens approvals and sees only their territory", () => {
    expect(canOpen("south@example.com", "approvals")).toBe(true);
    expect(canOpen("south@example.com", "finance")).toBe(false);
    expect(shopScopeOf("south@example.com", TERRITORIES).shops).toEqual(ALL.slice(0, 4));
  });

  it("finance: opens finance and sees all shops", () => {
    expect(canOpen("finance@example.com", "finance")).toBe(true);
    expect(shopScopeOf("finance@example.com", TERRITORIES).all).toBe(true);
  });
});

describe("territory rules", () => {
  it("gives the south and central managers different outlets", () => {
    const south = shopScopeOf("south@example.com", TERRITORIES).shops;
    const central = shopScopeOf("central@example.com", TERRITORIES).shops;
    expect(south.filter((code) => central.includes(code))).toEqual([]);
  });

  it("gives a regional manager with no territory no outlets, though they can open the screens", () => {
    expect(canOpen("rm-no-territory@example.com", "approvals")).toBe(true);
    expect(shopScopeOf("rm-no-territory@example.com", TERRITORIES).shops).toEqual([]);
  });

  it("gives an inactive regional manager no outlets", () => {
    expect(shopScopeOf("rm-inactive@example.com", TERRITORIES).shops).toEqual([]);
  });

  it("gives an unknown person no outlets", () => {
    expect(shopScopeOf("stranger@example.com", TERRITORIES).shops).toEqual([]);
  });

  it("gives a regional manager no outlets when the territory config is missing", () => {
    expect(shopScopeOf("south@example.com", null).shops).toEqual([]);
  });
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

  it("sends a shop-locked login to its own shop's Today as its home page", () => {
    expect(homeFor("outlet@example.com")).toBe(`/outlets/today?shop=${OUTLET_SHOP}`);
  });
});

describe("canOpen: the owner", () => {
  it("opens head-office screens from the owner's email, which is not in the table", () => {
    expect(canOpen("owner@example.com", "finance")).toBe(true);
    expect(canOpen("owner@example.com", "access")).toBe(true);
  });

  it("opens the CEO room (aisha) through the owner's list: complete access", () => {
    expect(canOpen("owner@example.com", "aisha")).toBe(true);
  });
});

describe("role table", () => {
  it("gives the access-management screen to the tech master role only", () => {
    const withAccess = Object.entries(ROLES)
      .filter(([, role]) => (role.modules as readonly string[]).includes("access"))
      .map(([id]) => id);
    expect(withAccess).toEqual(["techmaster"]);
  });

  it("gives the notice board to the HR, CEO room and tech master roles only, and keeps their home pages", () => {
    const withNotices = Object.entries(ROLES)
      .filter(([, role]) => (role.modules as readonly string[]).includes("notices"))
      .map(([id]) => id)
      .sort();
    expect(withNotices).toEqual(["aisha", "hr", "techmaster"]);
    rows.push(
      { email: "ceoroom@example.com", full_name: "CEO room", role: "aisha", shop_code: null, active: true },
      { email: "people@example.com", full_name: "HR", role: "hr", shop_code: null, active: true },
    );
    expect(homeFor("ceoroom@example.com")).toBe("/aisha");
    expect(homeFor("people@example.com")).toBe("/approvals");
    expect(canOpen("owner@example.com", "notices")).toBe(true);
  });

  it("gives the CEO room (aisha) to the Aisha and tech master roles only", () => {
    const withAisha = Object.entries(ROLES)
      .filter(([, role]) => (role.modules as readonly string[]).includes("aisha"))
      .map(([id]) => id)
      .sort();
    expect(withAisha).toEqual(["aisha", "techmaster"]);
  });
});

describe("cheques only role", () => {
  it("opens the cheques and no other screen, and lands there", () => {
    rows.push({ email: "cheques@example.com", full_name: "Cheques", role: "cheques", shop_code: null, active: true });
    expect(MODULES.filter((m) => canOpen("cheques@example.com", m.id)).map((m) => m.id)).toEqual(["cheques"]);
    expect(homeFor("cheques@example.com")).toBe("/cheques");
  });
});

describe("e-com report gate", () => {
  it("opens the e-com report (module ecom) for e-com finance and denies an outlet login", () => {
    rows.push({ email: "ecomfin@example.com", full_name: "E-com finance", role: "ecom_finance", shop_code: null, active: true });
    expect(canOpen("ecomfin@example.com", "ecom")).toBe(true);
    expect(canOpen("outlet@example.com", "ecom")).toBe(false);
    expect(canOpen("finance@example.com", "ecom")).toBe(false);
  });
});

describe("head-office read role", () => {
  it("opens the read-across screens but not approvals, the CEO room, Aisha or access", () => {
    const modules = ROLES.head_read.modules as readonly string[];
    expect(modules).toEqual(expect.arrayContaining(["finance", "ecom", "warehouse", "outlets", "policy"]));
    for (const screen of ["approvals", "ceo", "aisha", "access"]) expect(modules).not.toContain(screen);
  });
});
