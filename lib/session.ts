import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { readSession, SESSION_COOKIE } from "@/lib/services/auth";
import { isSignInAllowed, refreshAccess } from "@/lib/access-store";

// Every protected page and action comes through here. It refreshes the access snapshot, then rejects a session whose
// person was turned off or removed on /access, even if the 12-hour cookie is still valid.
export async function requireUser() {
  const jar = await cookies();
  const email = readSession(jar.get(SESSION_COOKIE)?.value);
  if (!email) redirect("/login");
  await refreshAccess();
  if (!isSignInAllowed(email)) redirect("/login?e=access");
  return email;
}
