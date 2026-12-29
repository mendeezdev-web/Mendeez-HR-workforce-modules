// The settings documents only Ata may change on /config, whoever can open the editor. Pure.
import { isDeepStrictEqual } from "node:util";

/** The open-to-buy ceiling, and the record of what Ata decided. */
export const CEO_DOCS: ReadonlySet<string> = new Set(["buy_policy", "ceo_decisions"]);

type Targets = { months?: unknown; proposed?: unknown } | null | undefined;

/** The targets document also holds pay rates and shop settings an admin keeps; its months (the targets) and the
 * targets people proposed (with who and why) are not edited there. */
export function sameMonths(before: unknown, after: unknown): boolean {
  return (["months", "proposed"] as const).every((key) => isDeepStrictEqual((before as Targets)?.[key] ?? {}, (after as Targets)?.[key] ?? {}));
}
