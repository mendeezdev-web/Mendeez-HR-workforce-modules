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

## Status (2026-12-04)

**Phase 1, code:** done and tested. `lib/access-roles.ts` has the `regional_manager` role. `lib/access-scope.ts` holds the outlet-scope rules. `lib/access.ts` has `shopScopeOf`. `lib/access-store.ts` has the `territory` field, but the column is not read yet. Tests: `lib/access.test.ts` (21) and `lib/access-scope.test.ts` (9), 30 passing.

**Phase 1, database:** `supabase/migrations/0006_app_users_scope.sql` is written, not applied. After it runs, add `territory` to `COLUMNS` in `lib/access-store.ts`.

**Migration files (not applied; run in this order):**
1. `0006_app_users_scope.sql`: `territory` and `department` on `app_users`, RLS on.
2. `0007_foundation.sql`: `audit` and `private` schemas, the audit and version triggers, the PKT helper.
3. `0008_ops_tables.sql`: 13 tables for features with no table yet (dev requests, photo walks, follow-ups, questions, reminders, control reviews, morning briefs, stock-out memory, SMS sends, store space, recordings).
4. `0009_private_money.sql`: 6 pay and cost tables in schema `private`. **Needs Ata's approval before running.** Decide first whether the server reads `private` through a direct connection or by exposing the schema.

**Corrections to the earlier plan:**
- Wave 1 needs no new tables. Those documents already live in `app_config`. Only five keys are missing (`bestsellers_target`, `target_allocations`, `targets_committed`, `ads_policy`, `audit_desk_config`), and they can be added to `CONFIG_KEYS`.
- Ask-AI is partly built: `askCeo` in `lib/live/ceo.ts` powers the CEO page. The remaining work is to generalise it for Finance and Planning.

**Not verified:** the SQL has not been run against Postgres. Syntax is by reading only.
