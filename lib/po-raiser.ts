/**
 * True when the GTech user who made an order is this person. GTech keeps a user name, not a login, so it is compared with
 * the person's name and the part of their email before the @, letters and digits only.
 */
export function madeBy(gtechUser: string, email: string, name: string): boolean {
  const key = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
  const user = key(gtechUser);
  return !!user && [key(name), key(name.split(" ")[0] || ""), key(email.split("@")[0])].includes(user);
}
