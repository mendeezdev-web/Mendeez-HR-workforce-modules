// Reads the finance control thresholds (app_config `finance_controls`) merged over the defaults.
// A missing document or an unreadable database falls back to the defaults, and says so.
import { DEFAULT_FINANCE_CONTROLS, FINANCE_CONTROLS_KEY } from "@/lib/constants";
import type { FinanceControls } from "@/lib/types";
import { readAppConfig } from "@/lib/live/app-config";
import { financeControls } from "@/lib/finance/controls-config";

export async function readFinanceControls(): Promise<{ controls: FinanceControls; source: "saved" | "defaults" }> {
  try {
    const doc = await readAppConfig<unknown>(FINANCE_CONTROLS_KEY);
    return doc ? { controls: financeControls(doc), source: "saved" } : { controls: DEFAULT_FINANCE_CONTROLS, source: "defaults" };
  } catch {
    return { controls: DEFAULT_FINANCE_CONTROLS, source: "defaults" };
  }
}
