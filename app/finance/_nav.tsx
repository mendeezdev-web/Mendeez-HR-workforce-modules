import Link from "next/link";

// The finance screens, Today first, in groups (Overview, Sales, Profit, Cash and bank, Controls, Reference). One card of
// links on every finance screen; the screen you are on is a filled pill.
export const FINANCE_GROUPS = [
  { title: "Overview", screens: [{ id: "today", href: "/finance", label: "Today" }] },
  {
    title: "Sales",
    screens: [
      { id: "ledger", href: "/finance/ledger", label: "Ledger and bill sales" },
      { id: "sales", href: "/finance/sales", label: "Stores and categories" },
    ],
  },
  {
    title: "Profit",
    screens: [
      { id: "pl", href: "/finance/pl", label: "Profit and loss" },
      { id: "wc", href: "/finance/working-capital", label: "Working capital" },
      { id: "inventory", href: "/finance/inventory", label: "Inventory" },
    ],
  },
  {
    title: "Cash and bank",
    screens: [
      { id: "treasury", href: "/finance/treasury", label: "Treasury" },
      { id: "recon", href: "/finance/recon", label: "Reconciliation" },
      { id: "vendor-aging", href: "/finance/vendor-aging", label: "Vendor aging" },
      { id: "shop-ledger", href: "/finance/shop-ledger", label: "Shop ledger" },
      { id: "bank", href: "/finance/bank", label: "Bank statements" },
      { id: "card", href: "/finance/card", label: "Card balances" },
      { id: "courier", href: "/finance/courier", label: "Courier" },
      { id: "transport", href: "/finance/transport", label: "Transport" },
    ],
  },
  {
    title: "Controls",
    screens: [
      { id: "controls", href: "/finance/controls", label: "Control cards" },
      { id: "questions", href: "/finance/questions", label: "Questions" },
      { id: "rm-pay", href: "/finance/rm-pay", label: "RM pay" },
      { id: "costs", href: "/finance/cost-overrides", label: "Barcode costs" },
    ],
  },
  {
    title: "Reference",
    screens: [
      { id: "reports", href: "/finance/reports", label: "Reports" },
      { id: "defs", href: "/finance/definitions", label: "Definitions" },
    ],
  },
] as const;

type ScreenId = (typeof FINANCE_GROUPS)[number]["screens"][number]["id"];

export function FinanceNav({ active }: { active: ScreenId }) {
  return (
    <nav
      aria-label="Finance screens"
      className="mt-3 flex flex-wrap gap-x-6 gap-y-3 rounded-xl bg-card px-4 py-3 ring-1 ring-foreground/10"
    >
      {FINANCE_GROUPS.map((g) => (
        <div key={g.title} className="grid content-start gap-1.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{g.title}</p>
          <div className="flex flex-wrap gap-1">
            {g.screens.map((s) => {
              const on = s.id === active;
              return (
                <Link
                  key={s.id}
                  href={s.href}
                  aria-current={on ? "page" : undefined}
                  className={
                    "rounded-md px-2.5 py-1 text-sm transition-colors " +
                    (on ? "bg-foreground font-medium text-background" : "bg-muted/60 text-foreground/80 hover:bg-muted hover:text-foreground")
                  }
                >
                  {s.label}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}
