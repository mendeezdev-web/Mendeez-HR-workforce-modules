"use server";

// Staff self-service: adding a phone's fingerprint / Face ID, checking in and out, changing the mobile password
// (every signed-in person, for their own account only); staff logins (Users screen, module "users"); office pins
// (HR, the people who may change HR figures). Each action checks who is asking itself.
import { ATTENDANCE_RADIUS_M } from "@/lib/constants";
import type { AttendancePlace, AttendanceResult } from "@/lib/types";
import type { AuthenticationResponseJSON, PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { person, requireModule } from "@/lib/access";
import { saveUser } from "@/lib/access-store";
import { hrFullAccess } from "@/lib/live/hr";
import { requireUser } from "@/lib/session";
import { logAccessChange, logPasswordReset } from "@/lib/services/access-log";
import { clientIp } from "@/lib/services/login-log";
import { passwordOpenFor } from "@/lib/services/password-rule";
import { attendanceOf, changeOffices, openCheckIn, pktDay, placeFor, recordAttendance } from "@/lib/services/staff-attendance";
import { emailOfEmployee, mayResetStaff, normMobile, resetPassword, saveStaffLogin, setOwnPassword, staffEmailFor, staffLoginOf } from "@/lib/services/staff-logins";
import { authenticationOptions, registrationOptions, removePasskeys, saveRegistration, verifyAuthentication } from "@/lib/services/staff-passkeys";
import { userMessage } from "@/lib/services/errors";

const ATT = "/profile?tab=attendance";

/** Where a Users form goes back to: only a Users page, never an address from outside. */
function usersBack(formData: FormData) {
  const raw = String(formData.get("back") || "");
  return /^\/users(\/[\w-]*)?(\?[\w=&%.-]*)?$/.test(raw) ? raw : "/users/staff";
}

function reason(e: unknown) {
  return userMessage(e, "save");
}

// ---- My profile: fingerprint / Face ID ----

export async function passkeyAddOptionsAction(): Promise<{ ok: true; options: PublicKeyCredentialCreationOptionsJSON } | { ok: false; message: string }> {
  const email = await requireUser({ own: true });
  try {
    return { ok: true, options: await registrationOptions(email, person(email)?.name || "") };
  } catch (e) {
    return { ok: false, message: reason(e) === "too-many-keys" ? "You already have 3 phones added. Remove one first." : "Could not start. Try again." };
  }
}

export async function passkeyAddSaveAction(response: RegistrationResponseJSON, device: string): Promise<AttendanceResult> {
  const email = await requireUser({ own: true });
  try {
    await saveRegistration(email, response, String(device || ""));
    return { ok: true, message: "This phone is added. You can check in with your fingerprint or face." };
  } catch (e) {
    const r = reason(e);
    const message =
      r === "expired" ? "That took too long. Try again." :
      r === "too-many-keys" ? "You already have 3 phones added. Remove one first." :
      r === "busy" ? "Could not save just now. Try again." :
      "The phone's answer could not be checked. Try again.";
    return { ok: false, message };
  }
}

export async function passkeyRemoveMineAction(formData: FormData) {
  const email = await requireUser({ own: true });
  try {
    await removePasskeys(email, String(formData.get("id") || ""), email);
  } catch {
    redirect(`${ATT}&e=busy`);
  }
  redirect(`${ATT}&ok=removed`);
}

// ---- My profile: check in and out ----

export async function attendanceOptionsAction(): Promise<{ ok: true; options: PublicKeyCredentialRequestOptionsJSON } | { ok: false; message: string }> {
  const email = await requireUser({ own: true });
  try {
    return { ok: true, options: await authenticationOptions(email) };
  } catch (e) {
    return { ok: false, message: reason(e) === "no-keys" ? "Add this phone's fingerprint or Face ID first." : "Could not start. Try again." };
  }
}

/**
 * The check-in itself. Order: the fingerprint / face answer is checked first (it also uses up the challenge), then
 * the location, then today's state (no second check-in, no check-out without a check-in).
 */
export async function attendanceMarkAction(input: {
  kind: "in" | "out";
  response: AuthenticationResponseJSON;
  lat: number | null;
  lng: number | null;
  acc: number | null;
}): Promise<AttendanceResult> {
  const email = await requireUser({ own: true });
  const kind = input.kind === "out" ? "out" : "in";
  let verified = false;
  try {
    verified = await verifyAuthentication(email, input.response);
  } catch (e) {
    return { ok: false, message: reason(e) === "expired" ? "That took too long. Try again." : "Your fingerprint or face could not be checked. Try again." };
  }
  if (!verified) return { ok: false, message: "That fingerprint or face is not one added to your account." };

  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const lat = num(input.lat);
  const lng = num(input.lng);
  const acc = num(input.acc);
  const where = await placeFor(lat, lng, acc);
  if (!where.ok) return where;

  const login = await staffLoginOf(email);
  const today = await attendanceOf(email, pktDay());
  if (!today.ready) return { ok: false, message: "Check-in is not switched on yet. HR needs to finish the setup." };
  const open = openCheckIn(today.rows);
  if (kind === "in" && open) return { ok: false, message: `You are already checked in at ${open.place_name || open.place}.` };
  if (kind === "out" && !open) return { ok: false, message: "You are not checked in today." };

  const h = await headers();
  try {
    await recordAttendance({
      email,
      employee_id: login?.employee_id || "",
      kind,
      place: where.place,
      dist: where.dist,
      lat: lat as number,
      lng: lng as number,
      acc,
      ip: await clientIp(h),
      userAgent: h.get("user-agent"),
    });
  } catch (e) {
    return { ok: false, message: reason(e) === "not-ready" ? "Check-in is not switched on yet. HR needs to finish the setup." : "Could not save. Try again." };
  }
  const time = new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" });
  return { ok: true, message: `${kind === "in" ? "Checked in" : "Checked out"} at ${where.place.name}, ${time}.` };
}

// ---- My profile: mobile password ----

export async function changeMyPasswordAction(formData: FormData) {
  const email = await requireUser({ own: true });
  // A head-office login signs in with the emailed code only, so it gets no new password to keep.
  if (!passwordOpenFor(email, "mobile")) redirect("/profile?tab=security");
  const password = String(formData.get("password") || "");
  if (password !== String(formData.get("confirm") || "")) redirect("/profile?tab=security&e=pw-match");
  try {
    await setOwnPassword(email, password);
  } catch (e) {
    redirect(`/profile?tab=security&e=${encodeURIComponent(reason(e))}`);
  }
  redirect("/profile?tab=security&ok=pw");
}

// ---- Users > Staff logins ----

/**
 * Adds a staff login: a new person with a mobile number and a first password (role "staff", a made-up email). It never
 * touches a login that exists: the Users screen may not set another person's number or password. HR resets a staff
 * password (resetStaffPasswordAction) and links payroll records (HR > the person's page).
 */
export async function saveStaffLoginAction(formData: FormData) {
  const by = await requireModule("users");
  const back = usersBack(formData);
  const to = (flag: string) => `${back}${back.includes("?") ? "&" : "?"}${flag}`;
  const mobile = normMobile(String(formData.get("mobile") || ""));
  const employeeId = String(formData.get("employee_id") || "").trim();
  const password = String(formData.get("password") || "");
  if (!mobile) redirect(to("e=bad-mobile"));
  const name = String(formData.get("name") || "").trim();
  if (!name) redirect(to("e=no-name"));
  if (!password) redirect(to("e=short-password"));
  const email = staffEmailFor(mobile);
  // the second check covers a login whose Access row was removed: its old number and password must not be taken over
  if (person(email) || (await staffLoginOf(email))) redirect(to("e=mobile-taken"));
  // a second login on one payroll record would show that person's pay to someone else
  if (employeeId && (await emailOfEmployee(employeeId))) redirect(to("e=id-taken"));
  try {
    await saveStaffLogin(email, { mobile, employee_id: employeeId, password }, by);
    await saveUser({ email, name, role: "staff", shop: String(formData.get("shop") || ""), active: true }, by);
  } catch (e) {
    redirect(to(`e=${encodeURIComponent(reason(e))}`));
  }
  await logAccessChange(email, by, "users", null);
  redirect(to("ok=added"));
}

/** Users: remove a person's phone keys (a lost or changed phone). They add the new phone themselves. */
export async function resetStaffKeysAction(formData: FormData) {
  const by = await requireModule("users");
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const back = usersBack(formData);
  try {
    await removePasskeys(email, "", by);
  } catch {
    redirect(`${back}${back.includes("?") ? "&" : "?"}e=busy`);
  }
  redirect(`${back}${back.includes("?") ? "&" : "?"}ok=keys`);
}

// ---- HR > Check-ins: office pins ----

const PIN_BACK = "/hr?tab=checkins";

/** HR gives a staff login a new password, for someone who forgot theirs. Staff-role logins only; a tech login may not. */
export async function resetStaffPasswordAction(formData: FormData) {
  const by = await requireModule("hr");
  const email = String(formData.get("email") || "").trim().toLowerCase();
  if (!mayResetStaff(person(by)?.role || "", person(email)?.role || "")) redirect(`${PIN_BACK}&e=reset-who`);
  try {
    await resetPassword(email, String(formData.get("password") || ""), by);
  } catch (e) {
    redirect(`${PIN_BACK}&e=${encodeURIComponent(reason(e))}`);
  }
  await logPasswordReset(email, by, "hr");
  redirect(`${PIN_BACK}&ok=reset`);
}

export async function saveOfficeAction(formData: FormData) {
  const email = await requireModule("hr");
  if (!hrFullAccess(email)) redirect(`${PIN_BACK}&e=hr-only`);
  const name = String(formData.get("name") || "").trim().slice(0, 60);
  const lat = Number(formData.get("lat"));
  const lng = Number(formData.get("lng"));
  const radius = Math.round(Number(formData.get("radius") || ATTENDANCE_RADIUS_M));
  if (!name) redirect(`${PIN_BACK}&e=pin-name`);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) {
    redirect(`${PIN_BACK}&e=pin-coords`);
  }
  if (!Number.isFinite(radius) || radius < 30 || radius > 1000) redirect(`${PIN_BACK}&e=pin-radius`);
  const id = String(formData.get("id") || "") || `office-${Date.now().toString(36)}`;
  try {
    const next: AttendancePlace = { id, name, lat, lng, radius };
    await changeOffices((offices) => [...offices.filter((o) => o.id !== id), next], email);
  } catch {
    redirect(`${PIN_BACK}&e=busy`);
  }
  redirect(`${PIN_BACK}&ok=pin`);
}

export async function deleteOfficeAction(formData: FormData) {
  const email = await requireModule("hr");
  if (!hrFullAccess(email)) redirect(`${PIN_BACK}&e=hr-only`);
  const id = String(formData.get("id") || "");
  try {
    await changeOffices((offices) => offices.filter((o) => o.id !== id), email);
  } catch {
    redirect(`${PIN_BACK}&e=busy`);
  }
  redirect(`${PIN_BACK}&ok=pin`);
}
