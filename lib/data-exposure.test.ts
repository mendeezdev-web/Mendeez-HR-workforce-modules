import { beforeEach, describe, expect, it, vi } from "vitest";

// What the server sends each role: commission pay, customer names and phones, cost, and who may write in a cash book.
// These run the real rules and the real download routes, and look at the response, not the screen.

type Row = { email: string; full_name: string; role: string; shop_code: string | null; active: boolean; territory?: string | null };
const h = vi.hoisted(() => ({ rows: [] as Row[], me: "", board: null as unknown, feed: null as unknown, air: null as unknown }));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/session", () => ({ requireUser: async () => h.me }));
vi.mock("@/lib/access-store", () => ({ usersSnapshot: () => h.rows, refreshAccess: async () => {}, isSignInAllowed: () => true }));
vi.mock("@/lib/live/targets-config", () => ({ readTerritories: async () => ({ south: { shops: [A] }, central: { shops: [B] } }), readTargetsConfig: async () => null }));
vi.mock("@/lib/live/commission-feed", () => ({ getCommissionV2: async () => h.feed }));
vi.mock("@/lib/live/ecom-board", async () => ({
  getBoard: async () => h.board,
  getOlderCourierParcels: async () => [],
  olderRows: (r: unknown) => r,
  boardCsvRow: (r: Record<string, unknown>) => ["n", "placed", "age", "First order", r.contact, r.phone, "Karachi"],
  cardRows: (b: { cards: { key: string; rows: unknown[] }[] }, key: string) => b.cards.find((c) => c.key === key) && { rows: b.cards.find((c) => c.key === key)!.rows },
  courierRows: (b: { courierShips: unknown[] }) => b.courierShips,
}));
vi.mock("@/lib/services/xlsx", () => ({ sheetResponse: (rows: unknown[][]) => new Response(JSON.stringify(rows)) }));
vi.mock("@/lib/services/cache", async (real) => ({ ...(await real<object>()), cached: async () => h.air }));

const { HR_TABS, ROLE_IDS, SHOPS, READ_ONLY_ROLES } = await import("@/lib/constants");
const { payFeed, payScope } = await import("@/lib/pay-scope");
const { boardFor, deskLevel, ordersFor } = await import("@/lib/desk-level");
const { mayWriteCash } = await import("@/lib/access-shops");
const { maySetFloat } = await import("@/lib/petty-cash-rules");
const { person } = await import("@/lib/access");
const { hrFullAccess, hrPayReader, hrTabsFor } = await import("@/lib/live/hr");
const { flagsFor } = await import("@/lib/bill-flags");

const A = "00100010001";
const B = "00100010002";
const ATA = "ata@mendeez.com";
const OWNER = "owner@example.com";
const VIEWER = "mendeezdev@gmail.com";
const office = (role: string) => `${role}@example.com`;
const shop = (role: string) => `shop-${role}@example.com`;

beforeEach(() => {
  vi.stubEnv("LOGIN_EMAIL", OWNER);
  h.rows = [
    ...ROLE_IDS.flatMap((role) => [
      { email: office(role), full_name: role, role, shop_code: null, active: true, territory: role === "regional_manager" ? "south" : null },
      { email: shop(role), full_name: role, role, shop_code: A, active: true },
    ]),
    { email: ATA, full_name: "Ata", role: "manager", shop_code: null, active: true },
    { email: VIEWER, full_name: "Developer", role: "techmaster", shop_code: null, active: true },
    { email: "gone@example.com", full_name: "Left", role: "finance", shop_code: null, active: false },
  ];
  const seller = (store_code: string, name: string) => ({ store_code, name, store: store_code, net: 1, target: 1, head_office: 100, bounty: 1, till_cash: 1, base: 1 });
  h.feed = {
    month: "2026-12",
    staff: [seller(A, "Seller-A"), seller(B, "Seller-B")],
    managers: [{ store_code: A, name: "Manager-A", manager_pay: 5 }, { store_code: B, name: "Manager-B", manager_pay: 7 }],
    roster_warnings: [{ shop_code: B, note: "Warning-B" }],
    regions: { south: { manager: "RM-South" }, central: { manager: "RM-Central" } },
    shop_nets: { [A]: 1, [B]: 2 },
    shop_targets: { [A]: 1, [B]: 2 },
    totals: { head_office: 200, bounty: 2, manager_pay: 12, till_cash: 2, staff: 2, managers: 2 },
  };
  const row = (k: string) => ({ n: `#${k}`, contact: `Name-${k}`, phone: `0300-${k}` });
  h.board = { built: "2026-12-29 10:00", kpi: { late: [row("late")] }, cards: [{ key: "confirm", rows: [row("card")] }], couriers: [{ courier: "PostEx" }], courierShips: [{ courier: "PostEx", date: "2026-12-28", ...row("ship") }] };
  h.air = { refreshed: "2026-12-29", lookback: 365, rows: [{ issue: "T1", date: "2026-12-01", fromCode: A, toCode: B, from: "A", to: "B", units: 3, cost: 98765 }] };
});

/** What the commission page would hold for this login, as text; "" when it is refused. */
async function pay(email: string) {
  const scope = await payScope(email);
  return scope ? JSON.stringify(payFeed(h.feed as never, scope)) : "";
}

describe("commission pay", () => {
  it("everyone's pay: the owner, Ata, finance, HR and the retail head, and no other role", async () => {
    const all = [];
    for (const role of ROLE_IDS) if ((await payScope(office(role)))?.all) all.push(role);
    expect(all.sort()).toEqual(["ecom_finance", "finance", "hr", "retail"]);
    for (const e of [OWNER, ATA]) expect(await pay(e)).toContain("Seller-B");
  });

  it("a regional manager gets their own territory, and nothing of the other", async () => {
    const got = await pay(office("regional_manager"));
    for (const has of ["Seller-A", "Manager-A", "RM-South"]) expect(got).toContain(has);
    for (const not of ["Seller-B", "Manager-B", "Warning-B", "RM-Central", B]) expect(got).not.toContain(not);
    expect(JSON.parse(got).totals.head_office).toBe(100);
  });

  it("an area manager gets the shops they manage, and not the regional managers' pay", async () => {
    const got = await pay(office("area_manager"));
    expect(got).toContain("Seller-B");
    expect(got).not.toContain("RM-");
  });

  it("a shop gets its own shop", async () => {
    const got = await pay(shop("outlet"));
    expect(got).toContain("Seller-A");
    for (const not of ["Seller-B", "Manager-B", "RM-", B]) expect(got).not.toContain(not);
  });

  it("everyone else gets nothing: the tech master, roles that look, other shop-locked logins and people who left", async () => {
    const some = new Set(["ecom_finance", "finance", "hr", "retail", "regional_manager", "area_manager"]);
    for (const role of ROLE_IDS) if (!some.has(role)) expect(await pay(office(role)), role).toBe("");
    for (const role of ROLE_IDS) if (role !== "outlet") expect(await pay(shop(role)), `shop ${role}`).toBe("");
    for (const role of READ_ONLY_ROLES) expect(await pay(office(role)), role).toBe("");
    expect(await pay("gone@example.com")).toBe("");
    h.rows.push({ email: "lost@example.com", full_name: "", role: "regional_manager", shop_code: null, active: true, territory: null });
    expect(await pay("lost@example.com")).toBe("");
  });

  it("the file: finance and the owner only", async () => {
    const { GET } = await import("@/app/outlets/commission/export/route");
    const get = async (email: string) => {
      h.me = email;
      return GET(new Request("http://x/outlets/commission/export?type=staff&shop=all"));
    };
    const ok = [];
    for (const role of ROLE_IDS) if ((await get(office(role))).status === 200) ok.push(role);
    expect(ok.sort()).toEqual(["ecom_finance", "finance"]);
    expect((await get(shop("outlet"))).status).toBe(403);
    expect(await (await get(OWNER)).text()).toContain("Seller-B");
  });
});

describe("the login that checks the pages (pay_viewer)", () => {
  it("reads everyone's pay and the customers on the screen", async () => {
    const got = await pay(VIEWER);
    for (const has of ["Seller-A", "Seller-B", "Manager-B", "RM-South", "RM-Central"]) expect(got).toContain(has);
    expect(JSON.stringify(boardFor(h.board as never, deskLevel(VIEWER)))).toContain("0300-card");
  });

  it("gets no pay file, no customers in a download, and records nothing", async () => {
    h.me = VIEWER;
    const payFile = await import("@/app/outlets/commission/export/route");
    expect((await payFile.GET(new Request("http://x/outlets/commission/export?type=staff&shop=all"))).status).toBe(403);
    const desk = await import("@/app/ecom-ops/export/route");
    for (const q of ["card=confirm", "courier=PostEx"]) expect(await (await desk.GET(new Request(`http://x/ecom-ops/export?${q}`))).text()).not.toMatch(/0300|Name-|phone/);
    expect(deskLevel(VIEWER)).not.toBe("team");
  });

  it("loses it when switched off, and the other tech login never had it", async () => {
    h.rows.push({ email: "techmaster@mendeez.com", full_name: "Salar", role: "techmaster", shop_code: null, active: true });
    expect(await pay("techmaster@mendeez.com")).toBe("");
    expect(deskLevel("techmaster@mendeez.com")).toBe("view");
    h.rows.find((r) => r.email === VIEWER)!.active = false;
    expect(await pay(VIEWER)).toBe("");
    expect(deskLevel(VIEWER)).toBe("view");
  });
});

describe("how bills are joined", () => {
  it("only Ata reads the minutes", () => {
    const flags = ["bills 14 min apart", "4 bills"];
    expect(flagsFor(ATA, flags)).toEqual(flags);
    for (const e of [office("finance"), office("techmaster"), shop("outlet"), ""]) expect(flagsFor(e, flags)).toEqual(["bill timing gap", "4 bills"]);
  });
});

describe("customer names and phones on the E-com Ops desk", () => {
  const seen = (email: string) => {
    const level = deskLevel(email);
    const o = [{ contact: "Name-order", phone: "0300-order" }];
    return JSON.stringify([boardFor(h.board as never, level), ordersFor({ confirm: o, dispatch: o, stop: o, refunds: o, cod: o } as never, level)]);
  };
  it("the e-com team and Ata see them", () => {
    for (const e of [office("ecom_ops"), ATA, OWNER]) for (const k of ["order", "card", "late", "ship"]) expect(seen(e), e).toContain(`0300-${k}`);
  });
  it("finance sees them on courier parcels only", () => {
    for (const role of ["finance", "ecom_finance"]) {
      const got = seen(office(role));
      expect(got).toContain("0300-ship");
      for (const k of ["order", "card", "late"]) for (const v of [`0300-${k}`, `Name-${k}`]) expect(got).not.toContain(v);
    }
  });
  it("no other role gets one, the tech master and shop-locked logins included", () => {
    const allowed = new Set(["ecom_ops", "finance", "ecom_finance"]);
    for (const e of [...ROLE_IDS.filter((r) => !allowed.has(r)).map(office), ...ROLE_IDS.map(shop)]) expect(seen(e), e).not.toMatch(/0300|Name-/);
  });
  it("the download drops the columns too", async () => {
    const { GET } = await import("@/app/ecom-ops/export/route");
    const get = async (email: string, q: string) => {
      h.me = email;
      return JSON.parse(await (await GET(new Request(`http://x/ecom-ops/export?${q}`))).text()) as string[][];
    };
    for (const q of ["card=confirm", "courier=PostEx"]) {
      const team = await get(office("ecom_ops"), q);
      expect(team[0]).toContain("phone");
      expect(JSON.stringify(team)).toContain("0300-");
      const tech = await get(office("techmaster"), q);
      expect(tech[0]).not.toContain("phone");
      expect(tech[0]).not.toContain("name");
      expect(JSON.stringify(tech)).not.toMatch(/0300|Name-/);
    }
    expect(JSON.stringify(await get(office("ecom_finance"), "card=confirm"))).not.toContain("0300");
    expect(JSON.stringify(await get(office("ecom_finance"), "courier=PostEx"))).toContain("0300-ship");
  });
  it("only the team level records outcomes and issues", async () => {
    vi.doMock("@/lib/records/ecom-desk", () => ({ addIssue: vi.fn(), closeIssue: vi.fn(), saveOutcome: vi.fn() }));
    const { recordOutcome, recordIssue, finishIssue } = await import("@/lib/actions/ecom-ops");
    for (const act of [recordOutcome, recordIssue, finishIssue]) {
      for (const role of ["ecom_finance", "techmaster", "manager", "planning"]) {
        h.me = office(role);
        await expect(act(new FormData()), role).rejects.toThrow("/read-only?why=role");
      }
    }
  });
});

describe("HR pay", () => {
  const FIN_HEAD = "finance1@mendeez.com";
  const SYSTEMS = "systems@mendeez.com";
  beforeEach(() => {
    h.rows.push({ email: FIN_HEAD, full_name: "Finance head", role: "finance", shop_code: null, active: true }, { email: SYSTEMS, full_name: "Systems", role: "head_read", shop_code: null, active: true });
  });
  const ALL = HR_TABS.map((t) => t.key).sort();
  const PAY = ["changes", "overview", "payitems", "payroll"];

  it("by person: HR, the owner and the tech master as before; finance and Ata to read; nobody else", () => {
    expect(ROLE_IDS.filter((r) => hrFullAccess(office(r))).sort()).toEqual(["hr", "techmaster"]);
    expect(ROLE_IDS.filter((r) => hrPayReader(office(r)))).toEqual(["finance"]);
    expect([OWNER, ATA, FIN_HEAD, SYSTEMS, "gone@example.com"].map((e) => [hrFullAccess(e), hrPayReader(e)])).toEqual([[true, false], [false, true], [false, true], [false, false], [false, false]]);
    expect(ROLE_IDS.filter((r) => hrPayReader(shop(r)))).toEqual([]);
  });

  it("the tabs: finance gets payroll, pay items and approvals; no leave, files, attendance, bank or feedback", () => {
    expect([...hrTabsFor(office("finance"))].sort()).toEqual(PAY);
    expect([...hrTabsFor(FIN_HEAD)].sort()).toEqual(PAY);
    expect([...hrTabsFor(ATA)].sort()).toEqual([...PAY, "phones"].sort());
    expect([...hrTabsFor(SYSTEMS)].sort()).toEqual(["overview", "phones"]);
    for (const e of [office("hr"), office("techmaster"), OWNER]) expect([...hrTabsFor(e)].sort(), e).toEqual(ALL);
    for (const r of ROLE_IDS.filter((x) => !["hr", "techmaster", "finance"].includes(x))) expect([...hrTabsFor(office(r))], r).toEqual(["overview"]);
  });

  it("finance changes nothing on HR: every HR pay, leave and attendance action refuses", async () => {
    const { addPayItemAction, applyPolicyCutsAction, grantLeaveAction, hrAddLeaveAction, linkEmployeeAction, markAttendanceAction, saveHrFileAction } = await import("@/lib/actions/hr-people");
    for (const me of [office("finance"), FIN_HEAD, ATA, SYSTEMS]) {
      h.me = me;
      for (const act of [addPayItemAction, applyPolicyCutsAction, grantLeaveAction, hrAddLeaveAction, linkEmployeeAction, markAttendanceAction, saveHrFileAction])
        await expect(act(new FormData()), `${me} ${act.name}`).rejects.toThrow(/^REDIRECT (\/hr|\/read-only\?why=role)$/);
    }
  });
});

describe("cost", () => {
  it("transfers in the air carry pieces only; the CEO's list reads the cost apart", async () => {
    const { getAirCosts, getAirRows, getWarehouseAir } = await import("@/lib/live/warehouse-air");
    for (const got of [await getWarehouseAir({}), await getAirRows()]) {
      expect(JSON.stringify(got)).toContain("T1");
      expect(JSON.stringify(got)).not.toMatch(/cost|98765/i);
    }
    expect((await getAirCosts())?.get("T1")).toBe(98765);
  });
});

describe("who writes in a shop's cash book", () => {
  it("the shop itself, its managers and finance, each for their own shops", async () => {
    const can = async (code: string) => {
      const out = [];
      for (const e of [...ROLE_IDS.map(office), ...ROLE_IDS.map(shop), OWNER, ATA]) if (await mayWriteCash(e, code)) out.push(e);
      return out.sort();
    };
    const everywhere = [office("area_manager"), office("ecom_finance"), office("finance")];
    expect(await can(A)).toEqual([...everywhere, office("regional_manager"), shop("outlet")].sort());
    expect(await can(B)).toEqual(everywhere.sort());
    expect(SHOPS.length).toBeGreaterThan(2);
  });
  it("the standard float: finance and the managers", () => {
    expect(ROLE_IDS.filter((r) => maySetFloat(person(office(r)))).sort()).toEqual(["area_manager", "ecom_finance", "finance", "regional_manager"]);
    expect(ROLE_IDS.filter((r) => maySetFloat(person(shop(r))))).toEqual([]);
  });
});
