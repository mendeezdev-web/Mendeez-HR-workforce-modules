import Link from "next/link";

// The finance screens, Today first, grouped the way the old finance page grouped them (Today, Cash, P&L, Working capital,
// Sales and margin, Controls, Reference). One row of links on every finance screen.
export const FINANCE_SCREENS = [
  { id: "today", href: "/finance", label: "Today" },
  { id: "ledger", href: "/finance/ledger", label: "Ledger and bill sales" },
  { id: "sales", href: "/finance/sales", label: "Stores and categories" },
  { id: "pl", href: "/finance/pl", label: "Profit and loss" },
  { id: "wc", href: "/finance/working-capital", label: "Working capital" },
  { id: "inventory", href: "/finance/inventory", label: "Inventory" },
  { id: "treasury", href: "/finance/treasury", label: "Treasury" },
  { id: "recon", href: "/finance/recon", label: "Reconciliation" },
  { id: "shop-ledger", href: "/finance/shop-ledger", label: "Shop ledger" },
  { id: "controls", href: "/finance/controls", label: "Control cards" },
  { id: "bank", href: "/finance/bank", label: "Bank statements" },
  { id: "card", href: "/finance/card", label: "Card balances" },
  { id: "courier", href: "/finance/courier", label: "Courier" },
  { id: "transport", href: "/finance/transport", label: "Transport" },
  { id: "reports", href: "/finance/reports", label: "Reports" },
  { id: "questions", href: "/finance/questions", label: "Questions" },
  { id: "defs", href: "/finance/definitions", label: "Definitions" },
  { id: "rm-pay", href: "/finance/rm-pay", label: "RM pay" },
  { id: "costs", href: "/finance/cost-overrides", label: "Barcode costs" },
] as const;

export function FinanceNav({ active }: { active: (typeof FINANCE_SCREENS)[number]["id"] }) {
  return (
    <nav aria-label="Finance screens" className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm">
      {FINANCE_SCREENS.map((s) => (
        <Link
          key={s.id}
          href={s.href}
          aria-current={s.id === active ? "page" : undefined}
          className={s.id === active ? "font-medium underline underline-offset-4" : "text-muted-foreground hover:text-foreground"}
        >
          {s.label}
        </Link>
      ))}
    </nav>
  );
}
