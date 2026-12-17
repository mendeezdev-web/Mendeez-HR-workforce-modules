import { describe, expect, it } from "vitest";
import { buildEvidence, evidenceKeys, parseReturns, parseStatement, settledByStatement, statementSig } from "@/lib/courier-statements";

const csv = [
  ["CN", "Order No", "COD", "Charges", "Tax", "Net", "Delivery Date"],
  ["5037291378", "MND-1", "7,980", "300", "50", "", "01/12/2025"],
  ["5037634736", "", "0", "0", "0", "0", ""],
  ["", "MND-3", "1000", "0", "0", "1000", "2025-12-02"],
];

describe("courier statements", () => {
  it("reads lines, works out paid when it is blank, and drops lines with no amount", () => {
    const r = parseStatement(csv);
    expect(r.error).toBe("");
    expect(r.lines).toHaveLength(2);
    expect(r.lines[0]).toMatchObject({ cn: "5037291378", cod: 7980, charges: 350, paid: 7630, date: "2025-12-01" });
    expect(r.lines[1]).toMatchObject({ order: "MND-3", paid: 1000 });
  });
  it("finds the header below a title row and refuses a file with none", () => {
    expect(parseStatement([["BlueEx statement"], ...csv]).lines).toHaveLength(2);
    expect(parseStatement([["a", "b"], ["1", "2"]]).error).toMatch(/header/);
  });
  it("reads a return sheet once per parcel", () => {
    expect(parseReturns("5037-1111, 5037 1111\n  \nMND-9").map((r) => r.cn)).toEqual(["5037-1111", "MND-9"]);
  });
  it("keys paid lines and returns; a corrected statement has another signature", () => {
    const { lines } = parseStatement(csv);
    expect(evidenceKeys(lines, parseReturns("9999999999"))).toEqual({ paid: ["5037291378", "O:MND-3"], ret: ["9999999999"] });
    expect(statementSig(lines)).toBe(statementSig([...lines].reverse()));
    expect(statementSig(lines)).not.toBe(statementSig([{ ...lines[0], charges: 400 }, lines[1]]));
  });
  it("lets the earliest statement speak for a key", () => {
    const ev = buildEvidence([{ id: 5, paid_keys: ["A"], ret_keys: [] }, { id: 2, paid_keys: ["A", "B"], ret_keys: ["C"] }]);
    expect(ev).toEqual({ paid: { A: 2, B: 2 }, ret: { C: 2 } });
  });
  it("settles only the three problems it should", () => {
    const ev = { paid: { P: 1 }, ret: { R: 2 } };
    expect(settledByStatement("stuck", "P", ev)?.now).toBe("ok_delivered");
    expect(settledByStatement("stuck", "R", ev)?.now).toBe("ok_returned");
    expect(settledByStatement("return_not_posted", "P", ev)?.now).toBe("ok_delivered");
    expect(settledByStatement("delivered_but_return_posted", "R", ev)?.now).toBe("ok_returned");
    expect(settledByStatement("not_in_gtech", "P", ev)).toBeNull();
    expect(settledByStatement("return_not_posted", "R", ev)).toBeNull();
    expect(settledByStatement("delivered_but_return_posted", "P", ev)).toBeNull();
  });
});

describe("pending list with statements", () => {
  it("a stuck parcel the statement paid turns resolved, with the statement number", async () => {
    const { judgeAll } = await import("@/lib/finance/courier-recon");
    const sh = { dc: "ONV-1", cn: "AB12345", order: "", date: "2026-11-01", courier: "x", cancelled: false, net: 500, ret_dc: "", ret_date: "" };
    const run = [{ meta: { id: 1, courier: "x", label: "", file_name: "", at: "", recheck_of: null, removed: false }, lines: [{ cn: "AB12345", order: "", cat: "in_transit" as const, date: "2026-11-02", flag: "in_transit" as const }] }];
    const none = judgeAll(run, [sh as never], "2025-02-01", "2026-12-10", {});
    expect(none[0].status).toBe("pending");
    expect(none[0].now).toBe("stuck");
    const paid = judgeAll(run, [sh as never], "2025-02-01", "2026-12-10", {}, {}, { paid: { AB12345: 7 }, ret: {} });
    expect(paid[0].now).toBe("ok_delivered");
    expect(paid[0].how).toBe("paid on courier statement #7");
    expect(paid[0].status).not.toBe("pending");
  });
});
