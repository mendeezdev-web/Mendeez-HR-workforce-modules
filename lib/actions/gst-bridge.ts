"use server";

import { redirect } from "next/navigation";
import { person, requireFinanceWrite } from "@/lib/access";
import { writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { oldBridge, readBridge } from "@/lib/live/gst-bridge";
import { GST_BRIDGE_KEY, mergeOld, saveBridge, type BridgeDoc } from "@/lib/finance/gst-bridge";

// Finance types each month's output and input GST (the bridge from sale including GST to audited net sales). Every save is
// kept in the settings history. The old dashboard's figures can be brought across once; months already typed here are kept.
const stamp = () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);
const back = (m: string, flag: string): never => redirect(`/finance/pl?m=${encodeURIComponent(m)}&${flag}#bridge`);

async function write(month: string, change: (doc: BridgeDoc, by: string) => { doc: BridgeDoc } | { error: string }, okFlag: string) {
  const email = await requireFinanceWrite();
  let current: Awaited<ReturnType<typeof readBridge>>;
  try {
    current = await readBridge();
  } catch {
    return back(month, "gst=save");
  }
  const result = change(current.doc, person(email)?.name || email);
  if ("error" in result) return back(month, `gst=${result.error}`);
  let wrote = false;
  try {
    wrote = await writeAppConfigIf<BridgeDoc>(GST_BRIDGE_KEY, result.doc, email, current.updated_at);
  } catch {
    return back(month, "gst=save");
  }
  if (!wrote) return back(month, "gst=changed");
  await recordConfigChange({ key: GST_BRIDGE_KEY, by: email, screen: "finance/pl", before: current.doc, after: result.doc });
  return back(month, `gst=${okFlag}`);
}

export async function saveGstBridge(formData: FormData) {
  const month = String(formData.get("month") || "");
  await write(month, (doc, by) => {
    const r = saveBridge(doc, month, formData.get("output"), formData.get("input"), by, stamp());
    return r.ok ? { doc: r.doc } : { error: r.error };
  }, "saved");
}

export async function importOldGstBridge(formData: FormData) {
  await requireFinanceWrite();
  const month = String(formData.get("month") || "");
  let incoming: BridgeDoc | null = null;
  try {
    incoming = await oldBridge();
  } catch {
    return back(month, "gst=old");
  }
  if (!incoming) return back(month, "gst=old");
  await write(month, (doc, by) => {
    const r = mergeOld(doc, incoming!, by, stamp());
    return { doc: r.doc };
  }, "imported");
}
