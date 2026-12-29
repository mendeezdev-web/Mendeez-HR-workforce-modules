// The review notes on a purchase, as each person may read them. The number of minutes would tell a shop how bills are
// joined, so only Ata sees it; a reviewer still sees that the timing is odd.
import { isCeoApprover } from "@/lib/powers";

export function flagsFor(email: string, flags: readonly string[]): string[] {
  return isCeoApprover(email) ? [...flags] : flags.map((f) => (/^bills \d+ min apart$/.test(f) ? "bill timing gap" : f));
}
