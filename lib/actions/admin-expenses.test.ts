import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_SLIP_BYTES } from "@/lib/constants";
import type { AdminExpense, AdminExpenseMonth, WaMessage } from "@/lib/types";

const who = { email: "" };
const docs = new Map<string, AdminExpenseMonth>();
const store = { down: false };
/** the messages written, the pushes to Ata's phone, and the photos kept */
const out = { wa: [] as WaMessage[], push: [] as string[], photos: new Map<string, Buffer>(), broken: "" };
const PEOPLE: Record<string, string> = { "maker@example.com": "hr", "other@example.com": "hr", "finance1@mendeez.com": "finance", "tech@example.com": "techmaster", "ata@mendeez.com": "techmaster" };

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/session", () => ({ requireUser: async () => who.email, sessionEmail: async () => who.email }));
vi.mock("@/lib/access-store", () => ({
  usersSnapshot: () => Object.entries(PEOPLE).map(([email, role]) => ({ email, full_name: email.split("@")[0], role, shop_code: null, active: true })),
  refreshAccess: async () => {},
  isSignInAllowed: () => true,
}));
vi.mock("@/lib/live/app-config", () => ({
  readAppConfigRow: async (key: string) => (docs.has(key) ? { value: structuredClone(docs.get(key)), updated_at: "t", updated_by: null } : null),
  writeAppConfigIf: async (key: string, value: AdminExpenseMonth) => (docs.set(key, structuredClone(value)), true),
}));
vi.mock("@/lib/whatsapp/outbox", () => ({
  whatsappSettings: async () => ({ people: { "xsatta@gmail.com": "923001111111" } }),
  queueWhatsApp: async (m: WaMessage) => {
    if (out.broken === "messages") throw new Error("outbox down");
    out.wa.push(m);
    return "preview";
  },
}));
vi.mock("@/lib/cron/notify", () => ({
  notify: async (title: string, body: string) => {
    if (out.broken === "messages") throw new Error("push down");
    return out.push.push(`${title} ${body}`) > 0;
  },
}));
vi.mock("@/lib/records/cash-slips", async (real) => ({
  ...(await real<object>()),
  saveCashSlip: async ({ bytes }: { bytes: Buffer }) => {
    if (out.broken === "photos") throw new Error("no table");
    const id = `CS-expense-${out.photos.size + 1}`;
    out.photos.set(id, bytes);
    return { id };
  },
  readCashSlip: async (id: string) => (out.photos.has(id) ? { shop_code: "expense", content_type: "image/jpeg", data: out.photos.get(id) } : null),
}));
vi.mock("@/lib/api/db", () => ({
  dbSelect: async () => {
    if (store.down) throw new Error("app_config read failed (500)");
    return [...docs.values()].map((value) => ({ value }));
  },
}));

const { addExpenseAction, addReceiptAction, approveAllExpensesAction, decideExpenseAction, postExpenseAction, sendDraftsAction } = await import("@/lib/actions/admin-expenses");
const { seesExpense, waitingCount, waitingEntries } = await import("@/lib/services/admin-expenses");
const { GET: receiptRoute } = await import("@/app/api/admin-expenses/receipt/route");
const { pktToday } = await import("@/lib/services/dates");

const send = async (action: (f: FormData) => Promise<unknown>, fields: Record<string, string | File>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return action(f).then(() => "", (e: Error) => e.message);
};
const entry = (id: string, date: string, status: AdminExpense["status"], extra: Partial<AdminExpense> = {}): AdminExpense => ({ id, date, title: "AC repair", amount: 1000, head: "repair", by: "maker@example.com", by_name: "maker", at: `${date}T08:00:00Z`, status, ...extra });
const put = (e: AdminExpense) => {
  const key = `admin_expenses:${e.date.slice(0, 7)}`;
  docs.set(key, { ...docs.get(key), [e.id]: e });
};
const read = (month: string, id: string) => docs.get(`admin_expenses:${month}`)?.[id];

beforeEach(() => {
  docs.clear();
  store.down = false;
  Object.assign(out, { wa: [], push: [], photos: new Map(), broken: "" });
  who.email = "ata@mendeez.com";
  vi.stubEnv("LOGIN_EMAIL", "owner@example.com");
});

describe("admin expenses", () => {
  it("a waiting entry stays in Ata's queue whatever its age, and can still be decided", async () => {
    put(entry("old", "2024-01-15", "waiting"));
    put(entry("new", "2026-12-01", "waiting"));
    expect((await waitingEntries()).map((e) => e.id)).toEqual(["old", "new"]);
    expect(await waitingCount("ata@mendeez.com")).toEqual({ n: 2, amount: 2000 });
    expect(await send(decideExpenseAction, { month: "2024-01", id: "old", decision: "approved" })).toContain("ok=approved");
    expect(read("2024-01", "old")?.status).toBe("approved");
  });
  it("a queue that cannot be read is not called empty", async () => {
    store.down = true;
    await expect(waitingEntries()).rejects.toThrow();
    expect(await waitingCount("ata@mendeez.com")).toBeNull();
  });
  it.each(["", "yes", "Approved", "draft", "waiting"])("accepts only approved or rejected, not %j", async (decision) => {
    put(entry("x", "2026-12-01", "waiting"));
    expect(await send(decideExpenseAction, { month: "2026-12", id: "x", decision, note: "because" })).toContain("e=decision");
    expect(read("2026-12", "x")?.status).toBe("waiting");
  });
  it("one line is at most Rs 5,000,000, also for a draft saved earlier", async () => {
    who.email = "maker@example.com";
    const day = pktToday();
    const line = { date: day, title: "Lift repair", head: "repair" };
    expect(await send(addExpenseAction, { ...line, amount: "5,000,001" })).toContain("e=amount");
    expect(await send(addExpenseAction, { ...line, amount: "5,000,000" })).toContain("ok=added");
    put(entry("big", day, "draft", { amount: 9_000_000 }));
    expect(await send(sendDraftsAction, { month: day.slice(0, 7) })).toContain("e=amount");
    expect(await waitingEntries()).toEqual([]);
  });
  it("only the maker, Ata and finance see an entry, and a draft only its maker", async () => {
    const e = entry("x", "2026-12-01", "approved");
    expect(Object.keys(PEOPLE).filter((p) => seesExpense(e, p))).toEqual(["maker@example.com", "finance1@mendeez.com", "ata@mendeez.com"]);
    expect(Object.keys(PEOPLE).filter((p) => seesExpense({ ...e, status: "draft" }, p))).toEqual(["maker@example.com"]);
    put(entry("w", "2026-12-01", "waiting"));
    expect(await waitingCount("other@example.com")).toEqual({ n: 0, amount: 0 });
  });
  it("finance marks an approved entry as posted, with the voucher, and a correction keeps the old number", async () => {
    put(entry("x", "2026-12-01", "approved"));
    put(entry("w", "2026-12-01", "waiting"));
    who.email = "maker@example.com";
    expect(await send(postExpenseAction, { month: "2026-12", id: "x", voucher: "PV-100" })).toMatch(/read-only|finance|REDIRECT/);
    who.email = "tech@example.com";
    expect(await send(postExpenseAction, { month: "2026-12", id: "x", voucher: "PV-100" })).toContain("e=finance-only");
    expect(read("2026-12", "x")?.posted).toBeUndefined();
    who.email = "finance1@mendeez.com";
    expect(await send(postExpenseAction, { month: "2026-12", id: "x", voucher: "?" })).toContain("e=voucher");
    expect(await send(postExpenseAction, { month: "2026-12", id: "w", voucher: "PV-100" })).toContain("e=gone");
    expect(await send(postExpenseAction, { month: "2026-12", id: "x", voucher: "pv-100" })).toContain("ok=posted");
    await send(postExpenseAction, { month: "2026-12", id: "x", voucher: "PV-101" });
    expect(read("2026-12", "x")).toMatchObject({ posted: { voucher: "PV-101", by: "finance1@mendeez.com" }, posted_before: [{ voucher: "PV-100" }] });
  });
});

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3];
const photo = (bytes: number[] | Uint8Array = JPEG, type = "image/jpeg") => new File([new Uint8Array(bytes)], "r.jpg", { type });

describe("the receipt photo", () => {
  const day = pktToday();
  const month = day.slice(0, 7);
  const line = { date: day, title: "Lift repair", head: "repair", amount: "1000" };
  const all = () => Object.values(docs.get(`admin_expenses:${month}`) ?? {});
  const open = async (email: string, id: string, m = month) => {
    who.email = email;
    return (await receiptRoute(new Request(`https://x/api/admin-expenses/receipt?month=${m}&id=${id}`))).status;
  };
  beforeEach(() => {
    who.email = "maker@example.com";
  });

  it("is optional, and kept with the line when given", async () => {
    expect(await send(addExpenseAction, line)).toContain("ok=added");
    expect(await send(addExpenseAction, { ...line, receipt: photo() })).toContain("ok=added");
    expect(all().map((e) => e.receipt).sort()).toEqual(["CS-expense-1", undefined]);
  });
  it.each([
    ["not a JPEG by its type", photo(JPEG, "image/png")],
    ["not a JPEG inside", photo([0x25, 0x50, 0x44, 0x46])],
    ["too large", photo(Uint8Array.from({ length: MAX_SLIP_BYTES + 1 }, (_, i) => JPEG[i] ?? 0))],
  ])("refuses a file that is %s, and saves nothing", async (_why, receipt) => {
    expect(await send(addExpenseAction, { ...line, receipt })).toContain("e=receipt-bad");
    expect(all()).toEqual([]);
    expect(out.photos.size).toBe(0);
  });
  it("a photo that cannot be stored saves nothing and says so", async () => {
    out.broken = "photos";
    expect(await send(addExpenseAction, { ...line, receipt: photo() })).toContain("e=receipt-store");
    expect(all()).toEqual([]);
  });
  it("is opened only by the people who see the entry: a draft's by its author, then also Ata and finance", async () => {
    put(entry("d", day, "draft", { receipt: "CS-expense-1" }));
    put(entry("w", day, "waiting", { receipt: "CS-expense-1" }));
    put(entry("bare", day, "waiting"));
    out.photos.set("CS-expense-1", Buffer.from(JPEG));
    const who200 = async (id: string) => {
      const ok = [];
      for (const p of Object.keys(PEOPLE)) if ((await open(p, id)) === 200) ok.push(p);
      return ok;
    };
    expect(await who200("d")).toEqual(["maker@example.com"]);
    expect(await who200("w")).toEqual(["maker@example.com", "finance1@mendeez.com", "ata@mendeez.com"]);
    expect(await open("other@example.com", "w")).toBe(404);
    expect(await open("maker@example.com", "bare")).toBe(404);
    expect(await open("maker@example.com", "w", "nonsense")).toBe(404);
    expect(await open("", "w")).toBe(401);
  });
  it("can be added later by the author, once, until the entry is decided", async () => {
    put(entry("w", day, "waiting"));
    put(entry("done", day, "approved"));
    const add = (id: string) => send(addReceiptAction, { month, id, receipt: photo() });
    who.email = "other@example.com";
    expect(await add("w")).toContain("e=gone");
    who.email = "maker@example.com";
    expect(await send(addReceiptAction, { month, id: "w" })).toContain("e=receipt-none");
    expect(await add("w")).toContain("ok=receipt");
    expect(await add("w")).toContain("e=receipt-has");
    expect(await add("done")).toContain("e=receipt-has");
    expect(out.photos.size).toBe(1);
    expect(read(month, "w")).toMatchObject({ status: "waiting", receipt: "CS-expense-1" });
  });
});

describe("the messages", () => {
  const day = pktToday();
  const month = day.slice(0, 7);

  it("Ata is told once when entries are sent, without what was typed", async () => {
    who.email = "maker@example.com";
    put(entry("a", day, "draft", { title: "Rent to PK36SCBL0000001123456702", receipt: "CS-expense-1" }));
    put(entry("b", day, "draft"));
    expect(await send(sendDraftsAction, { month })).toContain("ok=sent");
    expect(await send(sendDraftsAction, { month })).toContain("e=none");
    expect(out.wa).toHaveLength(1);
    // the number is filled in under Ata's other login
    expect(out.wa[0]).toMatchObject({ type: "expense", person: { email: "xsatta@gmail.com" } });
    expect(out.wa[0].body).toContain("2 admin expenses from maker wait for your approval: Rs 2,000, 1 without a receipt photo.");
    expect(JSON.stringify(out.wa) + out.push.join()).not.toMatch(/PK36|Rent|CS-expense/);
    expect(out.push).toEqual(["Admin expenses 2 admin expenses wait for your approval: Admin > Expenses."]);
  });
  it("Shoaib is told when Ata approves, one message for approve all, and nothing for a rejection", async () => {
    for (const id of ["a", "b", "c", "d"]) put(entry(id, "2026-12-01", "waiting"));
    await send(decideExpenseAction, { month: "2026-12", id: "a", decision: "rejected", note: "no bill" });
    expect(out.wa).toEqual([]);
    await send(decideExpenseAction, { month: "2026-12", id: "b", decision: "approved" });
    await send(decideExpenseAction, { month: "2026-12", id: "b", decision: "approved" });
    await send(approveAllExpensesAction, { month: "2026-12" });
    await send(approveAllExpensesAction, { month: "2026-12" });
    expect(out.wa.map((m) => m.person?.email)).toEqual(["finance1@mendeez.com", "finance1@mendeez.com"]);
    expect(out.wa.map((m) => m.body.split("\n")[0])).toEqual(["Ata approved 1 admin expense dated 2026-12-01, from maker: Rs 1,000.", "Ata approved 2 admin expenses of 2026-12: Rs 2,000."]);
    expect(new Set(out.wa.map((m) => m.key)).size).toBe(2);
    // the push goes to Ata's phone only
    expect(out.push).toEqual([]);
  });
  it("a failed message changes nothing about the save", async () => {
    out.broken = "messages";
    put(entry("a", day, "draft"));
    who.email = "maker@example.com";
    expect(await send(sendDraftsAction, { month })).toContain("ok=sent");
    who.email = "ata@mendeez.com";
    expect(await send(decideExpenseAction, { month, id: "a", decision: "approved" })).toContain("ok=approved");
    expect(read(month, "a")?.status).toBe("approved");
  });
});
