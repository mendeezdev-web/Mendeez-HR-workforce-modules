"use server";

// HR uploads the month's payroll (a CSV saved from the payroll Excel) on /hr/upload. The browser reads the file
// (lib/hr/payroll-file.ts readPayrollCsv, so a CNIC column never leaves the computer) and sends the rows here twice:
// once to check (nothing is written, the answer is totals and counts only) and once to save.
//
// Who: the people who may see per-person pay on /hr (hr, owner, techmaster: hrFullAccess). Bank name, account and title
// are saved only when the uploader has the HR role (hrBankAccess); for anyone else they are dropped here, unsaved.
import { person, requireModule } from "@/lib/access";
import { dbDelete, dbInsert, dbUpsert, eq } from "@/lib/api/db";
import { PAYROLL_PERIOD, buildPayrollSnapshot, checkPayrollRows, payrollBankRows, payrollSummary } from "@/lib/hr/payroll-file";
import { forgetHr, hrCycleBefore, hrFullAccess, listHrCycles } from "@/lib/live/hr";
import { hrBankAccess } from "@/lib/live/hr-bank";

export type PayrollCheck =
  | {
      ok: true;
      summary: ReturnType<typeof payrollSummary>;
      replaces: boolean;
      latest: string;
      bank: "save" | "not-hr" | "none";
    }
  | { ok: false; error: string };

export type PayrollSave = { ok: true; period: string; bankSaved: number | null } | { ok: false; error: string };

async function gate(): Promise<{ email: string } | { error: string }> {
  const email = await requireModule("hr");
  if (!hrFullAccess(email)) return { error: "Uploading payroll is for HR only." };
  return { email };
}

function bankMode(email: string, rows: { bank_account: string }[], hasBank: boolean): "save" | "not-hr" | "none" {
  if (!hasBank || !rows.some((r) => r.bank_account)) return "none";
  return hrBankAccess(email) ? "save" : "not-hr";
}

export async function checkPayrollUpload(period: string, rows: unknown, hasBank: boolean): Promise<PayrollCheck> {
  const who = await gate();
  if ("error" in who) return { ok: false, error: who.error };
  if (!PAYROLL_PERIOD.test(String(period))) return { ok: false, error: "Pick the payroll month." };
  const checked = checkPayrollRows(rows);
  if (!checked.ok) return { ok: false, error: checked.problem };
  try {
    const [cycles, prev] = await Promise.all([listHrCycles(), hrCycleBefore(period)]);
    return {
      ok: true,
      summary: payrollSummary(checked.rows, prev),
      replaces: cycles.some((c) => c.period === period),
      latest: cycles[0]?.period || "",
      bank: bankMode(who.email, checked.rows, !!hasBank),
    };
  } catch (e) {
    return { ok: false, error: `The stored payroll could not be read, so the file was not checked. Try again in a minute. (${e instanceof Error ? e.message.slice(0, 160) : ""})` };
  }
}

export async function savePayrollUpload(period: string, rows: unknown, hasBank: boolean, fileName: string): Promise<PayrollSave> {
  const who = await gate();
  if ("error" in who) return { ok: false, error: who.error };
  if (!PAYROLL_PERIOD.test(String(period))) return { ok: false, error: "Pick the payroll month." };
  const checked = checkPayrollRows(rows);
  if (!checked.ok) return { ok: false, error: checked.problem };
  const name = String(fileName || "payroll.csv").replace(/[^\w .()-]+/g, "").slice(0, 120);
  const now = new Date();

  try {
    const prev = await hrCycleBefore(period);
    const doc = buildPayrollSnapshot(period, checked.rows, prev, { file: name, by: who.email, at: now });
    await dbUpsert(
      "app_hr_payroll",
      [{ period, doc, source: `uploaded on /hr/upload by ${person(who.email)?.name || who.email} (${name})`, imported_at: now.toISOString(), imported_by: who.email }],
      "period",
    );
  } catch (e) {
    console.error("hr-upload: payroll save failed:", e instanceof Error ? e.message : e);
    return { ok: false, error: `The payroll was not saved. Try again in a minute. (${e instanceof Error ? e.message.slice(0, 160) : ""})` };
  }
  forgetHr();

  // bank details: replaced for the cycle only when the file has them and the uploader has the HR role
  let bankSaved: number | null = null;
  if (bankMode(who.email, checked.rows, !!hasBank) === "save") {
    const bank = payrollBankRows(period, checked.rows).map((r) => ({ ...r, imported_at: now.toISOString() }));
    try {
      await dbDelete("app_hr_bank", `period=${eq(period)}`);
      if (bank.length) await dbInsert("app_hr_bank", bank);
      bankSaved = bank.length;
    } catch (e) {
      console.error("hr-upload: bank save failed:", e instanceof Error ? e.message : e);
      return { ok: false, error: "The payroll was saved, but the bank details were not. Upload the same file again to save them." };
    }
  }
  return { ok: true, period, bankSaved };
}
