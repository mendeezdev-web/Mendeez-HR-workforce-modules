import { describe, expect, it } from "vitest";
import { mayGrant, opensAccess } from "@/lib/access-grants";
import { isLastStep, mayCancel, mayDecide, mayRaise, maySee, waitingFor, type ApprovalLike, type Who } from "@/lib/approval-rules";
import { CEO_DOCS, sameMonths } from "@/lib/config-owners";
import { ROLE_IDS } from "@/lib/constants";
import { madeBy } from "@/lib/po-raiser";
import { isCeoApprover, holdsPower } from "@/lib/powers";
import { mayResetStaff } from "@/lib/services/staff-logins";
import { canEditTask, canSeeTask } from "@/lib/tasks-rules";
import type { ApprovalType, Task } from "@/lib/types";

const ata: Who = { email: "ata@mendeez.com", role: "ceo" };
const ata2: Who = { email: "xsatta@gmail.com", role: "owner" };
const shoaib: Who = { email: "finance1@mendeez.com", role: "finance" };
const tech: Who = { email: "techmaster@mendeez.com", role: "techmaster" };
const fawad: Who = { email: "production@example.com", role: "production" };
const other: Who = { email: "someone@example.com", role: "manager" };
const accountant: Who = { email: "accounts@example.com", role: "finance" };
const everyone = [ata, shoaib, tech, fawad, other, accountant];

const req = (type: ApprovalType, by: Who, firstBy = "", status = "pending"): ApprovalLike => ({ type, status, raisedBy: by.email, raisedByRole: by.role, firstBy });
const deciders = (r: ApprovalLike) => everyone.filter((w) => mayDecide(r, w)).map((w) => w.email);

describe("who approves each type", () => {
  it("free of cost goes to Ata", () => expect(deciders(req("foc", other))).toEqual([ata.email]));
  it("a purchase order goes to Ata, then to the finance head", () => {
    const first = req("po", other);
    expect(deciders(first)).toEqual([ata.email]);
    expect(isLastStep(first)).toBe(false);
    const second = req("po", other, ata.email);
    expect(deciders(second)).toEqual([shoaib.email]);
    expect(isLastStep(second)).toBe(true);
  });
  it("petty cash goes to the finance head, and to Ata when the finance head raised it", () => {
    expect(deciders(req("petty", other))).toEqual([shoaib.email]);
    expect(deciders(req("petty", accountant))).toEqual([shoaib.email]);
    expect(waitingFor(req("petty", shoaib))).toBe("ceo");
    expect(deciders(req("petty", shoaib))).toEqual([ata.email]);
  });
  it("a refund goes to production, and to Ata when production raised it", () => {
    expect(deciders(req("refund", other))).toEqual([fawad.email]);
    expect(deciders(req("refund", fawad))).toEqual([ata.email]);
  });
  it("the tech login decides nothing", () => {
    for (const type of ["foc", "po", "petty", "refund"] as const) for (const by of everyone) for (const first of ["", ata.email]) expect(mayDecide(req(type, by, first), tech), `${type} ${by.email}`).toBe(false);
  });
});

describe("own requests", () => {
  it("nobody decides their own, and Ata's two logins are one person", () => {
    for (const type of ["foc", "po", "petty", "refund"] as const) for (const w of everyone) expect(mayDecide(req(type, w), w)).toBe(false);
    expect(mayDecide(req("foc", ata), ata2)).toBe(false);
  });
  it("only the raiser cancels, and only while it is pending", () => {
    expect(everyone.filter((w) => mayCancel(req("foc", other), w))).toEqual([other]);
    expect(mayCancel(req("foc", other, "", "approved"), other)).toBe(false);
  });
  it("a decided request cannot be decided again", () => expect(deciders(req("foc", other, "", "approved"))).toEqual([]));
  it("an approver of the type cannot raise one nobody could finish", () => {
    expect(mayRaise("foc", ata)).toBe(false);
    expect(mayRaise("po", shoaib)).toBe(false);
    expect(mayRaise("petty", shoaib)).toBe(true);
  });
  it("people see their own and what they approve", () => {
    expect(everyone.filter((w) => maySee(req("petty", other), w)).map((w) => w.email)).toEqual([shoaib.email, other.email]);
    expect(everyone.filter((w) => maySee(req("foc", other), w)).map((w) => w.email)).toEqual([ata.email, other.email]);
  });
});

describe("the CEO approver list", () => {
  it("is Ata on either login; a tech login, the finance head and an empty email are not on it", () => {
    expect([ata.email, "ATA@mendeez.com ", ata2.email].map(isCeoApprover)).toEqual([true, true, true]);
    for (const e of [tech.email, "mendeezdev@gmail.com", shoaib.email, "", null]) expect(isCeoApprover(e)).toBe(false);
    expect(holdsPower(tech.email, "finance_head")).toBe(false);
  });
  it("keeps the raw settings editor from getting around it", () => {
    expect([...CEO_DOCS]).toEqual(["buy_policy", "ceo_decisions"]);
    expect(sameMonths({ months: { a: { approved: false } }, x: 1 }, { months: { a: { approved: false } }, x: 2 })).toBe(true);
    expect(sameMonths({ months: { a: { approved: false } } }, { months: { a: { approved: true } } })).toBe(false);
    expect(sameMonths(null, { months: {} })).toBe(true);
    // a proposal carries who sent it and why, so it is not rewritten in the editor either
    expect(sameMonths({ months: {} }, { months: {}, proposed: { a: { by: "x" } } })).toBe(false);
  });
});

describe("fabric and trims orders: the raiser", () => {
  it("is matched by GTech user name against the name, first name or email", () => {
    expect(madeBy("Ata", ata.email, "Ata Ur Rehman")).toBe(true);
    expect(madeBy("ATA.UR.REHMAN", ata2.email, "Ata Ur Rehman")).toBe(true);
    expect(madeBy("fawad", ata.email, "Ata Ur Rehman")).toBe(false);
    expect(madeBy("", ata.email, "")).toBe(false);
  });
});

describe("roles that open Access", () => {
  it("are given, changed or taken away only by the owner or Ata", () => {
    expect(opensAccess("techmaster")).toBe(true);
    for (const role of ROLE_IDS.filter(opensAccess)) {
      expect(mayGrant(tech, null, role)).toBe(false);
      expect(mayGrant(tech, role, "outlet")).toBe(false);
      expect(mayGrant(tech, role, null)).toBe(false);
      expect(mayGrant(ata, "outlet", role)).toBe(true);
      expect(mayGrant({ email: "x@example.com", role: "owner" }, role, null)).toBe(true);
    }
    expect(mayGrant(tech, "outlet", "manager")).toBe(true);
  });
});

describe("staff passwords", () => {
  it("HR and the owner reset a staff login; nobody resets anyone else", () => {
    expect(ROLE_IDS.filter((r) => mayResetStaff(r, "staff"))).toEqual(["hr"]);
    expect(mayResetStaff("owner", "staff")).toBe(true);
    for (const r of [...ROLE_IDS.filter((r) => r !== "staff"), "owner"]) expect(mayResetStaff("hr", r), r).toBe(false);
  });
});

describe("tasks", () => {
  const task = (owner: string, by: string) => ({ owner, assignedBy: by, createdBy: by }) as Task;
  const shopOf = (e: string) => ({ "a1@x": "A", "a2@x": "A", "b1@x": "B" })[e] || "";
  const a1 = { email: "a1@x", shop: "A", admin: false };
  it("a shop login sees only its own shop's", () => {
    expect(canSeeTask(task("a2@x", "ho@x"), a1, shopOf)).toBe(true);
    expect(canSeeTask(task("b1@x", "ho@x"), a1, shopOf)).toBe(false);
    expect(canSeeTask(task("ho@x", "ho2@x"), a1, shopOf)).toBe(false);
    expect(canSeeTask(task("b1@x", "ho@x"), { ...a1, shop: "" }, shopOf)).toBe(true);
  });
  it("only the giver, the assignee or an admin changes one", () => {
    const t = task("Own@x", "gave@x");
    expect(["own@x", "gave@x", "a1@x"].map((email) => canEditTask(t, { email, shop: "", admin: false }))).toEqual([true, true, false]);
    expect(canEditTask(t, { email: "z@x", shop: "", admin: true })).toBe(true);
  });
});
