import { ECOM_TABS } from "@/lib/constants";
import type { EcomTab } from "@/lib/types";
import { LinkTabs } from "@/components/link-tabs";
import { Card, CardContent } from "@/components/ui/card";

export function ecomTab(value?: string): EcomTab {
  return ECOM_TABS.some((t) => t.key === value) ? (value as EcomTab) : "overview";
}

export function ecomHref(tab: EcomTab, extra: Record<string, string | undefined> = {}) {
  const params = new URLSearchParams();
  if (tab !== "overview") params.set("tab", tab);
  for (const [name, value] of Object.entries(extra)) if (value) params.set(name, value);
  const text = params.toString();
  return text ? `/ecom?${text}` : "/ecom";
}

// `hide`: tabs this person cannot open (Card Balances: finance and the e-com team), so the row never leads to a dead end.
export function EcomTabs({ active, hide = [] }: { active: EcomTab; hide?: EcomTab[] }) {
  return (
    <LinkTabs
      label="E-commerce tabs"
      items={ECOM_TABS.filter((t) => !hide.includes(t.key)).map((t) => ({ href: ecomHref(t.key), label: t.label, current: t.key === active }))}
    />
  );
}

export function Notice({ children }: { children: React.ReactNode }) {
  return (
    <Card className="mt-4">
      <CardContent>{children}</CardContent>
    </Card>
  );
}
