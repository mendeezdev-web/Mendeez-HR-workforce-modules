import { beforeEach, describe, expect, it, vi } from "vitest";

const who = vi.hoisted(() => ({ email: "" }));
const svc = vi.hoisted(() => ({ addCheque: vi.fn(), editCheque: vi.fn(), setChequeCleared: vi.fn(), readCheque: vi.fn() }));
vi.mock("@/lib/access", () => ({ requireWrite: async () => who.email, person: () => null }));
vi.mock("@/lib/services/cheques", async (real) => ({ ...(await real<object>()), ...svc }));

import { readChequeAction, saveChequeAction, setChequeClearedAction } from "@/lib/actions/cheques";

const ID = "3f2b8c1a-0d4e-4f5a-9b6c-7d8e9f0a1b2c";
function form(mode = "add") {
  const f = new FormData();
  for (const [k, v] of Object.entries({ mode, id: ID, issue_date: "2026-12-20", vendor: "Fabric Co", amount: "5,000" })) f.set(k, v);
  f.set("photo", new File([new Uint8Array([0xff, 0xd8, 0xff, 0])], "c.jpg", { type: "image/jpeg" }));
  return f;
}

beforeEach(() => vi.clearAllMocks());

describe("cheque actions", () => {
  it.each(["ata@mendeez.com", "finance1@mendeez.com", "production@mendeez.com"])("refuses %s everywhere", async (email) => {
    who.email = email;
    const answers = [await saveChequeAction(form()), await saveChequeAction(form("edit")), await setChequeClearedAction(ID, true), await readChequeAction(form())];
    for (const a of answers) expect(a).toHaveProperty("error", "Your login can only view cheques.");
    for (const fn of Object.values(svc)) expect(fn).not.toHaveBeenCalled();
  });

  it.each(["waqar.ansari@mendeez.com", "techmaster@mendeez.com", "mendeezdev@gmail.com"])("lets %s add, edit and clear", async (email) => {
    who.email = email;
    const fields = { issue_date: "2026-12-20", vendor: "Fabric Co", amount: 5000 };
    expect(await saveChequeAction(form())).toEqual({});
    expect(svc.addCheque).toHaveBeenCalledWith(ID, fields, expect.any(Buffer), who.email);
    expect(await saveChequeAction(form("edit"))).toEqual({});
    expect(svc.editCheque).toHaveBeenCalledWith(ID, fields, expect.any(Buffer), who.email);
    expect(await setChequeClearedAction(ID, true)).toEqual({});
    expect(svc.setChequeCleared).toHaveBeenCalledWith(ID, true, who.email);
  });
});
