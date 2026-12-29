"use server";

import { redirect } from "next/navigation";
import { TIEOUT_PAGE, TIEOUT_REASON, TIEOUT_REASONS_TABLE } from "@/lib/constants";
import { decidesFinance, person, requireFinanceWrite } from "@/lib/access";
import { dbInsert } from "@/lib/api/db";
import { unexplained } from "@/lib/finance/old-new";
import { readTieoutLines } from "@/lib/live/tie-out";

// Writes why the old and the new dashboard differ. Finance decides that; a tech login cannot explain a difference away.
// A reason is always added beside the earlier ones. The difference itself is never changed.
export async function explainDifference(formData: FormData) {
  const email = await requireFinanceWrite();
  if (!decidesFinance(email)) redirect(`${TIEOUT_PAGE}?e=role`);
  const id = String(formData.get("id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim().slice(0, TIEOUT_REASON.max);
  if (!/^\d{1,15}$/.test(id)) redirect(`${TIEOUT_PAGE}?e=gone`);
  if (reason.length < TIEOUT_REASON.min) redirect(`${TIEOUT_PAGE}?e=short`);
  let day = "";
  try {
    const [line] = await readTieoutLines(`id=eq.${id}`);
    if (line?.status === "different") {
      day = line.day;
      // One wrong day also shows in the month to date, so one reason can be given to everything open on that day.
      const others = formData.get("whole_day") === "on" ? (await readTieoutLines(`day=eq.${day}`)).filter((l) => l.id !== line.id && unexplained(l)) : [];
      const who = { reason, by_name: person(email)?.name || email, by_email: email };
      await dbInsert(TIEOUT_REASONS_TABLE, [line, ...others].map((l) => ({ line_id: l.id, ...who })));
    }
  } catch {
    redirect(`${TIEOUT_PAGE}?e=save`);
  }
  redirect(day ? `${TIEOUT_PAGE}?ok=1#day-${day}` : `${TIEOUT_PAGE}?e=gone`);
}
