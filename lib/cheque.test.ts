import { describe, expect, it } from "vitest";
import { chequeTotals, checkCheque, parseChequeRead } from "@/lib/cheque";
import { CHEQUE_EDITORS } from "@/lib/constants";

const TODAY = "2026-12-26";
const GOOD = { issue_date: "2026-12-20", vendor: "  Fabric   Co ", amount: "1,250,000" };

describe("checkCheque", () => {
  it("cleans a good entry", () => {
    expect(checkCheque(GOOD, TODAY)).toEqual({ ok: true, value: { issue_date: "2026-12-20", vendor: "Fabric Co", amount: 1250000 } });
  });
  it("allows a post-dated cheque and paisa", () => {
    expect(checkCheque({ ...GOOD, issue_date: "2027-03-01", amount: "Rs. 500.50/-" }, TODAY)).toMatchObject({ ok: true, value: { amount: 500.5 } });
  });
  it.each([
    { ...GOOD, issue_date: "" },
    { ...GOOD, issue_date: "2026-02-30" },
    { ...GOOD, issue_date: "2029-01-01" },
    { ...GOOD, vendor: " " },
    { ...GOOD, amount: "0" },
    { ...GOOD, amount: "-5" },
    { ...GOOD, amount: "2.5k" },
  ])("refuses %j", (input) => expect(checkCheque(input, TODAY).ok).toBe(false));
});

describe("parseChequeRead", () => {
  it("reads a full answer, with or without a code fence", () => {
    const want = { issue_date: "2026-12-20", vendor: "Fabric Co", amount: "250000" };
    expect(parseChequeRead('{"issue_date":"2026-12-20","vendor":"Fabric Co","amount":250000}')).toEqual(want);
    expect(parseChequeRead('```json\n{"issue_date":"2026-12-20","vendor":"Fabric Co","amount":"250,000/-"}\n```')).toEqual(want);
  });
  it("leaves what it could not read empty", () => {
    const empty = { issue_date: "", vendor: "", amount: "" };
    expect(parseChequeRead('{"issue_date":null,"vendor":null,"amount":null}')).toEqual(empty);
    expect(parseChequeRead('{"issue_date":"20/12/2026","amount":"about 5"}')).toEqual(empty);
    expect(parseChequeRead("I cannot read this")).toEqual(empty);
  });
});

it("totals the two states", () => {
  expect(chequeTotals([{ amount: 10, cleared: false }, { amount: 5, cleared: true }, { amount: 7, cleared: false }])).toEqual({ open: { count: 2, amount: 17 }, cleared: { count: 1, amount: 5 } });
});

it("only Waqar's and Salar's logins may change a cheque", () => {
  expect([...CHEQUE_EDITORS]).toEqual(["waqar.ansari@mendeez.com", "techmaster@mendeez.com", "mendeezdev@gmail.com"]);
});
