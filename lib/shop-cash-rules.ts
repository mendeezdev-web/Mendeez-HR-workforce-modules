// What a shop can record in its cash book, and which fields each kind of entry needs. Plain data, no server imports,
// so the client form and the server action read the same list.

export const CASH_TYPES = [
  { id: "deposit", label: "Bank deposit" },
  { id: "petty_topup", label: "Petty cash top-up" },
  { id: "expense", label: "Expense from the petty box" },
  { id: "card_settlement", label: "Card settlement batch" },
  { id: "count", label: "Cash count (drawer and petty)" },
] as const;

export type CashType = (typeof CASH_TYPES)[number]["id"];

/** Expense categories as the GTech cash book names them. "reward" is written by the system, so it is not offered. */
export const EXPENSE_CATEGORIES: { code: string; name: string }[] = [
  { code: "0001", name: "Water" },
  { code: "0002", name: "Fuel" },
  { code: "0003", name: "Conveyance" },
  { code: "0004", name: "Repair & Maintenance" },
  { code: "0005", name: "Entertainment" },
  { code: "0006", name: "Stationery" },
  { code: "0007", name: "Courier" },
  { code: "0008", name: "Alteration" },
  { code: "0009", name: "Janitorial & Cleaning" },
  { code: "0010", name: "Money Change" },
  { code: "0013", name: "Marketing & Advertisement" },
  { code: "0014", name: "Labour Inspection fee" },
  { code: "0016", name: "Consumables" },
  { code: "0017", name: "Other Expenses" },
  { code: "0018", name: "Internet Charges" },
];

export const MAX_CASH_AMOUNT = 10_000_000;
