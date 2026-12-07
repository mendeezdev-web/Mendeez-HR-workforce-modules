// Transport bills for the finance screen: every bill checked against its month's trips (the warehouse feed), totals by
// month and transporter, and paid bills matched to the pasted bank statements. Server-only. Not cached here: the bill
// feed keeps its own cache (cleared on every bill change) and the bank read is one small query.
import { matchBillsToBank, transportByMonth, transportByVendor, BANK_WINDOW, type BankDebit, type BankMatch } from "@/lib/finance/transport";
import { getTransportBillBook, type CheckedBill } from "@/lib/live/warehouse-transport";
import { bankDebitsSince } from "@/lib/records/bank";

export type FinanceTransport = {
  bills: CheckedBill[];
  byMonth: ReturnType<typeof transportByMonth>;
  byVendor: ReturnType<typeof transportByVendor>;
  bank: Map<string, BankMatch>;
  bankError: string;
  generated: string;
  error: string;
};

function daysBefore(day: string, n: number) {
  return new Date(Date.parse(day + "T00:00:00Z") - n * 864e5).toISOString().slice(0, 10);
}

export async function getFinanceTransport(): Promise<FinanceTransport | null> {
  const book = await getTransportBillBook();
  if (!book) return null;
  const paidDays = book.bills.filter((b) => b.status === "paid" && b.paidOn).map((b) => b.paidOn).sort();
  let debits: BankDebit[] = [];
  let bankError = "";
  if (paidDays.length) {
    try {
      debits = await bankDebitsSince(daysBefore(paidDays[0], BANK_WINDOW.before));
    } catch {
      bankError = "The bank statements could not be read, so paid bills are not checked against the bank.";
    }
  }
  return {
    bills: book.bills,
    byMonth: transportByMonth(book.bills, book.logged),
    byVendor: transportByVendor(book.bills),
    bank: matchBillsToBank(book.bills, debits),
    bankError,
    generated: book.generated,
    error: book.error,
  };
}
