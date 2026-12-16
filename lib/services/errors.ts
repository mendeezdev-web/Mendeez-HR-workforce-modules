// What an error may say to the person at the screen.
//
// Many actions and pages show `e.message`. That is right for the messages the app writes itself ("That vendor already
// exists", a Shopify refusal, a short code such as "bad-email"). It is wrong for an error raised by the database, the
// SQL driver or the network: those name tables, columns, hosts and query text. userMessage() tells the two apart, logs
// the second kind on the server and gives the caller's own fallback instead. Pure, so it runs anywhere.
import { INTERNAL_ERROR_NAMES, INTERNAL_ERROR_TEXT } from "@/lib/constants";

/** True when the error comes from the database, the SQL driver, the network or a bug, not from a rule of the app. */
export function isInternalError(e: unknown): boolean {
  if (!(e instanceof Error)) return true;
  if (INTERNAL_ERROR_NAMES.has(e.name) || INTERNAL_ERROR_NAMES.has(e.constructor?.name || "")) return true;
  const code = (e as { code?: unknown }).code;
  if (typeof code === "string" && /^E[A-Z]+$/.test(code)) return true;
  return INTERNAL_ERROR_TEXT.test(e.message);
}

/**
 * The text to show for an error: its own message when the app wrote it, otherwise `fallback`. `max` cuts a long
 * message. The full text of a hidden error goes to the server log, with `where` saying which screen it came from.
 */
export function userMessage(e: unknown, fallback: string, max = 300, where = ""): string {
  if (isInternalError(e)) {
    if (e instanceof Error) console.error(`[error]${where ? ` ${where}:` : ""}`, e.message);
    return fallback;
  }
  return (e as Error).message.slice(0, max);
}
