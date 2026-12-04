# Access port: dry run (old directory to app_users)

Status: DRY RUN. Nothing has been written to the database. Source: `finance-dashboard/api/_lib/roles.js` (19 entries).
Owner: Ata (LOGIN_EMAIL, not a row). Confirm that LOGIN_EMAIL is the `ata@mendeez.com` mailbox before the port.

## Proposed mapping

| # | Name | Email | Old role | Old dept | Proposed new role | Territory | Decision |
|---|---|---|---|---|---|---|---|
| 1 | Ata | ata@mendeez.com | CEO | all | owner (LOGIN_EMAIL, no row) | | Confirm |
| 2 | Shoaib | finance1@mendeez.com | Finance | all | `head_read` (new role) | | **Decide** |
| 3 | Hafiz | ahs_pk@hotmail.com | Finance Consultant | finance | `finance` | | Confirm; needs `retail` screen (see below) |
| 4 | Sufyan | planning@mendeez.com | Planning | planning | `planning` | | Confirm |
| 5 | Sameer | support@mendeez.com | Ecommerce | ecom | `ecom_ops` | | Confirm |
| 6 | Tabish | marketing@mendeez.com | Creative & Marketing | creative | `creative` | | Confirm (no marketing module in new role) |
| 7 | Tabish | creative@mendeez.com | Creative & Marketing (alias) | creative | `creative` | | Same person, second mailbox. Keep both rows? |
| 8 | Warehouse Manager | warehouse@mendeez.com | Warehouse | warehouse | `warehouse` | | Confirm |
| 9 | Hammad | hammad.ilyas@outlook.com | Consultant | all (full admin) | **Decide** | | Old: full admin. New has no admin role. |
| 10 | Sanaullah | sanaullah.abd@gmail.com | Director | all (full admin) | **Decide** | | Old: full admin, as Hammad. |
| 11 | Faraz | asm@mendeez.com | ASM | retail | `area_manager` | all outlets | Needs `retail` screen (see below) |
| 12 | Shahrukh | mshahrukh.sc@gmail.com | ASM | retail | `area_manager` | all outlets | Needs `retail` screen (see below) |
| 13 | Umair (South RM) | south.rm@mendeez.com | ASM | retail | `regional_manager` | south | Needs `retail` screen (see below) |
| 14 | Sheroz (Central RM) | central.rm@mendeez.com | ASM | retail | `regional_manager` | central | Needs `retail` screen (see below) |
| 15 | Fawad | production@mendeez.com | Product/Refunds | retail | `production` | | **Decide** (refund approver; retail dept?) |
| 16 | Asher | systems@mendeez.com | Systems Coordinator | all | `head_read` | | Old: all except CEO room and Aisha |
| 17 | Salar | techmaster@mendeez.com | Tech & AI | all | `techmaster` | | Confirm |
| 18 | Wahid | audit.manager@siddiqsons.com.pk | Audit Manager | all | `head_read` | | Old: all except CEO room and Aisha. Or `auditor` (audit only)? |
| 19 | Usman (Think) | supermanthink@gmail.com | Creative | creative | `ecom_creative` | | Old: e-com report and creative only |

Total: 19 entries. Owner = 1 (not a row). Rows to write: 18. The creative@ alias (row 7) makes it 18 distinct mailboxes for 17 people.

## New roles needed

- **`head_read`**: every screen except the CEO room (`aisha`) and `access`. Used by Shoaib, Asher and Wahid, who read across departments in the old system and are not admins. Not yet in `lib/access-roles.ts`.

## Blocked until scoped

- **Retail screen (`retail`).** The old retail dashboard is open to the ASMs, the regional managers, Hafiz, Asher, Shoaib, Wahid and Salar. The new `area_manager` and `regional_manager` roles don't have `retail`, so they would lose it on the port. Do not add `retail` to those roles until the retail pages are scoped by territory. Otherwise a regional manager would see every shop on the retail screens.
- **E-com report gate.** `app/ecom-report/page.tsx` uses `requireUser()` with no module check, so any signed-in user can open it. This is a gap that exists today, independent of the port. Usman's role `ecom_creative` is only safe once the page checks the module.

## Decisions needed before writing

1. Shoaib, Asher and Wahid: approve the new `head_read` role? Or should Wahid be `auditor`?
2. Hammad and Sanaullah (full admin in the old system): which new role? Options: `techmaster` (includes the access screen and the CEO room), or a new `admin` role without `aisha`.
3. Fawad: `production`, or `retail`?
4. Both Tabish mailboxes: keep both rows?
5. Approve the `retail` screen for the regional roles only after the retail pages are scoped?
