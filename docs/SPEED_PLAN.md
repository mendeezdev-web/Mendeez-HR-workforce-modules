# Speed plan: live pages as fast as the old dashboard

Started 2026-12-08. Goal: every page opens in under a second, with numbers at most about 5 minutes old, without
loading GTech more than it is loaded today.

Why the old dashboard felt faster: it served JSON files built on a schedule, so no page ever waited for GTech. The new
app works out each feed when a page opens, caches it in one server's memory, and reads GTech through 2 connections.

## Done

- **Shared feed cache** (`lib/services/cache.ts`, pushed as 0fa96d4). 31 feeds moved off their own 60 s caches: one
  query per feed at a time, and the last numbers are shown at once while a fresh read runs behind the page. "Today"
  feeds carry the PKT date in their key.
- **Loading screens** on the 84 pages that read live data (`components/page-loading.tsx`).

## Steps

| # | Step | Status | Needs from the owner |
|---|---|---|---|
| 1 | Refresh button in the page header: rebuilds the feeds that page read, with a cooldown | built, not yet committed | nothing |
| 2 | Measure: `[timing]` logs, list the 10 slowest feeds | to do | production logs, if available |
| 3 | Saved feeds: `app_feed_cache` table, rebuild route, Supabase Cron schedule in tiers, cold start reads the saved copy | code built, not yet committed; off until FEED_STORE=1 | run `docs/sql/feed_cache.sql`, set FEED_STORE=1, turn on Cron, give the live app address |
| 4 | Stream each block of the heaviest pages on its own (Suspense) | /retail split into 3 blocks (visits, today's board, period figures), not committed: the file also holds another person's unfinished retail changes. /ceo and /finance already stream; /planning and /production wait on one feed per tab, so there is little to split | nothing |
| 5 | "Feed schedule" check on the feed-health strip (/ceo, Finance Today) and in the daily phone alert: fails after 20 min without a saved feed in shop hours, 90 min at night; a new deploy gets a grace period | built, not committed; only active with FEED_STORE=1 | nothing |
| 6 | Later: incremental GTech copy into Postgres (migration phase 4) | later | a decision |

## Rules for every step

- The same feed code builds the numbers. Nothing a page shows changes, except how old it may be.
- Access checks (shop lock, territory, cost hidden from shop logins) keep running per person on every page.
- GTech is never asked the same thing twice at once. Rebuilds run one at a time on the 2-connection pool.
- Saves that feed into a report clear that report's copy, in memory and (step 3) in the table.

## Step 1 design: refresh button

- `cached()` remembers, per request, which feeds the page read (React `cache()` is request-scoped in server
  components), and keeps each feed's builder.
- `Shell` shows a button in the header with the age of the oldest of those feeds ("Updated 3 min ago").
- The button calls a server action: signed-in users only, known feed keys only, and a feed rebuilt in the last
  60 s is not rebuilt again (cooldown). Many clicks join one rebuild (single flight).
- The action waits up to 45 s. A longer rebuild keeps running after the reply, and the page refreshes itself when it
  is done.

## Schedule coverage (2026-12-08)

Every heavy feed that keeps a saved copy is on the schedule (`lib/cron/feed-schedule.ts`), except:
- the e-commerce board (`lib/live/ecom-board.ts`) and courier recon: being changed in other uncommitted work; add them
  once that lands;
- per-search, per-barcode and per-product lookups, and per-shop audit details: too many combinations to build ahead;
- site health: keeps a saved copy, but is not scheduled, so its outside checks run only when someone opens the page;
- the unused production-extra feeds.

Saved copies were added (freshness unchanged) to: new customers, contribution margin, RTO orders and reconciliation,
creative sources (Meta tree, new arrivals, Shopify images), GTech stock summary, site health.

## Step 3 tiers (draft)

| Tier | Feeds | Rebuilt every |
|---|---|---|
| Today | retail-today, retail-sale, outlet boards, finance today | 5 min in shop hours, hourly at night |
| Stock | stock, transfers, warehouse, in-the-air | 15–30 min |
| Slow | planning, production, purchase orders, PO accuracy | 60 min |
