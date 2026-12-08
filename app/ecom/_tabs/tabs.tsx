import Link from "next/link";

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
    <nav className="mt-4 flex flex-wrap gap-2" aria-label="E-commerce tabs">
      {ECOM_TABS.filter((t) => !hide.includes(t.key)).map((t) => (
        <Link
          key={t.key}
          href={ecomHref(t.key)}
          aria-current={t.key === active ? "page" : undefined}
          className={t.key === active ? "rounded-lg bg-primary px-3 py-1.5 text-sm text-primary-foreground" : "rounded-lg px-3 py-1.5 text-sm underline"}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export function Notice({ children }: { children: React.ReactNode }) {
  return <p className={`mt-4 text-sm ${CARD}`}>{children}</p>;
}
