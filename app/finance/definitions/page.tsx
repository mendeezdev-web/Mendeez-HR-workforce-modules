import { Info } from "@/components/info";
import { Shell } from "@/components/shell";
import { Card, CardContent } from "@/components/ui/card";
import { requireModule } from "@/lib/access";
import { FinanceNav } from "../_nav";

// The rules behind the finance numbers. Text carried over from the old Definitions screen
// (finance-dashboard/lib/finance_v2.js renderDefs), with the sources updated to the new app.
export default async function DefinitionsPage() {
  const email = await requireModule("finance");
  return (
    <Shell title="Finance: definitions" email={email}>
      <FinanceNav active="defs" />
      <p className="mt-3 text-sm text-muted-foreground"><Info label="How this works">The rules the finance numbers follow. Shoaib&apos;s seven definitions of 6 August 2026 are the authority. A screen not yet rebuilt to them says so.</Info></p>

      <Panel title="Shoaib's seven rules (2026-08-06)">
        <ol className="list-decimal space-y-1 pl-5">
          <li><strong>Sales (headline)</strong> = all 9 shops + e-commerce, includes bags, net of all returns and discounts, includes GST.</li>
          <li><strong>E-commerce discount</strong> comes from GTech only (the sales-bill-dealers window), never from Shopify.</li>
          <li><strong>Returns</strong> = whatever is posted in GTech in the calendar month.</li>
          <li>
            <strong>Net sales (the base for gross profit)</strong> = total sales excluding GST, plus 10% of shop sales excluding GST. The 10% is
            unexplained and unconfirmed (question Q1); nothing on these screens applies it.
          </li>
          <li><strong>Receivables</strong>: local = every customer balance in GTech except One Source General Trading LLC; export = One Source only.</li>
          <li>
            <strong>Payables</strong>: open PO amount; Siddiqsons Ind Pvt balance (associated party); every other vendor. Negative balances only; a
            positive vendor balance is an advance.
          </li>
          <li><strong>Revenue recognition</strong> on delivery: shop revenue when the POS invoice posts, e-commerce when the sales-bill-dealers invoice posts.</li>
        </ol>
      </Panel>

      <Panel title="Rules these screens apply today">
        <ul className="list-disc space-y-1 pl-5">
          <li>Times and dates are Karachi time (PKT, UTC+5).</li>
          <li>
            Sales include 18% GST. Profit and margin are without GST. Shop sales without GST are GTech&apos;s own ex-GST line value, not sales
            divided by 1.18. E-commerce orders carry no GST split, so their margin is left blank.
          </li>
          <li>Cost is quantity × MasterData prime cost. The number of units with no cost is shown beside every margin.</li>
          <li>
            GiftKarte bills count as sales in finance (goods delivered). The part paid by the card is a receivable from GiftKarte. Retail, targets
            and commission exclude these bills (Ata, 11 August), so their retail figure runs a little lower; the difference is labelled.
          </li>
          <li>
            Cash: each shop&apos;s daily sales report in GTech is the book of record. Banked = deposited + sent to head office + sent to the agency.
            Not banked = collected − banked − shop expenses.
          </li>
          <li>
            Ledger figures are GTech&apos;s trial balance before month close. Cost of sales lags by months and the trial balance is about 1% out, so
            ledger profit and ledger cash carry that caveat and are never the headline.
          </li>
          <li>Nothing is estimated. A number with no source is left blank and says why.</li>
        </ul>
      </Panel>

      <Panel title="Where the numbers come from">
        <ul className="list-disc space-y-1 pl-5">
          <li>Stores and categories: GTech SalesBI (shops) and tbl_oe_orders (e-commerce), with MasterData prime cost.</li>
          <li>Reconciliation: GTech tblDailyCashActivity (each shop&apos;s daily sales report), last 30 days.</li>
          <li>Ledger: GTech trial balance API, mapped by the GL classification setting.</li>
          <li>Audited P&amp;L and balance sheet: Shoaib&apos;s workbook, uploaded on the P&amp;L import page.</li>
          <li>GiftKarte: GTech POS bills described &quot;Sales From GiftKarte&quot;; statements and payments typed on Working capital.</li>
          <li>Control thresholds: the finance_controls setting. Treasury, questions and reviews: typed on these screens.</li>
        </ul>
      </Panel>
    </Shell>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-4">
      <Card>
        <CardContent className="leading-relaxed">
          <h2 className="mb-2 font-medium">{title}</h2>
          {children}
        </CardContent>
      </Card>
    </section>
  );
}
