import { CONFIG_KEYS } from "@/lib/constants";
import type { ConfigKey } from "@/lib/types";

export function isConfigKey(k: string): k is ConfigKey {
  return CONFIG_KEYS.some((c) => c.key === k);
}
