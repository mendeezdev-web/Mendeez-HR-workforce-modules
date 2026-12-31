import type { AdminExpense } from "@/lib/types";

/** Opens the receipt photo of an admin expense, or says that there is none. */
export function ExpenseReceipt({ entry }: { entry: AdminExpense }) {
  if (!entry.receipt) return <span className="text-xs text-amber-700">No receipt photo</span>;
  return (
    <a href={`/api/admin-expenses/receipt?month=${entry.date.slice(0, 7)}&id=${entry.id}`} target="_blank" rel="noopener" className="text-xs underline">
      Receipt photo
    </a>
  );
}
