// The messages behind the ?e= and ?ok= flags the HR people actions send back (lib/actions/hr-people.ts).

const ERRORS: Record<string, string> = {
  busy: "Someone else was saving at the same moment. Nothing was changed. Try again.",
  save: "It could not be saved. Try again in a minute.",
  "no-link": "HR has not linked your login to your employee record yet, so leave cannot be asked here. Ask HR.",
  "no-employee": "That employee ID is not on the payroll or the left list.",
  "no-login": "That login was not found.",
  "id-taken": "Another login is already linked to that employee ID.",
  period: "Give the month as year and month.",
  amount: "Give an amount above zero.",
  instalment: "The monthly instalment must be above zero and not more than the total.",
  "pay-type": "Pick a type from the list.",
  "grant-days": "Give the days to add (or take away with a minus), not zero.",
  "grant-note": "Write why, so the record explains the change.",
  "grant-type": "Pick a paid leave type that has days.",
  "type-name": "Give each leave type a name.",
  "type-days": "Days a year must be between 0 and 366.",
  "type-none": "Keep at least one leave type.",
  "type-unpaid": "Keep one unpaid leave type, so a request that goes over the balance has somewhere to go.",
  "week-off": "At most three off days a week.",
  backdate: "Days back must be between 0 and 60.",
  "holiday-date": "Give the holiday's date.",
  "holiday-name": "Give the holiday a name.",
  "att-day": "Give a day that is today or earlier.",
  "att-status": "Pick what to mark.",
  "file-date": "A date is not valid.",
  "fb-kind": "Pick what kind of feedback it is.",
  "fb-text": "Write the feedback (at least 5 letters).",
  "cut-shift_start": "Give the start time as hours and minutes, like 10:00.",
  "cut-divisor": "Days in a month: between 20 and 31.",
  "cut-late_grace_mins": "Grace minutes: between 0 and 120.",
  "cut-half_day_after_mins": "Very late after: between 15 and 480 minutes.",
  "own-mark": "You cannot mark your own days or set your own start time. Ask the owner or another HR login.",
  pick: "Tick at least one change first.",
  "why-no": "Write a short reason when you say no.",
  "cut-absent_cut_days": "Day's pay per absent day: between 0 and 5.",
  "cut-half_day_cut_days": "Day's pay per half day: between 0 and 1.",
  "cut-unpaid_leave_cut_days": "Day's pay per unpaid leave day: between 0 and 5.",
  "cut-max_cut_pct": "The cap is a percentage between 0 and 100.",
};

const OKS: Record<string, string> = {
  requested: "Your leave request is sent to HR. You will see the answer here.",
  cancelled: "Cancelled.",
  approved: "Approved.",
  rejected: "Declined, with your reason.",
  "leave-added": "Leave added and approved.",
  granted: "Leave days changed.",
  policy: "Policy saved.",
  holiday: "Holiday saved.",
  "holiday-removed": "Holiday removed.",
  "item-added": "Pay item added.",
  "item-removed": "Pay item removed.",
  "recurring-added": "Monthly item added. It applies from its first month.",
  "recurring-stopped": "Monthly item stopped.",
  "loan-added": "Saved. The instalment is taken every month from its first month.",
  "loan-stopped": "Stopped. The instalments end with the month you chose.",
  "cuts-applied": "The absence cuts are posted to this month's pay items. Running it again replaces them, never doubles them.",
  marked: "Day marked.",
  "mark-cleared": "Mark removed.",
  file: "HR file saved.",
  increment: "Increment recorded.",
  feedback: "Sent to the CEO. Only the CEO can read it.",
  linked: "Login linked to the employee record.",
  waits: "Sent to Ata and finance. Nothing changes until one of them approves it: see HR > Pay approvals.",
  "some-wait": "Some changes are made. The rest are sent to Ata and finance and change nothing until approved: see HR > Pay approvals.",
  "changes-approved": "Approved and made.",
  "changes-declined": "Declined, with your reason. Nothing was changed.",
  withdrawn: "Taken back. Nothing was changed.",
};

export function hrError(flag: string | undefined): string {
  if (!flag) return "";
  if (flag.startsWith("msg-")) {
    try {
      return decodeURIComponent(flag.slice(4));
    } catch {
      return "That was not saved.";
    }
  }
  return ERRORS[flag] || "That was not saved.";
}

export function hrOk(flag: string | undefined): string {
  return flag ? OKS[flag] || "Saved." : "";
}
