# Build plan: closing the gaps in mendeez-live

Status: DRAFT, awaiting approval of Phase 0.
Based on: feature-level comparison with finance-dashboard (old app) and a row count of the `app_*` tables on 2026-12-04.

## Current state (verified 2026-12-04)

Row counts from the Supabase REST API (service key, `count=exact`):

| Table | Rows |
|---|---|
| `app_users` | 33 |
| `app_config` | 28 |
| `app_creative_settings` | 1 |
| The other 41 `app_*` tables | 0 |

This matches the snapshot in PROJECT_CONTEXT section 3d. Nothing has been imported into the new tables since then.

## Stack used by this plan

- Next 16 App Router, server components, server actions in `lib/actions/`
- Feed builders in `lib/live/`
- Service-key REST access in `lib/api/supabase.ts` (server-only)
- GTech reads in `lib/api/gtech.ts`
- Auth via `requireUser` in `lib/session.ts`
- Migrations in `supabase/migrations/` (no CLI installed; see Phase 0)

## Rules every phase must follow

- Stop for approval at the end of each phase.
- RLS on every exposed table, with explicit policies.
- Cost, margin, pay, rent and authority limits only in schema `private`.
- Every user-writable table has `version int` and an audit trigger.
- `timestamptz` with the shared PKT helper.
- Never estimate missing data. Show it blank with a flag.
- No destructive migration without approval.
- Never print or commit secrets.

## Phase 0: Preconditions (blocking)

1. **Rotate the exposed secrets** in PROJECT_CONTEXT section 7, starting with the Anthropic key.
   - The key was printed again during this session: a `source .env.local` attempt echoed the `ANTHROPIC_API_KEY` line into the output. Treat it as exposed. Rotate it.
   - Add a guard so env files are never sourced or printed in shell commands.
2. **Decide on the 19 uncommitted changes** in mendeez-live: commit, stash, or confirm they are in progress.
3. **Get a way to run migrations.** Supply a DB connection string or install the Supabase CLI. Without either, each table needs a manual SQL-editor step.
4. **Per-page tab audit** of the large old pages (`ecom`, `finance`, `planning`, `outlets`, `marketing`, `ceo`). Turns the route-level gap list into a tab-level checklist. Output: `docs/TAB_AUDIT.md`.

## Phase 1: Access and roles

- Add territory scoping (South RM, Central RM) and ASM scoping in `lib/access.ts` and `lib/access-roles.ts`.
- Port the 19-person directory from `finance-dashboard/api/_lib/roles.js` into `app_users`, adding `territory` and `department` columns.
- Extend `lib/access.test.ts`: one test per role for screens visible and rows returned.
- **Gate:** four-role access tests pass, plus the new territory tests.

## Phase 2: Screens with no route

| Screen | Build with | Notes |
|---|---|---|
| Ask-AI assistant | Shared `lib/ai/` module, one server action, one `<AskPanel>` component | Used by CEO, Finance, Planning. Needs the rotated key, so after Phase 0. |
| Planning bounty plan and push plan | New tabs under `app/planning/` | Port logic from `lib/bountyplan.js` and `lib/pushplan.js` into `lib/live/planning-*.ts`. Writes to new `app_` tables. |
| Finance P&L and balance sheet | `app/finance/pl/` reading `app_finance_inputs` and GTech | Ex-GST. Cost and margin fields go in `private`. |
| Photo walks (full) | Upload route and digest on top of `outlets/walk` | See Phase 5. |

## Phase 3: User-entered data (importers)

One importer per file, with row counts checked against the source.

- **Wave 1, configs and targets:** `ecom_targets`, `segment_targets`, `bestsellers_target`, `target_allocations`, `targets_committed`, `ads_policy`, `buy_policy`, `audit_desk_config`. Use `app_config` or new tables with `version`.
- **Wave 2, money (schema `private`):** `petty_cash`, `rm_pay`, `treasury`, `transport_rates`, `transport_bills`, `giftkarte_settlements`, `cost_overrides`. Server-only access. **Needs Ata's approval** (pay data).
- **Wave 3, CEO and Aisha:** `ceo_decisions`, `ata_reminders`, `followups`, `questions`, `control_reviews`, `morning_brief`, `aisha_*`. Reuse `app_messages` and `app_ceo_notes` where they fit.
- **Wave 4, ops:** `store_space`, `stockout_memory`, `sms_sends`, `dev_requests`, `recordings`, `bounty_plan`.

Existing tables that already map to old files (from the migrations): `app_shop_cash_entries` (shop cash), `app_transport_trips` (transport), `app_roster_months` (roster), `app_self_audit_docs` (self audit), `app_shop_requests` (shop requests). These have 0 rows and need their importers run (Phase 3 gate).

## Phase 4: Automation (scheduled jobs)

Old app: 13 Vercel cron jobs. Replace with route handlers under `app/api/cron/<name>/route.ts`, each checking `CRON_SECRET`, plus `vercel.json` entries.

Jobs to port: morning briefing, health check, monthly performance, 15th projection, month promotion, photo-walk digest, photo-walk reanalysis, ad health audit, metrics sync.

Check first whether the daily, intraday and ads triggers are still needed, since live reads may replace them.

Notifications: `NTFY_TOPIC` or WhatsApp via `lib/api/whatsapp.ts`.

## Phase 5: Uploads and photos

- Choose one storage backend. Env names exist for both R2 (`R2_*`) and Blob (`BLOB_*`). **Needs Ata's decision.**
- One upload route handler with a size limit and content-type check. Store the object key in `app_` tables, never the file.
- Photo-walk tables: pins, defects, digest (from `data/app/photo_walk_*`).

## Phase 6: Verification

- Vitest for each new `lib/live` and `lib/actions` module.
- Parity script: new feed output against old JSON for the same date, within the brief's tolerances.
- Playwright smoke test per role.
- `next build`, type check and tests at the end of every phase. Report the output.

## Suggested order

Phase 0, then Phase 1, then Phase 3 Wave 1, then the assistant, then Phase 4, then the planning and P&L screens, then Phase 5, then Phase 3 Waves 2 to 4.

## Open questions

1. Ask-AI provider for Ata: Anthropic or Gemini? Both keys are configured.
2. Old `api/push`: browser push or WhatsApp? Not confirmed.
3. Storage for uploads: R2 or Blob?
4. Who approves Wave 2 (pay and cost data)?

## Status (2026-12-07)

**Built and in git** (last push `62df018`):
- Phase 1 access: roles, outlet and territory scope (`lib/access-roles.ts`, `lib/access-scope.ts`, `lib/access.ts`). Migration `0006` applied.
- Phase 2 planning: stock request form and demand book. Bounty plan (`/planning/bounty`, `fa7d4ad`) and push to shops (`/planning/push`, `a34f703`).
- Phase 2 projection: engine parity 406 values, 0 mismatches. The nightly job and the 15th-of-month freeze are written, not scheduled.
- Phase 2 CEO targets: approval with compare-and-set writes, plan withdrawal (`bfa5471`), decision history import (12 records).
- Phase 2 Ask-AI for Finance and Planning (`lib/live/assistant.ts`, `components/ask-panel.tsx`). Default model `claude-sonnet-5-5` (`2ce4db2`).
- Phase 2 Finance P&L (`fb75add`): ledger P&L, monthly inputs form, audited P&L by month from Shoaib's file, file upload with a check before it replaces the stored copy, and a monthly inputs page.
- Phase 3 Wave 1 configs in `app_config`. Wave 3 and 4 imports done (`scripts/import-ops.mjs`, 10 tables). Audited P&L imported as `finance_pl_audited` (64 rows).
- Phase 3 warehouse transport (`6bea141`): trip log, rate card, and bill entry with the check against trips.
- Background jobs replaced by live reads (no scheduler needed): the projection is computed on /ceo/targets (cached 30 min, served stale while it rebuilds; a cold build takes about 80 s), the 15th freeze is written once by the first computation on or after the 15th, the 15th push is a banner on /ceo, the active month is derived when read (this month if approved, else the last active one), the walk digest is built live for any day on /outlets/digest, and the morning brief has a button on /ceo. Feed-health is checked live too: a strip on /ceo and Finance Today (checked at most every 5 minutes), and one phone push per failing feed per day, claimed in app_config `feed_health_alerts` before it is sent. No weekly heartbeat: there is no job left to stop. The cron routes stay, unscheduled.
- Phase 4 automation: feed-health with a Monday heartbeat (`41805ff`), not scheduled. Projection jobs written, not scheduled. Marketing Pulse and morning briefing on demand (`9e6d1e6`). Monthly performance report on demand (`62df018`).
- Migrations `0007` to `0015` applied. `0009` superseded by `0013`, which keeps the money tables in `public` with RLS on and no policy.

**Built, not committed (2026-12-07):**
- Transport bill review: verify and mark paid (finance only; paid only after verified), dispute (with a note, warehouse or finance), edit (sends the bill back to draft; paid bills are locked). Every change is kept in the bill's history. Writes are compare-and-set, so two people cannot act on the same version. Rules in `lib/transport-rules.ts`, tests in `lib/transport-rules.bills.test.ts`.
- Fixed in the live transport feed: bill ids were read as numbers, so every bill came out as id 0. Ids are text now.

**Finance gap round, built, not committed (2026-12-07):**
- `/finance/sales`: stores and categories by period, cost at prime cost, shop margin without GST from GTech's own ex-GST line value (e-commerce margin blank: no GST split in tbl_oe_orders).
- `/finance/working-capital`: audited balance sheet, ledger control totals by group, open treasury items, GiftKarte receivable with a settlement form (`app_giftkarte_settlements`).
- `/finance/recon`: cash collected against banked per shop, 30 days (port of refresh_cashrecon.ps1).
- `/finance/controls`: control cards with review, escalate and assign forms (`app_control_reviews`, `app_tasks`). Six cards are grey (not measured here yet): rewards, voids, self audit, photo walk, outliers, PO answers.
- `/finance/questions`: register with ask, answer and withdraw forms (`app_questions`). Nothing is sent on WhatsApp.
- `/finance/definitions`, and a shared finance menu on every finance screen.
- `/finance` is now Today (the old opening screen): yesterday, month to date against last month and target, cash in shops, yesterday by shop, cash on delivery with couriers, red and amber cards. The previous overview (ledger month, bill sales, GST input form) moved to `/finance/ledger`.
- `/finance/inventory`: stock at cost and months of cover by category (30-day and 90-day cost of goods sold, 3-month policy), and stock by location.
- `finance_controls` thresholds imported to app_config (read back, matches the file).
- Checked: 414 tests pass, tsc clean, build exits 0, the four new GTech feeds ran against live data (GiftKarte matches the old feed: 66 bills, Rs 449,379). Not opened in a browser; no form has been submitted against live rows.

**Checks run on 2026-12-07:** 376 tests pass (40 files). `tsc --noEmit` is clean. `npm run build` exits 0, run after this round's edits.

**Not verified:** every page built since 2026-12-04 has been checked by unit tests and the build only. None has been opened in a browser. The bill actions have not been run against live rows. The monthly report's model call has not been run.

**Left, by kind**

Decisions needed (block the work named):
- Phase 5 photo storage: Vercel Blob or R2. Blocks photo walks and uploads.
- Money tables: built in `public` with RLS on and no policy. The plan says `private`. Owner to confirm.
- Wave 2 money data (`petty_cash`, `rm_pay`, `treasury`, `giftkarte_settlements`, `cost_overrides`): needs Ata's approval first.
- Transport page access: the page itself checks only sign-in, but the warehouse layout requires the warehouse module, so only warehouse, head_read, techmaster and the owner open it. Finance reviews bills on Finance → Transport instead. Decide whether that is the intended split.
- CEO Ask-AI: merge into the shared `AskPanel`, or keep the saved-notes version.
- Overview (Meta) tab on Marketing: gate to the marketing module, or leave open.

Blocked on data or keys:
- Monthly ad-health audit (old `api/cron/ad-health-audit.js`). Needs `META_ACCESS_TOKEN`, which is not set, and it writes into drafts and the creative pipeline, a design choice still open.
- Meta, Google, TikTok and Snapchat connections. Only the Meta token is missing; the others have no credentials.
- Running the November 2026 report. It makes one model call, so it waits for your go-ahead.

Not built:
- Retiring the old `trigger-daily`, `trigger-intraday` and `trigger-ads-daily` jobs. Decision: are live reads enough?
- Feed parity (`npm run parity`): the old app's feed files (read from finance-dashboard origin/main, never checked out) against the live feeds, for complete days. Report in `.parity/` (gitignored: sales and pay figures). First run, 7 Dec: retail daily shop and staff days since Jun 2025, Shopify e-com daily, target progress (headline and shops), November finance sales, GiftKarte and commission regions match exactly. Shop-level capture was never filled in the port (fixed). Differences left: e-com finance sales and one shop's cash (filed after the old morning run: timing), and December commission staff and managers, because the December roster was set in the old app on 3-4 Dec and mendeez-live's roster table has only Sep-Nov (data, not code).
- Roster sync (Retail → Roster → Sync from the old app): while the roster is still edited in the old app, mendeez-live reads its `data/app/roster_overrides.json` from GitHub (read-only, `GITHUB_PAT`/`GITHUB_REPO`/`GITHUB_BRANCH`), shows each month that differs (who moved, manager changes, and a warning when mendeez-live saved the month later), and copies only the ticked months. GitHub is read again on save and a month is saved only if it still matches the preview. Head-office logins only. The old app is not changed.
- Projection inputs are read in parallel: cold projection 15 s (was 80 s, then 25 s), same numbers. Target progress itself takes 0.3 s; the earlier 24 s was the GTech connection and queueing.
- Cold loads: the Shopify order pull pages 8 whole-day ranges, 4 at a time, instead of one long range (Shopify reads created_at by shop date and treats "<D" as including D, so ranges end with "<="; their counts add up to Shopify's ordersCount exactly). The Pulse, projection, feed check, morning brief and monthly report read daily totals only (getEcomDaily) and no longer wait for the line-item pass. Cold times: Shopify snapshot 96 s to 17 s, feed check 105 s to 10 s, projection 80 s to 25 s (most of the rest is target progress, about 24 s). The GTech SQL itself is fast (0.1 to 4 s a query, about 8 s to connect).
- Pulse channel mix: orders and revenue by Shopify order source (online store, draft orders, POS, app channels) over the 7 complete days ending yesterday, from the same order pull as the e-com snapshot. Live check 30 Nov to 6 Dec: 531 orders, Rs 1,866,704, equal to the daily feed; online store 99.4% of revenue. Referring channel (social, search) stays on the e-com report.
- Finance → Transport: bill totals by month and transporter (billed, payable after the trip check, waiting, owed, paid, logged trip charges), the month's bills with the line check, and the review forms. Mark paid now records the payment (date, amount, bank reference), and each paid bill is looked for in the pasted bank statements (same amount, 3 days before to 10 after). Bills paid before this have no recorded amount and are shown as such, not estimated. No bills were entered yet at build time.
- Access matrix in Vitest (`lib/access-matrix.test.ts`): every role against every screen, head office and shop-locked, the redirect each refused login gets, and a scan that every page, route handler and server action reaches a guard. It checks the rules, not rendered pages. Still to do: a browser smoke test per role (needs Playwright and a decision on test logins: dedicated smoke accounts are preferred over signing sessions for real people), and parity scripts for migrated feeds (Phase 6).
- A live end-to-end run of the stock request search against GTech. (Feed-health ran live: both feeds fresh.) (The projection ran live: Jan 2027 rec Rs 17.73M.)

Operations:
- Hosting: the host is not confirmed. Env vars to set there: `SUPABASE_*`, `GTECH_*`, `SHOPIFY_API_KEY`, `ANTHROPIC_API_KEY`, `AUTH_SECRET`, `LOGIN_*`, `CRON_SECRET`, `NTFY_TOPIC`. `CRON_SECRET` and `NTFY_TOPIC` are missing from `.env.example`.
- Key rotation is deferred by the owner until the build is finished. The Anthropic key was printed in session output, so rotate it first.
