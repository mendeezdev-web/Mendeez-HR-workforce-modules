import { ENTRY_LABELS } from "@/lib/constants";
import type { SlimEntry } from "@/lib/types";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isReward } from "@/lib/shop-cash-rules";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function money(value: number) {
  return "Rs " + pkr.format(Math.round(value));
}

function day(stamp: string) {
  if (!/^\d{4}-\d{2}-\d{2}/.test(stamp)) return stamp || "—";
  return new Date(stamp.slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

function kind(entry: SlimEntry) {
  if (isReward(entry)) return "Staff till reward";
  if (entry.type === "correction") return `Correction (${entry.target || "—"})`;
  return ENTRY_LABELS[entry.type] || entry.type;
}

function detail(entry: SlimEntry) {
  const parts: string[] = [];
  if (entry.type === "deposit" || entry.type === "petty_deposit") parts.push([entry.bank, entry.ref].filter(Boolean).join(" ") || "No reference");
  if (entry.type === "petty_topup" || entry.type === "petty_in") parts.push(entry.source);
  if (entry.type === "expense") parts.push([isReward(entry) ? "" : entry.categoryName, entry.what].filter(Boolean).join(": "));
  if (isReward(entry) && entry.purchaseDate && entry.purchaseDate !== entry.date) parts.push(`for sales of ${day(entry.purchaseDate)}`);
  if (entry.type === "card_settlement") parts.push(`Batch ${entry.batch || "—"}`);
  if (entry.type === "count") parts.push(`Drawer ${money(entry.drawer)}, box ${money(entry.petty)}`);
  if (entry.type === "reward_review") return [`${entry.ok === false ? "Not right" : "Looks right"} (reward ${entry.ofId})`, entry.note].filter(Boolean).join(" · ");
  if (entry.note) parts.push(entry.note);
  return parts.filter(Boolean).join(" · ") || "—";
}

/**
 * The entries in the cash book, newest first: what was recorded, for which day, by whom, and the slip picture when
 * there is one. Pictures the old app kept in its own file store are marked but not shown here.
 */
export function CashEntriesTable({ entries, empty }: { entries: SlimEntry[]; empty: string }) {
  return (
    <div className="mt-3 overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Day</TableHead>
            <TableHead>Entry</TableHead>
            <TableHead>Kind</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            <TableHead>Bill no.</TableHead>
            <TableHead>Details</TableHead>
            <TableHead>By</TableHead>
            <TableHead>Photo</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {entries.map((entry) => (
            <TableRow key={entry.id || entry.at}>
              <TableCell>{day(entry.date)}</TableCell>
              <TableCell className="tabular-nums">{entry.id}</TableCell>
              <TableCell>{kind(entry)}</TableCell>
              <TableCell className="text-right tabular-nums">{entry.type === "count" || entry.type === "reward_review" ? "—" : money(entry.amount)}</TableCell>
              <TableCell className="tabular-nums">
                {entry.type === "expense" && entry.bills.length ? entry.bills.map((bill) => <span key={bill} className="block">{bill}</span>) : "—"}
              </TableCell>
              <TableCell className="max-w-80 whitespace-normal">{detail(entry)}</TableCell>
              <TableCell>{entry.by || "—"}</TableCell>
              <TableCell>
                {entry.slipId ? (
                  <a href={`/api/cash/slip?id=${encodeURIComponent(entry.slipId)}`} target="_blank" rel="noopener" className="underline">View</a>
                ) : entry.oldPhotos ? (
                  <span className="text-muted-foreground">In the old app</span>
                ) : (
                  "—"
                )}
              </TableCell>
            </TableRow>
          ))}
          {!entries.length ? (
            <TableRow>
              <TableCell colSpan={8} className="text-muted-foreground">{empty}</TableCell>
            </TableRow>
          ) : null}
        </TableBody>
      </Table>
    </div>
  );
}
