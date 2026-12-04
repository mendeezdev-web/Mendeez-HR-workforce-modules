# Tab audit: finance-dashboard (old) vs mendeez-live (new)

Snapshot dated 2026-12-04. This is a point-in-time read of source code, not a live check of data. Old tab ids and labels come from `finance-dashboard` source (default nav where the page has two menus). Evidence paths are relative to the `mendeez-live` repo. Status meanings: **ported** = route or tab exists and imports a live feed or action (values not re-checked against GTech); **partial** = exists but a known piece is missing; **missing** = no match found; **unknown** = the source read could not settle it.

## 1. E-commerce (`ecom/index.html`)

| Old tab id | Label | What it shows | New app location | Status |
|---|---|---|---|---|
| daily | Overview | Shopify orders, sales, ads, courier and CS status | app/ecom/page.tsx:31 (getEcomReport) | ported |
| ads | Ads | Ad performance from a Google Sheet | app/ecom-report/page.tsx:298 (campaigns view, Meta feed) | partial |
| courier | Courier | Courier tracking from a Google Sheet | app/ecom-ops/page.tsx:19,72 (dispatch view, unfulfilled orders) | partial |
| cs | CS & Confirmations | Xstack agent entries and COD confirmations | lib/live/ecom-ops.ts:110-114 (COD confirm queue) | partial |
| products | Products & Stock | Top products by sales and live Shopify stock | app/ecom/page.tsx:125 (30-day product sales only) | partial |
| sorter | Catalog Sorter | Sort collections and publish order to Shopify | app/ecom-ops/catalog/page.tsx:7; lib/actions/catalog.ts | ported |
| uploader | Product Uploader | CSV and images into Shopify drafts | app/ecom-ops/uploader/page.tsx:5,7 | ported |
| gtech | G-Tech Data & Demand | Stock summary and demand from GTech | app/ecom/_tabs/gtech.tsx:5; app/ecom/page.tsx:47 | ported |
| gtechinv | G-Tech Inventory | Live stock search across outlets | app/ecom/_tabs/gtech-inventory.tsx:6; app/ecom/page.tsx:48 | ported |
| cards | Card Balances | Dollar card balances and charges | app/ecom/_tabs/cards.tsx:6; app/ecom/page.tsx:49 | ported |
| complaints | Complaints | E-com customer complaint queue | no match (shop complaints only: app/outlets/complaints/page.tsx:8) | missing |
| policies | Policies | Policy documents | app/policy/page.tsx:34 (company-wide, not e-com) | partial |

Summary: ported 6, partial 5, missing 1, unknown 0 (12 tabs).

## 2. Finance (`finance/index.html`, plus `finance/bank`, `finance/courier`, `finance/reports`)

Tab list is the default V2 menu. Every V1 id also exists in V2.

| Old tab id | Label | What it shows | New app location | Status |
|---|---|---|---|---|
| today | Today | Yesterday's sales, shop cash, courier, shop balances | app/finance/page.tsx:29 (GL month), :52 | partial |
| shopcash | Shop Cash | Cash collected in shops, not yet banked | lib/live/outlet-cash.ts:53 (outlets only, no finance view) | partial |
| cashledger | Bank & petty (ledger) | GL bank and petty cash balances | app/finance/page.tsx:29 (GL month totals only) | partial |
| bank | Bank statements | Imported bank statements, categorised lines | app/finance/bank/page.tsx:10 (records/bank) | ported |
| pnl | Audited & running | Audited P&L and balance sheet from accountant | app/finance/pl/page.tsx:38 (ledger only, no audited source) | partial |
| glstmt | Ledger (live) | P&L and balance sheet from GTech ledger | app/finance/pl/page.tsx:38 (getGlMonth) | ported |
| wc | Receivables, payables, stock | AR, AP, stock and loans side by side | no match | missing |
| inv | Inventory | Stock value and cover by category | app/finance/reports/page.tsx:4-6 (stock views not verified) | unknown |
| overview | Sales overview | Net sales and margin for the period | app/finance/page.tsx:52 (income and bill sales) | partial |
| stores | Stores | Sales and profit per shop | no match | missing |
| categories | Categories | Sales by category | no match | missing |
| leakage | Margin & Leakage | Margin leakage over 30 days | app/consultant/page.tsx:50 (consultant page, not finance) | partial |
| targets | Targets & Commission | Shop targets and commission | app/outlets/commission/page.tsx:7 (outlets, not finance) | partial |
| ctrl | Control cards | Red-first controls with owner and rule | no match | missing |
| audit | Auditor | Auditor checks | app/audit/page.tsx:6 (mapping to this tab not verified) | unknown |
| recon | Reconciliation | Two-source cross-checks for leakage and courier dues | no match | missing |
| stockaudit | Stock Audit | Stock count against GTech | app/outlets/audit/page.tsx:10-11 (shop-level count only) | partial |
| courier | Courier recon | Courier statement against GTech challans | app/finance/courier/page.tsx:7 (records/courier-file) | ported |
| questions | Questions | Questions to owners, answers kept | no match | missing |
| defs | Definitions | Rules behind each number | no match | missing |
| policies | Policies | Policy documents | app/policy/page.tsx:34 (company-wide) | partial |
| assistant | Ask AI | Ask questions about finance figures | app/finance/page.tsx:147 (AskPanel) | ported |
| treasury | Treasury (form) | Cash position, supplier dues, cash forecast | no match | missing |
| cash | Cash & Bank (form) | Manual cash entry | no match | missing |
| ar | AR (May-26 sheet) | Receivables from an archived sheet | no match | missing |
| ap | AP (Jun-26 sheet) | Payables from an archived sheet | no match | missing |
| (page) finance/reports | Finance reports | Store scorecard and stock at cost | app/finance/reports/page.tsx:4-6 (getBillSales, getGlMonth) | ported |

Summary: ported 5, partial 9, missing 11, unknown 2 (27 rows, including the reports sub-page).

## 3. Planning (`planning/index.html`, plus `planning/reports`)

Tab list is the default V2 menu (Archive group included). Route views are in app/planning/page.tsx:30-46.

| Old tab id | Label | What it shows | New app location | Status |
|---|---|---|---|---|
| tab-command | 🎯 Stock Command | Stock picture, worst-first list, this week's jobs | app/planning/page.tsx:84; lib/live/planning-command.ts:91 | ported |
| tab-plan | 🚚 Movement Plan | Every physical stock move in one list | app/planning/page.tsx:85; lib/live/planning-moves.ts:200 | ported |
| tab-transfers | Transfers | Recent transfer issues, last 50 | app/planning/page.tsx:86; lib/live/planning-lists-feed.ts:254 | ported |
| tab-discount-plan | 🏷️ Discount Plan | What to charge per product, offers | app/planning/page.tsx:95 (Prices view); discount-feed not read here | partial |
| tab-bounty | 💰 Old-Stock Commission | Products paying extra commission to the team | app/planning/bounty/page.tsx:11; lib/live/bounty-plan.ts | ported |
| tab-exhausted | 🧹 Exhausted stock | Stock that has sold out or nearly | app/planning/page.tsx:96; lib/live/planning-exhausted.ts:136 | ported |
| tab-buy | 🛒 Buy | BUY, HOLD and OVER list by category | app/planning/page.tsx:87; lib/live/planning-buy.ts:163 | ported |
| tab-production | Production detail | Open production orders by PO | app/production/page.tsx:12-13 (getProduction, open orders) | ported |
| tab-moq | MOQ | Produce, hold or skip by MOQ | lib/live/planning-po.ts:62 (MOQ config read, no MOQ view) | partial |
| tab-cutting | ✂️ Cutting Sheet | Size by colour make-list | app/planning/page.tsx:88; lib/live/planning-cutting.ts:71 | ported |
| tab-poplan | 6-Month PO Plan | Order now and overdue purchase orders | app/planning/page.tsx:89; lib/live/planning-po.ts:153 | ported |
| tab-poacc | 🎯 PO Accuracy | Over and under-orders by item | app/planning/page.tsx:90; lib/live/planning-accuracy.ts:73 | ported |
| tab-sourcing | 🧵 Sourcing & WIP | Outsourced material and vendor performance | app/planning/page.tsx:98,1352-1361 (open POs only) | partial |
| tab-mtm | 📅 Month to Month | Month-by-month sales comparison | no match (daily windows are 7-60 days: planning-daily.ts:4) | missing |
| tab-stock | 📦 Stock Explorer | Search stock by product, shop and size | no page; lib/live/stock-explorer-feed.ts has no route | partial |
| tab-intel | 🔎 Stock Intelligence | Stock analysis and flags | no match | missing |
| tab-size | 📏 Size & Availability | Shops missing sizes of a selling design | app/planning/page.tsx:44,1343 (Sizes view) | partial |
| tab-sellthrough | Sell-Through | Item-pack sell-through: produce, keep, discontinue | app/planning/page.tsx:93; lib/live/planning-sellthrough.ts | ported |
| tab-trends | Daily & Monthly | Daily sales against the previous period | app/planning/page.tsx:94; lib/live/planning-daily.ts:91 (no monthly) | partial |
| tab-best | Best Sellers | Top products by sales | no match | missing |
| tab-margin | Margin | Profit by division, last 12 months | no match (contribution-margin.ts is e-com only) | missing |
| tab-policies | 📜 Policies | Planning policy documents | app/policy/page.tsx:34 (company-wide) | partial |
| tab-ai | 💬 Ask AI | Ask questions about planning | app/planning/page.tsx:101 (AskPanel, dept planning) | ported |
| tab-overview | Overview (archived) | Old overview, moved to Stock Command | unknown (old mapping not verified in new code) | unknown |
| tab-birdseye | Bird's-Eye (archived) | Stock picture across all shops | unknown (stock-picture-feed.ts exists; page not traced) | unknown |
| tab-sales | Sales & Discount (archived) | Daily sales with discount percentage | app/planning/page.tsx:94 (sales only, no discount %) | partial |
| tab-contrib | Contribution (archived) | Contribution by product | no match | missing |
| tab-discount | Discounts (old, archived) | Discount analysis | unknown (superseded; not traced) | unknown |
| tab-loop | Rotation Loop (archived) | Offers against the till read per product | app/planning/page.tsx:385-406 (loop block in Prices) | partial |
| tab-merging | Distribution detail (archived) | Merge plan by shop | no match | missing |
| tab-sizesets | Size Sets (archived) | Size set reference | app/planning/page.tsx:44,1343 (missing-size list only) | partial |
| tab-newshop | New to shop (archived) | Test candidates for new shops | no match | missing |
| tab-push | Push to shops | Clearance allocation per shop | app/planning/push/page.tsx:7-8; lib/live/push-plan.ts | ported |
| tab-dead | Dead Stock (archived) | Dead stock sellable where, tiered | lib/live/planning-plan-feed.ts:664; app/planning/reports/page.tsx:138 | partial |
| tab-markdown | Markdowns (archived) | Suggested markdowns | no match | missing |
| tab-merchplan | Merch Plan (parked) | Store by sub-category by month plan | no match | missing |
| (page) planning/reports | Planning reports | Store scorecard and stock at cost | app/planning/reports/page.tsx:5 (getPlanningReports) | ported |

Summary: ported 14, partial 11, missing 9, unknown 3 (37 rows).

## 4. Outlets (`outlets/index.html`, plus `outlets/commission.html`)

Tab bar has 11 tabs. Sub-views sit under chips. Ids are the `setTab` names.

| Old tab id | Label | What it shows | New app location | Status |
|---|---|---|---|---|
| rnov | 🔴 Red Nov | Red November sale tables and shop results | app/outlets/red-november/page.tsx:10 (getRetailSale) | ported |
| shop | 🏪 My Shop | Shop sales, targets and leaderboard | app/outlets/page.tsx:11-12 (getOutlet, getOutletShop) | ported |
| reports | 📊 Reports | Hourly sales against target and KPIs | app/outlets/reports/page.tsx:9 (getOutletReport) | ported |
| cash | 💵 Cash | Daily takings, deposits and petty cash | app/outlets/cash/page.tsx:10 (getOutletCash) | ported |
| petty | 💵 Petty cash box | Petty cash top-ups and spends | app/outlets/petty/page.tsx:9 (records/petty-cash) | ported |
| walk | ✅ Daily Walk | Daily store walk checklist | app/outlets/walk/page.tsx:30 (getOutletWalk) | ported |
| audit | 📋 Stock Audit | Daily stock count | app/outlets/audit/page.tsx:11 (getOutletAudit) | ported |
| stock | 📦 Stock (group) | Stock group: inventory, find, bonus, demand | app/outlets/stock/page.tsx:19 (outlet-stock) | ported |
| inv | 📦 Inventory | Shop stock by offer and status | app/outlets/inventory/page.tsx:10 (getOutletInventory) | ported |
| find | 🔍 Find stock | Stock at other shops and the factory | app/outlets/find/page.tsx:9 (getOutletFind) | ported |
| bounty | 💰 Bonus stock | Old stock that pays extra commission | app/outlets/bonus/page.tsx:10 (getOutletBonus) | ported |
| demand | 🛒 Demand | Stock requests sent to the warehouse | app/outlets/demand/page.tsx:7 (getOutletDemand) | ported |
| transfers | 🚚 Transfers | Transfers in and out of the shop | app/outlets/transfers/page.tsx:8 (getOutletTransfers) | ported |
| sti | 🚚 In-transit | Issued transfers not yet received | app/outlets/transfers/page.tsx (in-transit split not verified) | unknown |
| closed | 📋 Closed STIs | Received transfers and quantity differences | app/outlets/transfers/page.tsx (closed split not verified) | unknown |
| moves | 🔄 Stock Moves | Suggested moves of slow stock, Karachi shops | app/retail/moves/page.tsx:6,80 (getRetailMoves) | ported |
| team | 👥 Team & Pay | Team sales against each person's target | app/outlets/team/page.tsx:8 (getOutletTeam) | ported |
| board | 🏆 Leaderboard | Outlets ranked by sales | app/outlets/page.tsx:155-160 (shop people ranking only) | partial |
| commission | 💰 Commission board | Commission tiers and payout per person | app/outlets/commission/page.tsx:7 (getCommissionV2) | ported |
| refund | 📣 Complaints | Shop customer complaints with bill lookup | app/outlets/complaints/page.tsx:8 (getOutletComplaints) | ported |
| request | 🛠 Requests | Shop requests with photo and status | app/outlets/requests/page.tsx:9 (getRetailRequests) | ported |

Summary: ported 18, partial 1, missing 0, unknown 2 (21 rows).

## 5. Marketing (`marketing/index.html`)

Old tab bar has 5 tabs. Three older sections (`sec-pulse`, `sec-approvals`, `sec-plan`) were retired on 2026-09-04 per the comment at marketing/index.html:118-119 and are not audited.

| Old tab id | Label | What it shows | New app location | Status |
|---|---|---|---|---|
| ads | Ads ↗ | Shared window on Meta ad account, spend and campaigns | app/marketing/page.tsx:95-115 (Meta spend, campaigns) | ported |
| creativeplan | 🎬 Creative plan | Creative jobs from shoot to live | app/creative/plan/page.tsx:9-10 (getCreativeWeek) | ported |
| influencers | Influencers | Influencer list and records | app/marketing/_tabs/influencers.tsx:2 (marketing-influencers) | ported |
| spend | Spend | Marketing spend entries | app/marketing/_tabs/spend.tsx:6 (saveSpendItemAction) | ported |
| policies | 📜 Policies | Marketing policy documents | app/marketing/_tabs/policies.tsx:2 (marketing-policies) | ported |

Summary: ported 5, partial 0, missing 0, unknown 0 (5 rows).

## 6. CEO War Room (`ceo/index.html`)

No tab switcher. The page is a stack of panels, listed by heading.

| Old tab id | Label | What it shows | New app location | Status |
|---|---|---|---|---|
| projPanel | 🎯 Next month: pick a tier, approve for all shops | Monthly tier approval per shop | no match | missing |
| pjLive | 📍 This month: live | Current month position | app/ceo/page.tsx:47-49 (shop sales this month) | partial |
| pjTable | 📈 Year to June 2027, every shop | Shop-by-month projection | no match | missing |
| pjAccuracy | 🔎 How close were we | Projection against actual | no match | missing |
| realplPanel | 📒 Real P&L, audited | Audited P&L and gauge | app/ceo/page.tsx:56-62 (ledger income and expense, not audited) | partial |
| (control tower) | 🛰️ Company control tower | Revenue, gross profit, COD, dead stock | app/ceo/page.tsx:47-49 (three figures only) | partial |
| (controllable) | 💰 Controllable money | Cash to recover and unlock | no match | missing |
| (retention) | 🔁 Customers & retention | Repeat customers and revenue | no match (Mergn retention is in ecom-report only) | missing |
| (cash flow) | 💵 Cash flow: will we be okay? | Cash forecast against commitments | app/ceo/page.tsx:69 (pasted bank movement, no forecast) | partial |
| (strategist) | 🧠 Think out loud | Private strategist questions | app/ceo/page.tsx:78-80 (ask action) | ported |
| (notes) | 📝 My notes & ideas | Saved notes and ideas | app/ceo/page.tsx:32,85 (ceoNotes) | ported |

Summary: ported 2, partial 4, missing 5, unknown 0 (11 rows).

## Summary by page

| Page | Ported | Partial | Missing | Unknown | Rows |
|---|---|---|---|---|---|
| Ecom | 6 | 5 | 1 | 0 | 12 |
| Finance (incl. bank, courier, reports) | 5 | 9 | 11 | 2 | 27 |
| Planning (incl. reports) | 14 | 11 | 9 | 3 | 37 |
| Outlets (incl. commission) | 18 | 1 | 0 | 2 | 21 |
| Marketing | 5 | 0 | 0 | 0 | 5 |
| CEO | 2 | 4 | 5 | 0 | 11 |

## Top 10 missing tabs, ranked by business impact

1. Finance: Treasury (cash position, supplier dues, forecast), `treasury`.
2. Finance: Receivables and payables (`wc`, `ar`, `ap`), money owed in and out.
3. CEO: Next-month tier approval for all shops (`projPanel`).
4. CEO: Controllable money, cash to recover and unlock.
5. CEO: Year-to-June projection by shop and month (`pjTable`).
6. Finance: Control cards, red-first controls with owners (`ctrl`).
7. Finance: Reconciliation of leakage and courier dues (`recon`).
8. Planning: Margin by division, last 12 months (`tab-margin`).
9. Planning: Suggested markdowns (`tab-markdown`).
10. Finance: Sales and profit per store and category (`stores`, `categories`).
