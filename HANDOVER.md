# Mendeez dashboard: handover

For the person who looks after this app next. Last checked against the code on 29 December 2026.

`lib/handover.test.ts` fails when a module, a scheduled job or a setting is missing here, so keep this file with the code.
"**To fill in**" marks what the code cannot tell. No password or key belongs in this file.

| | |
|---|---|
| The app | <https://dash.mendeez.com>, also <https://mendeez-dashboard-delta.vercel.app> |
| The code | GitHub `mendeezdev-web/mendeez-dashboard`, branch `main` |
| Runs on | Vercel, team `workzap`, project `mendeez-dashboard` |
| Its database | Supabase, project `vmdyvogsxvbfkfazaaiq` |
| Sales and stock | GTech SQL Server, read only |
| The old dashboard | GitHub `mendeez1/finance-dashboard`, at dashboard.mendeez.com |

## 1. If something is wrong now

| What you see | Do this first |
|---|---|
| The app broke after a push | Roll back in Vercel (section 2) |
| Figures are old on every page | Run query 1 of `scripts/sql/promote-month-check.sql`: is the rebuild job active? Then run `scripts/sql/cron-build-feeds.sql`: what does the app answer? 404 means the address in `app_config`, key `dashboard_address`, is wrong |
| "GTech did not answer" | The SQL server or its port is closed. Call the GTech owner. The app shows saved figures where it has them |
| Nobody receives a sign-in code | Brevo, Transactional logs. Then Supabase, Auth logs |
| January targets did not start | `docs/promote-month-runbook.md` |
| A record was saved wrongly | Correct it in the app. Do not restore the whole database for one record (section 6) |

## 2. Put a change live, and take it back

**Put live**

1. Work on a branch. Run `npx tsc --noEmit`, `npm test`, `npm run lint` and `npm run build`. All four must pass.
2. If the change has a new file in `supabase/migrations`, run that file in the Supabase SQL editor **before** the push. The files are numbered; run them in order. Nothing runs them by itself.
3. Merge to `main` and push. Vercel builds it and puts it live by itself. A failed build changes nothing: the old version stays.
4. Open the app and look at the page you changed.

**Take back**

1. Vercel, project `mendeez-dashboard`, Deployments. Choose the last good one, then **Instant Rollback**. It takes seconds, because nothing is built again.
2. Read what Vercel says about later pushes. After a rollback, new pushes may not go live until somebody promotes a deployment. If a push "does nothing", this is why.
3. Correct the code on `main` (`git revert <commit>`, then push), and promote that deployment.

A rollback changes the code only. It does not undo SQL, saved records, settings or Shopify changes. It also puts back the Vercel schedule of the older version.

**Settings** are in Vercel, Settings, Environment Variables. A changed setting works only after a new deployment (Deployments, Redeploy).

## 3. Who writes where

While both dashboards are in use, each record must have one home.

- **To close a module here:** put its word from the first column in `NEW_APP_READONLY_MODULES` in Vercel (several with commas) and redeploy. Its pages still open. A save is refused with "nothing was saved".
- **The switch stops people, not jobs.** A scheduled job still writes. A person's own profile, leave request and check-in, signing in, and Feedback also stay open.
- **The old dashboard has no such switch.** A comment in our code said it had one, named `FROZEN_MODULES`; it is on none of its branches. To stop saves there, block its `/api` paths or close the site.
- **Saves in the old dashboard do not reach this app.** Each side keeps its own records. `scripts/import-old` compares the two and brings over what is missing.

Tables below are in Supabase. "Setting" is a document in the table `app_config`. Old files are under `data/app` in the old repository; a blank means I found none.

| Switch word | What people save | Kept in | Old file | Also written from |
|---|---|---|---|---|
| `today` | Nothing | | | |
| `retail` | Month targets, sales staff per shop, rota | Setting `targets`; `app_roster_months` | `roster_overrides`, `target_allocations` | Targets: `outlets` and `ceo` |
| `outlets` | Stock counts, photo walks and defects, demands, shop requests, shop targets, special discounts | `app_self_audit_docs`, `app_photo_walks`, `app_photo_walk_defects`, `app_photo_walk_pins`, `app_photo_files`, `app_demands`, `app_shop_requests`; settings | `self_audit`, `photo_walks`, `photo_walk_defects`, `shop_requests` | Demands: `warehouse`. Requests: `admin-desk`. Targets: `retail`, `ceo`. Discounts: `ceo` |
| `outlets:cash` | Shop cash book, petty box, reward checks, slips. `outlets:petty` means the same. `outlets` closes this too | `app_shop_cash_entries`, `app_cash_slips` | `shop_cash_records` | Slips: stock counts, special discounts, admin expense receipts |
| `warehouse` | Answers to demands, transport trips, bills and rates | `app_demands`, `app_transport_trips`, `app_transport_bills`; setting | `transport_entries`, `transport_bills`, `transport_rates` | Demands: `outlets` |
| `production` | Complaints, purchase order decisions | `app_complaints`, `app_po_decisions` | `po_decisions` | |
| `planning` | Price plan, bounty plan, buy list and what is asked of Ata, push plan, open order answers | Settings; buying: `po_drafts` (orders and requests), `buy_policy` (the open-to-buy), `buy_send_limit` (Ata's private amount: only Ata sees it, and it is not on `/config`) | `bounty_plan`, `po_drafts`, `po_confirmations`, `buy_policy` | Ata's decisions, from the CEO page |
| `audit` | Nothing. Counts are saved under `outlets` | | `audit_desk_log` | |
| `approvals` | Approvals and purchase order sign-off | `app_approvals` | | |
| `ceo` | Ata's decision on targets, questions, brief, finance adjustments, discount reviews | Settings `targets`, `ceo_decisions`; `app_ceo_notes`, `app_finance_inputs` | `ceo_decisions` | Targets: `retail`, `outlets`. Inputs: `finance` |
| `marketing` | Influencers, spend, policy gaps, ad account connections, reports | `app_influencers`, `app_influencer_posts`, `app_spend_items`, `app_policy_changes`; settings | | |
| `performance` | Nothing | | | |
| `creative` | Jobs and calendar, looks, studio models, frames and clips, The Edit photos | `app_creative_*`, `app_studio_*`, `app_looks`, `app_edit_photos`; Supabase storage `creative-studio` | `creative_looks`, `photo_sets` | The Edit also writes to **Shopify** |
| `customers` | Nothing | | | |
| `hr` | Payroll, staff bank accounts, leave, pay items, attendance places, staff files | `app_hr_payroll`, `app_hr_bank`; settings | | Staff logins: `users` |
| `workforce` | Shifts and who is on which, the location switch, each person's agreement to location and their readings during a shift, meetings (notes, action items, recording links, transcripts read by Gemini agents), the task agents' plans (one `wf_task_plan_<email>` document a manager), the phones of the Android app that send shift location while closed (`wf_devices`, keys kept as hashes; the app is in `android/`, its signing key is outside the repository), pay status by month, evaluations, announcements, profile extras | `app_wf_pings`, `app_wf_days`, `app_wf_meetings`, `app_wf_sent`, `app_task_events` (`0034_workforce.sql`); settings `wf_settings`, `wf_profiles`, `wf_consents`, `wf_payrun_<month>`, `wf_reviews_<month>` | | Tasks: `tasks`. Alerts: `app_alerts`. The payroll file and leave stay in `hr`; nothing here changes pay |
| `admin-desk` | Admin expenses and their receipt photos, petty cash sheets, shop requests | Settings; `app_shop_requests`, `app_cash_slips` | `admin_expenses`, `shop_requests` | Posting an expense: `finance` |
| `tasks` | Tasks | `app_tasks` | `followups` | Finance control cards |
| `policy` | Policy text | `app_policy_edits` | | |
| `ecom` | Ad spend, plan notes, AED vendors, card entries | Settings | `campaign_plan_notes` | Ad budgets: `finance` |
| `ecom-ops` | Order follow-up, issues, courier files sent in, product uploader, catalogue | `app_ecom_outcomes`, `app_ecom_issues`, `app_upload_*`, `app_shopify_changes`, `app_courier_runs` | `ecom_ops_desk`, `product_batches`, `shopify_changes` | Uploader and catalogue also write to **Shopify**. Courier files: `finance` |
| `website` | The category page Ata chose for a sold-out product; the switch of the daily category order, which changes the order in Shopify while it is on | Settings `website_sold_out_picks`, `website_category_order` | | Sold-out links still run on Ata's laptop, and so does the category order until Ata switches it on here |
| `finance` | Company target a month (setting `board_plan`, Shoaib only; it changes no target or pay), bank, courier checks, costs, card sheets, treasury, audited accounts, commission close, controls, questions, tie-out reasons | `app_bank_book`, `app_bank_lines`, `app_courier_runs`, `app_cost_overrides`, `app_card_*`, `app_treasury`, `app_commission_history`, `app_control_reviews`, `app_questions`, `app_giftkarte_settlements`, `app_finance_inputs`, `app_tieout_reasons`; settings | `bank`, `courier_recon`, `courier_payments`, `card_ledger`, `control_reviews`, `giftkarte_settlements` | Inputs: `ceo` |
| `cheques` | Cheques and their photos | Settings | | |
| `access` | Who may open what, online targets, every setting on `/config` | `app_users`; `app_config` | | Through `/config` it can change the settings of **any** module |
| `users` | Staff logins, profiles, ending a session | Settings | | Staff logins: `hr` |
| `aisha` | Message flags and replies, WhatsApp switches | `app_messages`, `app_whatsapp_outbox`, `app_whatsapp_replies`; setting | `aisha_inbox`, `aisha_outbox`, `aisha_threads` | Alerts from jobs and other modules |
| `notices` | Notices on the sign-in page | `app_notices` | | |

**To close one kind of record fully, close every module that writes it.** Targets need `retail,outlets,ceo`. Demands need `outlets,warehouse`. Close `access` too while a setting must not change.

GTech is never written to, by any module.

## 4. Scheduled jobs

Supabase and Vercel count in UTC. Pakistan is 5 hours ahead, so 00:10 in Pakistan is 19:10 UTC the day before. Every job needs the header `Authorization: Bearer <CRON_SECRET>`; the same secret is in the Supabase vault as `mendeez_cron_secret`.

| Job, `/api/cron/...` | What it does | Pakistan time | UTC schedule | State |
|---|---|---|---|---|
| `build-feeds` | Rebuilds the saved figures, in tiers | 10:00 to 24:00 every 5 minutes, stock every 15; at night every hour | `*/5 5-18 * * *`, `0 19-23,0-4 * * *`, `*/15 5-18 * * *`, `7 * * * *` | **Running** from Supabase |
| `promote-month` | Starts the new month's approved targets | 00:10 | `10 19 * * *` | **Not scheduled** on 29 December 2026. Run `scripts/sql/cron-promote-month.sql` once the app version with the check is live |
| `promote-month-check` | Sends an alert when that did not happen | 00:20 | `20 19 * * *` | In `vercel.json` |
| `pwalk-digest` | Daily summary of the photo walks | 17:00 | `0 12 * * *` | At the switch-off: the old dashboard sends it too |
| `tie-out` | 12 checks, and old against new | 06:45, again 08:30 | `45 1 * * *`, `30 3 * * *` | In `cron-jobs.sql` |
| `morning-watch` | The CEO's morning brief | 08:00 | `0 3 * * *` | At the switch-off: the old dashboard sends it too |
| `projection` | Next month's projection | 02:00 | `0 21 * * *` | In `cron-jobs.sql` |
| `projection-15th` | Sends it to the CEO on the 15th | 09:00 on the 15th | `0 4 15 * *` | At the switch-off: the old dashboard sends it too |
| `feed-health` | Alert for a failed or old feed, and for a job that failed or did not run; "I am alive" every Monday morning | Every 30 minutes; again 09:00 from Vercel | `*/30 * * * *`; `0 4 * * *` | In `cron-jobs.sql` and in `vercel.json` |
| `product-list` | Day's products, to read | 18:00 | `0 13 * * *` | At the switch-off |
| `category-order` | Order of the products in each website category; does nothing until Ata switches it on | 07:40 | `40 2 * * *` | In `cron-category-order.sql`; run it when the laptop job stops |
| `workforce-reminders` | Shift, task and meeting reminders to the bell; once a day deletes old location rows | Every 15 minutes | `*/15 * * * *` | In `cron-workforce.sql`; run it after `0034_workforce.sql` and the push |
| `whatsapp-alerts` | Puts alerts in the outbox | Hourly, 09:00 to 22:00 | `0 4-17 * * *` | Not scheduled |
| `whatsapp-send` | Sends the outbox | Every 5 minutes | `*/5 * * * *` | Not scheduled; no provider yet |
| `ad-channels` | Receives TikTok and Snapchat figures; something must send them | | | Not scheduled |

Query 1 is in `scripts/sql/promote-month-check.sql`. It lists what Supabase really runs. **Run it before you add any job**, or a job may run twice.

The schedules are files in `scripts/sql/`: `cron-jobs.sql` (may run beside the old dashboard), `cron-promote-month.sql`, and `cron-jobs-after-switch-off.sql` (only when the old dashboard's jobs are off). `cron-category-order.sql` is for the website category order. `cron-workforce.sql` is for the Workforce reminders.

**The alerts.** Every run is a row in `app_job_runs` (`0032_job_runs.sql`). `feed-health` reads it and sends one push a day for each problem: a run failed (feeds: three in a row), a job is late (limits in `JOB_WATCH`, `lib/constants.ts`), or no feed build has worked for 2 hours. A job is watched from the first time a schedule calls it. To stop a job on purpose, use the line at the end of `cron-jobs.sql`, or it is reported as missing. **No message on a Monday morning means the check itself has stopped.**

The old dashboard has its own jobs in its `vercel.json`. They stop only when that project is switched off.

## 5. Outside accounts

Names only. Values are in Vercel, and in `.env.local` on a developer's computer; that file never goes into git. "Owner" is the person who can sign in and pay the bill.

| Account | Used for | Settings in Vercel | Owner |
|---|---|---|---|
| Vercel | Runs the app | `CRON_SECRET`, `AUTH_SECRET`, `TOKEN_SEAL_KEY`, `FIELD_ENCRYPTION_KEY` (our own secrets) | Salar's Gmail account; Ata has full access |
| GitHub, `mendeezdev-web` | This code | | Salar's Gmail account; Ata has full access |
| GitHub, `mendeez1` | Reads the old dashboard's files | `GITHUB_PAT`, `GITHUB_REPO`, `GITHUB_BRANCH`, `OLD_DASHBOARD_READ_TOKEN` | Ata |
| Supabase | Records, sign-in codes, files, schedules | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_KEY` | Salar's Gmail account; Ata has full access |
| Brevo | Sends the sign-in emails; set inside Supabase | | Ata |
| Cloudflare | Address `mendeez.com`; Access, if switched on | `CF_ACCESS_TEAM`, `CF_ACCESS_AUD`, `CF_ACCESS_REQUIRED` | Ata |
| GTech, SQL Server | Sales and stock | `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_ENCRYPT`, `DB_TLS_LEGACY`, `DB_TRUST_SERVER_CERT`, `GTECH_POOL_MAX` | Ata |
| GTech, ledger | Accounts | `GTECH_API_BASE`, `GTECH_API_KEY` | Ata |
| Shopify | Online orders, products | `SHOPIFY_STORE_DOMAIN`, `SHOPIFY_API_KEY` | Ata |
| PostEx | Courier | `POSTEX_API_BASE`, `POSTEX_API_TOKEN` | Ata |
| XStak | Dex courier orders | `XSTAK_TOKEN_URL`, `XSTAK_CLIENT_ID`, `XSTAK_CLIENT_SECRET`, `XSTAK_COMPANY_CODE`, `XSTAK_ORDERS_BASE`, `XSTAK_LOCATION_ID` | Ata |
| Meta | Ads, Instagram | `META_ACCESS_TOKEN`, `META_AD_ACCOUNT_ID`, `META_AD_ACCOUNT_EXCLUDE`, `META_AD_LIBRARY_TOKEN`, `INSTAGRAM_BUSINESS_ID` | Ata |
| Google | Ads, search, page speed, Gemini | `GOOGLE_ADS_DAILY_CSV`, `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_DEVELOPER_TOKEN`, `GOOGLE_ADS_LOGIN_CUSTOMER_ID`, `GOOGLE_ADS_API_VERSION`, `GSC_SITE_URL`, `GSC_SERVICE_ACCOUNT_JSON`, `PAGESPEED_API_KEY`, `GEMINI_API_KEY`, `GEMINI_MODEL` | Ata |
| TikTok, Snapchat | Ads | `TIKTOK_APP_ID`, `TIKTOK_APP_SECRET`, `SNAP_CLIENT_ID`, `SNAP_CLIENT_SECRET` | Ata |
| Supermetrics | Ad figures; its key is typed in the app | | Ata |
| Higgsfield, BytePlus | Studio video | `HIGGSFIELD_API_KEY`, `ARK_API_KEY`, `ARK_BASE_URL` | Ata |
| WhatsApp provider | Not chosen yet | `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` | None yet; the WhatsApp number is Ata's |
| ntfy | Alerts on Ata's phone, until the app's own pop-ups replace it; whoever knows the topic can read them. To stop it, remove the setting | `NTFY_TOPIC` | Ata |
| Web push (Google, Apple, Mozilla, Microsoft) | The app's own pop-ups; no account needed. A new key makes every phone turn them on again at its next visit | `ALERTS_PUSH_KEY` (our own secret) | None |

**Settings that change how the app behaves:** `NEW_APP_READONLY_MODULES` (section 3), `SHOP_WRITES_OPEN`, `SHOP_PASSWORD_UNTIL`, `BLOCK_ADMIN_PASSWORD`, `PASSWORD_OK_EMAILS`, `ADMIN_REQUIRE_KEY`, `ADMIN_SIGNIN_IPS`, `LOGIN_EMAIL`, `HR_PAY_LIMIT`, `PWALK_SHOPS`, `ACTIVITY_RETENTION_DAYS`, `STUDIO_MONTHLY_LIMIT`, `STUDIO_VIDEO_MONTHLY_USD`, `CHECKER_MODEL`, `WALK_VISION_MODEL`, `FEED_STORE`, `FEED_FORMAT`, `TIMING_LOG`, `TIMING_SLOW_MS`. `.env.example` explains some of them.

**Keep a copy of `FIELD_ENCRYPTION_KEY` in the company's password safe.** Staff bank account numbers cannot be opened without it. A new `AUTH_SECRET` signs everybody out.

The Cloudflare API token must never be in this app.

## 6. Get the database back

**Check once, now** (Supabase, Database, Backups): which plan is it, and is yesterday's backup there? Daily backups are on (Salar, 31 December 2026). The plan and point-in-time restore: to fill in.

- Free plan: Supabase keeps **no** automatic backup.
- Pro plan: one backup a day, the last 7 days.
- Point-in-Time Recovery is a paid extra, for going back to a chosen minute.

**One record is wrong or gone.** Do not restore over the live database. Settings keep their history in `app_config_history`; `/config` shows it. For another table, restore the backup to a **new project** (Backups, Restore to new project) and copy the record from there.

**The whole database is gone or damaged.**

1. Close saving: list every switch word of section 3 in `NEW_APP_READONLY_MODULES` and redeploy.
2. If the database still opens, export what is there. A restore replaces everything saved after the backup.
3. Supabase, Database, Backups: choose the last good one, Restore. The app does not work until it is finished.
4. Run query 1 to see that the jobs are there.
5. Compare: sign in, open Finance and one shop's cash book, and check the last entries with the shops.
6. Open saving again.

**What a database backup does not hold:** the studio's pictures and clips (Supabase storage, `creative-studio`), and the settings in Vercel. Cash slips and photo walk pictures **are** in the database. Sales and stock are in GTech; the app reads them again by itself.

I found no record of a practised restore. Restore to a new project once, on a quiet day, and write down how long it took.

## 7. Where to read more

- `docs/promote-month-runbook.md`: the first of a month.
- `scripts/import-old/run.mjs`: brings old records over. Without `--write` it only compares.
- `scripts/sql/security-check.sql`: is every table closed to the public key?
- `PROJECT_CONTEXT.md`: how the two dashboards were built. Written early December; the code wins where they differ.
