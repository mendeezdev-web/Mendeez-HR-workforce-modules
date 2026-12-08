# MENDEEZ dashboards: project context for AI assistants

Feed this file to Claude (or any assistant) before asking for work on the migration.
Status key: **[V]** verified by a command or file read on 2026-12-05 (refreshed that day; earlier snapshot 2026-12-04). **[KB]** taken from the old knowledge base (not re-verified). **[U]** unverified or unknown.

Never paste secret values into this file or into chat. Secret names only.

---

## 1. What the business is

MENDEEZ is a retail fashion brand with about 9 shops, an e-commerce store on Shopify, and a factory. The dashboards serve the CEO (Ata, the only super admin), finance, planning, production, warehouse, e-commerce ops, marketing, HR, and each shop manager. [KB]

Business rules that every change must respect [KB section 6]:
- PKT (UTC+5) everywhere.
- Sales include 18% GST unless a P&L or balance sheet says otherwise. Profit and margin are ex-GST.
- Missing data is shown as blank plus a flag. Never estimate.
- Publish gate: "stale beats wrong" (`tools/check_data_contracts.mjs` in the old repo).
- Cost, margin, pay, rent and authority limits are never sent to shop-manager sessions.
- A shop login sees only its own store. A regional manager sees only its territory.

---

## 2. The two repositories

### 2a. Old repo: `finance-dashboard` (read-only reference)
Path: `c:\Users\HM LAPTOP\Desktop\mendeez dashboard\finance-dashboard`
Git repo with `.github` workflows and `.vercel`. [V]

- `data/*.json`: 135 feed files, built by refresh scripts. [V]
- `data/app/*.json`: about 110 user-entered or config files, plus `data/app/courier_recon/`, `data/app/self_audit/`, `data/app/photo_walks/` subfolders. [V]
- `data/app/tech/system_knowledge.md`: the handover knowledge base (935 lines). Sections 1, 2, 5, 6 are the important ones. [V]
- `tools/`: about 230 scripts. `refresh_*.ps1` build feeds from GTech SQL. `build_*.mjs` build derived feeds. `check_*.mjs` are guards. `cf_*.ps1` manage Cloudflare Access. [V]
- `api/_lib/`: about 25 modules, including `github.js` (writes JSON to git), `roles.js`, `dashboards.js`, `shopify.js`, `whatsapp.js`. [V]
- Access model: Cloudflare Access (email one-time PIN), a bouncer Worker (`tools/access_worker/worker.js`) that authorises each `/data/*` file, `api/_lib/roles.js`, `api/_lib/dashboards.js`, and `middleware.js` server-only lists. [KB 5.1]

**How the old system runs** [KB 4.1, V for file names]:
- GitHub Actions `nightly-refresh.yml` runs `refresh_all.ps1` at 06:00 PKT, dispatched by a Vercel cron.
- GitHub Actions `intraday-sales.yml` runs at 12:10, 15:10, 18:10, 21:10 PKT.
- Ata's laptop runs `tools/local_refresh.ps1` at 12, 15, 18, 20, 22 PKT (Windows scheduled task).
- `ads-daily.yml` runs daily at 11:00 PKT.
- Results are committed to git. The Vercel site serves them as static files.

### 2b. New app: `mendeez-live` (this folder)
Path: `c:\Users\HM LAPTOP\Desktop\mendeez dashboard\mendeez-live`
Git repo, last commit `fb75add Finance: audited P&L by month, file upload and monthly inputs form`, pushed to origin main on 2026-12-05. [V]
**Uncommitted work (2026-12-05):** the monthly performance report for marketing (`app/marketing/_tabs/monthly.tsx`, `lib/live/marketing-monthly.ts`, `lib/marketing/monthly-*.ts`, `lib/actions/marketing-monthly.ts`, and a change to `app/marketing/page.tsx`). Not committed yet. `PROJECT_CONTEXT.md` is untracked and must not be committed. [V]

Stack [V from package.json]:
- Next.js 16.4.6 (App Router, Turbopack), React 19.3.1, TypeScript.
- `mssql` 11 for GTech SQL Server.
- `@supabase`-style REST access is hand-written in `lib/api/supabase.ts` (no client library used for the service path).
- Vitest 3 for tests (`lib/access.test.ts` and others).
- Env var names only (in `.env.local`): `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `SUPABASE_PUBLISHABLE_KEY`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `GTECH_API_KEY`, `GTECH_API_BASE`, `GITHUB_PAT`, `GITHUB_REPO`, `GITHUB_BRANCH`, `SHOPIFY_API_KEY`, `WHATSAPP_*`, `GEMINI_API_KEY`, `R2_*`, `BLOB_*`, `AUTH_SECRET`, `CRON_SECRET`, `ORIGIN_SECRET`, `POSTEX_API_TOKEN`, `META_AD_ACCOUNT_ID`, `NTFY_TOPIC`, `LOGIN_EMAIL`, `LOGIN_PASSWORD`. [V]

**Secret incident:** during this session a shell command printed one line of `.env.local` to the output, including a secret value. Treat that key as exposed and rotate it. The `ANTHROPIC_API_KEY` line is the one. [V]

---

## 3. What is in mendeez-live today

### 3a. Pages and routes [V]
About 120 `page.tsx` files, one per dashboard area:
`app/` contains: `access`, `admin-desk`, `aisha`, `app`, `approvals`, `audit`, `ceo`, `config`, `consultant`, `creative` (+ `looks`, `plan`), `customers`, `ecom`, `ecom-ops` (+ `catalog`, `intake`, `uploader`), `ecom-report`, `finance` (+ `bank`, `card`, `courier`, `reports`), `hr`, `login`, `marketing`, `outlets` (+ 15 subpages: audit, bonus, cash, commission, complaints, demand, find, inventory, red-november, reports, requests, stock, team, transfers, walk), `planning` (+ reports), `policy`, `production` (+ reports), `retail` (+ audit, customers, discount, month, moves, ops, reports, requests, roster, sale, staff, stock, visits), `tasks`, `warehouse` (+ air, inbox, merges, policies, reports, transport).

Route handlers (`route.ts`) [V]:
- `app/api/whatsapp/webhook/route.ts`
- `app/finance/reports/export/route.ts`
- `app/outlets/commission/export/route.ts`
- `app/retail/audit/variances/route.ts`
- `app/retail/requests/export/route.ts`
- `app/retail/visits/maintenance/route.ts`
- `app/warehouse/merges/export/route.ts`

### 3b. Server actions [V]
About 30 modules in `lib/actions/`: `access`, `admin-desk`, `aisha`, `approvals`, `bank`, `card`, `catalog`, `ceo`, `config`, `courier`, `creative-plan`, `ecom-ops`, `ecom-report`, `finance`, `login`, `looks`, `marketing`, `outlets`, `policy`, `production`, `requests`, `roster`, `self-audit`, `shop-cash`, `tasks`, and others.

### 3c. Data access layers [V]
- **`lib/api/gtech.ts`**: `getPool`, `gtechBatch`. The Next server reads GTech SQL Server directly, per request, with caching. [V]
- **`lib/services/cache.ts`**: `cached()` with `SERVE_STALE`. [V]
- **`lib/live/*.ts`**: about 150 modules. Each builds a feed on the server, usually from GTech, sometimes from Supabase. Examples: `retail-daily.ts` (540-day window, 5-minute cache, per-day × store and per-day × salesperson × store), `outlet-*.ts`, `planning-*.ts`, `production-*.ts`, `ecom-*.ts`, `warehouse-*.ts`, `marketing-*.ts`, `creative-*.ts`, `rto-builder.ts`. [V]
- **`lib/api/supabase.ts`**: server-only, uses the service key (bypasses RLS). Pages through results 1000 rows at a time. It has a warning comment not to import it from client code and not to use `NEXT_PUBLIC_`. [V]
- **Auth:** `lib/access.ts`, `lib/access-roles.ts`, `lib/access-store.ts`, `lib/actions/login.ts`, `lib/services/email-code.ts`, `lib/session.ts` (`requireUser`). Users are in table `app_users` (columns: `email, full_name, role, shop_code, active, updated_by, updated_at`). [V]

### 3d. Supabase project [V]
Project ref: `vmdyvogsxvbfkfazaaiq` (host `vmdyvogsxvbfkfazaaiq.supabase.co`).

Tables exposed through the REST API in schema `public`: **44 tables**, all prefixed `app_`. Full list:
`app_approvals, app_bank_accounts, app_bank_lines, app_card_answers, app_card_rows, app_card_seen, app_card_uploads, app_ceo_notes, app_complaints, app_config, app_courier_rows, app_creative_history, app_creative_job_ads, app_creative_job_formats, app_creative_job_links, app_creative_job_notes, app_creative_jobs, app_creative_settings, app_creative_weeks, app_looks, app_demands, app_desk_items, app_ecom_issues, app_ecom_outcomes, app_finance_inputs, app_influencer_posts, app_influencers, app_messages, app_outlet_targets, app_po_decisions, app_policy_changes, app_policy_edits, app_publish_log, app_roster_months, app_self_audit_docs, app_shop_cash_entries, app_shop_requests, app_spend_items, app_tasks, app_transport_trips, app_upload_batches, app_upload_product_sizes, app_upload_products, app_users`.

Row counts (service key, 2026-12-05) [V]:
- Tables with rows (9): `app_shop_cash_entries` 3107, `app_config` 42, `app_self_audit_docs` 27, `app_users` 34, `app_demands` 5, `app_shop_requests` 4, `app_roster_months` 3, `app_transport_trips` 1, `app_creative_settings` 1.
- The other 35 tables: **0 rows**, including `app_finance_inputs` (no monthly inputs typed yet) and `app_ceo_notes`.
- `app_config` now holds `finance_pl_audited` (64 rows read back, imported 2026-12-05).

Anon (publishable key) reads [V]: every table returned HTTP 200 with 0 visible rows. This is consistent with RLS being on with no permissive policy, but it is **not proof**, because the tables are empty. A non-empty table is the real test.

Migrations in `supabase/migrations/` [V]:
- `0002_shop_requests.sql`: `app_shop_requests` (`id, store_code, status, doc jsonb, updated_at`). The comment says RLS is "left as it is" and the table is server-only. This conflicts with the RLS rule.
- `0003_cash_and_transport.sql`: `app_shop_cash_entries`, `app_transport_trips`.
- `0004_roster.sql`: `app_roster_months (month text pk, doc jsonb, updated_at)`. Comment says the commission calculator and outlet reports read these rows.
- `0005_self_audit.sql`: `app_self_audit_docs`.
- There is no `0001`. Numbering starts at 0002.

Import scripts in `scripts/` [V]: `import-cash-and-transport.mjs`, `import-roster.mjs`, `import-self-audit.mjs`, `import-shop-requests.mjs`.

The `supabase/` folder has no config and no `.temp`. The Supabase CLI is **not installed** on this machine. [V]

Not verified (no DB password or Management token available): schemas beyond `public`, RLS status per table, policies, functions, triggers, pg_cron jobs, Realtime publications, storage buckets, and Supabase advisors. [U]

---

## 4. How data flows today

There are **three** flows, running side by side.

**Flow A: old JSON pipeline (still the main source for most pages)** [KB 4.1, V for files]
```
GTech SQL Server (Mandees2021, read-only 'bi' login)
  + Shopify Admin API + Meta + Google Ads sheet + PostEx + GTech GL REST API
        |
        v
finance-dashboard/tools/refresh_*.ps1 and build_*.mjs   (GitHub Actions cron, laptop tasks)
        |
        v
finance-dashboard/data/*.json  (committed to git)
        |
        v
Vercel static site + bouncer Worker (per-file access)
```
User-entered state:
```
Browser form -> api/_lib/github.js -> commit to data/app/*.json in git -> site reads it on next refresh
```

**Flow B: direct live reads in mendeez-live (Next server)** [V]
```
Browser -> Next server component / route handler
        -> lib/live/*.ts -> lib/api/gtech.ts (mssql, per request, cached 5 min for retail-daily)
        -> lib/api/supabase.ts (service key, for app_* tables)
        -> Shopify / Meta / other APIs (some pages) [U which]
```
This flow reads GTech directly from the app server. It does not go through Supabase for sales.

**Flow C: Supabase app_* tables (partly built)** [V]
```
Server action (lib/actions/*.ts) -> lib/api/supabase.ts (service key) -> app_* table
Page -> supabaseSelectAll(table) -> rows
```
Only a handful of tables have any data. Most pages still use Flow A or B.

**Write paths** [V partly]:
- Old: `api/_lib/github.js` commits JSON to the old repo.
- New: server actions write to `app_*` via the service key.
- Both paths currently coexist. There is no sync between them. [U whether any page writes to both]

---

## 5. Target architecture (what the migration is heading to)

From the migration brief:
1. **Ingestion:** Node workers (`mssql`) pull GTech incrementally with watermarks every 15 min. Shopify webhooks go to a Next route handler (HMAC). Meta and Google run daily. GL daily or weekly. Every load goes raw → staging → validated swap in one transaction.
2. **Storage:** Supabase Postgres with schemas `raw`, `core`, `private` (sensitive), `audit`. Transitional table `feeds(name text pk, payload jsonb, generated_at timestamptz)`.
3. **Logic:** SQL views and materialised views refreshed by pg_cron after each sync. Heavy engines (planning movement plan, commission close) remain scheduled jobs that write tables.
4. **App:** server components read with the user's session (RLS applies). Server actions validate with zod and write. Supabase Realtime on live boards (shop cash, e-com ops, tasks, demands). `revalidateTag()` after each sync.
5. **Auth:** Supabase Auth email OTP, with `profiles(user_id, email, role, department, store_code, territory)` mirroring `roles.js` and `dashboards.js`.

Phases (stop for approval after each):
- **0** Audit (`MIGRATION_AUDIT.md`). Change nothing.
- **1** Fix P0 security. RLS on every table. Create `private`, `profiles`, `audit` schemas and an audit trigger.
- **2** Transitional `feeds` table. Old scripts upsert feeds into it. Next reads from it. Contract checks run before upsert.
- **3** User-entered data into normalised tables with `version`, audit, server actions, and Realtime, in this order: (a) Ata's configs, (b) tasks, (c) shop cash, (d) roster overrides, (e) approvals and demands, (f) bank book and admin expenses. One importer per file, with row counts proven equal to source.
- **4** Incremental GTech sync (Node, Ubuntu), sales first. `retail_daily` becomes a view. Run in parallel with the old feed. Parity script. Switch readers only after 7 consecutive days match within max(0.3%, Rs 2,000) per shop.
- **5** Stock, transfers, e-com orders. Shopify webhooks. Then Meta, Google, GL.
- **6** Heavy engines (planning, commission) write tables. Stop committing migrated feeds to git. List retired files.

Hard rules: never print or commit secrets; RLS on for every exposed table with explicit policies; cost, margin, pay, rent and thresholds only in schema `private`; every user-writable table has `version int` and an audit trigger; `timestamptz` with one shared PKT helper; never estimate; keep old JSON shape on any replacement API; no destructive migration without approval.

---

## 6. Where we are against the target

| Area | Status | Evidence |
|---|---|---|
| Phase 0 audit | **Not started.** `MIGRATION_AUDIT.md` does not exist yet. | [V] |
| Coverage matrix (old file → new reader/writer) | **Partially generated, then interrupted.** A partial `matrix.tsv` may exist in `%TEMP%\mig_audit`. Not reliable. | [V] |
| RLS | **Unknown.** Anon reads of empty tables return 0. The 0002 migration comment says RLS is left as it is. Old knowledge base says Supabase SEC-18 (RLS off or permissive) is open. | [V] + [KB 5.2] |
| Schemas `private`, `audit`, `raw`, `core` | **Not created.** Only `public` is exposed. | [V] for `public`; others [U] |
| `profiles` table | **Not created.** Users are in `app_users`. | [V] |
| `feeds` table | **Not created.** | [V] (not in PostgREST list) |
| Audit trigger / `version` columns | **Not present** on any `app_*` table in the migrations. | [V] |
| Supabase Realtime | **Not configured.** [U] | |
| pg_cron | **Not configured.** [U] | |
| Node GTech sync worker | **Not built.** The Next app reads GTech per request instead. | [V] |
| Shopify webhooks | **Not built.** Shopify data comes from the old pipeline. | [V] (no webhook route besides WhatsApp) |
| User-entered data migrated | **Partly.** 9 of 44 app tables hold rows (see 3d). 35 are still empty. | [V] |
| Importers | `scripts/import-config.mjs` ran (`--write`, Wave 1 plus `finance_pl_audited`, read back). Tables with rows show the other importers have run, but each has not been reconciled to its source count. | [V] |
| Parity checks old vs new | **None run.** | [V] |
| Access tests (4 roles) | **Not run.** | [V] |
| Built this round (2026-12-04 to 12-05) | Bounty plan (`/planning/bounty`, fa7d4ad) and push to shops (`/planning/push`, a34f703): built, unit tests pass, not browser-tested. Finance P&L (`/finance/pl`, `/finance/pl/import`, `/finance/pl/inputs`): committed fb75add, not browser-tested. Marketing Pulse and briefing (9e6d1e6). Marketing monthly report: built and type-checked, uncommitted; the live Shopify daily feed sums November 2026 (2573 orders, Rs 9,991,397, AOV Rs 3,883); the model call not yet run. | [V] |
| Not built | Monthly ad-health audit (old `api/cron/ad-health-audit.js`): needs Meta data (`META_ACCESS_TOKEN` is not set) and writes into the drafts and creative pipeline, a design choice still open. Phase 5 photo storage: Blob or R2 still open. | [V] |
| `next build`, type check, tests | **Not run in this session.** | [V] |
| Playwright smoke test | **Not built.** | [V] |

---

## 7. Gaps and risks (ranked)

**P0: security and data loss**
1. **Secret printed in session output.** An Anthropic API key was printed. Rotate it, and rotate the other exposed items listed in the old knowledge base section 5.3 (PostEx token, Gemini key, WhatsApp app secret, Kimi key, Mergn password, GTech password in notes).
2. **RLS status unproven** on 44 tables. Migrations 0002 to 0005 explicitly skip RLS. Need the DB connection string or Supabase MCP to check `pg_tables` and `pg_policies` and run the advisors.
3. **Service key used on the server for every `app_*` read and write.** That bypasses RLS. Acceptable only while no table is exposed to the browser, which needs to be verified.
4. **Customer phone CSV committed to git** (`data/sms_audiences/master_audience.csv`, about 140k phones). Staff phone numbers in 4 Aisha files. [KB 5.4]
5. **Old `/ecom` tool** has client-side keys and an open Supabase project (separate project, not this one). [KB 3.3, 5.2]
6. **Cloudflare account compromise history.** Phishing Workers planted in 2025 and 2026, and a nightly tripwire that alerted for a week without anyone reading it. 2FA and token rotation are Ata-only. [KB 5.2]
7. **Origin bypass.** The Vercel origin can serve content without Cloudflare controls. Still open on 11-18. [KB 5.2]
8. **Static data exposure.** Some `/data/*.json` feeds are still readable by any root login (for example `retail_daily`, `outlets.json`). [KB 5.2]
9. **No `private` schema.** Cost, margin, pay and authority limits are in the JSON and in server code, not in a locked schema. [KB 5.5]

**P1: wrong numbers**
10. **Two sources of truth** for the same numbers: the old JSON pipeline and the live GTech reads in `lib/live`. The knowledge base says about 45 refresh scripts each run their own sales SQL, which is why dashboards disagree. [KB 2.0]
11. **GST basis is inconsistent.** GL revenue is net of GST, but the audited P&L was thought ex-GST at about 85% confidence. Older audited months include GST, newer months exclude it. [KB 2.0, 6]
12. **Margin definitions differ** by design: GTech live about 65–69% (before overhead) vs audited about 53–57%. Retail margin on a GST-inclusive denominator reads 70.6% instead of 65.3%. [KB 2.0]
13. **GiftKarte gift-card bills** are counted in finance and excluded from retail, targets and commission. About Rs 24k a month gap. [KB 2.0]
14. **GTech dates are data-entry dates**, not order dates. Sunday reads 0. Watermark sync on these columns can miss late edits. The data is 5–10% wrong or mis-entered. [KB 2.0, 2.7]
15. **Hardcoded fallbacks** in finance code: 69% gross margin and 0.056 net-GST ratio, awaiting confirmation. [KB 2.0]
16. **Timing mismatch**: finance-extended, trends and CEO feeds refresh only at 06:00, others hourly. Three different "9 Oct" totals were found on 10-10. [KB 2.0]

**P2: missing coverage**
17. **Most app tables still empty.** 35 of 44 are empty. The importers for them are not run, or they have no source file.
18. **No `feeds` table** and no transitional path. The old JSON stays in git.
19. **No Node worker, no webhooks, no watermark sync, no pg_cron, no Realtime, no `revalidateTag`.** All are target-phase items.
20. **Auth is not migrated.** Still the old access model (Cloudflare + `roles.js` + `app_users`). Target is Supabase Auth OTP and `profiles`.
21. **Architecture deviation**: Next reads GTech directly per request. The target has an ingestion worker. Needs deciding whether the direct reads stay or move behind the worker.
22. **No tests in the migration path.** Vitest exists but no RLS tests, no parity script, no Playwright.
23. **Uncommitted work** in mendeez-live: only the marketing monthly report (see 2b). Commit or stash it before the next migration commit.
24. **Old repo not committed as a whole** in this workspace (`finance-dashboard` is a git repo; its state was not checked in this session). [U]

**P3: cleanup**
25. **Migration numbering starts at 0002.** Add a `0001` placeholder or renumber, with approval.
26. **About 230 old tools and many `_test_*` and `diag_*` scripts** in the old repo. Retire after migration.
27. **Two `package-lock.json` files** and two `tsc-*.txt` outputs in the workspace root. Cleanup.
28. **Old repo has a `_archive` folder** and a `.claude` folder. Left alone.

---

## 8. Open questions (answers unlock next steps)

1. Can you provide the Supabase DB connection string (or a Supabase access token for the Management API) so the audit can read RLS, policies, advisors and schemas? Without it, Phase 0 cannot be completed.
2. Should the direct GTech reads in `lib/live` stay as they are, or move behind the Node worker? This changes Phase 4.
3. Resolved 2026-12-05: everything up to the monthly report is committed and pushed. The monthly report is still uncommitted, awaiting your go-ahead.
4. Has the Anthropic key been rotated yet?
5. Who besides Ata can approve destructive migration steps? (The brief requires approval.)

---

## 9. How to use this file with an assistant

- Start with sections 1, 2 and 9.
- For the migration brief, use section 5 and the phase order.
- Before any change, ask the assistant to confirm the current state with a real command, because section 3d counts and section 6 are a snapshot from 2026-12-04.
- Tell the assistant not to print values from `.env.local` or `.env*` files. Names only.
- Tell the assistant the old repo's knowledge base is `finance-dashboard/data/app/tech/system_knowledge.md`, and that the code wins where it disagrees with it.
