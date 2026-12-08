import { LinkTabs } from "@/components/link-tabs";

export const CARD = "rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4";

export const ECOM_TABS = [
  { key: "overview", label: "Overview" },
  { key: "gtech", label: "G-Tech Data & Demand" },
  { key: "gtechinv", label: "G-Tech Inventory" },
  { key: "cards", label: "Card Balances" },
] as const;

export type EcomTab = (typeof ECOM_TABS)[number]["key"];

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
  return <p className={`mt-4 text-sm ${CARD}`}>{children}</p>;
}
