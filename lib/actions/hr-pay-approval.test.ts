import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HrChangeDoc, HrLeaveDoc, HrPayDoc, HrPolicy, HrRecurringDoc, StaffLogin } from "@/lib/types";

// Pay and leave changes through the real actions, with the settings documents in memory: what waits for Ata or finance,
// who may say yes, that a waiting change reaches no pay figure, and that the private limit is never given away.

const h = vi.hoisted(() => ({ me: "", store: new Map<string, { value: unknown; updated_at: string }>(), tables: {} as Record<string, unknown[]>, push: [] as string[], failWrite: "" }));
const ATA = "ata@mendeez.com";
const ATA2 = "xsatta@gmail.com";
const FINANCE = "finance1@mendeez.com";
const HR = "hr@example.com";
const HR2 = "hr2@example.com";
const LIMIT = 23457;

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error(`to ${url}`), { digest: "NEXT_REDIRECT" });
  },
}));
vi.mock("@/lib/session", () => ({ requireUser: async () => h.me }));
const role = (email: string, r: string) => ({ email, full_name: email.split("@")[0], role: r, shop_code: null, active: true });
vi.mock("@/lib/access-store", () => ({
  usersSnapshot: () => [role("hr@example.com", "hr"), role("hr2@example.com", "hr"), role("ata@mendeez.com", "manager"), role("finance1@mendeez.com", "finance"), role("clerk@example.com", "finance"), role("tech@example.com", "techmaster"), role("ali@example.com", "staff")],
  refreshAccess: async () => {},
  isSignInAllowed: () => true,
}));
vi.mock("@/lib/cron/notify", () => ({ notify: async (t: string, b: string) => (h.push.push(`${t} ${b}`), true) }));
vi.mock("@/lib/api/db", () => ({
  DbError: class extends Error {},
  eq: (v: string) => `eq.${encodeURIComponent(v)}`,
  dbSelect: async (table: string) => h.tables[table] || [],
  dbInsert: async () => [],
  dbUpdate: async () => [{}],
}));
vi.mock("@/lib/live/app-config", () => {
  let n = 0;
  return {
    readAppConfig: async (key: string) => structuredClone(h.store.get(key)?.value ?? null),
    readAppConfigRow: async (key: string) => h.store.get(key) ?? null,
    writeAppConfigIf: async (key: string, value: unknown, _by: string, seen: string | null) => {
      if (h.failWrite && key.startsWith(h.failWrite)) throw new Error("the database is away");
      if ((h.store.get(key)?.updated_at ?? null) !== seen) return false;
      h.store.set(key, { value: structuredClone(value), updated_at: String(++n) });
      return true;
    },
  };
});

const act = await import("@/lib/actions/hr-people");
const { saveHrEntry } = await import("@/lib/actions/hr-entry");
const { DEFAULT_HR_POLICY } = await import("@/lib/constants");
const { payslip, standingItems } = await import("@/lib/hr/pay");
const { computeMonth } = await import("@/lib/live/hr-people");

const put = (key: string, value: unknown) => h.store.set(key, { value, updated_at: `seed-${key}` });
const get = <T,>(key: string, empty: T) => (h.store.get(key)?.value as T) ?? empty;
const employee = (id: string, name: string, gross = 60_000) => ({ id, name, designation: "", branch: "Ocean Mall", department: "Retail", doj: "2020-01-01", gross, net: gross, penalty: 0, loan: 0, advance: 0, ot_amount: 0, att_days_late: 9, absent_days: 0 });
const PEOPLE = [employee("E1", "Ali"), employee("E2", "Sara"), employee("H1", "HR One"), employee("H2", "HR Two"), employee("F1", "Finance head")];

/** Runs an action as `me` and gives back where it sent the browser. */
async function as(me: string, fn: (fd: FormData) => Promise<unknown>, fields: Record<string, string | string[]>): Promise<string> {
  h.me = me;
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) fd.append(k, x);
  // a message is encoded inside the flag and the flag again in the address, as the page undoes it
  return fn(fd).then(() => "returned", (e: Error) => decodeURIComponent(decodeURIComponent(e.message)));
}
const PERIOD = "2026-12";
const addItem = (me: string, employee_id: string, amount: number, type = "Bonus") => as(me, act.addPayItemAction, { employee_id, period: PERIOD, type, amount: String(amount), note: "test" });
const changes = () => get<HrChangeDoc>("hr_pay_changes", { items: [] }).items;
const waiting = () => changes().filter((r) => r.status === "waiting");
const items = () => get<HrPayDoc>(`hr_pay_${PERIOD}`, { items: [] }).items;
const decide = (me: string, ids: string[], decision = "approve", note = "no") => as(me, act.decideChangesAction, { id: ids, decision, note });
const net = (id: string) => payslip(PERIOD, id, { gross: 60_000, net: 60_000, penalty: 0, loan: 0, advance: 0, ot_amount: 0 }, items(), standingItems(get<HrRecurringDoc>("hr_recurring", { items: [], loans: [] }), id, PERIOD)).net;

beforeEach(() => {
  h.store.clear();
  h.push.length = 0;
  h.failWrite = "";
  h.tables = { app_hr_payroll: [{ period: PERIOD, doc: { employees: PEOPLE, meta: {} }, source: "", imported_at: "2026-12-01" }] };
  vi.stubEnv("LOGIN_EMAIL", ATA2);
  vi.stubEnv("HR_PAY_LIMIT", String(LIMIT));
  const login = (employee_id: string): StaffLogin => ({ mobile: "", employee_id });
  put("staff_logins", { [HR]: login("H1"), [HR2]: login("H2"), [FINANCE]: login("F1"), "ali@example.com": login("E1"), "tech@example.com": login("T1") });
});

describe("the private limit", () => {
  it("an item up to the limit is added at once; one above it waits and reaches no pay figure", async () => {
    expect(await addItem(HR, "E1", LIMIT)).toContain("ok=item-added");
    expect(await addItem(HR, "E2", LIMIT + 1)).toContain("ok=waits");
    expect(items().map((i) => i.employee_id)).toEqual(["E1"]);
    expect(net("E2")).toBe(60_000);
    expect(await decide(FINANCE, [waiting()[0].id])).toContain("ok=changes-approved");
    expect(net("E2")).toBe(60_000 + LIMIT + 1);
    expect(items()[1]).toMatchObject({ employee_id: "E2", approved_by: "finance1" });
  });

  it("not set, or not a number: every pay item waits", async () => {
    for (const raw of ["", "abc", "20k", "-5"]) {
      vi.stubEnv("HR_PAY_LIMIT", raw);
      expect(await addItem(HR, "E1", 1), raw).toContain("ok=waits");
    }
    expect(items()).toEqual([]);
    expect(waiting()).toHaveLength(4);
  });

  it("small items for one person in one month are added up", async () => {
    expect(await addItem(HR, "E1", 20_000)).toContain("ok=item-added");
    expect(await addItem(HR, "E1", 5_000)).toContain("ok=waits");
    expect(await addItem(HR, "E2", 5_000)).toContain("ok=item-added");
  });

  it("monthly items, loans, pay changes and removals follow the same rule", async () => {
    expect(await as(HR, act.saveRecurringAction, { employee_id: "E1", type: "Allowance", amount: "30000", from: PERIOD })).toContain("ok=waits");
    expect(await as(HR, act.saveLoanAction, { employee_id: "E1", kind: "loan", total: "90000", instalment: "5000", start: PERIOD })).toContain("ok=waits");
    expect(await as(HR, act.addIncrementAction, { employee_id: "E1", date: "2026-12-01", from: "60000", to: "90000" })).toContain("ok=waits");
    expect(net("E1")).toBe(60_000);
    expect(await decide(ATA, waiting().map((r) => r.id))).toContain("ok=changes-approved");
    expect(net("E1")).toBe(60_000 + 30_000 - 5_000);
    // what was approved cannot be taken away by HR alone
    const rec = get<HrRecurringDoc>("hr_recurring", { items: [], loans: [] });
    expect(await as(HR, act.stopRecurringAction, { id: rec.items[0].id, last: PERIOD })).toContain("ok=waits");
    expect(await as(HR, act.stopLoanAction, { id: rec.loans[0].id, last: PERIOD })).toContain("ok=waits");
    expect(get<HrRecurringDoc>("hr_recurring", rec)).toEqual(rec);
  });

  it("is in no document, message, push or log line", async () => {
    const said: string[] = [];
    const spies = (["log", "warn", "error", "info"] as const).map((k) => vi.spyOn(console, k).mockImplementation((...a) => void said.push(a.join(" "))));
    said.push(await addItem(HR, "E1", LIMIT + 1), await addItem(HR, "H1", 1), await addItem(HR, "E1", 10));
    said.push(await decide(FINANCE, [waiting()[0].id]), await decide(HR, [waiting()[0].id]));
    h.failWrite = "hr_pay_2026";
    said.push(await addItem(HR, "E2", 10));
    spies.forEach((s) => s.mockRestore());
    const all = JSON.stringify([said, h.push, [...h.store.values()]]);
    expect(all).not.toMatch(new RegExp(`${LIMIT}(?!\\d)|23,457`));
    // the two reasons an item waits read the same, so the message does not say which it was
    expect(said[0].split("?")[1]).toBe(said[1].split("?")[1]);
    expect(h.push.join()).not.toMatch(/Ali|Rs|\d{3}/);
  });
});

describe("HR's own record", () => {
  it("any pay item waits, however small, for the actor's record and for another HR login's", async () => {
    for (const id of ["H1", "H2"]) expect(await addItem(HR, id, 1)).toContain("ok=waits");
    expect(await addItem(HR, "H1", 1, "Fine")).toContain("ok=waits");
    expect(items()).toEqual([]);
  });

  it("leave HR adds, days given and leave cancelled on it wait; for others they do not", async () => {
    const leave = { type: "annual", from: "2026-12-21", to: "2026-12-22", reason: "" };
    expect(await as(HR, act.hrAddLeaveAction, { employee_id: "E1", ...leave })).toContain("ok=leave-added");
    expect(await as(HR, act.hrAddLeaveAction, { employee_id: "H1", ...leave })).toContain("ok=waits");
    expect(await as(HR, act.grantLeaveAction, { employee_id: "H1", year: "2026", type: "annual", days: "5", note: "x" })).toContain("ok=waits");
    expect(await as(HR, act.grantLeaveAction, { employee_id: "E1", year: "2026", type: "annual", days: "5", note: "x" })).toContain("ok=granted");
    const doc = get<HrLeaveDoc>("hr_leave_2026", { requests: [], grants: [] });
    expect(doc.requests.map((r) => [r.employee_id, r.status])).toEqual([["E1", "approved"], ["H1", "pending"]]);
    expect(doc.grants.map((g) => g.employee_id)).toEqual(["E1"]);
  });

  it("its leave is decided by Ata or finance, not by HR, not by the tech master; and they decide no other leave", async () => {
    const req = (id: string, employee_id: string, email: string) => ({ id, employee_id, email, name: employee_id, type: "annual", from: "2026-12-21", to: "2026-12-21", days: 1, half: "", reason: "r", status: "pending", source: "self", by: email, at: "2026-12-01" });
    put("hr_leave_2026", { requests: [req("a", "H1", HR), req("b", "E1", "ali@example.com"), req("c", "F1", FINANCE)], grants: [] });
    const say = (me: string, id: string) => as(me, act.decideLeaveAction, { year: "2026", id, decision: "approve" });
    for (const me of [HR, HR2, "tech@example.com"]) expect(await say(me, "a"), me).toMatch(/e=msg-/);
    expect(await say(FINANCE, "b")).toContain("HR decides this leave");
    expect(await say("clerk@example.com", "a")).toBe("to /hr");
    expect(await say(FINANCE, "c")).toContain("cannot decide your own leave");
    expect(await say(FINANCE, "a")).toContain("ok=approved");
    expect(await say(HR, "b")).toContain("ok=approved");
  });

  it("until HR's own login is linked, everything HR adds waits; and only Ata or finance makes that link", async () => {
    put("staff_logins", { [HR2]: { mobile: "", employee_id: "H2" } });
    expect(await addItem(HR2, "E1", 1)).toContain("ok=waits");
    expect(await as(HR, act.linkEmployeeAction, { email: HR, employee_id: "E2" })).toContain("ok=waits");
    expect(get<Record<string, StaffLogin>>("staff_logins", {})[HR]).toBeUndefined();
    await decide(ATA, [waiting().at(-1)!.id]);
    expect(get<Record<string, StaffLogin>>("staff_logins", {})[HR].employee_id).toBe("E2");
    // an ordinary person is linked at once
    expect(await as(HR, act.linkEmployeeAction, { email: "ali@example.com", employee_id: "E1" })).toContain("ok=linked");
  });

  it("the tab forms refuse HR's own row, and nobody marks their own days or start time", async () => {
    h.me = HR;
    const r = await saveHrEntry("leave", PERIOD, [{ id: "H1", leave_balance: 30 }], false);
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain("HR's own record");
    expect(await as(HR, act.markAttendanceAction, { employee_id: "H1", day: "2026-12-01", status: "present" })).toContain("e=own-mark");
    expect(await as(HR, act.saveHrFileAction, { employee_id: "H1", shift_start: "13:00" })).toContain("e=own-mark");
    expect(await as(HR, act.markAttendanceAction, { employee_id: "E1", day: "2026-12-01", status: "present" })).toContain("ok=marked");
  });
});

describe("who approves", () => {
  it("Ata and the finance head; not HR, the tech master or another finance login", async () => {
    await addItem(HR, "H1", 500);
    const id = waiting()[0].id;
    for (const me of [HR, HR2, "tech@example.com", "clerk@example.com", "ali@example.com"]) expect(await decide(me, [id]), me).toMatch(/^to \/(hr|profile|approvals)$/);
    expect(items()).toEqual([]);
    expect(await decide(ATA, [id])).toContain("ok=changes-approved");
    expect(await decide(FINANCE, [id])).toContain("already decided");
    expect(items()).toHaveLength(1);
  });

  it("nobody approves their own request, on either of Ata's logins, or their own record", async () => {
    await addItem(ATA2, "E1", LIMIT + 1);
    expect(await decide(ATA, [waiting()[0].id])).toContain("asked for this yourself");
    await addItem(HR, "F1", LIMIT + 1);
    expect(await decide(FINANCE, [waiting()[1].id])).toContain("your own record");
    expect(items()).toEqual([]);
    expect(await decide(FINANCE, [waiting()[0].id])).toContain("ok=changes-approved");
    expect(await decide(ATA, [waiting()[0].id])).toContain("ok=changes-approved");
  });

  it("a finance head whose login is not linked cannot decide, because their own record would not be noticed", async () => {
    put("staff_logins", { [HR]: { mobile: "", employee_id: "H1" }, [HR2]: { mobile: "", employee_id: "H2" } });
    await addItem(HR, "F1", LIMIT + 1);
    expect(await decide(FINANCE, [waiting()[0].id])).toContain("not linked");
    expect(items()).toEqual([]);
  });

  it("a decline needs a reason and changes nothing; the person who asked can take it back", async () => {
    await addItem(HR, "H1", 500);
    await addItem(HR, "H1", 600);
    const [a, b] = waiting();
    expect(await decide(ATA, [a.id], "decline", "")).toContain("e=why-no");
    expect(await decide(ATA, [a.id], "decline", "not agreed")).toContain("ok=changes-declined");
    expect(await as(HR2, act.withdrawChangeAction, { id: b.id })).toContain("not waiting");
    expect(await as(HR, act.withdrawChangeAction, { id: b.id })).toContain("ok=withdrawn");
    expect(changes().map((r) => r.status)).toEqual(["declined", "withdrawn"]);
    expect(items()).toEqual([]);
  });

  it("an approval that stopped halfway is finished by approving again, once", async () => {
    await addItem(HR, "H1", 500);
    const id = waiting()[0].id;
    h.failWrite = "hr_pay_2026";
    expect(await decide(ATA, [id])).toContain("e=save");
    expect(changes()[0]).toMatchObject({ status: "approved", unfinished: true });
    h.failWrite = "";
    expect(await decide(ATA, [id])).toContain("ok=changes-approved");
    expect(await decide(ATA, [id])).toContain("already decided");
    expect(items()).toHaveLength(1);
    expect(net("H1")).toBe(60_500);
  });
});

describe("lateness and pay", () => {
  const checkIn = (day: string, hhmm: string) => ({ id: Number(day.slice(-2)), at: `${day}T${hhmm}:00+05:00`, day, email: "ali@example.com", employee_id: "E1", kind: "in", place: "s", place_name: "S", dist_m: 1 });
  const policy = { ...DEFAULT_HR_POLICY } as HrPolicy;
  // ten late days, one of them four hours late; the payroll file itself also counts nine late days
  const rows = ["01", "02", "03", "04", "05", "07", "08", "09", "10"].map((d) => checkIn(`2026-12-${d}`, "10:50")).concat(checkIn("2026-12-11", "14:00"));

  it("late check-ins leave pay unchanged, and HR sees each one", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-29T08:00:00Z"), toFake: ["Date"] });
    h.tables.staff_attendance = rows;
    const { rows: month } = await computeMonth(PERIOD);
    const ali = month.find((r) => r.e.id === "E1")!;
    expect(ali.att).toMatchObject({ late: 10, half: 0 });
    expect(ali.cut.amount).toBe(0);
    expect(await as(HR, act.applyPolicyCutsAction, { period: PERIOD })).toContain("ok=cuts-applied");
    expect(items()).toEqual([]);
    expect(changes()).toEqual([]);
    expect(net("E1")).toBe(60_000);
    const { lateCheckIns } = await import("@/lib/hr/attendance");
    const list = lateCheckIns(rows as never, policy, {}, []);
    expect(list).toHaveLength(10);
    expect(list[0]).toMatchObject({ day: "2026-12-11", mins: 240, very: true });
    vi.useRealTimers();
  });

  it("an absent day HR marked is still cut when HR posts it, and waits above the limit", async () => {
    const mark = { status: "absent", note: "", by: "", at: "" };
    put(`hr_att_${PERIOD}`, { marks: { "E1|2026-12-01": mark, "H1|2026-12-01": mark } });
    expect(await as(HR, act.applyPolicyCutsAction, { period: PERIOD })).toContain("ok=some-wait");
    expect(items()).toMatchObject([{ employee_id: "E1", amount: 2000, source: "policy" }]);
    expect(waiting()).toMatchObject([{ employee_id: "H1", amount: 2000 }]);
    // posting again asks nobody twice and doubles nothing
    await as(HR, act.applyPolicyCutsAction, { period: PERIOD });
    expect(items()).toHaveLength(1);
    expect(waiting()).toHaveLength(1);
  });
});
