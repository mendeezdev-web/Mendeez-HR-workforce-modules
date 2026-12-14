import { SESSION_COOKIE } from "@/lib/constants";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { readSession, readSessionId } from "@/lib/services/auth";
import { touchLogin } from "@/lib/services/login-log";
import { isSessionEnded } from "@/lib/services/user-activity";
import { isSignInAllowed, refreshAccess } from "@/lib/access-store";

// Every protected page and action comes through here. It refreshes the access snapshot, then rejects a session whose
// person was turned off or removed on /access, even if the 12-hour cookie is still valid. It also marks the session
// as seen for the Users tab (throttled inside touchLogin), and signs out a session that was ended elsewhere.
export async function requireUser() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const email = readSession(token);
  if (!email) redirect("/login");
  await refreshAccess();
  if (!isSignInAllowed(email)) redirect("/login?e=access");
  const sid = readSessionId(token);
  // Ended from the Users screen or from My profile on another device: clear the cookie and go to sign-in.
  if (sid && isSessionEnded(sid)) redirect("/auth/ended");
  if (sid) await touchLogin(sid);
  return email;
}
