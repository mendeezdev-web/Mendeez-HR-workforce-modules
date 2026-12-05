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

## Status (2026-12-05)

**Done, tested, in git (tsc, 308 tests, build pass):**
- Phase 1 access: roles, outlet and territory scope (`lib/access-roles.ts`, `lib/access-scope.ts`, `lib/access.ts`).
- Phase 1 database: `0006_app_users_scope.sql` is applied to live. Checked 2026-12-05: `territory` and `department` read without error. `territory` is already in the column list in `lib/access-store.ts`.
- Phase 3 Wave 1 keys: all five (`bestsellers_target`, `target_allocations`, `targets_committed`, `ads_policy`, `audit_desk_config`) are in `CONFIG_KEYS` and have rows in live `app_config`.
- Stock request form and the demand book (`app_demands`, moves, cancel, received).
- Projection engine: pure port of `build_projection.mjs`, parity 406 values, 0 mismatches. The nightly job and the 15th-of-month freeze are written; they are not scheduled until cutover.
- CEO sales-target approval (`/ceo/targets`): compare-and-set writes, plan withdrawal (marks the decision only; targets unchanged), decision history import (12 records).
- Feed-health cron: written, not scheduled.
- Ask-AI for Finance and Planning: `lib/live/assistant.ts`, `/api/assistant`, `components/ask-panel.tsx`. Planning now gets the full list of categories to buy and over policy, not the first 8.
- Anthropic default model: `claude-sonnet-4-5` was retired on 2026-11-30 and is replaced by `claude-sonnet-5-5` in the Ask-AI helper and the photo-walk vision code. Checked live.

**Not done or not verified:**
- Phase 0: rotate the secrets (Anthropic key, Supabase service key, access token, DB password). Deferred by the owner until the build is finished. The keys are exposed until then.
- Phase 0: `PROJECT_CONTEXT.md` is untracked and must stay out of git.
- CEO page Ask-AI is still its own feature (it saves a note history). It uses the shared Anthropic helper but not the shared `AskPanel`.
- Migrations, checked live 2026-12-05 by reading the schema: `0007` to `0014` are applied. `0009` was superseded by `0013`, which moved its six money tables to `public` as `app_*` and dropped schema `private`. `0015` (`login_sessions`, the Users tab log) was applied on 2026-12-05.
- Wave 3 and Wave 4 imports: done. `scripts/import-ops.mjs` has loaded all ten tables (`app_dev_requests`, `app_followups`, `app_questions`, `app_reminders`, `app_control_reviews`, `app_morning_briefs`, `app_stockout_memory`, `app_sms_sends`, `app_store_space`, `app_recordings`). A dry run skips each one because it already has rows.
- Phase 4: `pwalk-reanalyse` retired itself on 2026-11-07, so it is not ported. `sync-metrics` and the marketing jobs (`morning-briefing`, `monthly-performance`, `ad-health-audit`, the `trigger-*` jobs) wait on a decision about porting the marketing screens. `morning-watch`, `projection`, `projection-15th`, `promote-month`, `pwalk-digest` and `feed-health` are ported.
- Live approvals and the withdraw path have been checked through the data layer only, not through the signed-in page.
- Projection is not stored in live until the nightly job is scheduled or triggered by hand.
- Stock request search, feed-health and projection live paths have not been run against live GTech end to end.
- Phase 4 AI jobs and the wider Ask-AI work are no longer blocked by a missing key; the key is present and working. Only the rotation remains, and it is deferred.
- Phase 5 storage: the notes say photo storage is Vercel Blob, but this plan still lists R2 or Blob as open. Confirm before Phase 5 starts.
- Phase 2 planning ports: the bounty plan (`/planning/bounty`, `fa7d4ad`) and push to shops (`/planning/push`, `a34f703`) are built and in git. Their unit tests pass; neither page has been opened in a browser yet.
- Phase 4 marketing: the monthly performance report is on demand (`/marketing?view=monthly`), written for one finished month from the Shopify daily feed and stored in `app_config` (`marketing_monthly_reports`). Meta is blank for a past month. Built and type-checked 2026-12-05; uncommitted; the model call has not been run. The monthly ad-health audit is not built: it needs Meta data and writes into drafts and the creative pipeline.
- Phase 2 Finance P&L: `/finance/pl` shows the ledger P&L, a monthly inputs form (input GST, adjustment, note; `app_finance_inputs`), and the audited P&L by month from Shoaib's `finance_pl_bs.json`, stored whole in `app_config` as `finance_pl_audited` (imported 2026-12-05, 64 rows read back). Cost and margin are stored in `public` `app_*` tables with RLS on and no policy, as migration 0013 set. The plan's `private` schema is not used; the owner has not decided this, so it needs confirming.
