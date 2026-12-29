// A shop's checklist for today, from the records its own pages show. A line whose record could not be read says so and is
// never shown as done. Pure.
import { DEMAND_BEFORE } from "@/lib/constants";
import type { CheckLine, CheckState, OpsDay, OutletDemandRaw, RetailOpsMark } from "@/lib/types";
import { addDays } from "@/lib/services/dates";

export type ChecklistInput = {
  code: string;
  today: string;
  /** Pakistan time, HH:MM */
  hm: string;
  /** each null when it could not be read */
  cash: { feedTo: string; days: { date: string; net: number; cash: number; filed: boolean }[]; open: { date: string; still: number }[]; dsrDays: number; needsFirstCount: boolean } | null;
  tasks: OpsDay["checks"] | null;
  walkBy: string;
  demands: Pick<OutletDemandRaw, "created_at" | "status">[] | null;
  transfers: { units: number; age: number }[] | null;
};

const num = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const some = (n: number, one: string) => `${num.format(n)} ${one}${n === 1 ? "" : "s"}`;

/** The walk and the count are judged by the same marks as the daily tasks score, so the two never disagree. */
function fromMark(mark: RetailOpsMark, before: string, rest: string): [CheckState, string] {
  if (mark.st === "pass") return ["done", mark.note || (mark.at ? `Done at ${mark.at}` : "Done")];
  if (mark.st === "late") return ["done", mark.at ? `Done late, at ${mark.at}` : "Done late"];
  if (mark.st === "na") return ["none", rest];
  if (mark.st === "fail") return ["late", mark.note || "Not done"];
  return ["todo", before];
}

export function shopChecklist(input: ChecklistInput): CheckLine[] {
  const { code, today, hm, cash } = input;
  const yesterday = addDays(today, -1);
  const link = (page: string) => `/outlets/${page}?shop=${code}`;
  const unread = (what: string): [CheckState, string] => ["unknown", `${what} could not be read just now. Reload in a minute.`];

  const day = cash?.days.find((row) => row.date === yesterday);
  const still = Math.round(cash?.open.find((row) => row.date === yesterday)?.still || 0);
  // the till figures of a day arrive the next morning; until then nothing can be said about it
  const waiting: [CheckState, string] | null = !cash ? unread("The cash book") : cash.feedTo < yesterday ? ["unknown", `The till figures are only in up to ${cash.feedTo || "an earlier day"}.`] : null;

  const cashLine: [CheckState, string] =
    waiting ??
    (cash!.needsFirstCount
      ? ["todo", "The first cash count is not in yet"]
      : !day || (day.net <= 0 && day.cash <= 0)
        ? ["none", "No sales yesterday"]
        : still > 0
          ? ["todo", `Rs ${num.format(still)} of yesterday's cash has no deposit entered`]
          : ["done", "All of yesterday's cash is entered"]);
  const behind = cash?.dsrDays || 0;
  const dsrLine: [CheckState, string] =
    waiting ??
    (behind > 1
      ? ["late", `Not entered in GTech for ${some(behind, "sales day")}`]
      : !day || day.net <= 0
        ? ["none", "No sales yesterday"]
        : day.filed
          ? ["done", "Yesterday's report is in GTech"]
          : ["todo", "Enter yesterday's report in GTech"]);

  const walkLine = input.tasks ? fromMark(input.tasks.walk, `Finish it by ${input.walkBy}`, "No walk today") : unread("The walk");
  const countLine = input.tasks ? fromMark(input.tasks.count, "Not counted yet", "Not a count day") : unread("The stock count");

  const sent = input.demands?.filter((row) => row.status !== "cancelled" && String(row.created_at || "").slice(0, 10) === today).map((row) => String(row.created_at).slice(11, 16)).sort();
  const inTime = sent?.filter((at) => at < DEMAND_BEFORE).length || 0;
  const demandLine: [CheckState, string] = !sent
    ? unread("The demand list")
    : inTime
      ? ["done", `${some(sent.length, "demand")} sent today`]
      : sent.length
        ? ["late", `Sent at ${sent[0]}, after 6 pm`]
        : hm < DEMAND_BEFORE
          ? ["todo", "None sent yet. Ask before 6 pm for what the shop needs"]
          : ["late", "None sent today, and 6 pm has passed"];

  const coming = input.transfers;
  const transferLine: [CheckState, string] = !coming
    ? unread("The transfer list")
    : coming.length
      ? ["todo", `${some(coming.length, "transfer")}, ${some(coming.reduce((sum, row) => sum + row.units, 0), "piece")}. Oldest sent ${some(Math.max(...coming.map((row) => row.age)), "day")} ago`]
      : ["done", "Nothing to receive"];

  const line = (key: CheckLine["key"], title: string, [state, detail]: [CheckState, string], page: string): CheckLine => ({ key, title, state, detail, href: link(page) });
  return [
    line("cash", "Yesterday's cash entered", cashLine, "cash"),
    line("dsr", "Daily Sales Report in GTech", dsrLine, "cash"),
    line("walk", "Daily walk", walkLine, "walk"),
    line("count", "Stock count", countLine, "audit"),
    line("demand", "Demands sent before 6 pm", demandLine, "demand"),
    line("transfers", "Transfers to receive", transferLine, "transfers"),
  ];
}
