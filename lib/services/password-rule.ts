// Looks up what lib/sign-in-rules.ts needs to know about one login, to say whether it may use a password. Server-only.
// Call refreshAccess() (or canSignIn) first: the role and the shop come from the access snapshot.
import { person } from "@/lib/access";
import { getConfig } from "@/lib/config";
import { pktToday } from "@/lib/services/dates";
import { isPrivileged, loginKind, mayUsePassword, passwordAllowed } from "@/lib/sign-in-rules";

export function passwordOpenFor(email: string, path: "password" | "mobile"): boolean {
  const { ownerEmail, blockHeadOfficePassword, shopPasswordUntil } = getConfig();
  const owner = email.trim().toLowerCase() === ownerEmail;
  const p = person(email);
  return mayUsePassword({
    kind: loginKind(p?.role || "", p?.shop || "", owner),
    privileged: isPrivileged(p?.role || "", owner),
    path,
    blockHeadOffice: blockHeadOfficePassword,
    named: passwordAllowed(email, process.env.PASSWORD_OK_EMAILS),
    shopUntil: shopPasswordUntil,
    today: pktToday(),
  });
}
