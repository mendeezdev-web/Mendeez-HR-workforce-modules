// The GST bridge document (app_config gst_bridge) and the one-time bring-across of the old dashboard's data/gst_inputs.json.
import { readAppConfigRow } from "@/lib/live/app-config";
import { oldJson } from "@/lib/live/old-dashboard";
import { GST_BRIDGE_KEY, bridgeDoc, type BridgeDoc } from "@/lib/finance/gst-bridge";

export async function readBridge(): Promise<{ doc: BridgeDoc; updated_at: string | null }> {
  const row = await readAppConfigRow<unknown>(GST_BRIDGE_KEY);
  return { doc: bridgeDoc(row?.value), updated_at: row?.updated_at ?? null };
}

export async function oldBridge(): Promise<BridgeDoc | null> {
  const raw = await oldJson<unknown>("data/gst_inputs.json");
  return raw ? bridgeDoc(raw) : null;
}
