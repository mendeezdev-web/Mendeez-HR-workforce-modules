import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const who = { email: "" };
type Row = Record<string, unknown>;
const db = { row: null as Row | null, ready: true, raced: false };

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/session", () => ({ requireUser: async () => who.email }));
vi.mock("@/lib/access", () => ({ requireFinanceWrite: async () => who.email }));
vi.mock("@/lib/api/db", () => ({
  eq: (v: string) => `eq.${encodeURIComponent(v)}`,
  dbSelect: async (_t: string, q: string) => {
    if (!db.ready && q.includes("adjustment_by")) throw new Error('app_finance_inputs read failed (400): {"code":"42703","message":"column app_finance_inputs.adjustment_by does not exist"}');
    return db.row ? [{ ...db.row }] : [];
  },
  dbUpsert: async (_t: string, rows: Row[]) => void (db.row = { ...db.row, ...rows[0] }),
  dbInsertIgnore: async (_t: string, rows: Row[]) => (db.row || db.raced ? [] : [(db.row = rows[0])]),
  dbUpdate: async (_t: string, filter: string, values: Row) => {
    if (db.raced || !filter.includes(encodeURIComponent(String(db.row?.updated_at)))) return [];
    db.row = { ...db.row, ...values };
    return [db.row];
  },
}));

const { saveAdjustmentAction } = await import("@/lib/actions/finance");
const { inputsFor } = await import("@/lib/records/finance-inputs");

const send = async (fields: Record<string, string>, action = saveAdjustmentAction) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ month: "2026-06", back: "ceo", ...fields })) f.set(k, v);
  try {
    await action(f);
  } catch (e) {
    return (e as Error).message;
  }
  return "";
};

beforeEach(() => {
  who.email = "ata@mendeez.com";
  db.row = null;
  db.ready = true;
  db.raced = false;
});

describe("the profit adjustment", () => {
  it.each(["finance1@mendeez.com", "techmaster@mendeez.com", "mendeezdev@gmail.com"])("%s cannot type it", async (email) => {
    who.email = email;
    expect(await send({ adjustment: "5000", note: "stock" })).toContain("adj=ceo-only");
    expect(db.row).toBeNull();
  });
  it("keeps the author, the time and every earlier figure", async () => {
    expect(await send({ adjustment: "-5,000", note: "stock used" })).toContain("/ceo?m=2026-06&adj=saved");
    who.email = "xsatta@gmail.com";
    expect(await send({ adjustment: "7000", note: "recounted" })).toContain("adj=saved");
    const now = await inputsFor("2026-06");
    expect(now).toMatchObject({ adjustment: 7000, note: "recounted", adjustmentBy: "xsatta@gmail.com", ready: true });
    expect(now.log.map((l) => [l.amount, l.by, l.note])).toEqual([[-5000, "ata@mendeez.com", "stock used"], [7000, "xsatta@gmail.com", "recounted"]]);
    expect(now.log.every((l) => !Number.isNaN(Date.parse(l.at)))).toBe(true);
  });
  it("a figure from before authors were kept stays in the history as not recorded", async () => {
    db.row = { month: "2026-06", adjustment: 900, note: "old", adjustment_by: "", adjustment_at: null, adjustment_log: [], updated_at: "2026-06-30T00:00:00Z" };
    await send({ adjustment: "", note: "" });
    const now = await inputsFor("2026-06");
    expect(now.adjustment).toBeNull();
    expect(now.log[0]).toEqual({ amount: 900, note: "old", by: "", at: "" });
    expect(now.log[1].by).toBe("ata@mendeez.com");
  });
  it("refuses words for a figure, a figure with no reason, a race, and a database that is not set up", async () => {
    expect(await send({ adjustment: "lots", note: "x y z" })).toContain("adj=money");
    expect(await send({ adjustment: "5", note: "" })).toContain("adj=note");
    db.raced = true;
    expect(await send({ adjustment: "5", note: "stock" })).toContain("adj=changed");
    db.raced = false;
    db.ready = false;
    db.row = { month: "2026-06", adjustment: 900, note: "old", updated_at: "t" };
    expect(await send({ adjustment: "5", note: "stock" })).toContain("adj=not-ready");
    expect(await inputsFor("2026-06")).toMatchObject({ adjustment: 900, note: "old", adjustmentBy: "", ready: false });
  });
});

describe("input GST", () => {
  it("has one place: only the bridge's own action and record write it", () => {
    const root = process.cwd();
    const files = ["app", "lib", "components"].flatMap((d) => (fs.readdirSync(path.join(root, d), { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f)).map((f) => path.join(d, f)))
      .map((f) => ({ name: f.replace(/\\/g, "/"), text: fs.readFileSync(path.join(root, f), "utf8") }));
    const using = (rx: RegExp) => files.filter((f) => rx.test(f.text)).map((f) => f.name);
    expect(using(/name="inputGst"|saveInputGst|saveFinanceInputs/)).toEqual([]);
    expect(using(/action=\{saveGstBridge\}/)).toEqual(["app/finance/pl/page.tsx"]);
    // the column of the old form is only read, never written
    expect(using(/input_gst:/).sort()).toEqual(["lib/live/assistant.ts", "lib/types.ts"]);
    // it reads every file of the app, which takes a while when other checks run beside it
  }, 60_000);
});
