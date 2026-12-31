import Link from "next/link";
import { cn } from "cn";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { closedPages } from "@/lib/access";
import { requireUser } from "@/lib/session";

// The finance screens, Today first, in groups (Overview, Sales, Profit, Cash and bank, Controls, Reference). One card of
// links on every finance screen; the screen you are on is a filled pill. Pages that would turn this person away are left out.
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
      { id: "cheques", href: "/cheques", label: "Cheques" },
      { id: "shop-cash", href: "/outlets/cash", label: "Shop cash" },
      { id: "petty", href: "/outlets/petty", label: "Petty cash" },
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
      { id: "company-target", href: "/finance/company-target", label: "Company target" },
      { id: "ad-budgets", href: "/finance/ad-budgets", label: "Ad budgets" },
      { id: "controls", href: "/finance/controls", label: "Control cards" },
      { id: "tie-out", href: "/finance/tie-out", label: "Tie-out" },
      { id: "questions", href: "/finance/questions", label: "Questions" },
      { id: "commission", href: "/outlets/commission", label: "Commission" },
      { id: "rm-pay", href: "/finance/rm-pay", label: "RM pay" },
      { id: "admin-expenses", href: "/admin-desk/expenses", label: "Admin expenses" },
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

export async function FinanceNav({ active }: { active: ScreenId }) {
  const closed = closedPages(await requireUser());
  return (
    <nav aria-label="Finance screens" className="mt-3">
      <Card size="sm">
        <CardContent className="flex flex-wrap gap-x-6 gap-y-3 px-4">
          {FINANCE_GROUPS.map((g) => (
            <div key={g.title} className="grid content-start gap-1.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{g.title}</p>
              <div className="flex flex-wrap gap-1">
                {g.screens.filter((s) => !closed.includes(s.href)).map((s) => {
                  const on = s.id === active;
                  return (
                    <Link
                      key={s.id}
                      href={s.href}
                      aria-current={on ? "page" : undefined}
                      className={cn(
                        buttonVariants({ variant: on ? "default" : "ghost", size: "sm" }),
                        "text-sm",
                        on ? "bg-foreground text-background hover:bg-foreground/90" : "bg-muted/60 font-normal text-foreground/80",
                      )}
                    >
                      {s.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </nav>
  );
}
