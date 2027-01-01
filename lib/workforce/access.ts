// Who may do what in HR & Workforce. The screen itself is the "workforce" module (lib/constants.ts, ROLES); these are the
// finer rules inside it. Synchronous, like lib/access.ts: call them after requireUser or requireModule.
//
//   Admin (owner, tech master)   everything
//   HR                           everything
//   Senior manager               looks at people, attendance, tasks and performance; gives tasks, runs meetings, evaluates
//   Head office (read only)      looks; the session refuses every save from that role (READ_ONLY_ROLES)
//   Everyone else                their own workspace only: /my, their tasks, the meetings they are in, their own alerts
import { READ_ONLY_ROLES, WF_LOCATION_ROLES } from "@/lib/constants";
import { canOpen, person, shopLock } from "@/lib/access";
import { hrFullAccess, hrPayReader } from "@/lib/live/hr";
import { isCeoApprover } from "@/lib/powers";

/** Opens the management pages. A login locked to a shop never does. */
export function managesWorkforce(email: string): boolean {
  return canOpen(email, "workforce") && !shopLock(email);
}

/** May save on them: give a task to the team, run any meeting, evaluate, send an announcement. */
export function writesWorkforce(email: string): boolean {
  return managesWorkforce(email) && !READ_ONLY_ROLES.has(person(email)?.role || "");
}

/** Changes the set-up and people's records: shifts, who is on which, the location switch, profiles, pay status. HR, owner, tech master. */
export function runsWorkforce(email: string): boolean {
  return managesWorkforce(email) && hrFullAccess(email);
}

/** Sees pay by person. The same people as on the HR screen. */
export function seesWorkforcePay(email: string): boolean {
  return managesWorkforce(email) && (hrFullAccess(email) || hrPayReader(email));
}

/**
 * Sees where a person was during a shift (the points and the distances). Everyone else with the screen sees only
 * whether the person was seen at their place, and when.
 */
export function seesLocation(email: string): boolean {
  const me = person(email);
  return managesWorkforce(email) && !!me && (WF_LOCATION_ROLES.has(me.role) || isCeoApprover(email));
}
