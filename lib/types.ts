// All shared types for the app, grouped by the module they belong to.
// Type-only: this file holds no runtime code.
import type {
  ADMIN_EXPENSE_HEADS,
  FEEDBACK_KINDS,
  FEEDBACK_STATUSES,
  PO_ANSWER_STATUSES,
  AISHA_FLAGS,
  WHATSAPP_TYPES,
  APPROVAL_TYPES,
  POWERS,
  PRODUCT_CHECKS,
  SHOPIFY_KINDS,
  ASK_DEPTS,
  CARDS,
  CASH_TYPES,
  CONFIG_KEYS,
  COURIER_FLAGS,
  CREATIVE_STATUSES,
  CUSTOMER_PERIODS,
  DEMAND_STATUSES,
  DISCOUNT_PERIODS,
  ECOM_OPS_VIEWS,
  ECOM_TABS,
  EVENT_KEYS,
  GIFTKARTE_ERRORS,
  HR_TABS,
  MODES,
  OFFERS,
  OPS_CHECKS,
  OUTLET_BONUS_VIEWS,
  OUTLET_INVENTORY_STAGES,
  OUTLET_STOCK_VIEWS,
  OUTLET_STOCK_WINS,
  OUTLET_VIEWS,
  PERIODS,
  PERIOD_KEYS,
  PETTY_TYPES,
  PLANNING_EXHAUSTED_GROUPS,
  PLANNING_VIEWS,
  PLAN_TABS,
  PRODUCTION_VIEWS,
  QUESTION_ERRORS,
  REPORT_CMPS,
  REPORT_PERIODS,
  REPORT_VIEWS,
  ROLES,
  SHOPS,
  STAFF_VIEWS,
  STOCK_VIEWS,
  STOCK_WINS,
  STRATEGIES,
  TASK_STATUSES,
  TEAMS,
  TIERS,
} from "./constants";
import type { retailShop } from "@/lib/access-shops";
import type { feedIndex } from "@/lib/finance/courier-recon";
import type { transportByMonth, transportByVendor } from "@/lib/finance/transport";
import type { payrollSummary } from "@/lib/hr/payroll-file";
import type { detailProgress } from "@/lib/live/ecom-postex-desk";
import type { passA } from "@/lib/live/ecom-report-snapshot";
import type { dayMetrics } from "@/lib/live/outlet-report-calc";
import type { kpi } from "@/lib/live/outlet-reports";
import type { cardsOf } from "@/lib/live/retail-audit";
import type {
  getRetailCompare,
  getRetailDays,
  getRetailPeriod,
  readPeriod,
} from "@/lib/live/retail-period";
import type { loadLists } from "@/lib/live/retail-shelf";
import type { scoreWalk } from "@/lib/photo-walk/verdict";

// ---- app/admin-desk/page ----

export type AdminDeskQuery = { e?: string; saved?: string; sent?: string; page?: string; closed?: string; status?: string; shop?: string; cat?: string; q?: string };

// ---- app/api/cron/build-feeds/route ----

export type BuildFeedsOutcome = { name: string; ms: number; ok: boolean; error?: string };

// ---- app/ceo/_target-banner ----

export type TargetBannerTargetsDoc = { months?: Record<string, { approved?: boolean }>; proposed?: Record<string, TargetProposal> };

// ---- app/ceo/page ----

export type BriefEntry = { generated: string; report_day: string | null; degraded: string | null; brief: string };

// ---- app/creative/plan/page ----

export type PlanTab = (typeof PLAN_TABS)[number]["key"];

// ---- app/ecom-ops/page ----

export type EcomOpsView = (typeof ECOM_OPS_VIEWS)[number][0];

export type OpsQuery = { view?: string; page?: string; card?: string; clock?: string; courier?: string; state?: string; from?: string; to?: string; imported?: string; rows?: string; co?: string; err?: string };

// ---- app/ecom-report/_views/common ----

export type Tone = "good" | "warn" | "bad" | "info" | "dim" | "";

export type Col = { label: string; right?: boolean };

// ---- app/ecom-report/_views/poas-trend-chart ----

export type PoasPoint = {
  date: string;
  spend: number;
  delivered_poas: number | null;
  delivered_poas_7d: number | null;
};

// ---- app/ecom-report/_views/spend ----

// The ledger type does not declare the next-month line breakdown, but the data file carries it.
export type NextLine = { key: string; label: string; group: string; budget: number | null; share_pct: number | null };

// ---- app/ecom-report/page ----

export type EcomReportQuery = { r?: string; from?: string; to?: string; c?: string; view?: string; period?: string; month?: string; cut?: string; e?: string; ok?: string };

// ---- app/ecom/_tabs/tabs ----

export type EcomTab = (typeof ECOM_TABS)[number]["key"];

// ---- app/ecom/page ----

export type EcomQuery = { tab?: string; cur?: string; card?: string; cat?: string; ch?: string; day?: string; city?: string; prod?: string; q?: string; page?: string; from?: string; to?: string; card_error?: string; card_done?: string; vendor?: string; panel?: string; bal?: string; aed_error?: string; aed_done?: string };

// ---- app/finance/bank/page ----

export type BankQ = { view?: string; account?: string; from?: string; to?: string; status?: string; page?: string; error?: string; done?: string; re?: string; edit?: string; month?: string; side?: string; old?: string };

// ---- app/finance/cost-overrides/page ----

export type CostOverridesQ = { q?: string; e?: string; n?: string; saved?: string; refused?: string };

// ---- app/finance/courier/page ----

export type CourierQ = { view?: string; run?: string; flag?: string; problem?: string; courier?: string; status?: string; find?: string; page?: string; error?: string; done?: string; link?: string; mark?: string };

// ---- app/finance/page ----

export type FinanceTone = "good" | "warn" | "bad" | "";

// ---- app/finance/shop-ledger/page ----

export type ShopLedgerQ = { from?: string; to?: string; shop?: string };

// ---- app/hr/page ----

export type Tab = (typeof HR_TABS)[number]["key"];

export type Filter = { q: string; branch: string; dept: string; sort: string };

// ---- app/outlets/commission/export/route ----

export type StaffRow = {
  name: string; store: string; store_code: string; target: number; net: number; achievement: number | null;
  base: number; bounty: number; head_office: number; till_cash: number; proj_achievement: number | null; proj_net?: number | null; off_roster?: boolean;
};

// ---- app/outlets/commission/page ----

export type CommissionRow = {
  code: string;
  name: string;
  store: string;
  store_code: string;
  off_roster?: boolean;
  target: number;
  net: number;
  achievement: number | null;
  base: number;
  bounty: number;
  head_office: number;
  till_cash: number;
  proj_achievement: number | null;
  /** Sales at month end if the person keeps selling at this month's rate so far. */
  proj_net?: number | null;
  /** What is still to sell to reach the target. */
  remaining?: number | null;
};

export type Rewards = {
  base_tiers: { min_achievement_pct: number; amount: number }[];
  cash_slabs: { min_bill: number; bonus: number }[];
  manager_bands: { band: string; min: number; tiers: { min: number; amount: number }[] }[];
  aged_bounty: { status?: string; tiers?: { min_age_days: number; pct: number }[] } | null;
};

export type CommissionTerritory = {
  label: string;
  manager: string;
  net: number;
  target: number;
  achievement: number | null;
  shops_at_gate: number;
  shops_needed: number;
  gate_met: boolean;
  tier_reached: number | null;
  pays: boolean;
};

// ---- app/outlets/page ----

export type OutletsQuery = { shop?: string; e?: string; ok?: string; page?: string; stock?: string; /** daily tasks score period */ tp?: string; tfrom?: string; tto?: string };

export type OutletsView = { data: OutletView | null; error: string };

// ---- app/planning/page ----

export type PlanningPlanningView = (typeof PLANNING_VIEWS)[number][0];

// ---- app/planning/push/page ----

export type SP = Record<string, string | string[] | undefined>;

// ---- app/production/page ----

export type ProductionProductionView = (typeof PRODUCTION_VIEWS)[number][0];

// ---- app/retail/page ----

export type RetailQuery = { period?: string; shop?: string; page?: string; leak?: string; staff?: string; day?: string; area?: string };

export type RetailRetailPeriod = ReturnType<typeof readPeriod>;

export type VisibleShops = Awaited<ReturnType<typeof retailShop>>["shops"];

/** What a block waits for: the value, or the note to show in its place. */
export type RetailGot<T> = { value: T | null; error: string };

export type PeriodData = {
  data: Awaited<ReturnType<typeof getRetailPeriod>>;
  compare: Awaited<ReturnType<typeof getRetailCompare>>;
  days: Awaited<ReturnType<typeof getRetailDays>>;
};

// ---- app/retail/staff/page ----

export type StaffView = (typeof STAFF_VIEWS)[number];

// ---- app/retail/targets/page ----

export type TargetsStoreRow = { code: string; name?: string; target?: number };

export type TargetsMonthRow = { status?: string; approved?: boolean; approved_by?: string; set_by?: string; set_at?: string; applied_at?: string; source?: string; retail?: { total?: number; stores?: TargetsStoreRow[] }; ecom?: { target?: number } };

export type TargetsTargetsDoc = { store_map?: Record<string, string>; months?: Record<string, TargetsMonthRow>; proposed?: Record<string, TargetProposal> };

// ---- app/users/page ----

export type UsersStatus = { label: string; tone: "on" | "idle" | "off" | "none" };

// ---- components/app-sidebar ----

/** `hide` = pages under it that this person may not open. */
export type AppSidebarItem = { id: string; title: string; href: string; hide?: string[] };

// ---- components/audited-import ----

export type AuditedImportSummary = { months: number; first: string; last: string; source: string; asOf: string };

/** What saving an upload of the audited accounts would do. */
export type AuditedPlan = AuditedImportSummary & { added: string[]; changed: string[]; dropped: string[] };

/** One saved upload (app_audited_uploads, supabase/migrations/0024_finance_imports.sql). */
export type AuditedUpload = { id: number; at: string; by: string; file: string; months: number; first: string; last: string; added: string[]; changed: string[]; dropped: string[] };

// ---- components/card-entries-panel ----

export type Props = {
  entries: CardEntry[];
  /** the payment cards set up (removed ones included, so an old entry still shows its card's name) */
  cards?: PayCard[];
  /** the card the page is filtered to: new entries start on it */
  card?: string;
  sheetLast: string | null;
  canEnter: boolean;
  canReview: boolean;
  /** ids of the entries this person entered or changed: somebody else reviews those */
  own?: string[];
  back: string;
  from?: string;
  to?: string;
  error?: string;
  done?: string;
};

// ---- components/cash-forms ----

export type CashFormsAction = (formData: FormData) => void | Promise<void>;

// ---- components/link-tabs ----

export type LinkTab = { href: string; label: string; current?: boolean };

// ---- components/people-combobox ----

export type ComboboxOption = {
  value: string;
  label: string;
  /** Options with the same group are listed under one heading. */
  group?: string;
};

// ---- components/photo-walk/defect-actions ----

export type DefectActionsResult = { ok: true; defect: Defect } | { ok: false; error: string };

// ---- components/photo-walk/finish-form ----

export type Yes = "" | "yes" | "no";

// ---- components/photo-walk/station-photo ----

export type SaveResult = {
  ok?: boolean;
  error?: string;
  status?: "done" | "retake";
  forced?: boolean;
  retakesLeft?: number;
  reason?: string | null;
  aiError?: string | null;
};

// ---- components/photo-walk/visit-form ----

export type YesNo = "" | "yes" | "no";

// ---- components/retail-today ----

export type AreaLink = { href: string; label: string; current: boolean };

// ---- lib/access-roles ----

export type RoleId = keyof typeof ROLES;

export type PowerId = keyof typeof POWERS;

// ---- lib/access-scope ----

export type Territories = Record<string, { label?: string; shops?: string[] }>;

export type ScopeInput = { role: string; shop: string; territory?: string | null };

export type Scope = { all: boolean; shops: string[] };

// ---- lib/access-shops ----

export type AccessShopsShop = (typeof SHOPS)[number];

// ---- lib/access-store ----

export type UserRow = {
  email: string;
  full_name: string;
  role: string;
  shop_code: string;
  // Added to the database later. Not read yet (see COLUMNS): add it to COLUMNS only
  // after the migration has run, or every access read fails and only the owner can sign in.
  territory?: string | null;
  active: boolean;
  updated_by: string | null;
  updated_at: string;
};

export type UserInput = { email: string; name: string; role: string; shop: string; active: boolean };

// ---- lib/access ----

export type Person = {
  email: string;
  name: string;
  role: string;
  modules: string[];
  shop: string;
  territory: string | null;
  active: boolean;
};

// ---- lib/actions/ceo-targets ----

export type DecisionsDoc = { decisions: Record<string, unknown>[]; updated?: string };

// ---- lib/actions/hr-upload ----

export type PayrollCheck =
  | {
      ok: true;
      summary: ReturnType<typeof payrollSummary>;
      replaces: boolean;
      latest: string;
      bank: "save" | "not-hr" | "none";
    }
  | { ok: false; error: string };

export type PayrollSave = { ok: true; period: string; bankSaved: number | null } | { ok: false; error: string };

// ---- lib/hr/tab-entry ----

/** The HR tabs that take a form and a CSV upload. */
export type HrEntryTab = "workforce" | "payroll" | "leave" | "flags" | "roadmap";

export type HrEntryKind = "text" | "long" | "money" | "count" | "date" | "choice";

export type HrEntryField = { key: string; label: string; kind: HrEntryKind; required?: boolean; aliases: string[]; options?: string[]; hint?: string };

export type HrEntrySpec = {
  /** the heading on the panel */
  title: string;
  /** what a saved row does, in a sentence or two */
  help: string;
  fields: HrEntryField[];
  /** rows of the example file, one cell per field, in field order */
  example: string[][];
  /** true when the tab keeps a list (red flags, roadmap) that a file may replace whole */
  list?: boolean;
};

/** One row from the form or the file. A field that was left blank is not on the row, and is left as it is. */
export type HrEntryRow = Record<string, string | number>;

export type HrEntryRead =
  | { ok: true; rows: HrEntryRow[]; found: string[]; ignored: string[]; dropped: string[]; notes: string[] }
  | { ok: false; problems: string[] };

export type HrEntrySave = { ok: true; added: number; updated: number; period: string } | { ok: false; error: string };

// ---- lib/actions/photo-walk ----

export type WalkResult = { ok: true } | { ok: false; error: string };

// ---- lib/api/bill-sales ----

export type SalesSlice = { name: string; amount: number; gift: boolean };

/** One range of days of the month's bill-wise sales, already summed by shop. */
export type BillPart = { rows: number; slices: SalesSlice[] };

export type BillSales = {
  from: string;
  to: string;
  generated: string;
  total: number;
  gift: number;
  slices: SalesSlice[];
};

// ---- lib/api/gl ----

export type GlLine = { label: string; amount: number };

export type GlMonth = {
  from: string;
  to: string;
  generated: string;
  pl: GlLine[];
  income: number;
  expense: number;
  net: number;
  assets: number;
  liabilities: number;
  equity: number;
  resultOnPl: number;
  imbalance: number;
  unclassified: number;
  /** The accounts with a balance that the classification file does not place, biggest closing balance first. */
  unclassifiedAccounts: { code: string; name: string; movement: number; closing: number }[];
  /** The closing balances of those accounts added up: what the statements above leave out. */
  unclassifiedClosing: number;
  rows: number;
};

export type Account = { sort?: number; c2?: string; desc?: string };

export type TrialRow = { AccountCode?: string | number; ActBal?: number; ClosingBal?: number };

export type GlTrialRow = { AccountCode: string; AccountName: string; SectorName: string; LocationName: string; ActBalDebit: number; ActBalCredit: number };

export type GlGroup = { group: string; close: number; accounts: number; top: { name: string; close: number }[] };

// ---- lib/api/meta ----

export type MetaCampaign = {
  name: string;
  status: string;
  spend: number;
  purchases: number;
  revenue: number;
  roas: number;
};

export type MetaPeriod = { spend: number; purchases: number; revenue: number; roas: number; campaigns: MetaCampaign[] };

// ---- lib/bounty-rules ----

export type BountyTier = { min_age_days: number; pct: number };

export type BountyRules = { tiers: BountyTier[]; exclude_classes: string[]; classes_allowed: string[] };

export type Judged = {
  onList: boolean; // the design is on the saved plan
  cls: string; // "" when unclassified
  age: number | null; // oldest unit still held in a shop, warehouse or e-com
  held: number; // units held in those places
  sellable: number; // units a shop can actually sell (sellable, not B-grade)
};

export type LiveStatus = "live" | "nosell" | "zero" | "soldout" | "off";

// ---- lib/cash-period ----

export type CashRow = { d: string; sales: number; refunds: number; topups: number; should: number; deposited: number; gtech: number | null; filed: boolean; diff: number; running: number };

export type CardRow = { d: string; sales: number; settled: number; diff: number; source: "here" | "gtech" | "" };

/** A picture of a cash entry: its id, and what it shows (a bill number, "card" for the card slip, "" for a single slip). */
export type SlipPic = { id: string; of: string };

export type ExpenseRow = { id: string; d: string; head: string; what: string; amount: number; by: string; slips: SlipPic[]; oldPhotos: number; reward: boolean };

export type RewardRow = {
  d: string;
  bills: string[];
  seller: string;
  customer: string;
  net: number;
  redeem: number;
  reward: number;
  flags: string[];
  /** the reward entries recorded here against the purchase's bills */
  paid: { id: string; amount: number; slips: SlipPic[]; oldPhotos: number; by: string } | null;
  /** the latest review of the first reward entry */
  review: { ok: boolean; note: string; by: string; at: string } | null;
};

// ---- lib/config ----

export type DbConfig = {
  host: string;
  port: number;
  user: string;
  password: string;
  /** TLS to SQL Server. Off unless DB_ENCRYPT=true, because the server may not offer TLS. */
  encrypt: boolean;
  trustServerCertificate: boolean;
  /**
   * The GTech server completes TLS 1.2 only with OpenSSL's security level lowered to 0 (tested 2026-12-17: levels 1 and 2 are
   * refused) and cannot be reached by IP address with a name check. DB_TLS_LEGACY=true applies exactly that, and only matters
   * with DB_ENCRYPT=true. The traffic is then encrypted, but the certificate is not checked.
   */
  tlsLegacy: boolean;
};

export type AppConfig = {
  /** HMAC key for session cookies. Checked by assertAuthSecret, not by readConfig. */
  authSecret: string;
  /** The owner's login email (lowercase). Empty when not set. The owner can open every screen except the CEO room. */
  ownerEmail: string;
  isProduction: boolean;
  /**
   * True (the default since 2026-12-17, the owner's decision): shop logins can save here. SHOP_WRITES_OPEN=false makes
   * every shop login read-only again (they can look but not save), e.g. while a module is still entered on the live
   * dashboard and entering it in both would split the record.
   */
  shopWritesOpen: boolean;
  /** Modules (or areas like "outlets:cash") closed for saving while the live dashboard still owns them. Empty by default. */
  readonlyModules: string[];
  /** Head-office logins sign in with the emailed code only. On unless BLOCK_ADMIN_PASSWORD is exactly "false". */
  blockHeadOfficePassword: boolean;
  /** The last day (YYYY-MM-DD, Pakistan time) shop logins may use a password or mobile number. Empty = no end date. */
  shopPasswordUntil: string;
  /** Cloudflare Access: the team's address (name.cloudflareaccess.com) and the application's audience tag. Empty = not set up. */
  accessTeam: string;
  accessAud: string;
  /** True when a request without a valid Cloudflare Access token is refused. Off by default. */
  accessRequired: boolean;
  /** The key that seals ad-platform tokens (TOKEN_SEAL_KEY). Empty = not set, or too short to use. */
  tokenSealKey: string;
  /** Null when the SQL Server settings are incomplete; the reporting screens then show "not configured". */
  db: DbConfig | null;
};

export type Env = Record<string, string | undefined>;

// ---- lib/cost-overrides-form ----

export type CostDoc = { barcode: string; cost: number | null; retail: number | null };

export type RowResult = { ok: true; value: CostDoc } | { ok: false; error: string };

// ---- lib/cron/feed-health ----

export type FeedCheck = { name: string; ok: boolean; detail: string };

/** ok = false: a message was due and could not be sent. */
export type FeedHealthResult = { ok: boolean; healthy: boolean; sent: boolean; heartbeat: boolean; checks: FeedCheck[] };

// ---- lib/cron/job-log ----

export type JobRunStatus = "running" | "ok" | "partial" | "failed";

/** One job as app_job_state() gives it. recent = its last three finished runs, newest first. */
export type JobState = { job: string; last_at: string; last_good_at: string | null; recent: JobRunStatus[]; detail: string };

// ---- lib/cron/feed-schedule ----

export type FeedTier = "today" | "stock" | "slow";

export type Job = { name: string; run: () => Promise<unknown> };

// ---- lib/cron/morning-watch ----

export type WatchEcomDay = { d: string; orders: number; revenue: number };

export type Signals = Record<string, unknown> & { report_day: string | null; report_day_label: string | null };

export type MorningWatchResult = {
  report_day: string | null;
  degraded: string | null;
  brief: string;
  pushed: boolean;
  saved: boolean;
  dryRun: boolean;
  signals: Signals;
};

// ---- lib/cron/notify ----

export type NotifyOptions = {
  priority?: "default" | "high";
  tags?: string;
  /** the page the alert opens, e.g. "/hr?tab=changes" */
  url?: string;
  /** a second try of the same alert: it goes to the phones again, not into the bell again */
  again?: boolean;
  /** what the alert is about, for the filters on Notifications; "system" when left out */
  kind?: AlertKind;
};

// ---- lib/services/alerts (the bell and the phone pop-ups) ----

export type AlertRow = { id: number; title: string; body: string; url: string; at: string; read_at: string | null; kind?: AlertKind | null };
export type AlertKind = (typeof import("@/lib/constants").ALERT_KINDS)[number];
export type AlertDevice = { endpoint: string; email: string; p256dh: string; auth: string; sid: string };
/** What GET /api/alerts answers. `key` is "" while pop-ups are not set up; `devices` are the ones of this sign-in. */
export type AlertsView = { ready: boolean; unread: number; alerts: AlertRow[]; key: string; devices: string[] };

// ---- lib/cron/promote-month ----

export type MonthRow = {
  status?: string;
  approved?: boolean;
  set_by?: string;
  activated_at?: string;
  retail?: { total?: number; stores?: { code: string; target?: number }[] };
  ecom?: { target?: number; status?: string };
  [key: string]: unknown;
};

export type Targets = {
  store_map?: Record<string, string>;
  months?: Record<string, MonthRow>;
  updated?: string;
  [key: string]: unknown;
};

export type PromotionPlan =
  | { action: "none"; reason: string }
  | { action: "activate"; month: string; closed: string[]; next: Targets; retail: number; ecom: number };

// ---- lib/cron/pwalk-digest ----

export type DigestShop = {
  code: string;
  name: string;
  status: "none" | "open" | "done";
  started_at: string | null;
  finished_at: string | null;
  /** pictures finished (taken or skipped) and pictures the walk needs; 0 and 0 when no walk was started */
  pics_done: number;
  pics_total: number;
  late: boolean;
  condition: number | null;
  compliance: number | null;
  remarks: { opened_late: boolean; pos_issue: boolean; deposit_not_sealed: boolean; staff_present: number | null } | null;
  flags: string[];
  critical: string[];
  issues: number;
  open_defects: number;
  red_defects: number;
  defects_over_7d: number;
  evidence_waiting: number;
  // Head office's visit (ASM walk)
  asm_walk: "none" | "open" | "done";
  asm_visited_today: boolean;
  last_visit: string | null;
  visit_due: boolean;
};

export type Digest = {
  date: string;
  at: string;
  shops: DigestShop[];
  summary: {
    walked: number;
    in_progress: number;
    not_walked: number;
    late: number;
    critical: number;
    open_defects: number;
    ai_photos: number;
    ai_unread: number;
    ai_reason: string | null;
    red_defects: number;
    defects_over_7d: number;
    evidence_waiting: number;
    asm_visited: string[];
    visit_due: string[];
  };
  line: string;
};

// ---- lib/cron/run-promote-month ----

export type PromoteResult =
  | { action: "none"; reason: string }
  | { action: "activated"; month: string; retail_total: number; ecom: number; closed: string[]; problems: string[]; pushed: boolean };

/** What a cron route answers: the HTTP status and the JSON body. */
export type CronReply = { status: number; body: Record<string, unknown> };

// ---- lib/demand-rules ----

export type DemandStatus = (typeof DEMAND_STATUSES)[number];

export type DemandHistory = { at: string; by: string; action: string; status: string; note?: string };

export type DemandDoc = Record<string, unknown> & {
  id: number;
  kind: string;
  store_code: string;
  store_name: string;
  item?: string;
  category?: string;
  qty?: number;
  unit?: string;
  priority: string;
  note: string;
  status: DemandStatus;
  raised_by: string;
  raised_name: string;
  created_at: string;
  updated_at: string;
  history: DemandHistory[];
  decision?: { note: string; by?: string; at?: string; status?: string };
  dispatch?: { ref: string; by?: string; at?: string };
  received?: { by: string; at: string; note?: string };
  cancelled?: { by: string; at: string; note?: string };
};

export type RaiseInput = { kind: string; item: string; qty: number; unit: string; priority: string; note: string };

/**
 * `side` is who is making the move: the warehouse (approve, decline, dispatch, cancel) or the shop that raised the
 * request (confirm it arrived, cancel while still requested). `admin` lets the owner or tech admin close a request for a
 * shop that cannot, as the live dashboard's admins can.
 */
export type MoveInput = { to: DemandStatus; by: string; at: string; side: "warehouse" | "shop"; admin?: boolean; note?: string; ref?: string };

// ---- lib/ecom-targets-form ----

export type EcomTargets = Record<string, unknown>;

/** Ad spend typed in by the e-com team: month -> channel -> the figure, who and when. */
export type AdSpendDoc = { months: Record<string, Record<string, { amount_pkr: number; by: string; at: string }>> };
export type AdSpendRow = { id: string; label: string; budget: number | null; actual: { amount_pkr: number; by: string; at: string } | null };

export type FieldDef = {
  path: string[];
  label: string;
  kind: "int" | "dec" | "text" | "check";
  min?: number;
  max?: number;
  hint?: string;
  /** A number field that may be left blank: blank is saved as null, which means "no target". */
  optional?: boolean;
};

export type FormResult = { ok: true; value: EcomTargets } | { ok: false; error: string };

// ---- lib/finance-audited ----

export type AuditedMonth = {
  month: string; // YYYY-MM
  netSales: number | null;
  grossProfit: number | null;
  operatingProfit: number | null;
  otherIncome: number | null;
  financialCost: number | null;
  tax: number | null;
  net: number | null;
  grossMargin: number | null; // percent of net sales
  /** Sale including GST, discounts, returns and sales tax as the management accounts give them; null when blank. */
  saleInclGst: number | null;
  discount: number | null;
  returns: number | null;
  salesTax: number | null;
};

export type AuditedCheck =
  | { ok: true; months: number; first: string; last: string; source: string; asOf: string }
  | { ok: false; error: string };

// ---- lib/finance-pl ----

export type PlGroup = "revenue" | "other" | "cogs" | "opex" | "below";

export type PlRow = { label: string; amount: number; group: PlGroup; share: number | null };

export type PlView = {
  rows: PlRow[];
  revenue: number;
  otherIncome: number;
  costOfSales: number;
  grossProfit: number;
  grossMargin: number | null; // percent of revenue; null when there is no revenue
  opex: number;
  operatingProfit: number;
  financialCost: number;
  taxation: number;
  net: number;
  adjustment: number | null;
  netAfterAdjustment: number | null;
};

// ---- lib/finance/balance-sheet ----

export type AuditedBalanceSheet = { dates: string[]; lines: { key: string; label: string; values: (number | null)[] }[] };

// ---- lib/finance/bank-old ----

export type OldTx = { date?: unknown; description?: unknown; ref?: unknown; debit?: unknown; credit?: unknown; balance?: unknown; comment?: unknown; category?: unknown; note?: unknown };

export type OldAccount = { id?: unknown; gl_code?: unknown };

// ---- lib/finance/bank-recon ----

export type BankId = "hbl" | "hmb" | "postex" | "dex";

export type Mode = keyof typeof MODES;

export type StatementLine = {
  id: string;
  seq: number; // order within the statement file (ties on one date keep the bank's order)
  account: BankId;
  date: string;
  description: string;
  ref: string;
  debit: number; // out
  credit: number; // in
  balance: number | null;
  category: string;
  note: string;
  dept?: string; // a bank book entry: the department (shop) picked on it; a bank statement has none
};

export type BookEntry = {
  id: string;
  seq: number;
  account: BankId;
  date: string;
  mode: Mode;
  type: string;
  dept: string;
  gl_code: string;
  gl_name: string;
  amount: number;
  ref: string;
  note: string;
  by: string;
  by_name: string;
  at: string;
  void: boolean;
  void_reason?: string;
  void_by?: string;
  void_by_name?: string;
  void_at?: string;
  replaces?: string;
  replaced_by?: string;
  edited_at?: string; // the last edit; also the version stamp an edit or void checks before it saves
  edits?: BookEdit[]; // every edit, oldest first
};

/** One edit of a bank book entry: who, when, and each changed field with its value before and after. */
export type BookEdit = { at: string; by: string; by_name: string; changes: BookChange[] };
export type BookChange = { field: BookField; from: string | number; to: string | number };
export type BookField = "account" | "date" | "mode" | "type" | "dept" | "gl_code" | "amount" | "ref" | "note";

export type GtechTxn = {
  id: string; // voucher no (or entry no); a journal line adds #p/#s and a line number, because one JV has many lines
  account: BankId;
  date: string;
  side: Mode; // in = bank debited (receipt, or a purchase-journal line), out = bank credited (payment, or a sales-journal line)
  amount: number;
  party: string; // customer code (receipts) or supplier code (payments)
  party_name: string;
  gl_code: string; // the account on the other side (receipt CreditAccount); blank for payments
  ref: string; // cheque / instrument no, or the direct-bill number for a journal line
  gross?: number; // a receipt: the amount before deductions (PostEx charges, card bank charges); `amount` is what reached the bank
};

export type DirectBillRow = {
  voucher: string;
  bill: string;
  date: string;
  bank: string;
  amount: unknown;
  gl: string;
  party: string;
  note: string;
  n: number;
  book: string;
};

export type ShopRecord = {
  id: string;
  store: string;
  store_name: string;
  type: "deposit" | "card_settlement";
  date: string;
  amount: number;
  bank: string; // the bank the shop typed ('hbl' / 'hmb' / free text), blank when not given
  ref: string;
};

export type Opening = { date: string; amount: number; source?: string };

export type BankOpenings = Partial<Record<BankId, Opening>>;

export type StatementCols = { date: number; description: number; ref: number; debit: number; credit: number; balance: number; amount: number; type: number; comment: number };

export type ParsedRow = { date: string; description: string; ref: string; debit: number; credit: number; balance: number | null; comment: string };

export type LineStatus = "matched" | "amount_mismatch" | "date_mismatch" | "missing_in_gtech";

export type LineMatch = {
  line: StatementLine;
  status: LineStatus;
  gtech: GtechTxn | null; // the voucher it was paired with (null when missing)
  gap_days: number | null;
  gap_amount: number | null; // statement minus GTech, for an amount mismatch
  shop: ShopMatch | null; // credits only
  book: BookEntry | null;
  party_store_conflict: boolean; // the GTech customer is a shop, and the shop record found is a different shop
};

export type ShopMatch = { records: ShopRecord[]; how: string; fee: number | null };

export type Recon = {
  lines: LineMatch[];
  extra_in_gtech: GtechTxn[];
  unmatched_shop: ShopRecord[];
  counts: Record<LineStatus | "extra_in_gtech" | "unmatched_deposits" | "unmatched_settlements" | "credits_with_shop", number>;
  span: { account: BankId; from: string; to: string }[];
};

export type CashFlow = {
  account: BankId | "all";
  from: string;
  to: string;
  opening: number | null;
  opening_source: string;
  inflows: { label: string; amount: number; lines: number; gross: number }[]; // amount = net (what reached the bank); gross - amount = deductions
  outflows: { label: string; amount: number; lines: number }[];
  total_in: number;
  total_in_gross: number;
  total_out: number;
  closing: number | null;
  statement_closing: number | null; // the running balance on the last line, when the statement has one
  difference: number | null; // closing - statement_closing
};

export type GlReconRow = { row_id: string; id: string; date: string; amount: number; ref: string; key: string; description: string; depts: string[] }; // amount: + in, - out; key: the cleaned ref; depts: the DEPTS ids it may belong to

export type GlReconPair = { pass: 1 | 2 | 3 | 4; gl: GlReconRow; bank: GlReconRow; gap_days: number };

export type GlReconBucket = "unpresented" | "transit" | "credits" | "debits";

export type GlRecon = {
  pairs: GlReconPair[];
  buckets: Record<GlReconBucket, GlReconRow[]>;
  likely: Record<string, GlReconRow>; // row_id -> the row on the other side with the same amount within 3 days, but another shop (deposits) or no shared reference (payments)
  reconciled: { count: number; in: number; out: number };
  likely_count: number;
  gl_balance: { opening: number; closing: number } | null;
  bank_balance: { opening: number | null; closing: number | null };
  gl_only: number;
  bank_only: number;
  variance: number | null;
  opening_gap: number | null;
  unlisted: number | null;
};

export type BankSide = "statement" | "book" | "gtech";

// ---- lib/finance/cash-recon ----

export type CashReconRaw = {
  loc: unknown;
  name: unknown;
  cash_collected: unknown;
  deposited: unknown;
  to_ho: unknown;
  to_agency: unknown;
  expenses: unknown;
  days_reported: unknown;
  last_day: unknown;
  float_now: unknown;
};

export type CashReconFlag = "low_volume" | "investigate" | "watch" | "ok";

export type CashReconShop = {
  code: string;
  name: string;
  cash_collected: number;
  deposited: number;
  to_ho: number;
  to_agency: number;
  expenses: number;
  banked: number;
  unbanked: number;
  deposit_pct: number;
  float_now: number;
  days_reported: number;
  last_day: string;
  flag: CashReconFlag;
};

export type CashReconTotals = {
  cash_collected: number;
  banked: number;
  expenses: number;
  unbanked: number;
  deposit_pct: number;
  float_now: number;
  stores_reporting: number;
  stores_investigate: number;
};

// ---- lib/finance/controls-config ----

export type FinanceControls = {
  unbanked: { amber_deposit_pct: number; red_deposit_pct: number };
  card_slips: { amber_missing_days: number; red_missing_days: number };
  transfers: { amber_oldest_days: number; red_oldest_days: number };
  trajectory: { from_day: number; amber_pct: number; red_pct: number };
  giftkarte: { amber_days_after_month: number; red_days_after_month: number };
  policy_conflicts: { open: number; items: string[] };
  open_orders: { amber_unanswered: number; red_unanswered: number };
  self_audit: { amber_on_time_pct: number; red_on_time_pct: number };
  photo_walk: { red_defects_over_days: number };
  reward_reviews: { amber_open: number; red_open: number };
  voids: { amber_per_shop: number; red_per_shop: number };
  escalation_pkr: number;
};

// ---- lib/finance/controls ----

export type CardStatus = "red" | "amber" | "green" | "grey";

export type ControlCard = {
  key: string;
  title: string;
  status: CardStatus;
  value: string;
  rule: string;
  owner: string;
  href: string;
};

/** Two separate questions about one shop: is its Daily Sales Report in GTech, and is its cash in the bank. */
export type CashAlert = {
  code: string;
  name: string;
  /** sales days since the last report punched in GTech, and that last day ("" when none is held) */
  dsr: { days: number; last: string; level: "red" | "amber" | "green" };
  /** cash of earlier sales days with no deposit recorded in the dashboard; null until the shop has saved its first count */
  deposit: { amount: number; days: number; oldest: string; level: "red" | "amber" | "green" } | null;
  /** the last 30 full days in the dashboard's own cash book: what should have been banked, and what was */
  month: { due: number; open: number };
};

export type ControlInputs = {
  /** sales days not punched in the Daily Sales Report, per shop */
  dsr: { shops: number; worst: number; names: string[] } | null;
  cash: { cash_collected: number; banked: number; unbanked: number; deposit_pct: number; float_now: number; stores_reporting: number } | null;
  cardDays: { days: number; amount: number } | null;
  transfers: { count: number; pieces: number; oldest: number } | null;
  targets: {
    days_elapsed: number;
    retail_target: number;
    retail_mtd: number;
    retail_proj: number;
    ecom: { target: number; mtd: number; proj: number };
  } | null;
  giftkarte: { outstanding: number; recorded: number; openMonths: number; worst: "red" | "amber" | "open" | "none" } | null;
  /** purchase orders past their grace with no weekly answer, from the open-orders view; null when it could not be read */
  orders: { needAnswer: number; pos: number; remaining: number } | null;
  /** this month's stock-count on-time percentage per shop (null = no past day to judge yet); null when the audit could not be read */
  audit: { name: string; pct: number | null; counted: number }[] | null;
  /** the photo-walk digest for today; null when it could not be read */
  /** flagged till rewards (split bills and the like) that were paid and have no verdict yet, this month, all shops; null when unreadable */
  rewards: { open: number; flagged: number } | null;
  /** cash entries voided this month: per shop; null when the cash book could not be read */
  voids: { name: string; count: number; amount: number; late: number }[] | null;
  /** people and shops whose discount or returns sit far above the others over the last 30 days; null when unreadable */
  outliers: { discount: number; returns: number; shops: number; names: string[]; days: number } | null;
  walk: { open: number; red: number; over7: number; notWalked: number; visitDue: string[] } | null;
};

// ---- lib/finance/courier-recon ----

export type Flag = (typeof COURIER_FLAGS)[number];

export type CourierCat = "delivered" | "returned" | "in_transit" | "cancelled" | "other";

export type Shipment = { dc: string; date: string; order: string; cn: string; courier: string; cancelled: boolean; ret_dc: string; ret_date: string; net: number | null };

export type FileRow = { cn: string; status: string; order: string; date: string };

export type RunLine = {
  i: number; cn: string; status: string; cat: CourierCat; order: string; date: string; flag: Flag; how: string;
  dc: string; gtech_date: string; gtech_courier: string; days: number | null; ret_dc: string; ret_date: string; courier_mismatch: boolean;
};

export type RunSummary = { rows: number; found: number; matched: number; red: number; amber: number; other: number; counts: Record<string, number>; window: { from: string; to: string }; /** Sent in by E-com Ops and not accepted by finance yet: it counts nowhere. */ proposed?: boolean; accepted?: { by: string; name: string; at: string } };

export type RunResult = { lines: RunLine[]; gtech_only: Pick<Shipment, "dc" | "date" | "order" | "cn" | "courier" | "ret_dc">[]; courier_blank: Pick<Shipment, "dc" | "date" | "order" | "cn" | "ret_dc">[] };

export type CourierReconFeed = ReturnType<typeof feedIndex>;

export type RunMeta = { id: number; courier: string; label: string; file_name: string; at: string; recheck_of: number | null; removed: boolean };

export type Clear = { by: string; name: string; at: string; reason: string; problem: string; amount: number | null; awaiting?: boolean; approved?: { by: string; at: string; name?: string; note?: string } };

/**
 * One hand decision on the courier pending list, for app_courier_clear_acts (supabase/migrations/0023_finance_guards.sql).
 * clear and approve carry the clear as it should be; approve, reject and reopen carry `seen`, the time of the clear on the screen.
 */
export type ClearAct = { act: "clear" | "approve" | "reject" | "reopen"; key: string; by: string; note: string; doc?: Clear; seen?: string };

export type ItemStatus = "pending" | "resolved" | "clean";

export type PendingItem = {
  key: string; cn: string; order: string; courier: string; run: number; run_label: string; date: string; cat: CourierCat;
  orig: Flag; now: Flag; problem: Flag | ""; status: ItemStatus; how: string; amount: number | null; gtech_dc: string;
  cleared: boolean; awaiting: boolean; live: boolean;
};

export type RunStatus = { current: number; clean: number; pending: number; pending_amt: number; no_amount: number; resolved: number };

export type CourierCols = { cn: number; status: number; order: number; date: number };

export type OldRun = {
  id?: unknown; courier?: unknown; label?: unknown; file_name?: unknown; by?: unknown; by_name?: unknown; at?: unknown; recheck_of?: unknown;
  removed?: { by?: string; name?: string; at?: string; reason?: string } | null;
  summary?: { window?: { from: string; to: string } };
  result?: { lines?: Partial<RunLine>[]; gtech_only?: RunResult["gtech_only"]; courier_blank?: RunResult["courier_blank"]; window?: { from: string; to: string } };
};

// ---- lib/finance/giftkarte ----

export type GiftkarteMonth = { month: string; bills: number; net_pkr: number; gift_pkr: number };

export type GiftkarteSettlement = {
  month: string;
  statement_pkr: number | null;
  paid_pkr: number | null;
  paid_date: string;
  reference: string;
  note: string;
};

export type GiftkarteRules = { amber_days_after_month: number; red_days_after_month: number };

export type GiftkarteLevel = "paid" | "running" | "open" | "amber" | "red";

export type GiftkarteRow = GiftkarteMonth & {
  settlement: GiftkarteSettlement | null;
  paid: number;
  open: number;
  age: number;
  level: GiftkarteLevel;
  status: string;
};

export type GiftkarteErrorCode = keyof typeof GIFTKARTE_ERRORS;

// ---- lib/finance/inventory ----

export type InvCategoryRaw = { category: unknown; skus: unknown; units: unknown; value: unknown };

export type InvCogsRaw = { category: unknown; cogs30: unknown; cogs90: unknown };

export type InvLocationRaw = { code: unknown; name: unknown; skus: unknown; units: unknown; value: unknown };

export type InvCategory = {
  category: string;
  skus: number;
  units: number;
  value: number;
  share_pct: number;
  cogs30: number;
  cogs90_per_month: number;
  cover30: number | null;
  cover90: number | null;
  over_policy: boolean;
  no_sales: boolean;
};

export type InvLocation = { code: string; name: string; skus: number; units: number; value: number; share_pct: number };

export type Inventory = {
  total: { skus: number; units: number; value: number; cogs30: number; cogs90_per_month: number; cover30: number | null; cover90: number | null };
  categories: InvCategory[];
  locations: InvLocation[];
  locations_total: number;
};

// ---- lib/finance/periods ----

export type PeriodKey = (typeof PERIOD_KEYS)[number];

export type Period = { key: PeriodKey; label: string; start: string; end: string; empty: boolean };

// ---- lib/finance/questions ----

export type QuestionDoc = {
  id: number | string;
  to_name?: string;
  to_email?: string;
  asked_by?: string;
  topic?: string;
  text?: string;
  context?: string;
  status?: string;
  sent_at?: string;
  send_after?: string;
  answer?: string;
  answered_at?: string;
  answered_by?: string;
  failed_reason?: string;
  blocked_reason?: string;
  withdrawn_at?: string;
  [key: string]: unknown;
};

export type QuestionErrorCode = keyof typeof QUESTION_ERRORS;

// ---- lib/finance/sales-shape ----

export type StoreRaw = {
  location: unknown;
  name: unknown;
  bills: unknown;
  units: unknown;
  sales: unknown;
  ex_gst: unknown;
  cogs: unknown;
  units_no_cost: unknown;
};

export type CategoryRaw = {
  category: unknown;
  bills: unknown;
  units: unknown;
  sales: unknown;
  retail_sales: unknown;
  retail_ex_gst: unknown;
  retail_cogs: unknown;
  retail_no_cost: unknown;
};

export type StoreRow = {
  location: string;
  name: string;
  channel: "retail" | "ecom";
  bills: number;
  units: number;
  sales: number;
  share_pct: number;
  atv: number;
  asp: number;
  upt: number;
  /** Ex-GST sales; null for e-commerce (no GST split in the order table). */
  ex_gst: number | null;
  cogs: number;
  gp: number | null;
  gm_pct: number | null;
  /** units sold whose cost is missing from MasterData: they make the margin look better than it is */
  units_no_cost: number;
};

export type CategoryRow = {
  category: string;
  bills: number;
  units: number;
  sales: number;
  share_pct: number;
  cumulative_share_pct: number;
  asp: number;
  tier: "Core" | "Supporting" | "Long tail";
  /** Shop part of the sales, with its ex-GST value, cost and margin. E-commerce is in `sales` only. */
  retail_sales: number;
  retail_ex_gst: number;
  retail_cogs: number;
  retail_gp: number;
  retail_gm_pct: number | null;
  retail_no_cost: number;
};

export type SalesTotals = {
  sales: number;
  bills: number;
  units: number;
  retail_sales: number;
  retail_ex_gst: number;
  retail_cogs: number;
  retail_gp: number;
  retail_gm_pct: number | null;
  /** shop units with no cost */
  retail_no_cost: number;
  /** Empty when shop sales without GST are about sales / 1.18, as they should be; otherwise why the margin cannot be trusted. */
  ex_note: string;
  ecom_sales: number;
  /** Share of units with a cost in MasterData. */
  match_pct: number;
};

// ---- lib/finance/shop-ledger ----

export type LedgerAccount = {
  gtech: string; // GTech customer code as finance knows it, e.g. 60015
  client: string; // the code in GTech's client master, e.g. 0060015
  gtechName: string;
  name: string; // dashboard name
  kind: "shop" | "ecom";
  location?: string; // SalesBI / POS location of a shop
  sector: string; // GL sector the customer posts to
};

/** One side's figures for a day. Sales and returns are both positive amounts. */
export type DaySales = { sales: number; returns: number; cash?: number; card?: number; bills?: number };

export type DayLedger = { debit: number; credit: number };

export type Status = "matched" | "mismatch" | "missing" | "additional" | "none";

export type ReconRow = {
  day: string;
  key: string; // shop location, or "ecom"
  sales: number;
  returns: number;
  net: number; // what the ledger should hold
  ledger: number; // what it holds: debit - credit
  debit: number;
  credit: number;
  difference: number; // ledger - net
  status: Status;
  cash?: number;
  card?: number;
  bills?: number;
};

/** One side of a shop-day. `difference` is the sales module minus finance (A − B, or C − D). */
export type Side = { module: number; finance: number; difference: number; status: Status };

export type LedgerShopDay = {
  day: string;
  key: string; // shop location
  sale: Side;
  ret: Side;
  net: Side; // writeup V2 section 4: A = sales − returns − loyalty redeemed, B = Invoice − SRB
  /** Loyalty points redeemed on the day's bills in the sales module (SalesBI AmountRedeem, once per bill). Taken off A. */
  redeem?: number;
  /** Loyalty redemption on the finance invoice (RedemptionAmount). `sale.finance` is the invoice already less this: the amount debited to the shop's receivable. */
  invRedeem?: number;
  /** Return lines (negative lines) inside the day's finance invoice, as a positive amount. The invoice is already net of these. */
  invReturns?: number;
  /** Where the finance figures come from: the ledger as posted (normal), or the documents when that day's ledger could not be read. */
  source?: "ledger" | "documents";
};

// ---- lib/finance/today ----

export type TodayDates = { today: string; yesterday: string; first: string; dayN: number; lmFrom: string; lmTo: string };

export type DailyRow = { d: string; ch: "retail" | "ecom"; bills: number; sales: number };

export type SalesSum = { total: number; retail: number; ecom: number; bills: number };

export type ShopDayFlag = "not filed" | "nothing banked" | "no card settlement";

export type ShopDayRow = { code: string; name: string; net: number; cash: number; card: number; banked: number; settled: number; flags: ShopDayFlag[] };

export type ShopIn = {
  code: string;
  name: string;
  days: {
    d: string;
    pos: { net: number; cash: number; card: number };
    dsr: { filed: boolean; dep?: number; to_ho?: number; agency?: number; terminals?: { settle: number }[] };
  }[];
};

// ---- lib/finance/transport ----

export type BillForTotals = {
  id: string;
  month: string;
  vendor: string;
  no: string;
  status: string;
  total: number;
  payable: number;
  paidOn: string;
  paidAmount: number | null;
  paidRef: string;
};

export type Totals = {
  bills: number;
  billed: number;
  /** what the trip check accepts, over every bill */
  payable: number;
  /** draft or disputed: not yet accepted by finance (billed amounts) */
  toCheck: number;
  toCheckBills: number;
  /** verified and not paid: the payable figure finance owes */
  owed: number;
  owedBills: number;
  /** recorded payments */
  paid: number;
  paidBills: number;
  /** paid bills marked before payments were recorded */
  paidNoAmount: number;
};

export type MonthTotals = Totals & { month: string; logged: number };

export type VendorTotals = Totals & { vendor: string };

export type BankDebit = { id: string; date: string; description: string; debit: number; account: string };

export type BankMatch =
  | { state: "matched"; line: BankDebit }
  | { state: "not-found" }
  | { state: "no-payment" };

// ---- lib/hr/payroll-file ----

export type Kind = "text" | "money" | "count" | "date";

export type Column = { key: keyof PayrollRow; label: string; kind: Kind; required?: boolean; aliases: string[] };

export type PayrollRow = {
  id: string;
  name: string;
  designation: string;
  branch: string;
  department: string;
  category: string;
  doj: string | null;
  gross: number;
  net: number;
  penalty: number;
  advance: number;
  loan: number;
  ot_hours: number;
  ot_amount: number;
  absent_days: number;
  leave_balance: number | null;
  leave_entitlement: number | null;
  att_days_late: number;
  att_total_late_mins: number;
  bank_name: string;
  bank_account: string;
  bank_acc_title: string;
};

export type PayrollRead =
  | { ok: true; rows: PayrollRow[]; found: string[]; ignored: string[]; dropped: string[]; hasBank: boolean; notes: string[] }
  | { ok: false; problems: string[] };

// ---- lib/live/addon-reports-feed ----

export type RawRecord = Record<string, unknown>;

export type AddonFeed = {
  generated: string;
  today: string;
  fy_start: string;
  win: { d28: string; d90: string; mtd: string; fy: string };
  age_bands: string[];
  stock_as_of: string;
  clearance_name: string;
  clearance_designs: number;
  note: string;
  locs: [string, string, string][];
  designs: (string | number)[][];
  items: (string | number)[][];
  rows: (string | number)[][];
  /** last year, same month, units per shop per category - the basis for the segment targets */
  ly: Record<string, Record<string, number>>;
};

export type Master = {
  dn: string;
  dd: string;
  cat: string;
  cb: string;
  col: string;
  sz: string;
  itm: string;
  price: number;
  cost: number;
  rej: string;
  nfs: string;
};

export type Sale = { uL: number; vL: number; u28: number; v28: number; u90: number; v90: number; um: number; vm: number; uf: number; vf: number; last: string };

// ---- lib/live/admin-desk ----

export type DeskAccess = {
  /** may assign, finish and decline */
  owner: boolean;
  /** null: the whole book; a list: only these shop codes (offices are not shops, so they drop out) */
  codes: string[] | null;
  /** true: only the requests this login raised */
  ownOnly: boolean;
  /** the locations this login may raise a request for */
  raisePlaces: { code: string; name: string }[];
};

// ---- lib/live/app-config-keys ----

export type ConfigKey = (typeof CONFIG_KEYS)[number]["key"];

// ---- lib/live/assistant ----

export type AskDept = (typeof ASK_DEPTS)[number];

// ---- lib/live/audit ----

export type AuditLoc = { code: string; name: string; units: number; skus: number; negative: number; prime: number };

export type AuditCard = { design: string; colour: string; size: string; units: number; prime: number; price: number };

export type AuditMove = { no: string; date: string; from: string; to: string; units: number };

// ---- lib/live/bank-old-import ----

export type OldStatement = { file: string; account: BankId | null; rows: (ParsedRow & { note: string })[]; skipped: number; from: string; to: string; fresh: number; duplicates: number };

export type OldBankPlan = {
  files: string[];
  statements: OldStatement[];
  book: { total: number; add: BookEntry[]; update: BookEntry[]; conflicts: { old: BookEntry; here: BookEntry }[]; same: number } | null;
  openings: { add: BankOpenings; differ: { bank: BankId; old: Opening; here: Opening }[]; bad: string[] };
};

// ---- lib/live/bank-recon ----

export type BankReconCashRow = { doc: { id: string; store: string; type: string; date: string; amount: number; void?: boolean; details?: Record<string, unknown> } };

// ---- lib/live/bounty-plan ----

export type BountyDoc = {
  updated?: string | null;
  paying?: boolean;
  effective_from?: string | null;
  rules?: Partial<BountyRules>;
  classes?: Record<string, string>;
  designs?: Record<string, { pct?: number; desc?: string; category?: string; note?: string; by?: string; at?: string }>;
  history?: { at: string; by: string; n: number; what: string }[];
};

export type BountyFilter = "act" | "live" | "soon" | "all";

export type Aged = { desc: string; cat: string; held: number; sellable: number; age: number | null; value: number; sold90: number };

export type BountyRow = {
  design: string;
  desc: string;
  cat: string;
  cls: string;
  held: number;
  sellable: number;
  value: number;
  age: number | null;
  band: string;
  offer: string;
  livePct: number | null;
  status: LiveStatus;
  reco: number;
  why: string;
  needs: boolean;
  soon: boolean; // ageing towards the first tier, and the class can qualify
};

export type BountyView = {
  error: string;
  generated: string;
  canEdit: boolean;
  paying: boolean;
  effectiveFrom: string | null;
  rules: BountyRules;
  rows: BountyRow[];
  counts: Record<BountyFilter, number>;
  kpi: { live5: number; live3: number; needs: number; exposure: number; units5: number; value5: number; units3: number; value3: number };
};

export type BountyChanges = { designs: Record<string, number>; classes: Record<string, string> };

// ---- lib/live/card-entries ----

export type EntryKind = "charge" | "topup";

/** One payment card the e-commerce team pays with. Only a nickname and the last 4 digits of the card number are kept. */
export type PayCard = {
  id: string;
  name: string;
  card4: string; // last 4 digits of the card number
  by: string;
  at: string;
  edited_by?: string;
  edited_at?: string;
  deleted_by?: string;
  deleted_at?: string;
};

export type CardEntry = {
  id: string;
  d: string; // YYYY-MM-DD
  /** the PayCard this top-up or spend is on; absent on entries made before cards were set up */
  card?: string;
  kind: EntryKind;
  desc: string; // charges: the merchant as it shows on the card; top-ups: who it was bought through is NOT kept, so "" or a short note
  usd: number; // dollars charged, or dollars received on a top-up
  pkr: number | null; // top-ups only: rupees paid, commission included
  note: string;
  by: string;
  /** logins of everyone who entered or changed it; absent on entries made before 2026-12-29, which are told apart by name */
  makers?: string[];
  at: string;
  edited_by?: string;
  edited_at?: string;
  reviewed_by?: string;
  reviewed_at?: string;
  query?: string; // finance's open question; cleared when the entry is edited or reviewed
  query_by?: string;
  deleted_by?: string;
  deleted_at?: string;
};

export type CardEntriesDoc = { entries: CardEntry[]; cards?: PayCard[] };

// ---- lib/live/aed-vendors ----

/** A person or company the e-commerce team buys AED card balance from. Only the last 4 digits of the card are kept. */
export type AedVendor = {
  id: string;
  name: string;
  commission_pct: number; // taken out of the rupees paid on a top-up
  card4: string; // last 4 digits of the card, or ""
  opening_aed: number; // balance carried in before the first row here ("previous balance")
  note: string;
  by: string;
  at: string;
  edited_by?: string;
  edited_at?: string;
  deleted_by?: string;
  deleted_at?: string;
};

/** One line on a vendor's card: a credit (top-up) or a debit (spend), in AED. */
export type AedRow = {
  id: string;
  vendor: string;
  d: string; // YYYY-MM-DD
  kind: "credit" | "debit";
  desc: string;
  aed: number;
  ref: string; // the statement's tracking id, if any
  card4?: string; // last 4 digits of the card the line went through (statements can mix cards)
  pkr: number | null; // credits: rupees paid to the vendor, commission included
  src: "typed" | "statement";
  note: string;
  by: string;
  at: string;
  edited_by?: string;
  edited_at?: string;
  reviewed_by?: string;
  reviewed_at?: string;
  query?: string;
  query_by?: string;
  deleted_by?: string;
  deleted_at?: string;
};

/** A rupees-per-AED rate set by hand ("Adjust rate"), in force from its date until the next top-up or rate. */
export type AedRate = { vendor: string; d: string; rate: number; by: string; at: string };

export type AedDoc = { vendors: AedVendor[]; rows: AedRow[]; rates: AedRate[] };

/** A row with what the ledger works out for it. */
export type AedLine = AedRow & { balance: number; rate: number | null; pkr_value: number | null; after_comm: number | null; usd: number };

export type AedPlatform = { label: string; n: number; aed: number; pkr: number | null };

export type AedVendorSummary = {
  vendor: AedVendor;
  balance: number; // all dates, opening included
  debits: { n: number; aed: number; pkr: number | null };
  credits: { n: number; aed: number; pkr_paid: number; after_comm: number; n_paid: number };
  rate: { rate: number; d: string } | null; // latest
  mtd: { aed: number; pkr: number | null; month: string; net: number }; // net: credits less debits this month
  platforms: AedPlatform[];
  lines: AedLine[]; // in the date range, newest first
  open: number; // rows not yet reviewed by finance
  last: string; // last row date
};

export type ReviewAction = "review" | "reopen" | "query";

// ---- lib/live/card-ledger ----

export type CardVerdict = "business" | "not_business";

export type ChargeStored = { d: string; t: "c"; raw: string; k: string; usd: number };

export type TopupStored = { d: string; t: "u"; usd: number; pkr: number | null };

export type Store = {
  schema: 1;
  rows: (ChargeStored | TopupStored)[];
  answers: Record<string, CardVerdict>;
  seen: Record<string, { by: string; at: string }>;
  balance_usd: number | null;
  /** how the balance was reached, in words */
  balance_note: string;
  uploads: { at: string; by: string; rows: number; last_date: string }[];
  /** rows that came from the last sheet upload (the first `sheet_count` of `rows`) */
  sheet_count: number;
  /** e-com entries counted on top of the sheet, and those on or before the sheet's last date (not counted) */
  entries: { counted: CardEntry[]; covered: CardEntry[]; all: CardEntry[] };
  /** the payment cards set up, removed ones included */
  cards: PayCard[];
};

export type IncomingRow = { d: string; desc?: string; dr?: number; cr?: number; pkr?: number | null };

export type MonthLine = { key: string; label: string; group: string; n: number; usd: number; pkr: number; uncosted_usd: number };

export type CardMonthSummary = {
  month: string;
  usd: number;
  pkr: number;
  uncosted_usd: number;
  topups: { n: number; usd: number; pkr: number; cost_per_usd: number | null };
  lines: MonthLine[];
};

export type Summary = {
  rows: number;
  first_date: string | null;
  last_date: string | null;
  balance_usd: number | null;
  last_upload: Store["uploads"][number] | null;
  months: CardMonthSummary[];
  unknown: { raw: string; n: number; usd: number; last: string }[];
  doubles: { id: string; label: string; usd: number; first: string; second: string }[];
  cost_note: string;
};

// ---- store -------------------------------------------------------------------------------------------------------------------
export type UploadRow = { id: number; at: string; by: string; row_count: number; last_date: string; balance_usd: number | null; complete: boolean };

export type CardLedgerCardRow = { d: string; kind: "charge" | "topup"; merchant_raw: string | null; merchant_key: string | null; usd: number; pkr: number | null };

export type AnswerRow = { merchant: string; verdict: CardVerdict };

export type SeenRow = { pair_id: string; by: string; at: string };

// ---- lib/live/card-sheet ----

export type ChargeRow = { d: string; desc: string; dr: number };

export type TopupRow = { d: string; cr: number; pkr: number | null };

export type SheetResult = {
  ok: boolean;
  rows: (ChargeRow | TopupRow)[];
  balance: number | null;
  problems: string[];
  stats: { rows: number; charges: number; topups: number; first: string | null; last: string | null; date_carried_forward: number; charged_usd: number; topped_usd: number };
};

// ---- lib/live/cat-sales-feed ----

export type CatSalesRow = {
  cat: string;
  retail: { u30: number; u90: number; u365: number; net90: number };
  ecom: { u30: number; u90: number; u365: number };
  months: Record<string, number>;
  per_mo: number;
};

export type CatSales = {
  generated: string;
  note: string;
  totals: { retail_u90: number; ecom_u90: number; retail_u30: number; ecom_u30: number; per_mo: number };
  categories: CatSalesRow[];
};

// ---- lib/live/catalog-publish ----

export type CatalogCheck = {
  handle: string;
  id: string | null;
  title: string;
  product_type: string;
  status: string;
  images: number;
  alt_missing: number;
  central_units: number;
  published_online: boolean;
  /** Shopify's last-change time for the product when it was checked; a publish is refused if it has moved since. */
  updated_at: string;
  blockers: string[];
  notes: string[];
  can_publish: boolean;
  // exactly what a publish would write, shown as a preview before the confirm box
  plan: { set_active: boolean; publish_online: boolean; alt_text: string | null; pictures_to_label: number };
};

export type ProductByHandle = {
  productByHandle: {
    id: string;
    title: string;
    status: string;
    productType: string;
    updatedAt: string;
    media: { nodes: ImageMedia[] };
    variants: { nodes: { barcode: string | null }[] };
    publishedOnPublication: boolean;
  } | null;
};

// ---- lib/live/catalog-triage ----

export type Triage = {
  refreshed_at: string;
  /** Active, not on the website, and no stock anywhere in GTech. For the sold-out links of the Website tab. */
  sold_out: { id: string; title: string; handle: string; cat: string; created: string }[];
  note: string;
  unpublished_active: number;
  with_central_stock: number;
  photo_ready_central: number;
  est_central_value_rs: number;
  est_ecom_value_rs: number;
  est_photoready_value_rs: number;
  est_network_value_rs: number;
  match: { variants: number; with_barcode: number; matched: number; match_rate_pct: number };
  by_category: { cat: string; products: number; units_central: number; units_network: number; est_value_central: number }[];
  top: { title: string; handle: string; cat: string; price: number; units_central: number; units_ecom: number; units_network: number; est_value_central: number; has_img: boolean; created: string }[];
};

export type CatalogTriageConn<T> = { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: T[] };

export type VariantNode = { barcode: string | null; sku: string | null };

export type CatalogTriageProductNode = {
  id: string;
  title: string;
  handle: string;
  productType: string | null;
  createdAt: string | null;
  featuredImage: { url: string } | null;
  priceRangeV2: { minVariantPrice: { amount: string } | null } | null;
  variants: CatalogTriageConn<VariantNode>;
};

/** One category page in the store's menus. `showing` = products on the website in it with no stock. */
export type WebsiteCategory = { id: string; handle: string; title: string; manual: boolean; count: number; updatedAt: string; showing: number };

/** `sizes` is [in stock, in all]; `sold` is the units ordered online in the last CATEGORY_ORDER_DAYS finished days; `outlet` is a factory outlet piece. */
export type WebsiteProduct = { id: string; handle: string; title: string; stock: number; live: boolean; created: string; sizes: [number, number]; sold: number; outlet: boolean };

/** The switch of the daily category order job. */
export type CategoryOrderSwitch = { on: boolean; by?: string; at?: string };

/** A sold-out product without a link: the page it could go to, and where that idea comes from. */
export type SoldOutRow = { handle: string; title: string; cat: string; created: string; target: string; from: "ata" | "rule" | "" };

export type SoldOutLinks = { at: string; rows: SoldOutRow[]; fresh: number; linked: number; links: number; targets: string[] };

export type CatalogTriageRow = {
  id: string;
  title: string;
  handle: string;
  cat: string;
  price: number;
  created: string;
  has_img: boolean;
  total: number; // network units, all locations
  central: number; // e-com + factory + TWH units
  ecom: number;
  matched: number;
  variants: number;
};

// ---- lib/live/ceo ----

export type CeoNote = { at: string; question: string; answer: string };

export type CeoNoteRow = { id: number; at: string; question: string; answer: string };

// ---- lib/live/claude-check ----

export type ClaudeJson<T> = { ok: true; value: T } | { ok: false; error: string };

// ---- lib/live/commission-feed ----

export type V2 = {
  base_tiers?: { min_achievement_pct?: number; amount?: number }[];
  accelerator?: { rate_pct?: number };
  cash_reward?: { slabs?: { min_bill?: number; bonus?: number }[] };
  manager?: { size_bands?: { band?: string; min_target?: number; tiers?: { min_achievement_pct?: number; amount?: number }[] }[] };
  aged_bounty?: { tiers?: unknown; excludes?: unknown };
  archive?: Record<string, { base_tiers?: unknown; cash_slabs?: unknown; manager_size_bands?: unknown }>;
  regional?: {
    _from?: string;
    tiers_pct?: number[];
    gate?: { shop_min_pct?: number; min_shops?: Record<string, number> };
    territories?: Record<string, { label?: string; manager_name?: string; manager_code?: string; shops?: string[] }>;
  };
};

export type Seller = { code: string; name: string; net: number };

export type CommissionFeedBill = {
  no: string;
  loc: string;
  d: string;
  cust: string;
  nm: string;
  custRaw: string;
  phone: string;
  code: string;
  name: string;
  et: Date;
  net: number;
  cash: number;
  card: number;
  redeem: number;
  onacct: number;
  items: number;
  free: number;
  sellers: Seller[];
};

export type Purchase = {
  loc: string;
  d: string;
  cust: string;
  phone: string;
  match: string;
  code: string;
  name: string;
  first_et: Date;
  last_et: Date;
  net: number;
  cash: number;
  card: number;
  redeem: number;
  onacct: number;
  bills: CommissionFeedBill[];
  names: Set<string>;
  phones: Set<string>;
  sellers: Seller[];
  flags: string[];
  max_gap_min: number;
  shared: boolean;
};

export type CommissionBountyRules = { tiers?: unknown; basis?: string; exclude_classes?: string[] };

export type CommissionStaff = Record<string, unknown> & { code: string; name: string; store_code: string; head_office: number; till_cash: number };

export type CommissionManager = { code: string; name: string; store: string; store_code: string; source: string; band: string | null; shop_net: number; shop_target: number; shop_achievement: number | null; manager_pay: number };

export type TillLedgerRow = {
  dt: string;
  bill: string;
  bills: string[];
  split: boolean;
  loc: string;
  shop: string;
  code: string;
  name: string;
  shared: boolean;
  sellers: { code: string; name: string; net: number; pct: number; rs: number }[];
  customer: string;
  bill_net: number;
  cash: number;
  card: number;
  reward: number;
  paid_base: number;
  redeem: number;
  flags: string[];
  max_gap_min: number;
};

export type BountyLedgerRow = { dt: string; bill: string; loc: string; shop: string; code: string; name: string; dn: string; desc: string; net: number; pct: number; bounty: number };

export type CommissionFeed = {
  generated: string;
  month: string;
  /** True while Ata has not approved this month's targets. Missing on statements closed before 2027. */
  target_pending?: boolean;
  model: string;
  preview: boolean;
  commission_locked: boolean;
  as_of: string;
  elapsed_days: number;
  days_in_month: number;
  note: string;
  rewards: Record<string, unknown>;
  totals: { head_office: number; bounty: number; manager_pay: number; till_cash: number; staff: number; managers: number };
  staff: CommissionStaff[];
  managers: CommissionManager[];
  roster_warnings: { shop: string; shop_code: string; kind: string; who: string; code: string; note: string }[];
  regions: Record<string, unknown> | null;
  /** each shop's own net sales for the month (every bill, manager's and unassigned too), same days as the staff rows */
  shop_nets?: Record<string, number>;
  /** each shop's month target from the targets document (the figure that pays the commission) */
  shop_targets?: Record<string, number>;
};

/** A closed pay month without its statement (app_commission_history). */
export type ClosedMonthHead = {
  month: string;
  closed_at: string;
  closed_by: string;
  rates_from: string;
  summary: { ladder: number; bounty: number; manager_pay: number; till_cash: number; head_office_total: number; staff: number; managers: number };
};

/** A statement that was replaced when its month was closed again. */
export type ReclosedMonth = { replaced_at: string; replaced_by: string; reason: string; closed_at: string; closed_by: string; summary: ClosedMonthHead["summary"] };

/** A closed pay month: the final statement and its bill-level ledger, stored once. */
export type ClosedMonth = ClosedMonthHead & { feed: CommissionFeed; ledger: CommissionFeedPack["ledger"] };

export type CommissionFeedPack = { at: number; feed: CommissionFeed; ledger: { generated: string; month: string; as_of: string; till_total: number; bounty_total: number; till: TillLedgerRow[]; bounty: BountyLedgerRow[] } };

export type CommissionFeedModel = {
  base: { min: number; amount: number }[];
  accelRate: number;
  slabs: { min: number; bonus: number }[];
  bands: { band: string; min: number; tiers: { min: number; amount: number }[] }[];
};

export type Meta = { loc: string; d: string; et: Date; cust: string; phone: string; cash: number; card: number; redeem: number; onacct: number; is_return: string };

// ---- lib/live/contribution-margin ----

export type MarginRow = {
  channel: string;
  units: number;
  net_sale: number;
  discount: number;
  returns: number;
  cogs: number;
  contribution: number;
  margin_pct: number | null;
  discount_pct: number | null;
  /** units whose cost is missing from MasterData; absent on a copy saved before it was counted */
  units_no_cost?: number;
};

export type ContributionMargin = {
  refreshed_at: string;
  window_days: number;
  period_start: string;
  period_end: string;
  match_pct: number;
  by_channel: MarginRow[];
  ecom_margin_pct: number | null;
  caveat: string;
};

// ---- lib/live/courier-recon ----

export type RunRow = { id: number; courier: string; label: string; file_name: string; by_email: string; by_name: string; at: string; recheck_of: number | null; removed: { by: string; at: string; reason: string } | null; summary: RunSummary };

export type RunListItem = RunRow & { rechecked_as: number | null };

export type CompactRow = { id: number; courier: string; label: string; file_name: string; at: string; recheck_of: number | null; removed: unknown; proposed?: unknown; compact: [string, string, CourierCat, string, Flag][] };

export type OldRunPlan = { id: number; courier: string; label: string; file_name: string; at: string; rows: number; state: "new" | "here" | "conflict"; removed: boolean; recheck_of: number | null };

// ---- types ------------------------------------------------------------------------------------------
export type CreativeFeedBuildSignals = Record<"clear_it" | "ride_it" | "new_arrival" | "category_push" | "shoot", number>;

export type CreativeFeedBuildShop = { name: string; units: number };

// one design, as the builder shapes it (the feed's designs record carries these fields)
export type CreativeFeedBuildDesign = {
  design: string;
  desc: string;
  cat: string;
  dept: string;
  units: number;
  online: number;
  shops_units: number;
  factory: number;
  shops: CreativeFeedBuildShop[];
  sizes_online: string[];
  sizes_shops: string[];
  colours: number;
  colours_list: string[];
  s30: number;
  s90: number;
  ticket: number;
  now_price: number;
  offer: string;
  offer_depth: number;
  bonus_pct: number;
  stage: "new" | null;
  age_days: number | null;
  first_sale: string | null;
  images: string[];
  has_image: boolean;
  url: string | null;
  signals: CreativeFeedBuildSignals;
  one_size: boolean;
  limited_sizes: boolean;
  best_signal: string;
  score: number;
};

export type Acc = {
  design: string;
  desc: string;
  cat: string;
  dept: string;
  units: number;
  online: number;
  shops_units: number;
  factory: number;
  shops: Record<string, number>;
  sizes_online: Set<string>;
  sizes_shops: Set<string>;
  colours: Set<string>;
  colour_units: Record<string, number>;
  s30: number;
  s90: number;
  ticket: number;
  images: Set<string>;
  handle?: string;
};

// a candidate as built here; cast to CreativeCandidate[] at the end (the feed type has no `image`)
export type Cand = Record<string, unknown> & { id: string; signal: string; score: number; design: string | null; desc: string; cat: string | null };

export type CategoryTargetsFeed = {
  categories?: { category: string; gtech_cat?: string; target?: number; pace_pct?: number | null; stock_flag?: string }[];
};

export type CalendarFeed = { annual_moments?: { date: string; label?: string; end?: string | null; offer?: string | null; cancelled?: boolean }[] };

export type FeedInputs = {
  stock: StockExplorer;
  offers: Record<string, { offer?: string | null }>;
  newArrivals: Record<string, NewArrival>;
  images: ImageIndex;
  shopNames: Record<string, string>;
  bountyPct: Record<string, number>;
  meta: MetaTree | null;
  categoryTargets: CategoryTargetsFeed | null;
  calendar: CalendarFeed | null;
  note: string;
  now: Date;
};

// ---- lib/live/creative-feed-sources ----

export type NewArrival = { age_days: number; first_sale: string };

export type ImageIndex = {
  synced_at: string;
  by_barcode: Record<string, string>;
  by_sku: Record<string, string>;
  barcode_product: Record<string, string>;
  products: number;
  variants_truncated: number;
};

export type MetaAd = {
  id: string;
  name: string;
  status: string;
  metrics: { spend: number; roas: number; ctr: number; freq: number };
};

// same shape the legacy builder read from data/marketing/perf_report.json (campaign > ad set > ad, last 7 days)
export type MetaTree = {
  campaign: { name: string; since: string | null; until: string | null };
  adsets: { id: string; name: string; end: string | null; ads: MetaAd[] }[];
}[];

export type CreativeFeedSourcesProductNode = {
  handle: string;
  featuredMedia?: { preview?: { image?: { url?: string | null } | null } | null } | null;
  media?: { nodes?: { image?: { url?: string | null } | null }[] } | null;
  variants?: { pageInfo?: { hasNextPage?: boolean }; nodes?: { sku?: string | null; barcode?: string | null }[] } | null;
};

export type ProductsPage = {
  products: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: CreativeFeedSourcesProductNode[] };
};

// ---- lib/live/creative-jobs ----

export type JobStatus = (typeof CREATIVE_STATUSES)[number];

export type CreativeJob = {
  id: string;
  week: string;
  source: string;
  candidate_id: string | null;
  signal: string;
  score: number | null;
  design: string | null;
  desc: string;
  title: string | null;
  cat: string | null;
  format: string;
  format_options?: string[];
  channel: string;
  message: string;
  why: string;
  needs_shoot: boolean;
  status: JobStatus;
  order: number;
  due: string | null;
  due_by?: string | null;
  item_base?: string | null;
  adset?: { id: string | null; name: string; campaign?: string } | null;
  offer_text?: string | null;
  ads_at_request?: string[] | null;
  links: string[];
  notes: { by: string; at: string; text: string }[];
  added_by: string;
  added_at: string;
  status_by?: string;
  status_at?: string;
  shot_at?: string;
  made_at?: string;
  posted_at?: string;
  edited_by?: string;
  edited_at?: string;
  dropped?: boolean;
};

export type LiveStock = {
  units: number;
  online: number;
  shops_units: number;
  ticket: number | null;
  now_price: number | null;
  offer: string | null;
  /** how many Shopify photos the design has */
  images: number;
  /** the first Shopify product photo, shown beside the job as in the legacy app; null when the design has none */
  image: string | null;
  out_of_stock: boolean;
  low_stock: boolean;
  missing: boolean;
};

export type WentLive = { name: string; spend_7d: number; roas: number | null; ctr: number | null };

export type WeekJob = CreativeJob & { live: LiveStock | null; went_live: WentLive[] | null };

export type WeekDoc = { week: string; built_at?: string; built_from?: string | null; jobs: CreativeJob[] };

export type CreativeJobsDoc = {
  updated: string | null;
  settings: { brand_notes: string; week_jobs: number };
  weeks: Record<string, WeekDoc>;
};

export type WeekView = {
  week: string;
  jobs: WeekJob[];
  todayTop: WeekJob[];
  openCount: number;
  done: WeekJob[];
  settings: CreativeJobsDoc["settings"];
  feed: CreativePlan;
  candidates: CreativeCandidate[];
  /** designs that have a shot, made or posted job in any week (drives the shoot list) */
  shotDesigns: string[];
};

// ---- storage -------------------------------------------------------------------------------------
// The plan is read as one Doc (all weeks and jobs, the same shape the planner works on) and saved by writing only the
// rows that changed since the read. Every read and write throws on failure.
export type SettingsRow = { id: number; brand_notes: string; week_jobs: number; updated_at: string };

export type WeekRow = { week: string; built_at: string; built_from: string | null };

export type JobRow = {
  id: string;
  seq: number;
  week: string;
  source: string;
  candidate_id: string | null;
  signal: string;
  score: number | null;
  design: string | null;
  description: string;
  title: string | null;
  cat: string | null;
  format: string;
  channel: string;
  message: string;
  why: string;
  needs_shoot: boolean;
  status: JobStatus;
  sort_order: number;
  due: string | null;
  due_by: string | null;
  item_base: string | null;
  adset_id: string | null;
  adset_name: string | null;
  adset_campaign: string | null;
  ads_at_request_taken: boolean;
  offer_text: string | null;
  dropped: boolean;
  status_by: string | null;
  status_at: string | null;
  shot_at: string | null;
  made_at: string | null;
  posted_at: string | null;
  edited_by: string | null;
  edited_at: string | null;
  added_by: string;
  added_at: string;
};

export type LinkRow = { job_id: string; pos: number; url: string };

export type CreativeJobsNoteRow = { job_id: string; pos: number; by: string; at: string; note: string };

export type AdRow = { job_id: string; pos: number; ad_id: string };

export type FormatRow = { job_id: string; pos: number; format: string };

export type Snapshot = { settings: string; weeks: Map<string, string>; jobs: Map<string, string> };

// ---- lib/live/creative-plan ----

export type CreativeCandidate = {
  id: string;
  signal: string;
  rank: number;
  score: number;
  design: string;
  desc: string;
  cat?: string;
  item_base?: string;
  format?: string;
  format_options?: string[];
  channel?: string;
  colours?: string[];
  message?: string;
  why?: string;
  needs_shoot?: boolean;
  brief?: Record<string, string>;
  adset?: { id: string; name: string; campaign?: string } | null;
  ref_ad?: string | null;
  ad_numbers?: unknown;
  url?: string | null;
  due_by?: string | null;
  offer_text?: string | null;
  offer_pending?: boolean;
  campaign_dates?: unknown;
  title?: string | null;
};

export type CreativeShootItem = {
  design: string;
  desc: string;
  cat: string;
  units: number;
  online: number;
  offer: string | null;
  bonus_pct: number;
  score: number;
  colours: number;
};

export type CreativeRules = {
  week_jobs: number;
  mix: Record<string, number>;
  max_share_one_category?: number;
  no_repeat_days?: number;
  low_stock_units?: number;
  ad_need?: { cooldown_days?: number };
  // the plain-words reason for each signal, shown on the Rules tab
  formulas?: Record<string, string>;
};

export type CreativeCategoryRow = {
  cat: string;
  units: number;
  s30: number;
  designs: number;
  cover_months: number | null;
};

export type CreativePlan = {
  generated: string;
  stock_as_of: string;
  images_synced: string;
  note: string;
  totals: Record<string, number>;
  rules: CreativeRules;
  categories?: CreativeCategoryRow[];
  candidates: CreativeCandidate[];
  shoot_list: CreativeShootItem[];
  ad_sets?: Record<
    string,
    {
      name?: string;
      campaign?: string;
      campaign_since?: string | null;
      campaign_until?: string | null;
      adset_end?: string | null;
      ads?: { id: string; name?: string; spend_7d?: number; roas?: number | null; ctr?: number | null }[];
    }
  >;
  designs?: Record<string, CreativeDesignStock>;
};

// Per-design stock and price from the feed (units and public prices only).
export type CreativeDesignStock = {
  units: number;
  online: number;
  shops_units: number;
  ticket: number | null;
  now_price: number | null;
  offer: string | null;
  /** Shopify product photo URLs for the design (at most six), first one is the hero */
  images: string[];
};

// ---- lib/live/creative ----

export type Shot = {
  design: string;
  colour: string;
  sold: number;
  onHand: number;
  price: number;
  offer: boolean;
  photo: string;
};

// ---- lib/live/customers ----

export type Segment = { key: string; label: string; size: number; avg: number; vip: number };

export type Band = { label: string; size: number };

export type StoreCount = { name: string; customers: number };

export type CustomersView = {
  customers: number;
  repeat: number;
  captured: number;
  segments: Segment[];
  bands: Band[];
  stores: StoreCount[];
  ecomCustomers: number;
  ecomRepeat: number;
  ecomCaptured: number;
  ecomAlsoRetail: number;
  ecomSegments: Segment[];
};

// ---- lib/live/discount-feed ----

export type Scored = {
  design_no: string;
  bc: string;
  design_desc: string;
  category: string;
  units_90d: number;
  velocity_mo: number;
  on_hand: number;
  stock_value_pkr: number;
  dos_months: number | null;
  margin_pct: number;
  post_b2g1_margin_pct: number;
  reco: string;
  reason: string;
};

export type DiscountOffer = {
  offer: string;
  type: string;
  entry_no: string;
  barcodes?: number;
  colours?: number;
  sizes?: number;
  stores?: number;
  price_from?: number;
  price_to?: number;
};

export type ActivePromo = {
  entry_no: string;
  name: string;
  type: string;
  starts: string;
  ends: string;
  days_left: number;
  designs: number;
  locations: number;
  is_b2g1: boolean;
};

export type DiscountLive = {
  refreshed_at: string;
  source: string;
  one_campaign_at_a_time: boolean;
  active_promos: ActivePromo[];
  b2g1: {
    live_designs: number;
    assessable: number;
    keep: number;
    remove: number;
    review: number;
    stock_units_on_promo: number;
    stock_value_on_promo_pkr: number;
    designs: RawRecord[];
  };
  offers: Record<string, DiscountOffer>;
  offers_note: string;
  promo_locations: Record<string, RawRecord[]>;
  conditional_promos: { type: string; name: string; designs: number }[];
  add_candidates: { count: number; stock_value_pkr: number; designs: RawRecord[] };
  note: string;
};

export type DiscountReco = {
  refreshed_at: string;
  campaign: { name: string; code: string; goal: string; effective_discount_pct: number; note: string };
  source: string;
  summary: {
    designs_scored: number;
    reco_b2g1: number;
    reco_full: number;
    reco_clear: number;
    b2g1_stock_value_pkr: number;
    clear_stock_value_pkr: number;
  };
  recommend_b2g1: RawRecord[];
  keep_full_price: RawRecord[];
  clear_deep: RawRecord[];
  promo_calendar: { window_days: number; active_now: number; one_day_entries: number; promos: RawRecord[]; note: string };
};

export type DiscountAssignments = { generated: string; note: string; b2g1: string[]; clear: string[] };

export type DiscountFeedPack = { at: number; rows: Scored[]; live: DiscountLive; reco: DiscountReco; assignments: DiscountAssignments };

// ---- lib/live/ecom-board ----

export type CardKey = (typeof CARDS)[number][0];

// ---------- Shopify order store ----------
export type Ff = { at: string; up: string; st: string; co: string; cn: string };

export type Ord = {
  n: string;
  at: string; // ISO UTC
  cx: boolean;
  fin: string;
  ful: string;
  tot: number;
  ref: number;
  cod: boolean;
  tags: string[];
  city: string;
  cname: string; // delivery name
  cphone: string; // delivery phone
  idx: number | null; // customer's order number (1 = first order)
  src: string;
  items: { sku: string; q: number; nm: string }[];
  ff: Ff[];
};

export type EcomBoardNode = {
  name: string;
  createdAt: string;
  cancelledAt: string | null;
  displayFinancialStatus: string | null;
  displayFulfillmentStatus: string | null;
  totalPriceSet: { shopMoney: { amount: string } | null } | null;
  totalRefundedSet: { shopMoney: { amount: string } | null } | null;
  paymentGatewayNames: string[] | null;
  tags: string[] | null;
  shippingAddress: { city: string | null; name: string | null; phone: string | null } | null;
  customerJourneySummary: { customerOrderIndex: number | null; firstVisit: { source: string | null; sourceType: string | null; utmParameters: { source: string | null; medium: string | null } | null } | null } | null;
  lineItems: { nodes: { sku: string | null; quantity: number; name: string | null }[] };
  fulfillments: { createdAt: string; updatedAt: string; displayStatus: string | null; trackingInfo: { company: string | null; number: string | null }[] }[] | null;
};

export type Page = { orders: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: EcomBoardNode[] } };

// ---------- GTech dispatches and returns ----------
export type Ship = { dc: string; date: string; order: string; courier: string; cn: string; retDc: string; retDate: string };

/** One e-com order as XStak's order engine has it (lib/live/xstak-orders.ts). */
export type XstakOrder = { order: string; status: string; tracking: string; courier: string; cn: string; at: string };

// ---------- the board ----------
export type Clock = { step: string; who: string; due: string; left_h: number };

export type BoardRow = {
  n: string;
  placed: string; // PKT "YYYY-MM-DD HH:MM"
  age_h: number;
  tot: number;
  pay: string; // COD / Prepaid
  fin: string;
  city: string;
  customer: string;
  contact: string; // delivery name
  phone: string; // delivery phone
  items: string;
  stage: string;
  courier: string;
  cn: string;
  courierStatus: string;
  booked: string;
  daysOnRoad: number | null;
  gtech: string; // dispatch challan + date
  gtechReturn: string;
  attempt: string; // last failed attempt: when + reason
  lastStep: string; // PostEx last step
  paid: string; // PostEx settlement
  cod: number | null;
  flags: string[];
  outcome: EcomDeskOutcome | "";
  /** Earlier call results for this order, oldest first (not the current one). */
  outcomeHist?: string[];
  noStock: string[];
  clock: Clock | null;
  owner: string;
  dispatchLagH?: number;
};

export type CardOut = { key: CardKey; title: string; help: string; owner: string; n: number; late: number; soon: number; timed: boolean; partial: boolean; rows: BoardRow[] };

/** `contact`, `phone` and `city`: the delivery name, phone and city of the Shopify order (blank when the order is outside the 60-day pull). */
export type CourierShip = Ship & { status: string; state: CourierState; days: number; amount: number | null; shopify: string; contact: string; phone: string; city?: string };

export type CourierState = "delivered" | "returned" | "coming_back" | "not_posted" | "in_transit" | "missing";

export type CourierCard = {
  courier: string;
  dispatched: number;
  delivered: number;
  returned: number;
  coming_back: number;
  not_posted: number;
  /** Amount of the stuck returns (courier says returned, no return posted in GTech). Absent on a board saved before this was added. */
  not_posted_value?: number;
  in_transit: number;
  missing: number;
  missing_value: number;
  return_rate: number | null;
  first: string;
  last: string;
  source: string;
};

export type PostexMoney = {
  parcels: number;
  statuses: { st: string; n: number }[];
  unsettled: { n: number; cod: number; net: number; over7: number; over7_net: number };
  settled: { n: number; net: number };
  unknown: number; // delivered, payment state not read yet
  charges: { delivered: number; returns: number; per_delivered: number | null };
  returns: { n: number; rate_pct: number | null };
  receipts: { cpr: string; date: string; n: number; net: number }[];
};

/** A courier's GTech e-com totals since COURIER_HISTORY_FROM (lib/live/ecom-board.ts getCourierHistory). */
export type CourierHistory = {
  courier: string;
  dispatched: number;
  /** returns posted in GTech against the dispatch challan */
  returned: number;
  first: string;
  last: string;
  return_rate: number | null;
  /** what the courier's own files (Finance > Courier runs) say about these dispatches; absent when no file lists any */
  file?: CourierFileCount;
};

/** Dispatches of one courier by the status in the courier's latest file that lists them. listed = delivered + returned + open. */
export type CourierFileCount = { listed: number; delivered: number; returned: number; open: number; /** stuck returns: returned in the courier's file, no return posted in GTech against the challan */ stuck?: number; stuck_value?: number };

/** What the courier's latest uploaded file says about a dispatch; "unlisted" = in no file. */
export type OlderParcelFile = "delivered" | "returned" | "other" | "unlisted";
/** One GTech dispatch of a courier with no live feed, for the parcel list behind its card. */
export type OlderParcel = { dc: string; date: string; order: string; cn: string; amount: number | null; file: OlderParcelFile; retDc: string; retDate: string };

export type Board = {
  built: string;
  ordersInWindow: number;
  sources: { shopify: string; postex: string; gtech: string; stock: string; postexLive: boolean; xstak?: string };
  progress: ReturnType<typeof detailProgress> | null;
  kpi: { within24Pct: number | null; p50h: number | null; dispatched: number; late: BoardRow[] };
  cards: CardOut[];
  couriers: CourierCard[];
  courierShips: CourierShip[];
  postex: PostexMoney | null;
  window: { board: string; couriers: string; from: string };
};

export type Px = DeskParcel & { h: PxHistory | null; settle: boolean | null; sdate: string; cpr: string };

// ---- lib/live/ecom-campaigns ----

export type MetaCampaignSnap = {
  id: string;
  name: string;
  objective: string;
  effective_status: string;
  account?: string;
  account_name: string;
  since?: string | null;
  daily_budget_pkr: number | null;
  spend_pkr: number;
  purchases: number;
  revenue_pkr: number;
  roas: number;
  frequency: number;
  impressions: number;
  ctr_pct: number;
  cpc_pkr: number;
};

export type MetaCampaignsFile = {
  refreshed_at: string;
  data_source: string;
  data_source_note: string;
  ad_accounts: { id: string; name: string; error?: string }[];
  period_options: { key: string; label: string; is_default?: boolean }[];
  periods: Record<
    string,
    {
      date_range?: string;
      summary: { active_campaigns: number; total_spend_pkr: number; total_purchases: number; estimated_revenue_pkr: number; blended_roas: number };
      campaigns: MetaCampaignSnap[];
    }
  >;
};

// Google, Snapchat and TikTok share one shape in the feeds: a summary and a campaign list per window.
export type OtherChannelFile = {
  as_of: string;
  source: string;
  account: string;
  currency: string;
  connected?: boolean;
  active?: boolean;
  note?: string;
  attribution_note?: string;
  periods: Record<
    string,
    {
      summary: { spend_pkr: number; roas: number; value_pkr?: number; conversions?: number; purchases?: number; clicks?: number; impressions?: number };
      campaigns: { name: string; spend_pkr: number; roas?: number; conversions?: number; value_pkr?: number }[];
    }
  >;
};

// Curated MENDEEZ -> agency priorities. No source in this app yet, so the report always carries directives: null.
export type CuratedDirectives = {
  updated: string;
  title: string;
  note: string;
  actions: { priority: number; tag: string; added?: string; text: string }[];
};

export type PerfReport = {
  generated: string;
  available: boolean;
  latest_day: string;
  window: string;
  note: string;
  tree: {
    campaign: {
      id: string;
      name: string;
      status: string;
      objective: string;
      since: string | null;
      budget: number | null;
      metrics: { spend: number; purchases: number; revenue: number; roas: number; frequency?: number };
    };
    adsets: {
      id: string;
      name: string;
      status: string;
      optimization: string;
      learning?: string | null;
      start?: string | null;
      end?: string | null;
      budget: number | null;
      metrics: { spend: number; purchases: number; revenue: number; roas: number };
    }[];
  }[];
  budget_pacing: { id: string; name: string; status: string; daily_budget: number | null; spend_yesterday: number | null; util_pct: number | null }[];
  change_log: { at: string; actor: string; type: string; label: string; object_name: string; old?: unknown; new?: unknown }[];
  directives?: CuratedDirectives | null;
};

export type ThinkActions = {
  generated: string;
  available: boolean;
  window: { from: string; to: string; data_dates: number };
  summary: { calls_actionable: number; compliance_pct: number | null; judged_calls: number; median_hours_to_act: number | null; agency_changes_7d: number; meta_auto_changes_7d: number };
  calls: {
    data_date: string;
    campaign: string;
    action: string;
    label: string;
    status: string;
    what: string;
    issued_at_pkt: string;
    acted_at_pkt: string | null;
    hours_to_act: number | null;
    spend_7d: number | null;
  }[];
  open_items: { data_date: string; campaign: string; action: string; status: string; spend_7d: number | null; hours_open: number | null; reason: string }[];
  note: string;
};

// Daily engine: the campaign judgement built from the live Meta pull (lib/live/meta-ads-daily.ts).
export type AdsDailyFile = {
  data_date?: string;
  generated?: string;
  totals?: {
    yesterday?: { spend: number; roas: number | null; purchases: number };
    last_7d?: { spend: number; roas: number | null; purchases: number };
    prev_7d?: { spend: number; roas: number | null; purchases: number };
  };
  campaigns?: { name: string; action?: string | null; label?: string | null; reason?: string | null }[];
  portfolio_findings?: (string | { text?: string; label?: string })[];
};

// Ad-level creative board, built from the live Meta ad-level pull (lib/live/meta-ads.ts).
export type AdCreativesFile = {
  refreshed_at?: string;
  window?: string;
  source?: string;
  note?: string;
  count?: number;
  top: {
    name: string;
    campaign: string;
    status?: string;
    account?: string;
    spend: number;
    revenue?: number;
    roas: number;
    purchases?: number;
    cpa?: number | null;
    ctr: number;
    freq: number;
    tag: string;
  }[];
};

// Mergn retention journeys (email / SMS). Fields as the legacy renderMergn reads them.
export type MergnFile = {
  as_of?: string;
  window?: string;
  headline?: { attributed_revenue_pkr: number; conversions: number; journeys_share_pct: number | null };
  channels?: { channel: string; conv: number; revenue_pkr: number; roi_pct: number | null }[];
  journeys?: { name: string; status: string; ctr: number | null; conv: number; revenue_pkr: number }[];
  flags?: string[];
};

// ---- lib/live/ecom-cockpit ----

export type PerfTargets = {
  refreshed_at: string;
  month: string;
  targets: { sales_target_booked: number; spend_target: number; booked_mer_target: number };
  pace: { booked_mtd: number; projected_eom: number; gap_to_target: number; required_per_day: number; status: string; days_left: number };
  spend_30d_rate: number;
  spend_pace_pct: number;
  focus_categories: string[];
  restock_risk_categories: string[];
  roas_targets: { gate: number; scale: number; floor: number };
  mode: string;
  mode_note: string;
  moves: string[];
  creative_live_winners: number;
  creative_fatiguing: number;
  live_sale: { label: string; end: string; days_left: number } | null;
  note: string;
};

export type CategoryTargets = {
  generated: string;
  available: boolean;
  month: string;
  days_in_month: number;
  days_elapsed: number;
  days_left: number;
  categories: {
    category: string;
    share_pct: number;
    target: number;
    mtd: number;
    pace_pct: number | null;
    status: string;
    required_per_day: number | null;
    stock_flag: string;
    cover_days: number | null;
    sellable_units: number | null;
    push: boolean;
  }[];
  totals: { target: number; mtd: number; pace_pct: number; required_per_day: number; run_rate_per_day: number; status: string };
  note: string;
};

// ---- lib/live/ecom-intake ----

export type EcomIntakeRow = { created_at: string; total: number | string | null; payment_method: string | null };

export type IntakeDay = { day: string; orders: number; value: number; cod: number };

export type Intake = {
  from: string;
  to: string;
  days: IntakeDay[];
  orders: number;
  value: number;
  codShare: number | null;
  generated: string;
};

// ---- lib/live/ecom-ops ----

export type OpsOrder = {
  name: string;
  at: string;
  ageHours: number;
  city: string;
  /** delivery name and phone from the Shopify order, for the desk that calls the customer */
  contact: string;
  phone: string;
  total: number;
  cod: boolean;
  fulfillment: string;
  financial: string;
  items: string;
  qty: number;
  flags: string[];
  outcome: EcomDeskOutcome | "";
  /** Earlier call results for this order, oldest first (not the current one). */
  outcomeHist?: string[];
};

export type EcomOpsNode = {
  name: string;
  createdAt: string;
  cancelledAt: string | null;
  sourceName: string | null;
  displayFulfillmentStatus: string;
  displayFinancialStatus: string;
  paymentGatewayNames: string[];
  shippingAddress: { city?: string | null; name?: string | null; phone?: string | null } | null;
  totalPriceSet: { shopMoney: { amount: string } };
  lineItems: { nodes: { name: string; quantity: number; sku: string | null }[] };
};

// ---- lib/live/ecom-plan ----

export type PlanWeek = { dates: string; theme: string; message: string; lead_with: string[]; why: string };

export type PlanMonth = {
  month: string;
  chapter: string;
  runs: string;
  state: string;
  state_note?: string;
  next_chapter?: string;
  idea: string;
  ecom: { target: string; ads_budget: string; sms_budget: string; steer_by: string; last_year?: string };
  rules: string[];
  weeks: PlanWeek[];
  creative: { title: string; each_week: string[]; once: string[]; do_not: string[] };
  ads: { title: string; split: string[]; tests: string[]; land_on: string; report_weekly: string[]; data_gap?: string };
  stock: { title: string; as_of: string; note: string; cols: string[]; rows: (string | number)[][]; warning?: string };
  open: string[];
};

export type CampaignPlan = { updated: string; scope: string; months: PlanMonth[] };

export type PlanNote = {
  id: number;
  month: string;
  text: string;
  by: string;
  at: string;
  done: boolean;
  done_by: string | null;
  mine: boolean;
};

export type RawNote = {
  id: number;
  month: string;
  text: string;
  by: string;
  by_name?: string;
  at: string;
  done?: boolean;
  done_by?: string;
  done_by_name?: string;
};

export type NotesDoc = { schema: number; next_id: number; notes: RawNote[] };

// ---- lib/live/ecom-postex-desk ----

export type DeskParcel = {
  cn: string;
  ref: string; // Shopify order name (MND-123456) or "" for manual slips
  st: string; // PostEx transactionStatus
  at: string; // booking time, PKT "YYYY-MM-DDTHH:MM:SS"
  cod: number;
  fee: number; // PostEx fee + tax
  rfee: number; // return (reversal) fee + tax
};

export type PxEvent = { c: string; m: string; at: string };

export type PxHistory = {
  last: PxEvent | null;
  attempts: number;
  att_at: string;
  att_reason: string;
  ret_at: string;
  events: PxEvent[];
};

export type PxPay = { settle: boolean; sdate: string; cpr: string };

export type DeskPostexRead = { live: true; at: string; from: string; parcels: DeskParcel[] } | { live: false; reason: string };

// ---- lib/live/ecom-report-snapshot ----

export type SalesQuality = { orders: number; gross: number; discounts: number; returns: number; net: number; total: number; aov: number; returns_pct_of_gross: number };

export type FunnelStage = { sessions: number; carts: number; reached_checkout: number; completed: number; cart_pct: number; checkout_pct: number; completed_pct: number };

export type EcomPeriod = { orders: number; revenue: number; discount?: number; aov: number; month?: string };

export type EcomDailyRow = { d: string; orders: number; revenue: number; aov: number; sessions: number | null; conversion_pct: number | null };

export type EcomFunnel = {
  available: boolean;
  conversion_7d_pct: number | null;
  conversion_30d_pct: number | null;
  conversion_90d_pct: number | null;
  stages: { last_7d?: FunnelStage; last_30d?: FunnelStage; last_90d?: FunnelStage; mtd?: FunnelStage; note?: string };
  note: string;
  sessions_7d?: number;
  sessions_30d?: number;
  sessions_90d?: number;
  daily?: { d: string; sessions: number; conversion_pct: number | null }[];
  by_source_30d?: { source: string; sessions: number; pct: number }[] | null;
  top_landing_30d?: { path: string; sessions: number }[] | null;
};

export type EcomSnapshot = {
  refreshed_at: string;
  source: string;
  today_pkt: string;
  baseline: { note: string; orders_per_day: number; revenue_per_day: number; aov: number };
  periods: Record<string, EcomPeriod>;
  today?: { date: string; orders: number; revenue: number; aov: number; partial?: boolean };
  yesterday?: { date: string; orders: number; revenue: number; aov: number };
  daily: EcomDailyRow[];
  payments_30d: { cod_orders: number; cod_revenue: number; prepaid_orders: number; prepaid_revenue: number; cod_share_pct: number };
  cities_30d: { city: string; orders: number; revenue: number }[];
  /** Orders by Shopify sourceName (where the order was placed) per Pakistan day, last 30 days, cancelled orders left out. */
  source_daily_30d?: { d: string; source: string; orders: number; revenue: number }[];
  customers_30d?: { active?: number; new?: number; returning?: number; new_pct?: number; repeat_pct?: number; note: string };
  pii_access?: boolean;
  orders_120d?: number;
  cancelled_120d?: number;
  passA_pages?: number;
  passB_pages?: number | null;
  units_30d?: number | null;
  top_products_30d?: { title?: string; name?: string; units: number; revenue: number }[] | null;
  by_category_mtd?: { category: string; units: number; revenue: number }[] | null;
  by_category_30d?: { category: string; units: number; revenue: number }[] | null;
  the_edit_30d?: { orders: number; units: number; revenue: number; by_look: { look: string; units: number; revenue: number }[]; note: string } | null;
  sales_quality: { last_7d: SalesQuality | null; last_30d: SalesQuality | null; last_90d: SalesQuality | null; mtd: SalesQuality | null; note: string };
  funnel: EcomFunnel;
  revenue_by_channel_30d: { channel: string; orders: number; total: number; net: number }[] | null;
  revenue_by_channel_mtd?: { channel: string; orders: number; total: number; net: number }[] | null;
  catalog: { active: number; published: number; unpublished: number; note?: string } | null;
  recon_gtech: { shopify_30d: number; gtech_30d: number; diff: number; diff_pct: number; gtech_as_of?: string; note: string } | null;
};

export type EcomReportSnapshotMoney = { shopMoney: { amount: string } };

export type OrderA = {
  createdAt: string;
  cancelledAt: string | null;
  sourceName: string | null;
  paymentGatewayNames: string[];
  totalPriceSet: EcomReportSnapshotMoney;
  totalDiscountsSet: EcomReportSnapshotMoney;
  customer?: { id: string; numberOfOrders: number | null } | null;
  shippingAddress?: { city: string | null } | null;
};

export type LineNode = {
  quantity: number;
  title: string;
  discountedTotalSet: EcomReportSnapshotMoney;
  product: { productType: string | null } | null;
  customAttributes: { key: string; value: string }[];
};

export type OrderB = { createdAt: string; cancelledAt: string | null; lineItems: { nodes: LineNode[] } };

export type EcomReportSnapshotConn<N> = { orders: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: N[] } };

export type EcomReportSnapshotRow = Record<string, string>;

export type EcomReportSnapshotAgg = { orders: number; revenue: number; discount: number };

export type EcomReportSnapshotTotals = { units: number; revenue: number };

// Pass A on its own, cached like the snapshot (15 minutes, and per Pakistan day). The full report builds on it, and the
// readers that need only daily totals (Pulse, projection, feed check, morning brief) take it through getEcomDaily without
// waiting for pass B and the analytics queries. A failed pull is remembered for two minutes so a down Shopify is not
// asked again on every page.
export type OrdersA = { at: number; today: string; generated: string; pii: boolean; data: Awaited<ReturnType<typeof passA>> };

export type EcomDaily = {
  generated: string;
  daily: { d: string; orders: number; revenue: number }[];
  source_daily_30d: { d: string; source: string; orders: number; revenue: number }[];
};

// ---- lib/live/ecom-report ----

export type EcomDay = { day: string; orders: number; revenue: number; aov: number };

export type EcomReport = {
  generated: string;
  today: EcomDay;
  yesterday: EcomDay;
  last7: EcomDay;
  last30: EcomDay;
  mtd: EcomDay;
  codOrders: number;
  prepaidOrders: number;
  codShare: number;
  cities: { city: string; orders: number; revenue: number }[];
  products: { title: string; units: number; revenue: number }[];
  catalog: { active: number; published: number; unpublished: number } | null;
  customersNote: string | null;
  /** Set when paging stopped before the last order, so the totals are short. */
  pagingNote?: string | null;
  newCustomers: number | null;
  returningCustomers: number | null;
  categories: { category: string; units: number; revenue: number }[];
  quality: { gross: number; discounts: number; returns: number; net: number; returnsPct: number } | null;
  funnel: { sessions: number; carts: number; checkout: number; completed: number; cartPct: number; checkoutPct: number; completedPct: number } | null;
  channels: { channel: string; orders: number; total: number; net: number }[];
  analyticsNote: string | null;
  recent: EcomDay[];
  codRevenue: number;
  prepaidRevenue: number;
  cancelled: number;
  units: number;
  editOrders: number;
  editRevenue: number;
  site: { label: string; status: number; ms: number; ok: boolean }[];
};

export type EcomReportOrderNode = {
  createdAt: string;
  cancelledAt: string | null;
  sourceName: string | null;
  totalPriceSet: { shopMoney: { amount: string } };
  paymentGatewayNames: string[];
  shippingAddress?: { city: string | null } | null;
  customer?: { numberOfOrders: number | null } | null;
};

export type LinePage = {
  orders: {
    pageInfo: { hasNextPage: boolean; endCursor: string };
    nodes: {
      cancelledAt: string | null;
      sourceName: string | null;
      lineItems: { nodes: { quantity: number; title: string; discountedTotalSet: { shopMoney: { amount: string } }; product: { productType: string | null } | null; customAttributes: { key: string; value: string }[] }[] };
    }[];
  };
};

// ---- lib/live/ecom-returns ----

export type RtoCut = { label: string; note?: string; rows: { label: string; n: number; ret: number; rto_pct: number | null; share_pct: number | null; avg_order: number | null; low_n?: boolean }[] };

export type RtoReport = {
  generated: string;
  as_of: string;
  available: boolean;
  reason: string | null;
  window: { universe: string; settled_cut: string; joined_n: number; coverage_pct: number; recent_30d: string };
  headline: {
    rto_pct: number;
    universe_rto_pct: number;
    settled_window: string;
    latest_settled: { ym: string; rto_pct: number; n: number } | null;
    prior_settled: { ym: string; rto_pct: number; n: number } | null;
    returns_last_30d_n: number;
    returns_last_30d_cost_pkr: number;
    cost_per_return_pkr: number;
    cost_basis: string;
    prepaid_share_30d_pct: number | null;
    cod_share_30d_pct?: number | null;
    orders_30d_n?: number;
    cancelled_30d_pct?: number | null;
    cancelled_30d_n?: number;
  };
  trend: { ym: string; n: number; ret: number; rto_pct: number; settled: boolean }[];
  cuts: Record<string, RtoCut>;
  combos: { label: string; n: number; ret: number; rto_pct: number | null; avg_order: number | null }[];
  levers: {
    rank: number;
    title: string;
    action: string;
    owner?: string;
    segment: string;
    rto_pct: number | null;
    reference: string;
    reference_pct: number | null;
    orders_per_month: number;
    avoidable_returns_per_month: number | null;
    rs_per_month_upper: number;
    low_n?: boolean;
    method: string;
  }[];
  levers_no_signal: string[];
  levers_note: string;
  observations: { title: string; text: string }[];
  data_age_warning: string;
  scope_note: string;
  cuts_note: string;
  honesty: string[];
  other: {
    free_shipping: { threshold_pkr: number; band_pkr: number; orders_n: number; orders_30d_n: number; share_pct: number; avg_gap_pkr: number; upside_if_half_cross_pkr: number; note: string };
    discounts: {
      orders_with_code_pct: number | null;
      orders_discounted_pct: number | null;
      discount_rate_pct: number | null;
      discount_pkr: number;
      auto_only_n: number;
      top_codes: { code: string; n: number; disc_pkr: number }[];
      note: string;
    };
    prepaid_by_month: { ym: string; n: number; prepaid_pct: number | null }[];
    repeat_by_month: { ym: string; n: number; repeat_pct: number | null }[];
    aov: { cod: number; prepaid: number; first_order: number; repeat: number; all: number };
    cancellations: { by_month: { ym: string; n: number; cancelled: number; pct: number | null }[]; reasons_90d: { reason: string; n: number }[]; note: string };
  };
};

export type RtoByChannel = {
  generated: string;
  as_of?: string;
  available: boolean;
  reason: string | null;
  settled_cut: string;
  universe_window: string;
  universe_n: number;
  known_channel_n?: number;
  open_n?: number;
  coverage_pct: number;
  min_channel_n: number;
  by_channel: { channel: string; n: number; ret: number; rto_pct: number | null; share_pct: number | null; low_n: boolean }[];
  by_channel_courier: { channel: string; courier: string; n: number; ret: number; rto_pct: number | null }[];
  unattributed: {
    share_pct: number;
    no_journey?: { n: number; ret: number; rto_pct: number | null; meaning: string };
    not_in_pull?: { n: number; ret: number; rto_pct: number | null; meaning: string };
  };
  reconciliation?: {
    join_universe: string;
    join_blended_rto_pct: number | null;
    join_n: number;
    headline_rto_pct: number | null;
    headline_window: string | null;
    gap_points: number | null;
    explanation: string;
  };
  channel_rule: string;
  caveat: string;
};

export type CourierSummary = {
  generated: string;
  from: string;
  to: string;
  recent_months: string[];
  couriers: {
    courier: string;
    first: string;
    last: string;
    dispatched: number;
    delivered: number;
    returned: number;
    return_rate: number | null;
    recent_return_rate: number | null;
    // null = not read (the GTech reconciliation or the PostEx payment status is not live); shown as "not read", never as 0
    returns_not_posted: number | null;
    missing: number | null;
    missing_value: number | null;
    cod_collected: number;
    paid: number | null;
    paid_known: boolean;
    still_owed: number | null;
    still_owed_parcels: number | null;
    owed_basis: string;
  }[];
};

export type RtoMetrics = {
  as_of: string;
  source: string;
  delivered_factor: number;
  rto_pct: number;
  delivered_pct: number;
  note: string;
  resolve_lag_days?: number;
  return_lag_days?: { p50: number | null; p90: number | null; p95: number | null };
  settled_window?: string;
  sample_n?: number;
  cancelled_n?: number;
  by_month?: { ym: string; n: number; ret: number; delivered: number; rto_pct: number | null; settled: boolean }[];
  maturing_months?: string[];
  by_courier?: { courier: string; n: number; ret: number; delivered: number; rto_pct: number | null }[];
};

export type EcomReturnsShip = { date: string; cancelled: boolean; courier: string; retDate: string };

// ---- lib/live/ecom-spend ----

export type BillingActual = { amount_pkr: number; source: "typed" | "card"; note?: string | null; by?: string; at?: string };

export type BillingItem = {
  id: number;
  department: string;
  platform: string;
  category: string;
  amount: number | null;
  currency: string;
  billing_cycle: string;
  status: string;
  notes: string | null;
  budget_pkr?: number | null;
  actuals?: Record<string, BillingActual>;
};

export type BillingDoc = { schema_version: number; department: string; next_id: number; items: BillingItem[] };

// ---- lib/live/fallback-state ----

export type FallbackStateMark = { reason: string; at: number };

// ---- lib/live/feed-health-live ----

export type FeedHealth = { checks: FeedCheck[]; at: string; pushed: string[] };

export type AlertsDoc = { date: string; sent: string[] };

// ---- lib/live/finance-cash-recon ----

export type CashRecon = {
  generated: string;
  window_days: number;
  shops: CashReconShop[];
  totals: CashReconTotals;
};

// ---- lib/live/finance-booking-gap ----

export type BookingGapRow = { real: number; orders: number; discount: number; recorded: number; bills: number; gap: number; gap_pct: number | null };

export type BookingGap = {
  generated: string;
  window_days: number;
  last_30d: BookingGapRow;
  months: (BookingGapRow & { month: string })[];
};

// ---- lib/live/finance-controls ----

export type FinanceControlState = {
  cards: ControlCard[];
  controls: FinanceControls;
  source: "saved" | "defaults";
  /** The sources the cards were built from, for screens that show them too. Null when a source failed. */
  cash: CashRecon | null;
  cashAlerts: CashAlert[] | null;
  shopCash: ShopCashFeed | null;
  targets: TargetProgress | null;
};

// ---- lib/live/finance-giftkarte ----

/** `lines`: one per bill. A copy saved before the tie-out was built has none. */
export type GiftkarteFeed = { generated: string; since: string; bills: number; lines?: { d: string; shop: string; net: number }[]; months: GiftkarteMonth[] };

// ---- lib/live/finance-inventory ----

export type FinanceInventory = Inventory & { generated: string };

// ---- lib/live/finance-sales ----

export type FinanceSales = {
  generated: string;
  period: { key: PeriodKey; label: string; start: string; end: string };
  totals: SalesTotals;
  stores: StoreRow[];
  categories: CategoryRow[];
};

// ---- lib/live/finance-today ----

export type FinanceToday = {
  generated: string;
  daily: DailyRow[];
  cod: { in_transit_pkr: number; in_transit_orders: number; last_30d_pkr: number; last_30d_orders: number; prepaid_orders_30d: number; cod_share_pct: number | null };
  couriers: { courier: string; parcels: number; cod_value: number }[];
};

// ---- lib/live/finance-transport ----

export type FinanceTransport = {
  bills: CheckedBill[];
  byMonth: ReturnType<typeof transportByMonth>;
  byVendor: ReturnType<typeof transportByVendor>;
  bank: Map<string, BankMatch>;
  bankError: string;
  generated: string;
  error: string;
};

// ---- lib/live/gtech-demand ----

export type StockSummaryRow = { loc: string; skus: number; inStock: number; qty: number };

export type StockHit = {
  barcode: string;
  balanceQty: number;
  locCode: string;
  locationName: string;
  locationShort: string;
  ord: number;
  productName: string;
  size: string;
};

/** One line of the demand list. Built by the server, kept in the browser, sent back with each add. */
export type DemandLine = {
  barcode: string;
  productName: string;
  size: string;
  locCode: string;
  locationName: string;
  locationShort: string;
  ord: number;
  balanceQty: number;
  demandQty: number;
};

export type DemandResult = { ok: boolean; message: string; list: DemandLine[] };

export type InventoryHit = {
  loc: string;
  ord: number;
  barcode: string;
  name: string;
  size: string;
  price: number;
  balanceQty: number;
};

// ---- lib/live/hr-bank ----

/** What the payroll table shows: never the whole account number. */
export type HrBankMasked = { bank_name: string; last4: string; has_account: boolean };

export type HrBankReveal = { ok: true; account: string; title: string } | { ok: false; error: string };

export type HrBankRevealLog = { revealed_at: string; revealed_by: string; revealed_by_name: string; employee_id: string; employee_name: string };

export type HrBankRow = { employee_id: string; bank_name: string; bank_account: string; bank_acc_title: string };

// ---- lib/live/hr ----

export type HrEmployee = {
  id: string;
  name: string;
  designation: string;
  branch: string;
  department: string;
  doj: string | null;
  tenure_years: number | null;
  gross: number;
  net: number;
  penalty: number;
  loan: number;
  advance: number;
  ot_hours: number;
  ot_amount: number;
  absent_days: number;
  leave_balance: number | null;
  leave_entitlement: number | null;
  att_days_late: number;
  att_total_late_mins: number;
  category: string;
};

/** One person HR marked as left. `record` is their payroll row when they were marked, kept after they leave the file. */
export type HrLeaver = { id: string; name: string; left: string; reason: string; note: string; by: string; at: string; record: HrEmployee };

export type HrLeavers = { rows: Record<string, HrLeaver> };

export type HrSnapshot = {
  meta: {
    generated_at?: string;
    latest_period?: string;
    company?: string;
    scope?: string;
    /** "upload" for a cycle uploaded on /hr/upload; absent for the cycle imported from the old page */
    source?: string;
    file?: string;
    uploaded_by?: string;
    /** set when a form or a tab file on /hr changed the cycle after it was stored: when (PKT) and who */
    edited_at?: string;
    edited_by?: string;
  };
  kpi: {
    active_headcount?: number;
    headcount_delta?: number;
    monthly_gross_pkr?: number;
    monthly_net_pkr?: number;
    ytd_exits?: number;
    ytd_fnf_paid_pkr?: number;
    red_flag_count?: number;
    critical_flags?: number;
  };
  monthly_trend: { period: string; headcount: number; gross: number; net: number; ot_hours: number; ot_amount: number; penalty: number; loan: number; advance: number; absent_days: number }[];
  branch_monthly: { period: string; branch: string; headcount: number; gross: number }[];
  department_monthly: { period: string; department: string; cost: number }[];
  employees: HrEmployee[];
  fnf_monthly: { period: string; exits: number; total_paid: number }[];
  fnf_recent: { period: string; employee_id: string; name: string; designation: string; location: string | null; doj: string | null; dol: string | null; salary: number; net_pay: number }[];
  red_flags: { flag_id: number; flag_name: string; employee_id: string | null; name: string; branch: string | null; evidence: string; severity: string; recommended_action: string }[];
  salary_outliers: { employee_id: string; name: string; designation: string; branch: string; their_salary: number; peer_median: number; gap_pct: number; peer_count: number }[];
  automation_roadmap: { task: string; v1: string; v2: string; v3: string }[];
};

export type HrRead =
  | { ok: true; period: string; source: string; importedAt: string; data: HrSnapshot }
  | { ok: false; reason: string };

export type HrRow = { period: string; doc: HrSnapshot; source: string; imported_at: string };

// ---- lib/live/marketing-extras ----

export type SpendLine = {
  key: string;
  label: string;
  group: string;
  budget: number | null;
  spent: number;
  basis: string;
  basis_note: string;
  fresh_to: string | null;
  left: number | null;
  used_pct: number | null;
  sends?: { date: string; name: string; recipients: number; cost: number }[];
};

export type SpendLedger = {
  generated: string;
  month: string;
  days_elapsed: number;
  days_in_month: number;
  month_elapsed_pct: number;
  lines: SpendLine[];
  totals: {
    ads: { budget: number | null; spent: number; left: number | null; used_pct: number | null };
    sms: { budget: number | null; spent: number; left: number | null; used_pct: number | null };
    all: { budget: number | null; spent: number; left: number | null; used_pct: number | null; partial_budget?: boolean };
  };
  next_month: { month: string; ads_budget: number; sms_budget: number; total: number; note: string };
  notes: string[];
};

// Where each marketing file gets its numbers today. No file here has a live loader yet: every key or table
// named in "needs" is missing from mendeez-live/.env.local (checked by name), or the file is typed in by people.
// "snapshot" = read from data/marketing/ as built by the legacy tools; "authored" = typed in by people.
export type MarketingSource = { file: string; mode: "snapshot" | "authored"; needs: string };

// ---- lib/live/marketing-influencers ----

export type InfluencerRecord = {
  id: number;
  name: string;
  handle: string | null;
  type: string;
  niche: string | null;
  city: string | null;
  followers: number | null;
  fee_pkr: number | null;
  notes: string | null;
  active?: boolean;
  created_at?: string;
  created_by?: string;
  updated_at?: string;
  updated_by?: string;
};

export type PostRecord = {
  id: number;
  influencer_id: number;
  date: string;
  format: string;
  content_url?: string | null;
  topic: string | null;
  engagement: { likes?: number; comments?: number; saves?: number; shares?: number } | null;
  estimated_reach: number | null;
  notes?: string | null;
  created_at?: string;
  created_by?: string;
};

export type InfluencerDoc = {
  influencers: InfluencerRecord[];
  posts: PostRecord[];
};

// Raw form strings, as typed. Parsing happens here so the server action stays thin.
export type InfluencerInput = {
  name: string;
  handle: string;
  type: string;
  niche: string;
  city: string;
  followers: string;
  fee_pkr: string;
  notes: string;
};

export type PostInput = {
  date: string;
  format: string;
  content_url: string;
  topic: string;
  likes: string;
  comments: string;
  saves: string;
  shares: string;
  estimated_reach: string;
  notes: string;
};

export type InfluencerRow = {
  id: number;
  name: string;
  handle: string | null;
  type: string;
  niche: string | null;
  city: string | null;
  followers: number | null;
  fee_pkr: number | null;
  notes: string | null;
  active: boolean;
  created_at: string;
  created_by: string;
  updated_at: string | null;
  updated_by: string | null;
};

export type PostRow = {
  id: number;
  influencer_id: number;
  post_date: string;
  format: string;
  content_url: string | null;
  topic: string | null;
  likes: number;
  comments: number;
  saves: number;
  shares: number;
  estimated_reach: number | null;
  notes: string | null;
  created_at: string;
  created_by: string;
};

// ---- lib/live/marketing-policies ----

export type PolicyGap = { index: number; field: string; prompt: string; answered: boolean };

export type MarketingPolicy = {
  id: string;
  title: string;
  status: string;
  version: number;
  rule: string;
  detail: string[];
  edited: string;
  gaps: PolicyGap[];
};

export type RawGap = { field?: unknown; prompt?: unknown; answer?: unknown };

export type MarketingPoliciesRawPolicy = { id?: unknown; version?: unknown; gaps?: RawGap[] };

// ---- lib/live/marketing-spend ----

export type SpendItem = {
  id: number;
  platform: string;
  category: string;
  amount: number | null;
  currency: string;
  billing_cycle: string;
  card_label: string | null;
  status: string;
  next_charge_date: string | null;
  notes: string | null;
  entered_by?: string;
  entered_at?: string;
  updated_at?: string;
  updated_by?: string;
};

export type SpendDoc = {
  items: SpendItem[];
};

export type SpendInput = {
  platform: string;
  category: string;
  status: string;
  amount: string;
  currency: string;
  billing_cycle: string;
  card_label: string;
  next_charge_date: string;
  notes: string;
};

export type SpendRow = {
  id: number;
  platform: string;
  category: string;
  amount: number | null;
  currency: string;
  billing_cycle: string;
  card_label: string | null;
  status: string;
  next_charge_date: string | null;
  notes: string | null;
  entered_by: string;
  entered_at: string;
  updated_at: string | null;
  updated_by: string | null;
};

// ---- lib/live/meta-ads-daily ----

export type MetaAdsDailyAction = "pause" | "fix" | "refresh" | "scale" | "watch" | "hold" | "learning" | "ok" | "small";

export type MetaAdsDailyAgg = { spend: number; purchases: number; revenue: number; roas: number; cpa: number | null; ctr: number; days: number };

// ---- lib/live/meta-ads ----

export type AdSetInfo = {
  name: string;
  campaign_id: string;
  status: string;
  optimization: string;
  learning: string | null;
  start: string | null;
  end: string | null;
  budget: number | null;
};

// ---- lib/live/meta-campaigns ----

export type MetaCampaignInfo = {
  name: string;
  objective: string;
  status: string;
  since: string | null;
  until: string | null;
  daily_budget_pkr: number | null;
};

export type MetaDailyRow = {
  date: string;
  campaign_id: string;
  name: string;
  account: string;
  account_name: string;
  effective_status: string;
  spend_pkr: number;
  purchases: number;
  revenue_pkr: number;
  impressions: number;
  clicks: number;
  ctr_pct: number;
  cpc_pkr: number;
  frequency: number;
  reach: number;
};

export type MetaCore = {
  file: MetaCampaignsFile;
  daily: MetaDailyRow[];
  info: Map<string, MetaCampaignInfo>;
  accounts: { id: string; name: string; currency: string }[];
  yesterday: string;
};

// ---- lib/live/new-customers ----

export type ChannelRow = {
  key: string;
  label: string;
  paid: boolean;
  orders: number;
  new: number;
  new_pct: number | null;
  new_value_avg: number | null;
  spend: number | null;
  spend_basis: string | null;
  spend_estimated: boolean;
  cost_per_new: number | null;
  return_pct_used: number | null;
  return_basis: string | null;
  delivered_new_est: number | null;
  cost_per_delivered_new: number | null;
  status: string | null;
  note?: string;
};

export type CampaignRow = {
  id: string;
  name: string;
  account: string | null;
  effective_status: string | null;
  spend: number | null;
  orders: number;
  new: number;
  new_pct: number | null;
  cost_per_new: number | null;
  delivered_new_est: number | null;
  cost_per_delivered_new: number | null;
  status: string | null;
};

export type NewCustomersFeed = {
  generated: string;
  as_of: string;
  available: boolean;
  reason: string | null;
  month: string;
  range: { from: string; to: string };
  days_elapsed: number;
  days_in_month: number;
  days_left: number;
  in_sale: boolean;
  sale: { label: string; start: string; end: string } | null;
  totals: {
    orders: number;
    new: number;
    new_pct: number | null;
    new_per_day: number | null;
    new_per_day_7d: number | null;
    new_7d: number;
    projection: { at_month_pace: number | null; low: number | null; high: number | null; basis: string };
    target: number | null;
    target_status: string | null;
    pct_of_target: number | null;
    needed_per_day: number | null;
    ad_spend: number | null;
    ad_spend_missing: string[];
    cost_per_new: number | null;
    delivered_new_est: number | null;
    cost_per_delivered_new: number | null;
    status: string | null;
  };
  ceiling: {
    first_order_value_avg: number | null;
    breakeven_roas: number | null;
    breakeven_cost_per_delivered_new: number | null;
    watch_up_to: number | null;
    basis: string;
  };
  first_order_return: {
    available: boolean;
    blended_pct: number | null;
    n: number;
    settled_cut: string | null;
    by_channel: Record<string, unknown>;
    basis: string;
  };
  last_month: {
    month: string;
    orders: number;
    new: number;
    new_pct: number | null;
    new_per_day: number | null;
    meta_orders: number;
    meta_new: number;
    meta_spend: number | null;
    meta_cost_per_new: number | null;
    meta_cost_per_delivered_new: number | null;
    other_spend: number | null;
    other_spend_note: string;
  };
  by_channel: ChannelRow[];
  by_campaign: CampaignRow[];
  daily: { date: string; orders: number; new: number }[];
  flags: string[];
  caveat: string;
  source: string;
};

export type Order = { day: string; cancelled: boolean; idx: number | null; channel: string; utm_campaign: string | null; value: number };

export type NewCustomersMoney = { shopMoney: { amount: string } } | null;

export type NewCustomersVisit = { source: string | null; utmParameters: { source: string | null; campaign: string | null } | null } | null;

export type NewCustomersOrderNode = {
  createdAt: string;
  cancelledAt: string | null;
  subtotalPriceSet: NewCustomersMoney;
  totalPriceSet: NewCustomersMoney;
  customerJourneySummary: { customerOrderIndex: number | null; firstVisit: NewCustomersVisit; lastVisit: NewCustomersVisit } | null;
};

export type NewCustomersOrdersPage = { orders: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: NewCustomersOrderNode[] } };

export type MetaCamp = { name: string; account: string | null; status: string | null };

export type MetaSpend = { camps: Map<string, MetaCamp>; thisSpend: Map<string, number>; prevSpend: Map<string, number> };

export type NewCustomersBuilt = { feed: NewCustomersFeed; metaReason: string | null };

// ---- lib/live/outlet-audit ----

export type OutletAuditCfg = { start: string; cards: number; deadline: string; friday: string; unresolved: number; working: number[]; holidays: string[] };

export type OutletAuditCard = { design: string; desc: string; colour: string; category: string; price: number; img: string | null };

export type DayFile = Record<string, unknown>;

export type CountCard = {
  id: string;
  design: string;
  desc: string;
  colour: string;
  category: string;
  img: string | null;
  counted: number | null;
  expected: number | null;
  diff: number | null;
  status: string;
  sizes: string;
  tag: number | null;
};

export type CountDay = { date: string; status: string; planned: number; matched: number; submitted: string; remark: { reason: string; note: string; by: string } | null; needsReason: boolean };

// ---- lib/live/outlet-bonus ----

export type BonusView = (typeof OUTLET_BONUS_VIEWS)[number];

export type OutletBonusSlot = { q?: number; sz?: Record<string, number>; locked?: boolean };

export type OutletBonusDesign = { d?: string; nm?: string; cat?: string; loc?: Record<string, OutletBonusSlot>; img?: string | null };

export type OutletBonusFeed = {
  generated?: string;
  stock_as_of?: string;
  ended?: boolean;
  paying?: boolean;
  effective_from?: string | null;
  effective_to?: string | null;
  listed_designs?: number;
  designs_with_stock?: number;
  locations?: Record<string, { name?: string; type?: string }>;
  designs?: OutletBonusDesign[];
};

export type BonusRow = {
  design: string;
  name: string;
  cat: string;
  img: string;
  mine: number;
  mineHidden: boolean;
  warehouse: number;
  ecom: number;
  other: number;
  total: number;
  warehouseSizes: { name: string; qty: number }[];
};

export type OutletBonusPack = { at: number; feed: OutletBonusFeed };

// ---- lib/live/outlet-cash ----

/** One live (not void) entry of the cash book, with what the pages show of it. */
export type SlimEntry = {
  id: string;
  type: string;
  date: string;
  at: string;
  amount: number;
  target: string;
  drawer: number;
  petty: number;
  category: string;
  categoryName: string;
  what: string;
  purchaseDate: string;
  ref: string;
  bank: string;
  source: string;
  batch: string;
  by: string;
  note: string;
  /** the pictures stored in this app (app_cash_slips): one slip, or for a staff till reward one per bill and the card slip */
  slips: SlipPic[];
  /** pictures the old app stored in its own file store; they are not served from here */
  oldPhotos: number;
  /** a staff till reward: the bills of the purchase it pays */
  bills: string[];
  /** a reward review: the reward entry it is about, and the verdict */
  ofId: string;
  ok: boolean | null;
};

export type OutletCashFeedDay = { d: string; bills: number; net: number; cash: number; card: number; loyalty: number; refund: number; filed: boolean; dsrDep: number | null; dsrExp: number | null; settledGtech: number; rewards: { n: number; amt: number } };

/** `early`: till cash less cash refunds for the days before the feed's window, by day; null when it could not be read. */
export type ShopPack = { early: Record<string, number> | null; days: OutletCashFeedDay[]; entries: SlimEntry[]; today: { d: string; asOf: string; bills: number; net: number; cash: number; card: number } | null; legacy: { lastFiled: string; net: number } | null };

export type OutletCashPack = { at: number; saved: string; from: string; to: string; shops: Record<string, ShopPack> };

export type CashDay = {
  date: string;
  bills: number;
  net: number;
  loyalty: number;
  cash: number;
  refund: number;
  topups: number;
  /** petty-box expenses dated this day, staff till rewards included (paid from the box, so not deducted from the deposit) */
  expenses: number;
  expected: number;
  deposited: number;
  still: number;
  card: number;
  settled: number;
  settledHere: boolean;
  filed: boolean;
  dsrDeposit: number | null;
  /** expenses on the shop's Daily Sales Report for the day (null when it was not punched) */
  dsrExpenses: number | null;
  /** staff till rewards earned on the day (commission ledger) */
  rewards: { n: number; amt: number };
  depositMissing: boolean;
  drawer: number | null;
  petty: number | null;
};

// ---- lib/live/outlet-complaints ----

export type ComplaintRow = {
  id: string;
  serial: number;
  raised: string;
  bill: string;
  byHand: boolean;
  products: string;
  problem: string;
  customer: string;
  status: string;
  called: string;
  note: string;
};

// ---- lib/live/outlet-demand ----

export type OutletDemandLine = { size?: string; qty?: number };

export type OutletDemandItem = { design?: string; colour?: string; name?: string; lines?: OutletDemandLine[]; image?: string; qty?: number };

export type OutletDemandRaw = {
  id?: number;
  version?: number;
  kind?: string;
  store_code?: string;
  status?: string;
  priority?: string;
  created_at?: string;
  note?: string;
  item?: string;
  category?: string;
  qty?: number;
  unit?: string;
  design?: string;
  colour?: string;
  name?: string;
  lines?: OutletDemandLine[];
  image?: string;
  items?: OutletDemandItem[];
  decision?: { note?: string };
  dispatch?: { ref?: string };
};

export type DemandRow = {
  id: number;
  version: number;
  kind: string;
  status: string;
  urgent: boolean;
  created: string;
  title: string;
  detail: string;
  asked: number;
  note: string;
  warehouse: string;
  transfer: string;
  open: boolean;
};

export type DemandBook = { at: number; rows: OutletDemandRaw[]; source: "live" };

// ---- lib/live/outlet-find ----

export type OutletFindSlot = { q?: number; sz?: Record<string, number>; col?: Record<string, number>; locked?: boolean };

export type OutletFindDesign = { d?: string; nm?: string; cat?: string; bcs?: string[]; loc?: Record<string, OutletFindSlot> };

export type OutletFindFeed = { refreshed_at?: string; note?: string; locations?: Record<string, string>; designs?: OutletFindDesign[] };

export type FindHit = {
  design: string;
  name: string;
  cat: string;
  barcodes: string[];
  total: number;
  places: { code: string; name: string; mine: boolean; hidden: boolean; pieces: number; sizes: { name: string; qty: number }[]; colours: { name: string; qty: number }[] }[];
};

// ---- lib/live/outlet-inventory-feed ----

export type InventorySize = { s: string; q: number };

export type InventoryRow = {
  d: string;
  nm: string;
  cat: string;
  bc: string;
  price: number | null;
  now: number | null;
  off: number;
  disc: "sale" | "b2g1" | "full";
  oh: number;
  s30: number;
  s90: number;
  dss: number | null;
  dis: number | null;
  arr: number | null;
  larr: number | null;
  stage: string;
  sz: InventorySize[];
  csz: { c: string; sz: InventorySize[] }[];
};

export type OutletInventoryFeed = {
  generated: string;
  source: string;
  outlets: { code: string; name: string; designs: number; units_on_hand: number; fast: number; slow: number; dead: number; restock: number }[];
  items: Record<string, InventoryRow[]>;
};

// ---- lib/live/outlet-inventory ----

export type InventoryOffer = (typeof OFFERS)[number];

export type InventoryStage = (typeof OUTLET_INVENTORY_STAGES)[number];

export type OutletInventorySize = { s: string; q: number };

export type OutletInventoryItem = {
  design: string;
  name: string;
  cat: string;
  sku: string;
  price: number;
  now: number;
  off: number;
  disc: string;
  oh: number;
  s30: number;
  s90: number;
  arr: number | null;
  stage: string;
  sizes: OutletInventorySize[];
  colours: { c: string; sizes: OutletInventorySize[] }[];
};

export type OutletInventoryPack = { at: number; saved: string; shops: Record<string, OutletInventoryItem[]> };

// ---- lib/live/outlet-report-calc ----

export type HourSales = { h: number; s: number };

export type HourlySlot = { slot: number; reached: boolean; target: number | null; actual: number; gain: number; diff: number | null };

export type DayTotals = { s: number; b: number; pu: number; fu: number };

// ---- lib/live/outlet-report-feed ----

export type FeedDay = { d: string; s: number; ret: number; b: number; disc: number; pu: number; fu: number };

export type FeedHour = { d: string; h: number; s: number; b: number; pu: number };

export type FeedCat = { d: string; cat: number; qty: number; sales: number };

export type OutletReportFeed = {
  generated: string;
  as_of: string;
  days: FeedDay[];
  hours: FeedHour[];
  cats: FeedCat[];
  categories: string[];
  groups: Record<string, string>;
  billers: Record<string, number>;
  staff_names: Record<string, string>;
};

// ---- lib/live/outlet-reports ----

export type OutletReportView = (typeof OUTLET_VIEWS)[number];

export type OutletReportsDay = { s: number; b: number; disc: number; pu: number; fu: number };

export type Hour = { h: number; s: number; b: number; pu: number };

export type OutletReportsCat = { d: string; cat: string; group: string; qty: number; sales: number };

export type OutletReportsPack = {
  at: number;
  saved: string;
  asOf: string;
  days: Map<string, Map<string, OutletReportsDay>>;
  hours: Map<string, Map<string, Hour[]>>;
  cats: Map<string, OutletReportsCat[]>;
  targets: Record<string, Record<string, { target: number; staff: number }>>;
  managers: Record<string, Record<string, string>>;
  billers: Map<string, number>;
};

export type OutletReport = {
  code: string;
  name: string;
  query: ReportQuery;
  saved: string;
  asOf: string;
  manager: string;
  error: string;
  score: {
    sales: number;
    compared: number;
    bills: number;
    paid: number;
    free: number;
    atv: number | null;
    upt: number | null;
    asp: number | null;
    discountPct: number | null;
    target: number;
    covered: number;
    days: number;
    ach: number | null;
    variance: number | null;
  } | null;
  hourly: {
    date: string;
    today: boolean;
    single: boolean;
    dayTarget: number | null;
    curveDays: number;
    slots: HourlySlot[];
    ach: number | null;
    remaining: number | null;
  } | null;
  day: { now: ReturnType<typeof dayMetrics>; then: ReturnType<typeof dayMetrics> } | null;
  categories: { cat: string; group: string; nowQty: number; nowSales: number; thenQty: number; thenSales: number }[];
  catTotal: { nowQty: number; nowSales: number; thenQty: number; thenSales: number } | null;
  weeks: { month: string; through: string; rows: ReturnType<typeof kpi>[]; flagged: boolean } | null;
  months: { year: number; rows: ReturnType<typeof kpi>[]; flagged: boolean } | null;
  targets: { year: number; rows: { label: string; detail: string; current: boolean; future: boolean; target: number | null; mtd: number | null; sales: number; ach: number | null; mtdAch: number | null; remaining: number | null; perDayRequired: number | null; perDayGoing: number | null }[] } | null;
};

// ---- lib/live/outlet-shop ----

export type ShopWindow = {
  from: string;
  to: string;
  net: number;
  bills: number;
  units: number;
  returns: number;
  days: number;
};

export type ShopPerson = {
  code: string;
  name: string;
  target: number | null;
  sold: number;
  achievement: number | null;
  projected: number | null;
  bills: number;
  units: number;
  capture: number | null;
  extra: boolean;
};

export type OutletShop = {
  code: string;
  name: string;
  month: string;
  label: string;
  saved: string;
  through: string;
  historyThrough: string;
  elapsed: number;
  days: number;
  pacePct: number;
  target: number;
  sold: number;
  projected: number;
  achieved: number;
  projectedPct: number;
  gap: number;
  left: number;
  perDayNeeded: number;
  perDaySoFar: number;
  bills: number;
  units: number;
  capture: number | null;
  latestDay: string;
  latestNet: number | null;
  compare: { label: string; when: string; now: ShopWindow; then: ShopWindow }[];
  team: ShopPerson[];
  /** True while Ata has not approved this month's targets. */
  targetPending: boolean;
  error: string;
};

export type OutletShopDay = { d: string; loc: string; b: number; u: number; s: number; ret: number; nc: number; rc: number };

export type PersonDay = { d: string; sp: string; loc: string; b: number; u: number; s: number; ret: number; cap: number };

export type OutletShopPack = { at: number; progress: TargetProgress; days: Map<string, OutletShopDay[]>; people: Map<string, PersonDay[]>; names: Record<string, string>; historyThrough: string };

// ---- lib/live/outlet-stock ----

export type OutletStockView = (typeof OUTLET_STOCK_VIEWS)[number];

export type OutletStockWin = (typeof OUTLET_STOCK_WINS)[number];

export type OutletStockQuery = {
  shop: string;
  view: OutletStockView;
  win: OutletStockWin;
  cat: string;
  status: string;
  q: string;
  n: number;
  by: "cat" | "art";
};

export type OutletStockDesign = [string, string, string, string, string, string, number, string, string, number];

export type OutletStockItem = [number, string, string, number, number];

export type OutletStockFeed = {
  generated: string;
  today: string;
  win: Record<OutletStockWin, string>;
  stock_as_of: string;
  clearance_name: string;
  clearance_designs: number;
  locs: [string, string, string][];
  designs: OutletStockDesign[];
  items: OutletStockItem[];
  rows: (number | string)[][];
};

export type SegTarget = { share: number; monthTarget: number; target: number };

export type OutletStockPack = {
  at: number;
  feed: OutletStockFeed | null;
  targets: Record<string, { month: string; lyMonth: string; basis: string; by: Record<string, SegTarget> } | null>;
};

export type DesignLine = {
  no: string;
  name: string;
  cat: string;
  discontinued: boolean;
  first: string;
  last: string;
  on: number;
  sold: number;
  life: number;
  u28: number;
  sales: number;
  value: number;
  ages: number[];
  status: string;
  tone: string;
  weekly: number;
  cover: number | null;
  sellThrough: number | null;
};

// ---- lib/live/outlet-team ----

export type TeamRow = {
  id: string;
  name: string;
  bills: number;
  units: number;
  sales: number;
  average: number;
  capture: number | null;
  target: number | null;
  achievement: number | null;
  projected: number | null;
};

export type OutletTeamDay = { d: string; sp: string; b: number; u: number; s: number; ret: number; cap: number };

export type Target = { name: string; target: number; achievement: number | null; projected: number | null };

export type OutletTeamPack = { at: number; month: string; saved: string; through: string; elapsed: number; days: number; basisTo: string; names: Record<string, string>; daysByShop: Map<string, OutletTeamDay[]>; targets: Map<string, Map<string, Target>> };

// ---- lib/live/outlet-transfers ----

export type Air = { issue: string; date: string; age: number; from: string; to: string; fromCode: string; toCode: string; units: number; flag: "stuck" | "watch" | "transit"; dir: "in" | "out" };

export type OutletTransfersLine = { design: string; name: string; colour: string; size: string; sent: number; got: number };

export type Closed = { issue: string; issueDate: string; from: string; to: string; fromCode: string; toCode: string; issued: number; received: number; diff: number; receipt: string; receipts: number; receivedOn: string; days: number | null; by: string; remarks: string; lines: OutletTransfersLine[]; dir: "in" | "out" };

export type OutletTransfersPack = { at: number; airSaved: string; closedSaved: string; lookback: number; air: Omit<Air, "age" | "flag" | "dir">[]; closed: Omit<Closed, "dir">[] };

// ---- lib/live/outlet-walk ----

export type OutletWalkWalk = {
  visit?: Visit | null;
  role?: string;
  store?: string;
  date?: string;
  status?: string;
  started_at?: string;
  finished_at?: string;
  plan?: string[];
  form?: { category?: string; note?: string };
  remarks?: Record<string, Record<string, unknown>>;
  scores?: { condition?: number | null; compliance?: number | null; flags?: string[]; issues?: { station?: string; severity?: string; text?: string }[]; critical?: number };
  stations?: Record<string, { status?: string; retakes?: number; attempts?: { photo_id?: string }[]; final?: { photo_id?: string } | null; forced?: boolean; skip_reason?: string; review?: { by?: string; ok?: boolean; note?: string } | null }>;
};

// The ASM visit for the day (head office only sees it). `stations` are the visit's pictures, with the ASM's review.
export type VisitView = {
  status: "none" | "open" | "done";
  stations: (OutletWalkStation & { review: { ok: boolean; note: string } | null })[];
  form: Visit | null;
};

export type OutletWalkDefect = {
  id?: string;
  store?: string;
  station?: string;
  severity?: string;
  category?: string;
  text?: string;
  status?: string;
  date?: string;
  opened_at?: string;
  seen_count?: number;
  closed_at?: string;
};

export type WalkDay = { date: string; status: "done" | "open" | "none"; condition: number | null; compliance: number | null; done: number; of: number; finished: string };

export type OutletWalkStation = { key: string; label: string; status: string; retakes: number; forced: boolean; skip: string; photo: string; retake: string };

export type WalkIssue = { station: string; severity: string; text: string };

export type WalkDefect = { id: string; station: string; severity: string; category: string; text: string; status: string; opened: string; age: number; seen: number; red: boolean };

export type OutletWalkPack = { walks: OutletWalkWalk[]; defects: OutletWalkDefect[]; pins: Record<string, { provisional?: boolean; set_at?: string; confirmed_at?: string }> };

// ---- lib/live/outlet ----

export type OutletStock = {
  design: string;
  name: string;
  category: string;
  units: number;
  price: number;
  barcode: string;
  image: string | null;
};

export type OutletPerson = {
  code: string;
  name: string;
  bills: number;
  units: number;
  returns: number;
  net: number;
  target: number | null;
};

export type OutletView = {
  code: string;
  name: string;
  month: string;
  through: string;
  generated: string;
  todayNet: number;
  todayBills: number;
  monthNet: number;
  monthBills: number;
  monthUnits: number;
  monthReturns: number;
  target: number | null;
  targetSource: string;
  staffTargets: StaffTarget[];
  team: OutletPerson[];
  stockUnits: number;
  stockDesigns: number;
  stock: OutletStock[];
};

// ---- lib/live/pagespeed-feed ----

export type SiteSpeed = {
  refreshed_at: string;
  url: string;
  source: string;
  mobile?: Record<string, unknown> & { error?: string };
  desktop?: Record<string, unknown> & { error?: string };
};

export type SpeedRow = Record<string, unknown> & { error?: string };

export type Strategy = (typeof STRATEGIES)[number];

export type Psi = {
  error?: { message?: string };
  loadingExperience?: { overall_category?: string; metrics?: Record<string, { percentile?: number }> };
  lighthouseResult?: {
    fetchTime?: string;
    categories?: { performance?: { score?: number | null } };
    audits?: Record<string, { numericValue?: number }>;
  };
};

// ---- lib/live/planning-accuracy ----

export type PlanningAccuracyBand = { id: string; label: string; designs: number; received: number; sold: number; through: number };

export type PlanningAccuracyLine = { design: string; name: string; category: string; received: number; sold: number; through: number; here: number; short: number; gap: boolean };

export type PlanningAccuracyPack = { at: number; generated: string; judged: number; ordered: number; received: number; sold: number; through: number; here: number; gapDesigns: number; gapLabel: string; bands: PlanningAccuracyBand[]; over: PlanningAccuracyLine[]; under: PlanningAccuracyLine[] };

// ---- lib/live/planning-buy ----

export type PlanningBuySize = { size: string; pieces: number };

export type PlanningBuyRow = {
  category: string;
  cls: string;
  status: string;
  urgency: number;
  cover: number | null;
  season: string;
  lead: number;
  policy: number;
  perMonth: number;
  recent: number;
  year: number;
  seasonSales: number;
  online: number;
  pieces: number;
  central: number;
  shops: number;
  ecom: number;
  onOrder: number;
  orders: number;
  making: number;
  lost: number;
  unsold: number;
  toOrder: number;
  suppliers: string;
  sizes: PlanningBuySize[];
  /** The category's 12-month size curve, so the builder can split any number of pieces. */
  curve: { size: string; share: number }[];
  costEach: number;
  moq: number;
  /** Where it can be ordered: the main source first, then the others that make it. */
  supplierChoices: string[];
};

export type Basket = { name: string; lead: number; received: number; onOrder: number; making: number; unanswered: number; makes: string; lines: string };

export type PlanningBuyPack = { at: number; generated: string; buy: number; hold: number; over: number; onOrder: number; onOrderMonths: number | null; making: number; old: number; policy: string; rows: PlanningBuyRow[]; baskets: Basket[]; unnamed: number };

// ---- lib/live/planning-command ----

export type PlanningCommandCat = {
  category: string;
  cls: string;
  designs: number;
  pieces: number;
  need: number | null;
  cover: number | null;
  gap: number | null;
  central: number;
  shops: number;
  ecom: number;
  onOrder: number;
  fresh: number;
  unsold: number;
  status: string;
  perMonth: number;
};

export type PlanningCommandMonth = { month: string; received: number; sold: number; shops: number; online: number; closing: number; basis: string; gap: boolean };

export type PlanningCommandPlace = { location: string; returned: number; central: number; still: number; sold: number; dead: number };

export type PlanningCommandPack = { at: number; data: RawRecord };

export type CommandPack = {
  error: "";
  generated: string;
  q: string;
  sellable: number;
  cover: number | null;
  perMonth: number;
  excess: number;
  short: number;
  onOrder: number;
  onOrderMonths: number | null;
  oldOrders: number;
  buy: number;
  hold: number;
  over: number;
  unsold: number;
  lostMonth: string;
  lost: number;
  lostFixable: number;
  flowNet: number;
  flowIn: number;
  flowOut: number;
  policy: { fashion: number; basics: number; accessories: number; perfume: number };
  classes: { sellable: number; exhausted: number; waiting: number; waitingDesigns: number; packaging: number; bGrade: number; defect: number; samples: number; consignment: number };
  closed: { returned: number; still: number; dead: number };
  buyNames: string[]; // first 8 for the screen; the screen says "and N more"
  overNames: string[];
  buyAll: string[]; // every category below its cover, for the assistant
  overAll: string[]; // every category over policy, for the assistant
  gapNote: string;
  months: PlanningCommandMonth[];
  places: PlanningCommandPlace[];
  rows: PlanningCommandCat[];
};

export type CommandFail = { error: string };

// ---- lib/live/planning-cutting ----

export type PlanningCuttingLine = { colour: string; size: string; sold: number; share: number; pieces: number };

export type PlanningCuttingDesign = { id: string; name: string; brand: string; category: string; merged: number; demand: number; produce: number; lines: PlanningCuttingLine[] };

export type PlanningCuttingPack = { at: number; refreshed: string; designs: PlanningCuttingDesign[] };

export type CuttingPack = {
  error: "";
  refreshed: string;
  q: string;
  designs: PlanningCuttingDesign[];
  picked: PlanningCuttingDesign | null;
  produce: number;
  count: number;
  sized: number;
};

export type CuttingFail = { error: string };

// ---- lib/live/planning-daily ----

export type PlanningDailyRow = { date: string; weekday: string; units: number; lastWeek: number | null; change: number | null };

export type PlanningDailyPack = { at: number; refreshed: string; rows: PlanningDailyRow[] };

export type DailyPack = {
  error: "";
  refreshed: string;
  win: string;
  rows: PlanningDailyRow[];
  days: number;
  count: number;
  units: number;
  average: number;
  latest: PlanningDailyRow;
  best: PlanningDailyRow;
  quiet: PlanningDailyRow;
  change: number | null;
  first: string;
};

export type DailyFail = { error: string };

// ---- lib/live/planning-exhausted ----

export type PlanningExhaustedRow = {
  design: string;
  name: string;
  category: string;
  cls: string;
  group: (typeof PLANNING_EXHAUSTED_GROUPS)[number];
  pieces: number;
  rate: number;
  cover: number | null;
  age: number;
  central: number;
  shops: number;
  online: number;
  floor: boolean;
  status: string;
  channel: string;
  decided: string;
};

export type Rule = { minUnits: number; minAge: number; maxRate: number; minCover: number; tried: boolean; winter: boolean; basics: boolean; comebackRate: number; comebackMonths: number };

export type PlanningExhaustedPack = { at: number; generated: string; rule: Rule; rows: PlanningExhaustedRow[]; comeback: { design: string; name: string; rate: number }[] };

// ---- lib/live/planning-lists-feed ----

export type PlanningStateRow = {
  loc: string;
  barcode: string;
  current_stock: number;
  units_30d: number;
  units_60d: number;
  revenue_30d: number;
  design_no: string;
  design_desc: string;
  category: string;
  item_name: string;
  color: string;
  size: string;
  prime_cost: number;
};

export type RestockRow = {
  barcode: string;
  design_no: string;
  design_desc: string;
  category: string;
  network_stock: number;
  network_units_30d: number;
  days_of_supply: number;
  shop_count: number;
};

export type SlowRow = {
  barcode: string;
  design_no: string;
  design_desc: string;
  category: string;
  network_stock: number;
  network_units_30d: number;
  stock_value_pkr: number;
  shop_count: number;
};

export type TransferRow = {
  issue_no: string;
  issue_date: string;
  from_name: string;
  to_name: string;
  category: string;
  design_no: string;
  barcode: string;
  qty: number;
};

export type PlanningLists = {
  generated: string;
  state: PlanningStateRow[];
  restock: RestockRow[];
  slow: SlowRow[];
  transfers: TransferRow[];
};

// ---- lib/live/planning-move-feed ----

export type MoveLine = {
  seq: number;
  stage: string;
  stage_order: number;
  from_loc: string;
  from_name: string;
  to_loc: string;
  to_name: string;
  barcode: string;
  design_no: string;
  design_desc: string;
  category: string;
  item_name: string;
  colour: string;
  size: string;
  units: number;
  value_pkr: number;
  days_at_source: number;
  why: string;
  note: string;
};

export type TransferRec = {
  barcode: string;
  design_no: string;
  design_desc: string;
  category: string;
  size: string;
  item_name: string;
  from_loc: string;
  from_stock: number;
  from_units_30d: number;
  donor_type: string;
  days_at_from: number;
  to_loc: string;
  to_stock: number;
  to_units_30d: number;
  to_bc_per_mo: number;
  to_bc_cover_after: number;
  transfer_units: number;
  value_unlocked_pkr: number;
  recovered_sales_pkr: number;
  online_units_30d: number;
  move_type: "replenish" | "destock";
  basis: string;
};

export type ShopRefill = {
  loc: string;
  send_units: number;
  floor_units: number;
  room: number;
  in_transit_units: number;
  pull_first_units: number;
  basics_units: number;
  allocated_units: number;
  unallocated_units: number;
  items: {
    design_no: string;
    design_desc: string;
    category: string;
    send_units: number;
    floor_units: number;
    allocated_units: number;
    unallocated_units: number;
    size_note: string;
    size_lines: { barcode: string; size: string; colour: string; units: number; from_loc: string; was_gap: boolean; shop_stock: number }[];
  }[];
};

export type ShopOvercap = {
  loc: string;
  name: string;
  on_hand: number;
  capacity: number;
  over_by: number;
  residual_over: number;
  pull_back_units: number;
  items: { barcode: string; design_no: string; pull_units: number; cw_sizes: number; cw_stock: number; disposition: string; dest_name: string }[];
};

export type GapRow = {
  barcode: string;
  design_no: string;
  design_desc: string;
  colour: string;
  size: string;
  category: string;
  item_name: string;
  central_held: number;
  central_left: number;
  shops_short: number;
  shops: string[];
  demand_12mo: number;
  reason: string;
};

export type MoveFeed = {
  refreshed_at: string;
  source: string;
  totals: RawRecord;
  locations: Record<string, { name: string; type: string }>;
  movement_plan: MoveLine[];
  movement_plan_summary: RawRecord;
  before_after: RawRecord[];
  before_after_totals: RawRecord;
  unfulfilled_sizes: GapRow[];
  transfer_recs: TransferRec[];
  shop_rebalance: RawRecord[];
  shop_overcap: ShopOvercap[];
  shop_refill: ShopRefill[];
  plan_ceiling_fit: string[];
  self_audit: { passed: boolean; checks?: number; issues: string[]; notes: string[] };
  dead_stock: RawRecord[];
};

export type Stock = {
  loc: string;
  bc: string;
  oh: number;
  dn: string;
  desc: string;
  item: string;
  cat: string;
  col: string;
  size: string;
  prime: number;
};

// ---- lib/live/planning-moves ----

export type PlanningMovesLine = {
  seq: number;
  stage: string;
  from: string;
  fromCode: string;
  to: string;
  toCode: string;
  days: number | null;
  design: string;
  name: string;
  colour: string;
  size: string;
  barcode: string;
  units: number;
  why: string;
  note: string; star: boolean;
  /** b2g1, full or red (Red Table: the e-commerce channel, not part of the retail plan). */
  offer: string;
  category: string;
  /** Value at cost. Shown only to people who may see cost (finance or the CEO module). */
  value: number;
};

export type PlanningMovesShop = { name: string; inbound: number; outbound: number; before: number; after: number; ceiling: number; deadBefore: number; deadAfter: number; gapsBefore: number; gapsAfter: number; completeBefore: number; completeAfter: number };

export type PlanningMovesGap = { design: string; name: string; colour: string; size: string; category: string; shops: number; demand: number; central: number; action: string };

export type PlanningMovesPack = {
  at: number;
  refreshed: string;
  lines: PlanningMovesLine[];
  dropped: number;
  audit: boolean;
  auditChecks: number;
  auditIssues: string[];
  auditNotes: string[];
  emptySize: number;
  basicsUnmet: number;
  basicsKept: number;
  totals: { before: number; after: number; deadBefore: number; deadAfter: number; test: number; gapsBefore: number; gapsAfter: number; colours: number; completeBefore: number; completeAfter: number; overBefore: number; overAfter: number; valueBefore: number; valueAfter: number };
  shops: PlanningMovesShop[];
  gaps: PlanningMovesGap[];
  gapBuy: number;
  gapShort: number;
};

export type MovesPack = {
  error: "";
  refreshed: string;
  stage: string;
  shop: string;
  q: string;
  lines: number;
  units: number;
  byStage: Record<string, number>;
  shops: { code: string; name: string }[];
  audit: boolean;
  auditChecks: number;
  auditIssues: string[];
  auditNotes: string[];
  dropped: number;
  emptySize: number;
  basicsUnmet: number;
  basicsKept: number;
  /** Value at cost of every line of the plan, and of the lines in view. */
  value: number;
  viewValue: number;
  viewUnits: number;
  /** How the lines are sorted: a column of MOVE_SORTS, and the direction. */
  sort: string;
  dir: "asc" | "desc";
  /** "" = the retail plan (B2G1 and Full Price), "b2g1" or "full" = one offer of it, "red" = the Red Table list. */
  offer: string;
  /** The Red Table lines, which the retail plan leaves out. */
  redLines: number;
  redUnits: number;
  totals: PlanningMovesPack["totals"];
  floors: PlanningMovesShop[];
  gapBuy: number;
  gapShort: number;
  gaps: PlanningMovesGap[];
  rows: PlanningMovesLine[];
};

export type MovesFail = { error: string };

// ---- lib/live/planning-plan-feed ----

export type InLineLine = {
  po_no: string;
  po_date: string;
  age_days: number;
  supplier: string;
  design_no: string;
  design_desc: string;
  cobrand: string;
  category: string;
  colors: number;
  pcs: number;
  received: number;
  remaining: number;
  amount_pkr: number;
};

export type PlanFeedRow = {
  design_no: string;
  design_desc: string;
  family_key: string;
  merged_codes: number;
  cobrand: string;
  category: string;
  peak_month: number;
  demand_monthly: number;
  monthly_velocity: number;
  raw_90d_monthly: number;
  trend_pct: number | null;
  months_in_stock: number;
  on_hand: number;
  on_order: number;
  cover_months: number;
  target_cover_months: number;
  order_tier: string;
  demand_cv: number;
  months_in_stock_12: number;
  qty_capped: boolean;
  cap_best_quarter: number;
  suggested_flat_5mo: number;
  suggested_produce: number;
  asp_pkr: number;
  lost_units_12: number;
  lost_sales_pkr_12: number;
  margin_pct: number;
  gross_profit_potential_pkr: number;
};

export type CuttingDesign = {
  design_desc: string;
  family_key: string;
  merged_codes: number;
  cobrand: string;
  category: string;
  demand_monthly: number;
  suggested_produce: number;
  skus: { color: string; size: string; units_24mo: number; share_pct: number; qty: number }[];
};

export type PlanPack = {
  generated: string;
  window_days: number;
  in_line_production: InLineLine[];
  lost: { months: Record<string, { units: number; by_cat: { cat: string; units: number }[] }>; fixable_share_pct: number | null };
  production_plan: PlanFeedRow[];
  cutting: { refreshed_at: string; source: string; designs: Record<string, CuttingDesign> };
  dead_stock: { design_no: string; design_desc: string; cobrand: string; category: string; units: number; value_pkr: number; dead_skus: number }[];
  dead_value_pkr: number;
  dead_units: number;
  dead_floor_pkr: number;
  dead_off_floor_pkr: number;
  core_lines: { family: string; design_desc: string; category: string; cobrand: string; designs: number; on_hand: number; sold_90d: number; per_mo: number; cover_months: number }[];
  supplier_categories: { supplier: string; category: string; qty: number; last_receipt: string }[];
};

export type Reference = { families: Record<string, string>; discontinue: string[]; nos: string[] };

export type Demand = {
  demand_monthly: number;
  months_in_stock: number;
  trend_pct: number | null;
  recent_demand: number | null;
  prior_demand: number | null;
  stockout_months_12: number;
  lost_units_12: number;
  lost_by_month: Map<string, number>;
};

// ---- lib/live/planning-po ----

export type PlanningPoRow = {
  id: string;
  name: string;
  brand: string;
  category: string;
  merged: number;
  demand: number;
  recent: number;
  trend: number | null;
  cover: number | null;
  produce: number;
  capped: number;
  when: string;
  bucket: string;
  bucketLabel: string;
  sort: number;
  why: string;
  leadWeeks: number;
  sheetLead: boolean;
};

export type PlanningPoPack = { at: number; refreshed: string; rows: PlanningPoRow[] };

export type PlanningPoMonth = { id: string; label: string; sort: number; count: number; pieces: number };

export type PoPlanPack = {
  error: "";
  refreshed: string;
  q: string;
  when: string;
  months: PlanningPoMonth[];
  rows: PlanningPoRow[];
  count: number;
  pieces: number;
  now: number;
  nowPieces: number;
};

export type PoPlanFail = { error: string };

// ---- lib/live/planning-prices ----

export type PlanningPricesSize = { offer: string; share: number };

export type PlanningPricesRules = {
  minCover: number;
  noLift: number;
  accelerating: number;
  fresh: number;
  aged: number;
  overstocked: number;
  deep: number;
  selling: number;
  liftSample: number;
  ladder: PlanningPricesSize[];
  reject: string;
};

export type PlanningPricesRow = {
  design: string;
  name: string;
  category: string;
  shops: number;
  behind: number;
  all: number;
  months: number | null;
  shopMonths: number | null;
  age: number;
  sold: number;
  lift: number | null;
  liftNote: string;
  due: number;
  now: string;
  reco: string;
  flag: string;
  why: string;
  /** the rules would go further than Buy 2 Get 1: a hold until Ata decides */
  ask: boolean;
  planned: string;
  barcodes: number;
  colours: number;
  sizes: number;
};

export type PlanningPricesPromo = { code: string; name: string; type: string; offer: string; starts: string; ends: string; days: number; stores: number; designs: number; ghost: number; units: number; takeOff: number; deeper: number; outlet: number; inStock: number };

export type PlanningPricesAction = { kind: string; code: string; offer: string; designs: number; units: number; note: string };

export type Loop = { matched: number; toEnter: number; wrong: number; noRecord: number; ghosts: number; days: number | null; applied: boolean; legacy: boolean; saved: string; till: string };

export type PlanningPricesPack = { at: number; rules: PlanningPricesRules; rows: PlanningPricesRow[]; promos: PlanningPricesPromo[]; actions: PlanningPricesAction[]; loop: Loop; onDiscount: number; onUnits: number; act: number; wouldChange: number; askDesigns: number; askUnits: number; ataOffers: { design: string; offer: string; by: string; at: string }[]; rejects: number; rejectUnits: number; rejectOldest: number; rejectDead: number; quietStores: string[] };

// ---- lib/live/planning-reports-feed ----

export type SellThroughRow = { cobrand: string; category: string; sold_90d: number; on_hand: number; sell_through_pct: number; net_sales_90d: number };

/** `net_ecom`: the online part of net_sales. A copy saved before the tie-out was built has none. */
export type DailySalesRow = { date: string; units: number; net_sales: number; net_ecom?: number; discount_pkr: number; discount_pct: number };

export type BestSellerRow = { cobrand: string; category: string; design_desc: string; units: number; revenue: number };

// ---- lib/live/planning-reports ----

export type Tile = { label: string; value: number; kind: "pcs" | "rs" | "pct"; note: string };

export type Ceiling = {
  loc: string;
  name: string;
  onHand: number;
  capacity: number;
  over: number;
  residual: number;
  room: number;
  inTransit: number;
  pullBack: number;
  pullFirst: number;
  send: number;
  basics: number;
};

export type Lane = { from: string; to: string; type: string; pieces: number; unlocked: number; recovered: number };

export type Dead = { brand: string; category: string; designs: number; units: number; value: number };

export type PlanningReportsPack = {
  refreshed: string;
  tiles: Tile[];
  ceilings: Ceiling[];
  held: string[];
  lanes: Lane[];
  laneCount: number;
  lanePieces: number;
  laneUnlocked: number;
  laneRecovered: number;
  lanesShown: number;
  dead: Dead[];
  deadDesigns: number;
  deadUnits: number;
  deadValue: number;
};

export type ReportPack = PlanningReportsPack & { error: "" };

export type ReportFail = { error: string };

// ---- lib/live/planning-restock ----

export type PlanningRestockRow = { barcode: string; design: string; name: string; category: string; stock: number; sold: number; days: number | null; places: number };

export type PlanningRestockPack = { at: number; refreshed: string; rows: PlanningRestockRow[] };

export type RestockPack = {
  error: "";
  refreshed: string;
  q: string;
  rows: PlanningRestockRow[];
  count: number;
  stock: number;
  sold: number;
  shortest: number | null;
};

export type RestockFail = { error: string };

// ---- lib/live/planning-sellthrough ----

export type PlanningSellthroughRow = { brand: string; category: string; sold: number; onHand: number; through: number };

export type PlanningSellthroughPack = { at: number; refreshed: string; rows: PlanningSellthroughRow[] };

export type ThroughPack = {
  error: "";
  refreshed: string;
  band: string;
  q: string;
  rows: PlanningSellthroughRow[];
  count: number;
  sold: number;
  onHand: number;
  through: number;
};

export type ThroughFail = { error: string };

// ---- lib/live/planning-slow ----

export type PlanningSlowRow = { barcode: string; design: string; name: string; category: string; stock: number; sold: number; places: number };

export type PlanningSlowPack = { at: number; refreshed: string; rows: PlanningSlowRow[] };

export type SlowPack = {
  error: "";
  refreshed: string;
  q: string;
  rows: PlanningSlowRow[];
  count: number;
  stock: number;
  sold: number;
};

export type SlowFail = { error: string };

// ---- lib/live/planning-transfers ----

export type PlanningTransfersRow = { date: string; issue: string; from: string; to: string; category: string; design: string; barcode: string; pieces: number };

export type PlanningTransfersPack = { at: number; refreshed: string; rows: PlanningTransfersRow[] };

export type TransfersPack = {
  error: "";
  refreshed: string;
  q: string;
  rows: PlanningTransfersRow[];
  pieces: number;
  from: string;
  to: string;
};

export type TransfersFail = { error: string };

// ---- lib/live/planning ----

export type Move = { design: string; colour: string; from: string; to: string; units: number; why: string };

export type Restock = { design: string; category: string; onHand: number; sold30: number; gap: number };

export type Slow = { shop: string; design: string; colour: string; units: number; category: string };

export type SizeGap = { shop: string; design: string; missing: string };

export type PlanningIssue = { no: string; date: string; from: string; to: string; units: number };

export type PlanningView = {
  generated: string;
  moves: Move[];
  restock: Restock[];
  slow: Slow[];
  sizes: SizeGap[];
  recent: PlanningIssue[];
};

export type PlanningCell = { loc: string; design: string; colour: string; cat: string; cobrand: string; oh: number; sizes: Set<string>; s30: number; s90: number };

// ---- lib/live/po-accuracy-feed ----

export type PoAccuracyLine = {
  design_no: string;
  item: string;
  category: string;
  received: number;
  sold_180: number;
  sell_through: number;
  onhand_now: number;
  stuck_value_pkr: number;
  first_rec: string;
  /** Its 180 days touch the months GTech is missing online orders, so sold_180 leaves those online sales out. */
  online_gap?: boolean;
};

export type PoAccuracy = {
  generated: string;
  note: string;
  window_start: string;
  designs: number;
  totals: {
    ordered_pcs: number;
    received_pcs: number;
    sold_180_pcs: number;
    sold_pct: number;
    still_onhand_pcs: number;
    still_onhand_value_pkr: number;
  };
  /** Designs judged whose 180 days touch the online-order gap. Missing on copies saved before this field existed. */
  gap_designs?: number;
  gap_label?: string;
  buckets: Record<string, { label: string; designs: number; received: number; sold: number; stuck_value_pkr: number }>;
  worst_over: PoAccuracyLine[];
  top_under: PoAccuracyLine[];
};

// ---- lib/live/policies ----

export type PolicyDoc = {
  id: string;
  title: string;
  status: string;
  rule: string;
  detail: string[];
  gaps: number;
  edited: string;
};

export type PoliciesRawPolicy = { id?: string; title?: string; status?: string; rule?: string; detail?: unknown; gaps?: { answer?: unknown }[] };

export type RawFile = { dept?: string; name?: string; policies?: PoliciesRawPolicy[] };

export type EditRow = { id: string; rule: string; at: string };

export type Edit = { rule: string; at: string };

export type PolicyCheck = { shop: string; returnsOver: boolean; till: number; bgrade: number; perfumeLow: number };

// ---- lib/live/postex-rto ----

export type PostexParcel = { cn: string; ref: string; st: string; date: string; cod: number };

export type PostexRow = {
  first: string;
  last: string;
  dispatched: number;
  delivered: number;
  returned: number;
  return_rate: number | null;
  recent_return_rate: number | null;
  cod_collected: number;
};

export type PostexRead =
  | { live: true; at: string; from: string; to: string; recent_months: string[]; row: PostexRow; parcels: PostexParcel[] }
  | { live: false; reason: string };

// ---- lib/live/product-uploader ----

export type UploaderRules = { block: string[]; approve: string[]; warn: string[] };

export type ProductStatus = "ready" | "blocked" | "draft" | "live" | "failed";

export type AiCheck = { verdict: "pass" | "fix" | "block" | "unavailable"; reasons: string[]; fix: string; description: string; seo_description: string };

export type UploadProduct = {
  key: string;
  design: string;
  colour: string;
  title: string;
  product_type: string;
  price: number;
  compare_at: number | null;
  tags: string[];
  fabric: string;
  factory: boolean;
  description_in: string;
  sizes: { size: string; barcode: string }[];
  on_hand: number;
  gtech_name: string;
  /** the size chart page of its product type; empty when none is known (then the row is blocked) or it has one size */
  size_chart?: string;
  rules: UploaderRules;
  ai?: AiCheck | null;
  status: ProductStatus;
  shopify_id?: string;
  handle?: string;
  note?: string;
  live_at?: string;
  error?: string;
};

export type Batch = {
  id: number;
  label: string;
  by: string;
  at: string;
  status: "checked" | "drafts" | "live";
  stock_at: string | null;
  products: UploadProduct[];
  drafted_at?: string;
  drafted_by?: string;
  /** sent to the product approver, by whom and when */
  prepared?: { by: string; at: string };
  sent_back?: string;
  approval?: { by: string; at: string };
};

// Table rows: app_upload_batches, app_upload_products, app_upload_product_sizes.
export type BatchRow = {
  id: number;
  label: string;
  by: string;
  at: string;
  status: Batch["status"];
  stock_at: string | null;
  drafted_at: string | null;
  drafted_by: string | null;
  approval_by: string | null;
  approval_at: string | null;
  /** set while one press is publishing the batch (migration 0025) */
  publishing_at?: string | null;
  publishing_by?: string | null;
  /** the approval step (migration 0026) */
  prepared_by?: string | null;
  prepared_at?: string | null;
  sent_back?: string;
};

export type ProductRow = {
  id: number;
  batch_id: number;
  position: number;
  key: string;
  design: string;
  colour: string;
  title: string;
  product_type: string;
  price: number | null;
  compare_at: number | null;
  tags: string[];
  fabric: string;
  factory: boolean;
  description_in: string;
  on_hand: number;
  gtech_name: string;
  size_chart?: string;
  rule_block: string[];
  rule_approve: string[];
  rule_warn: string[];
  ai_verdict: AiCheck["verdict"] | null;
  ai_reasons: string[] | null;
  ai_fix: string | null;
  ai_description: string | null;
  ai_seo_description: string | null;
  status: ProductStatus;
  shopify_id: string | null;
  handle: string | null;
  note: string | null;
  live_at: string | null;
  error: string | null;
};

export type ProductUploaderSizeRow = { product_id: number; position: number; size: string; barcode: string };

// ---- what the store already uses ----------------------------------------------------------------------------------------------
/** `charts` = the size chart each product type uses most. Null when Shopify could not be asked. */
export type StoreMeta = { types: Set<string>; tags: Set<string>; charts: Map<string, string> | null };

export type ProductCheck = keyof typeof PRODUCT_CHECKS;

/** A product the approver picked, with its last-change time as the page showed it. */
export type ProductPick = { position: number; seen: string };

/** A draft as it is in Shopify now: what the approver looks at. */
export type DraftView = { title: string; type: string; description: string; updated_at: string; photos: { id: string; url: string }[]; prices: string[]; sizes: string[] };

export type AiRaw = Partial<Record<keyof AiCheck, unknown>>;

// ---- lib/live/production-approval ----

export type Stamp = { done: boolean; date: string; who: string };

export type ProductionApprovalRow = {
  po: string;
  date: string;
  supplier: string;
  articles: string;
  pieces: number;
  received: number;
  by: string;
  approvedBy: string;
  first: Stamp;
  second: Stamp;
  finalized: boolean;
  overdue: boolean;
  stage: string;
  status: string;
};

export type ProductionApprovalPack = { at: number; generated: string; window: number; rows: ProductionApprovalRow[] };

// ---- lib/live/production-cards ----

export type ProductionCardLine = {
  kind: "production";
  po_no: string;
  po_date: string;
  age_days: number;
  supplier: string;
  design_no: string;
  design_desc: string;
  category: string;
  cobrand: string;
  colour: string;
  colname: string;
  pcs: number;
  received: number;
  remaining: number;
  first_receipt: string;
  last_receipt: string;
  wop_no: string;
  wop_date: string;
};

export type CardPack = {
  generated: string;
  window: number;
  cards: ProductionCardLine[];
  totals: { cards: number; required: number; received: number; open_cards: number; remaining: number };
};

export type Bucket = { d: string; qty: number };

// ---- lib/live/production-complaints ----

export type ProductionComplaintsRow = { id: string; raised: string; shop: string; shopCode: string; bill: string; products: string; problem: string; verdict: string; care: string; status: string; note: string };

// ---- lib/live/production-extra ----

export type StageRow = {
  po: string;
  date: string;
  supplier: string;
  pieces: number;
  received: number;
  by: string;
  first: string;
  second: string;
  finalized: boolean;
  stage: string;
  status: string;
};

export type MatPo = {
  po: string;
  date: string;
  supplier: string;
  eta: string;
  ordered: number;
  received: number;
  remaining: number;
  unit: string;
  items: string;
  status: string;
  overdue: boolean;
  approval: string;
  decision: string;
};

export type ProductionCardRow = { card: string; date: string; age: number; unit: string; design: string; colour: string; required: number; received: number; remaining: number };

export type FabricRow = { name: string; colour: string; grade: string; onHand: number; received: number; issued: number };

export type TrimRow = { code: string; name: string; group: string; unit: string; onHand: number; received: number; issued: number; toProduction: number; toOther: number };

// ---- lib/live/production-fabric-stock ----

export type Receipt = { grn: string; date: string; qty: number; lot: string; supplier: string; po: string };

export type Made = { article: string; design: string; category: string; unit: string; card: string; date: string; qty: number };

export type ProductionFabricStockRow = {
  id: string;
  article: string;
  name: string;
  type: string;
  gsm: string;
  width: string;
  colour: string;
  grade: string;
  unit: string;
  onHand: number;
  received: number;
  issued: number;
  lastIn: string;
  lastOut: string;
  negative: boolean;
  suppliers: string;
  unlinked: number;
  receipts: Receipt[];
  made: Made[];
  hay: string;
  location: string;
};

export type ProductionFabricStockPlace = { code: string; name: string; stock: number; negative: number; last: string; dormant: boolean; units: string };

export type ProductionFabricStockPack = { at: number; generated: string; places: ProductionFabricStockPlace[]; rows: ProductionFabricStockRow[] };

export type ProductionFabricStockItem = {
  location: string;
  article: string;
  name: string;
  type: string;
  gsm: string;
  width: string;
  uom: string;
  colour: string;
  grade: string;
  received: number;
  out: number;
  last_receipt: string;
  last_out: string;
  receipts: Receipt[];
  cards: string[];
  lots: string[];
  suppliers: string[];
  pos: string[];
  use: Map<string, { qty: number; date: string }>;
};

// ---- lib/live/production-open ----

export type Colour = { colour: string; ordered: number; received: number; left: number; sizes: string; note: string };

export type ProductionOpenRow = {
  po: string;
  date: string;
  supplier: string;
  articles: string;
  colours: Colour[];
  ordered: number;
  received: number;
  left: number;
  eta: string;
  overdue: boolean;
  status: string;
  remarks: string;
  last: string;
};

export type ProductionOpenPack = { at: number; generated: string; rows: ProductionOpenRow[] };

// ---- lib/live/production-orders ----

export type SizeQty = { size: string; qty: number };

export type OrderColour = {
  color: string;
  color_name: string;
  style: string;
  pcs: number;
  received: number;
  remaining: number;
  sizes: SizeQty[];
  comment: string;
};

export type OrderDesign = {
  design_no: string;
  design_desc: string;
  category: string;
  cobrand: string;
  pcs: number;
  received: number;
  colours: OrderColour[];
};

export type OrderStamp = { done: boolean; date: string; user: string };

export type PurchaseOrder = {
  po_no: string;
  po_date: string;
  supplier: string;
  eta: string;
  etd: string;
  description: string;
  generated_by: string;
  status: string;
  overdue: boolean;
  finalized: boolean;
  finalize_date: string;
  closed: boolean;
  closed_date: string;
  cancel: boolean;
  cancel_remarks: string;
  approval: string;
  first_approval: OrderStamp;
  second_approval: OrderStamp;
  approved_by: string;
  ordered: number;
  received: number;
  remaining: number;
  last_receipt: string;
  designs: OrderDesign[];
};

export type OrderSummary = {
  open_pos: number;
  open_qty: number;
  overdue_pos: number;
  overdue_qty: number;
  upcoming_this_month: number;
  delivered_this_month: number;
  delivered_last_month: number;
  delivered_this_month_receipts: number;
  delivered_this_month_production: number;
  awaiting_first_approval: number;
  awaiting_second_approval: number;
  approved: number;
  cancelled: number;
  closed: number;
};

export type OrdersPack = {
  generated: string;
  window: number;
  month: string;
  month_end: string;
  summary: OrderSummary;
  delivered_this_month_by_supplier: { supplier: string; qty: number; receipts: number }[];
  pos: PurchaseOrder[];
};

// ---- lib/live/production-purchase ----

export type PurchaseKind = "fabric" | "trims";

export type ProductionPurchaseLine = { code: string; name: string; kind: string; colour: string; size: string; ordered: number; received: number; left: number; unit: string };

export type Decision = { status: string; at: string; note: string; by: string };

export type ProductionPurchaseRow = {
  po: string;
  date: string;
  supplier: string;
  department: string;
  by: string;
  description: string;
  items: string;
  ordered: number;
  received: number;
  left: number;
  unit: string;
  eta: string;
  last: string;
  status: string;
  overdue: boolean;
  finalized: boolean;
  stage: string;
  approvedOn: string;
  decision: Decision | null;
  lines: ProductionPurchaseLine[];
};

export type ProductionPurchasePack = { at: number; generated: string; window: number; fabric: ProductionPurchaseRow[]; trims: ProductionPurchaseRow[] };

// ---- lib/live/production-stock ----

export type ProductionStockRow = {
  category: string;
  group: "apparel" | "accessories" | "perfume";
  designs: number;
  pieces: number;
  central: number;
  shops: number;
  ecom: number;
  onOrder: number;
  making: number;
  fresh: number;
  unsold: number;
};

export type ProductionStockPack = { at: number; generated: string; rows: ProductionStockRow[] };

// ---- lib/live/production-summary ----

export type Vendor = { supplier: string; pieces: number; receipts: number };

export type ProductionSummaryCard = { card: string; date: string; unit: string; design: string; article: string; colour: string; required: number; received: number; left: number; last: string };

export type ProductionSummaryPack = { at: number; generated: string; cardsAt: string; month: string; delivered: number; receipts: number; own: number; lastMonth: number; vendors: Vendor[]; cards: ProductionSummaryCard[] };

// ---- lib/live/production-trims-stock ----

export type ProductionTrimsStockIssue = { date: string; no: string; qty: number; to: string; article: string; design: string; unit: string; card: string };

export type ProductionTrimsStockRow = {
  code: string;
  name: string;
  section: string;
  group: string;
  unit: string;
  onHand: number;
  received: number;
  issued: number;
  recent: number;
  toProduction: number;
  toShops: number;
  lastIn: string;
  lastOut: string;
  negative: boolean;
  places: string;
  issues: ProductionTrimsStockIssue[];
  hay: string;
};

export type ProductionTrimsStockPack = { at: number; generated: string; cardIssues: number; allIssues: number; rows: ProductionTrimsStockRow[] };

export type ProductionTrimsStockItem = {
  code: string;
  name: string;
  group: string;
  groupLabel: string;
  section: string;
  uom: string;
  received: number;
  issued: number;
  byLocation: Map<string, number>;
  last_receipt: string;
  last_issue: string;
  issued_30: number;
  issued_90: number;
  to_production_90: number;
  to_shops_90: number;
  to_ecom_90: number;
  to_other_90: number;
  issues: Array<ProductionTrimsStockIssue & { dept: string }>;
};

// ---- lib/live/production ----

export type PoColour = { colour: string; pcs: number; received: number; sizes: string };

export type OpenPo = {
  po: string;
  date: string;
  supplier: string;
  eta: string;
  overdue: boolean;
  ordered: number;
  received: number;
  remaining: number;
  status: string;
  articles: string;
  remarks: string;
  colours: PoColour[];
};

export type ReceiptRow = { supplier: string; pieces: number; receipts: number };

export type StockCat = { category: string; designs: number; units: number; central: number; shops: number; ecom: number };

export type ProductionView = {
  generated: string;
  through: string;
  openCount: number;
  toCome: number;
  overdue: number;
  delivered: number;
  orders: OpenPo[];
  receipts: ReceiptRow[];
  stock: StockCat[];
};

// ---- lib/live/projection-inputs ----

export type ProjectionInputsTargetsDoc = { store_map?: Record<string, string>; months?: ProjectionInput["targetMonths"] };

// ---- lib/live/projection-live ----

export type LiveProjection = {
  value: StoredProjection & Record<string, unknown>;
  /** set when this computation froze next month into the log; 'saved' false when the write was refused */
  froze: { month: string; saved: boolean } | null;
};

// ---- lib/live/purchase-orders ----

export type PurchaseLine = {
  code: string;
  name: string;
  type: string;
  style: string;
  colour: string;
  size: string;
  uom: string;
  qty: number;
  received: number;
  balance: number;
};

export type GtechStamp = { done: boolean; user: string; date: string };

export type LivePurchaseOrder = {
  po_no: string;
  po_date: string;
  supplier: string;
  supplier_code: string;
  department: string;
  currency: string;
  eta: string;
  etd: string;
  description: string;
  generated_by: string;
  po_type: string;
  gtech: {
    finalized: boolean;
    first: GtechStamp;
    second: GtechStamp;
    closed: boolean;
    closed_date: string;
    cancel: boolean;
    cancel_remarks: string;
  };
  gtech_approval: string;
  ordered: number;
  received: number;
  remaining: number;
  units: string[];
  last_receipt: string;
  status: string;
  overdue: boolean;
  lines: PurchaseLine[];
};

export type PurchasePack = {
  generated: string;
  window: number;
  fabric: LivePurchaseOrder[];
  trims: LivePurchaseOrder[];
};

export type Header = {
  po: string;
  date: string;
  supplier: string;
  supplierCode: string;
  department: string;
  currency: string;
  eta: string;
  etd: string;
  description: string;
  generatedBy: string;
  poType: string;
  finalized: boolean;
  first: GtechStamp;
  second: GtechStamp;
  closed: boolean;
  closedDate: string;
  cancel: boolean;
  cancelRemarks: string;
};

export type Pool = Map<string, number>;

// ---- lib/live/push-plan ----

export type PushPlanLine = {
  shop: string; barcode: string; design: string; desc: string; item: string; cat: string; colour: string; size: string;
  units: number; pct: number; offer: string; why: string;
};

export type StoredPlan = {
  id: string;
  status: "locked" | "done" | "cancelled" | "expired";
  by: string;
  at: string;
  created_utc: string;
  expires_at: string;
  note: string;
  tol: number;
  stock_as_of: string | null;
  requests: Record<string, number>;
  summary: {
    shops: Record<string, { name: string; requested: number; allocated: number; on_hand: number; incoming: number; projected: number; working_ceiling: number | null; physical_max: number | null; warn?: string }>;
    total_units: number; lines: number; bonus_units: number; sale_units: number;
  };
  lines: PushPlanLine[];
  status_by?: string;
  status_at?: string;
};

export type PushDoc = { updated?: string | null; plans: StoredPlan[]; history: { at: string; by: string; what: string }[] };

export type RedDoc = { designs?: Record<string, { o?: string; p?: number }>; fill?: { allow_over_max?: boolean; share?: Record<string, number> } };

export type Feeds = { model: Model; stockAsOf: string | null; redOverMax: boolean; capacity: Capacity; errors: string[] };

export type PushInput = { requests: Record<string, number>; pools: Pools; tol: number };

export type Built = { result: AllocResult; redOnly: boolean; overMax: boolean; input: PushInput };

export type LockResult = { ok: true; plan: StoredPlan; warnings: string[] } | { ok: false; error: string };

// ---- lib/live/red-november-tables ----

export type TableItem = {
  design: string;
  name: string;
  category: string;
  price: number;
  ticket: number;
  img: string | null;
  coming: number;
  coming_status: string | null;
};

export type TableGroup = { offer: string; label: string; items: TableItem[]; coming: number };

export type ShopTables = {
  generated: string;
  launch: string;
  groups: TableGroup[];
  designs: number;
  coming: number;
};

export type RedNovemberTablesRow = {
  design: string;
  offer: string;
  name: string;
  category: string;
  price: number;
  ticket: number;
  img: string | null;
  coming: number;
  comingStatus: string | null;
};

export type LiveDesign = { offer: string; name: string; category: string; price: number; ticket: number; img: string | null };

export type LiveData = {
  built: string;
  launch: string;
  offerNames: Record<string, string>;
  designs: Map<string, LiveDesign>;
  shopQty: Map<string, number>; // `${shop}|${design}` -> pieces on the shop floor
};

export type SaleSetup = { launch?: string; stores?: Record<string, unknown> };

export type OfferBook = {
  offers?: Record<string, unknown>;
  designs?: Record<string, { o?: unknown; p?: unknown; t?: unknown; n?: unknown; c?: unknown }>;
};

// ---- lib/live/retail-audit ----

export type RetailAuditCfg = {
  start: string;
  cards: number;
  deadline: string;
  friday: string;
  unresolved: number;
  working: number[];
  holidays: string[];
  tolerance: { min: number; pieces: number };
};

export type RetailAuditSize = { bc: string; adj: number };

export type RetailAuditCard = { id: string; design: string; price: number; sizes: RetailAuditSize[] };

export type RetailAuditFeed = { generated: string; cards: number; units: number };

export type RoundView = { no: number; pct: number; counted: number; of: number; areas: number | null; areasDone: number | null };

export type AuditShop = {
  code: string;
  name: string;
  feed: RetailAuditFeed | null;
  today: string;
  onTime: number;
  late: number;
  missed: number;
  incomplete: number;
  due: number;
  compliance: number | null;
  accuracy: number | null;
  cardsCounted: number;
  minutes: number | null;
  round: RoundView | null;
  open: number;
  unresolved: number;
  short: number;
  over: number;
  net: number;
  tag: number | null;
};

export type AuditDay = { date: string; status: string; submitted: string; planned: number; matched: number; variances: number; name: string; reason: string; why: { reason: string; note: string; by: string; role: string; edited: boolean } | null; needsReason: boolean };

export type AuditVariance = {
  id: string;
  design: string;
  desc: string;
  colour: string;
  category: string;
  image: string;
  kind: string;
  date: string;
  opened: string;
  name: string;
  expected: number;
  counted: number;
  diff: number;
  recountDate: string;
  recountDiff: number | null;
  sizes: string;
  reason: string;
  note: string;
  status: string;
  unresolved: boolean;
  age: number;
  closedHow: string;
  tag: number | null;
  repeat: boolean;
  sold: number;
  photo: "none" | "seen" | "missing" | "unchecked";
  /** The picture's id when it is stored in this dashboard (opens at /api/cash/slip); "" for one kept in the old app. */
  photoId: string;
};

export type AuditCategory = { category: string; count: number; net: number; tag: number | null };

export type AuditRepeat = { desc: string; colour: string; times: number; found: number; dates: string[] };

export type AuditMix = { date: string; card: string; sizes: string };

export type AuditDetail = {
  code: string;
  name: string;
  feed: RetailAuditFeed | null;
  days: AuditDay[];
  onTime: number;
  late: number;
  missed: number;
  incomplete: number;
  due: number;
  compliance: number | null;
  accuracy: number | null;
  cardsCounted: number;
  minutes: number | null;
  round: RoundView | null;
  short: number;
  over: number;
  net: number;
  tag: number | null;
  unpriced: number;
  spots: string[];
  variances: AuditVariance[];
  categories: AuditCategory[];
  repeats: AuditRepeat[];
  mixes: AuditMix[];
};

export type RetailAudit = {
  today: string;
  month: string;
  workingToday: boolean;
  config: { start: string; cards: number; deadline: string; friday: string; unresolved: number };
  shops: AuditShop[];
};

export type RetailAuditBook = Awaited<ReturnType<typeof cardsOf>>;

export type Bundle = RetailAudit & { details: Map<string, AuditDetail> };

// ---- lib/live/retail-customers ----

export type CustomerPeriod = (typeof CUSTOMER_PERIODS)[number];

export type CustomerShop = {
  loc: string;
  name: string;
  bills: number;
  captured: number;
  sales: number;
  redeem: number;
  redeemBills: number;
  fresh: number;
  returning: number;
};

export type CustomerPerson = {
  loc: string;
  shop: string;
  code: string;
  name: string;
  bills: number;
  captured: number;
  redeem: number;
  redeemBills: number;
};

export type RetailCustomers = {
  from: string;
  to: string;
  members: number;
  rupeesPerPoint: number;
  shops: CustomerShop[];
  people: CustomerPerson[];
};

// ---- lib/live/retail-daily ----

export type DailyShopRow = {
  d: string;
  loc: string;
  b: number;
  u: number;
  s: number;
  disc: number;
  ret: number;
  rtb: number;
  rtu: number;
  cap: number;
  rv: number;
  rb: number;
  nc: number;
  rc: number;
};

export type DailyStaffRow = {
  d: string;
  sp: string;
  loc: string;
  b: number;
  u: number;
  s: number;
  disc: number;
  ret: number;
  cap: number;
  rv: number;
  rb: number;
};

export type RetailDaily = {
  generated: string;
  max_date: string;
  shop_day: DailyShopRow[];
  staff_day: DailyStaffRow[];
  staff_names: Record<string, string>;
  note: string;
};

// ---- lib/live/retail-discount ----

export type DiscountPeriod = (typeof DISCOUNT_PERIODS)[number];

export type TypeStatus = "approved" | "markdown" | "review" | "flag";

export type DiscountType = {
  type: string;
  label: string;
  chip: string;
  status: TypeStatus;
  what: string;
  bills: number;
  discount: number;
  barcode: number;
};

export type CouponUse = { type: string; chip: string; status: TypeStatus; bills: number; discount: number; barcode: number };

export type DiscountShop = {
  loc: string;
  name: string;
  bills: number;
  net: number;
  returns: number;
  discount: number;
  barcode: number;
  loyalty: number;
  giftBills: number;
  giftNet: number;
  coupons: CouponUse[];
};

export type RetailDiscount = {
  from: string;
  to: string;
  bills: number;
  net: number;
  returns: number;
  discount: number;
  barcode: number;
  loyalty: number;
  giftBills: number;
  giftNet: number;
  types: DiscountType[];
  shops: DiscountShop[];
};

export type TypeRaw = { loc: string; dtype: string; bills: number; net: number; disc: number; barcode: number; loyalty: number };

export type LocRaw = { loc: string; ret?: number; bills?: number; net?: number };

// ---- lib/live/retail-month-person ----

export type MonthPerson = {
  code: string;
  name: string;
  shopCode: string;
  shop: string;
  offRoster: boolean;
  target: number;
  net: number;
  bills: number;
  units: number;
  achievement: number | null;
  upt: number | null;
  atv: number | null;
  asp: number | null;
  bigBills: number;
  bigNet: number;
  remaining: number | null;
  projNet: number | null;
  projAchievement: number | null;
  share: number | null;
};

export type SalesMonth = {
  month: string;
  label: string;
  generated: string;
  from: string;
  to: string;
  elapsed: number;
  days: number;
  staleHours: number | null;
  rungs: number[];
  bigBill: number | null;
  people: MonthPerson[];
  /** each shop's own net sales for the same days (bills by the manager or with no salesperson included) */
  shopNets: Record<string, number>;
  error: string;
};

// ---- lib/live/retail-month ----

export type MonthShop = {
  loc: string;
  name: string;
  bills: number;
  units: number;
  gross: number;
  discount: number;
  barcode: number;
  till: number;
  returns: number;
  net: number;
};

export type MonthStaff = {
  code: string;
  name: string;
  loc: string;
  shop: string;
  bills: number;
  units: number;
  discount: number;
  returns: number;
  net: number;
};

export type RetailMonth = {
  month: string;
  through: string;
  generated: string;
  shops: MonthShop[];
  staff: MonthStaff[];
  net: number;
  bills: number;
  units: number;
  discount: number;
  till: number;
  returns: number;
};

export type ShopRaw = { loc: string; b: number; u: number; s: number; disc: number; bcd: number; ret: number };

export type StaffRaw = { sp: string; loc: string; b: number; u: number; s: number; disc: number; ret: number };

// ---- lib/live/retail-moves ----

export type MoveFlag = "stuck" | "watch" | "transit";

export type AirMove = {
  issue: string;
  date: string;
  age: number;
  fromCode: string;
  from: string;
  toCode: string;
  to: string;
  units: number;
  flag: MoveFlag;
};

export type ShopMove = {
  date: string;
  issue: string;
  dir: "in" | "out";
  otherCode: string;
  other: string;
  units: number;
};

export type MoveShop = {
  code: string;
  name: string;
  received: number;
  issued: number;
  transfers: number;
};

export type RetailMoves = {
  live: boolean;
  airSaved: string;
  ledgerSaved: string;
  air: AirMove[];
  counts: { stis: number; units: number; stuck: number; watch: number; transit: number; oldest: number };
  shops: MoveShop[];
  ledger: Record<string, ShopMove[]>;
  error: string;
};

// ---- lib/live/retail-ops ----

export type OpsCheck = (typeof OPS_CHECKS)[number];

export type RetailOpsMark = { st: "pass" | "late" | "fail" | "pending" | "na"; at?: string; note?: string };

export type Score = { pct: number | null; got: number; due: number };

export type OpsDay = { date: string; checks: Record<OpsCheck, RetailOpsMark>; score: Score };

export type OpsShop = {
  code: string;
  name: string;
  days: OpsDay[];
  week: number | null;
  month: number | null;
  range: number | null;
  byCheck: Record<OpsCheck, number | null>;
};

export type RetailOps = {
  today: string;
  from: string;
  to: string;
  custom: boolean;
  weekStart: string;
  feedTo: string;
  shops: OpsShop[];
  network: { week: number | null; month: number | null; range: number | null };
};

export type RetailOpsCfg = { start: string; deadline: string; friday: string; working: number[]; holidays: string[] };

export type RetailOpsCashDay = { sales: number; notFiled: boolean; undeposited: boolean; cardSales: number; cardNotSettled: boolean; expensesGap: number | null; rewards: number; rewardsUnpaid: number };

export type RetailOpsEntry = { type: string; date: string; amount: number; category: string; purchaseDate: string; target: string; voided: boolean };

// ---- lib/live/retail-people-feed ----

export type RetailPerson = {
  code: string;
  name: string;
  bills: number;
  net: number;
  last_sold: string | null;
  active: number;
  home: string;
  designation: string;
};

export type RetailPeopleFeed = {
  generated: string;
  window_days: number;
  people: RetailPerson[];
};

// ---- lib/live/retail-period ----

export type RetailPeriodKey = (typeof PERIODS)[number];

export type PeriodShop = {
  loc: string;
  name: string;
  bills: number;
  units: number;
  gross: number;
  discount: number;
  barcode: number;
  till: number;
  returns: number;
  net: number;
};

export type PeriodStaff = {
  code: string;
  name: string;
  loc: string;
  shop: string;
  bills: number;
  units: number;
  discount: number;
  returns: number;
  net: number;
};

export type RetailPeriod = {
  period: RetailPeriodKey;
  label: string;
  from: string;
  to: string;
  shops: PeriodShop[];
  staff: PeriodStaff[];
  net: number;
  bills: number;
  units: number;
  discount: number;
  till: number;
  returns: number;
};

export type CompareShop = {
  loc: string;
  name: string;
  month: number;
  lastMonth: number;
  lastYear: number;
  week: number;
  priorWeek: number;
  inMonth: boolean;
  inWeek: boolean;
};

export type RetailCompare = {
  shops: CompareShop[];
  likeMonth: { now: number; last: number; year: number; shops: number };
  likeWeek: { now: number; last: number; shops: number };
  all: { month: number; lastMonth: number; lastYear: number; week: number; priorWeek: number };
};

export type RetailShopDay = { day: string; bills: number; units: number; net: number; discount: number; returns: number };

// ---- lib/live/retail-reports ----

export type ReportView = (typeof REPORT_VIEWS)[number];

export type ReportPeriod = (typeof REPORT_PERIODS)[number];

export type ReportCmp = (typeof REPORT_CMPS)[number];

export type RetailReportsCell = { s: number; b: number; pu: number; fu: number; d: number };

export type ShopMonth = { target: number; staff: number };

export type Space = { sqft: number; frontage: number | null; rent: number; cam: number };

export type ScoreRow = {
  name: string;
  manager: string;
  target: number;
  hasTarget: boolean;
  /** The whole target of every month the period touches (not cut to the days so far). */
  fullTarget: number;
  /** Sales against that whole month target. */
  fullAch: number | null;
  sales: number;
  ach: number | null;
  variance: number | null;
  share: number | null;
  bills: number;
  qty: number;
  atv: number | null;
  upt: number | null;
  asp: number | null;
  discountPct: number | null;
  compared: number;
  total: boolean;
};

export type HourlyRow = { name: string; dayTarget: number | null; curveDays: number; slots: HourlySlot[]; ach: number | null; remaining: number | null; total: boolean };

export type DayMetrics = { sales: number; bills: number; paid: number; atv: number | null; upt: number | null; uptFree: number | null };

export type DayShop = { name: string; now: DayMetrics; then: DayMetrics; total: boolean };

export type CatRow = { cat: string; group: string; nowQty: number; nowSales: number; thenQty: number; thenSales: number };

export type KpiRow = {
  label: string;
  detail: string;
  empty: string;
  paid: number;
  free: number;
  sales: number;
  bills: number;
  atv: number | null;
  upt: number | null;
  asp: number | null;
  staff: number | null;
  flagged: boolean;
  perDay: number | null;
  perStaff: number | null;
};

export type TargetRow = {
  label: string;
  detail: string;
  current: boolean;
  future: boolean;
  target: number | null;
  mtd: number | null;
  sales: number;
  ach: number | null;
  mtdAch: number | null;
  remaining: number | null;
  perDayRequired: number | null;
  perDayGoing: number | null;
};

export type SpaceRow = {
  name: string;
  sqft: number;
  frontage: number | null;
  staff: number | null;
  sales: number;
  perSqft: number | null;
  targetPerSqft: number | null;
  perStaff: number | null;
  rent: number;
  cam: number;
  occPerSqft: number | null;
  occPct: number | null;
  total: boolean;
};

export type ReportQuery = {
  view: ReportView;
  period: ReportPeriod;
  cmp: ReportCmp;
  shop: string;
  /** The shops this report covers when no single shop is picked. Null means every shop. */
  within: string[] | null;
  today: string;
  label: string;
  from: string;
  to: string;
  cfrom: string;
  cto: string;
  clabel: string;
  len: number;
  beforeData: boolean;
};

/** The retail reports page also carries the picked region key; its shops are already in `within`. "" means all regions. */
export type RetailReportsQuery = ReportQuery & { region: string };

export type RetailReportsFeed = {
  index: Map<string, Map<string, RetailReportsCell>>;
  billing: Record<string, Record<string, number>>;
  names: Record<string, string>;
};

// ---- lib/live/retail-requests ----

export type RequestRow = {
  id: string;
  source: string;
  code: string;
  shop: string;
  category: string;
  categoryLabel: string;
  item: string;
  description: string;
  qty: number | null;
  priority: string;
  status: string;
  statusLabel: string;
  opened: string;
  raisedBy: string;
  assignee: string;
  due: string;
  closed: string;
  age: number;
  overdue: boolean;
  backlog: boolean;
  looksFixed: boolean;
  reopened: boolean;
  cameBack: boolean;
  walkSeen: number;
  walkLast: string;
  walkClosed: boolean;
  photos: number;
  vendor: string;
  estimate: number | null;
  cost: number | null;
  approval: string;
  approvalNote: string;
  reject: string;
  history: { at: string; name: string; action: string; note: string }[];
};

export type RequestPlace = { code: string; name: string; open: number; overdue: number; urgent: number; done: number; spend: number };

export type RetailRequests = {
  today: string;
  counts: { open: number; fresh: number; assigned: number; overdue: number; urgent: number; backlog: number; fixed: number; approvals: number; done: number; spend: number };
  places: RequestPlace[];
  rows: RequestRow[];
};

// ---- lib/live/retail-roster ----

export type RosterPerson = {
  code: string;
  name: string;
  manager: boolean;
  suggested: boolean;
  bills: number;
  designation: string;
  home: string;
  active: boolean | null;
  noSales: boolean;
};

export type RetailRosterShop = {
  code: string;
  name: string;
  target: number | null;
  sellers: RosterPerson[];
  manager: RosterPerson | null;
  split: number | null;
  warning: "" | "suggested" | "two" | "none";
  titled: string[];
};

export type RetailRoster = {
  month: string;
  label: string;
  months: string[];
  saved: boolean;
  savedAt: string;
  peopleSaved: string;
  windowDays: number;
  pending: boolean;
  note: string;
  shops: RetailRosterShop[];
  unassigned: RosterPerson[];
  duplicate: boolean;
  error: string;
};

export type RawPerson = {
  code: string;
  name: string;
  bills: number;
  net: number;
  designation: string;
  home: string;
  active: boolean | null;
  shop: string | null;
  manager: boolean;
  suggested: boolean;
};

// ---- lib/live/retail-sale ----

export type Zone = "R" | "B" | "F" | "O";

export type RetailSaleStore = { code: string; name: string; targets: Record<string, number> };

export type RetailSaleTerritory = { key: string; label: string; shops: string[] };

/** One line of the sale list. first and last are both sale days, YYYY-MM-DD, Pakistan time. */
export type SaleRow = { name: string; first: string; last: string };

/** The sale of a day. tables = the red tables, zones and prices in the setup were made for this day. */
export type SaleNow = { name: string; live: boolean; tables: boolean };

export type RetailSaleConfig = {
  sale: SaleNow;
  from: string;
  launch: string;
  factor: number;
  weights: number[];
  months: Record<string, { shops: number; online: number }>;
  stores: RetailSaleStore[];
  territories: RetailSaleTerritory[];
  zones: Map<string, Zone>;
  names: Map<string, string>;
  /** the red-table price of each design (red_prices in the setup), Rs incl. GST */
  prices: Map<string, number>;
};

export type SaleDay = { day: string; net: number; target: number | null; bills: number };

export type SaleZones = { red: number; b2g1: number; full: number; other: number } | null;

export type SaleShop = {
  code: string;
  name: string;
  territory: string | null;
  rank: number | null;
  today: { net: number; target: number | null; pct: number | null; bills: number; atv: number | null; upt: number | null };
  yesterday: { net: number; target: number | null; pct: number | null; bills: number };
  month: { net: number; target: number | null; pct: number | null; pace: number | null; need: number | null; bills: number; /** average sale a full day this month (today left out); missing on a board saved before it */ perDay?: number | null };
  zones: SaleZones;
  /** Sales by zone in Rs (red table, Buy 2 Get 1, full price, other, gift), so shops can be added up. */
  zoneSales: { R: number; B: number; F: number; O: number; G: number };
  redSold: number;
  redLeft: number;
  sellThrough: number | null;
  /** the shop's sales and target per day, oldest first (the old shop card's chart); missing on a board saved before it */
  series?: { day: string; net: number; target: number | null }[];
};

export type SaleDesign ={ design: string; name: string; price: number | null; sold: number; onhand: number };

export type SaleVisit = { area: string; days: string[] };

export type RetailSale = {
  /** the sale of today; its last day is never sent to a screen */
  sale: SaleNow;
  today: string;
  from: string;
  launch: string;
  preview: boolean;
  daysToLaunch: number;
  daysLeft: number | null;
  network: {
    todayNet: number;
    todayTarget: number | null;
    todayPct: number | null;
    bills: number;
    atv: number | null;
    upt: number | null;
    monthNet: number;
    monthTarget: number | null;
    monthPct: number | null;
    pace: number | null;
    need: number | null;
    onlineNet: number;
    onlineOrders: number;
    onlineTarget: number | null;
    onlinePace: number | null;
    totalNet: number;
    totalTarget: number | null;
  };
  territories: { key: string; label: string; shops: number; monthNet: number; monthTarget: number | null; pace: number | null }[];
  shops: SaleShop[];
  days: SaleDay[];
  top: SaleDesign[];
  slow: SaleDesign[];
  redCentral: number;
  redEcom: number;
  visits: SaleVisit[];
  /** True when the board covers only the shops this person may see (see getRetailSale). */
  scoped: boolean;
  /** when the board was built, "YYYY-MM-DD HH:MM" Pakistan time; missing on a board saved before it */
  generated?: string;
};

// ---- lib/live/retail-scope ----

export type Queryable = {
  request: () => {
    query: (sql: string) => Promise<{ recordset?: { code?: unknown; name?: unknown }[] }>;
  };
};

// ---- lib/live/retail-shelf ----

export type Offer = { code: string; label: string; red: boolean };

export type RetailShelfDesign = { offer: string; price: number; ticket: number; name: string; category: string };

export type RetailShelfPromo = { entry: string; type: string; name: string; start: string; end: string; per: number; amount: number; flat: number };

export type Till = { kind: "B2G1" | "PRICE"; price: number; label: string; entry: string; rank: number };

export type ShelfOffer = { code: string; label: string; short: string };

export type ShelfShop = {
  code: string;
  name: string;
  territory: string | null;
  pieces: number[];
  redPieces: number;
  redDesigns: number;
  lastPieces: number;
  b2g1: number;
  oldWinter: number;
};

export type ShelfProblem = { design: string; name: string; list: string; till: string; status: "missing" | "wrong" | "full" | "noTicket"; pieces: number; entry: string | null };

export type ShelfItem = { design: string; name: string; category: string; offer: string; label: string; pieces: number; sizes: string; last: boolean };

export type ShelfPromo = { entry: string; name: string; type: string; ends: string; designs: number };

export type RetailShelf = {
  checkDay: string;
  launch: string;
  offers: ShelfOffer[];
  shops: ShelfShop[];
  territories: { key: string; label: string }[];
  central: number[];
  counts: { ok: number; missing: number; wrong: number; full: number; noTicket: number };
  problems: ShelfProblem[];
  promos: ShelfPromo[];
  items: ShelfItem[];
};

export type RetailShelfBuilt = Omit<RetailShelf, "items"> & { byShop: Map<string, ShelfItem[]> };

export type Lists = NonNullable<Awaited<ReturnType<typeof loadLists>>>;

// ---- lib/live/retail-stock ----

export type StockView = (typeof STOCK_VIEWS)[number];

export type StockWin = (typeof STOCK_WINS)[number];

export type RetailStockCell = {
  loc: string;
  design: string;
  desc: string;
  cat: string;
  cobrand: string;
  article: string;
  on: number;
  value: number;
  age: number[];
  ageValue: number[];
  uL: number;
  vL: number;
  u28: number;
  v28: number;
  u90: number;
  v90: number;
  um: number;
  vm: number;
  uf: number;
  vf: number;
  vly: number;
  last: string;
  first: string;
  disc: boolean;
  clearance: boolean;
  segment: string;
  season: string;
};

export type SizeCell = { loc: string; cat: string; article: string; size: string; on: number; u28: number; u90: number; um: number; uf: number };

export type ColourCell = { loc: string; design: string; colour: string; cat: string; group: string; on: number; u28: number; u90: number; um: number; uf: number };

export type RetailStockFeed = { cells: RetailStockCell[]; sizes: SizeCell[]; colours: ColourCell[]; today: string; winFrom: Record<StockWin, string>; clearanceName: string; clearanceCount: number };

export type RetailStockQuery = { view: StockView; win: StockWin; scope: string; cat: string; status: string; q: string; n: number; by: "cat" | "art" };

export type Design = {
  design: string;
  desc: string;
  cat: string;
  article: string;
  segment: string;
  season: string;
  first: string;
  on: number;
  value: number;
  age: number[];
  uL: number;
  vL: number;
  u28: number;
  wu: number;
  wv: number;
  last: string;
  disc: boolean;
  clearance: boolean;
  vly: number;
};

// ---- lib/live/retail-today ----

export type ShopRow = {
  loc: string;
  name: string;
  bills: number;
  units: number;
  gross: number;
  returns: number;
  net: number;
};

export type RetailToday = {
  day: string;
  generated: string;
  shops: ShopRow[];
  net: number;
  bills: number;
  units: number;
  returns: number;
};

export type RetailTodayRaw = { d: string; loc: string; b: number; u: number; s: number; ret: number };

// ---- lib/live/retail-visits ----

export type RetailVisitsIssue = { station: string; severity: string; text: string };

export type RetailVisitsWalk = {
  role?: string;
  store?: string;
  date?: string;
  status?: string;
  finished_at?: string;
  gps?: { flag?: string };
  scores?: { condition?: number | null; critical?: number; issues?: { station?: string; severity?: string; text?: string }[] };
  visit?: {
    obs?: { footfall?: string; staff_present?: unknown[]; staff_expected?: number; blocker?: string; targets_known?: boolean | null };
    complaints?: { open?: number };
  };
};

export type DefectRaw = {
  id?: string;
  store?: string;
  date?: string;
  station?: string;
  severity?: string;
  category?: string;
  text?: string;
  status?: string;
  opened_at?: string;
  last_seen?: string;
  seen_count?: number;
  closed_at?: string;
};

export type VisitMark = { date: string; state: "done" | "started" | "none"; gps: boolean };

export type VisitShop = {
  code: string;
  name: string;
  need: number;
  due: boolean;
  lastVisit: string | null;
  daysSince: number | null;
  why: string;
  week: VisitMark[];
  walked: number;
  onTime: number;
  condition: number | null;
  critical: number;
  visitDate: string | null;
  visitCondition: number | null;
  visitCritical: number;
  footfall: string;
  staff: string;
  blocker: string;
  found: string;
  gap: string;
};

export type VisitDefect = {
  id: string;
  shop: string;
  code: string;
  station: string;
  severity: string;
  category: string;
  text: string;
  status: string;
  opened: string;
  age: number;
  seen: number;
  red: boolean;
  group: "evidence" | "red" | "claimed" | "open" | "closed";
};

export type RetailVisits = {
  today: string;
  visited: number;
  shops: VisitShop[];
  defects: VisitDefect[];
};

// ---- lib/live/roster-sync ----

export type RosterSync = { ok: true; months: MonthDiff[]; old: Record<string, SyncMonth> } | { ok: false; error: string };

// ---- lib/live/rto-builder ----

// ---------- Shopify orders (customerJourneySummary) ----------
export type RtoBuilderMoney = { shopMoney: { amount: string } | null } | null;

export type RtoBuilderVisit = { source: string | null; sourceType: string | null; utmParameters: { source: string | null } | null };

export type RtoBuilderOrderNode = {
  name: string;
  createdAt: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  paymentGatewayNames: string[] | null;
  discountCodes: string[] | null;
  totalPriceSet: RtoBuilderMoney;
  subtotalPriceSet: RtoBuilderMoney;
  totalDiscountsSet: RtoBuilderMoney;
  shippingAddress: { city: string | null } | null;
  customerJourneySummary: {
    customerOrderIndex: number | null;
    firstVisit: RtoBuilderVisit | null;
    lastVisit: RtoBuilderVisit | null;
  } | null;
  lineItems: { edges: { node: { quantity: number; product: { productType: string | null } | null } }[] } | null;
};

export type RtoBuilderOrdersPage = {
  orders: { edges: { node: RtoBuilderOrderNode }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
};

export type Journey = {
  name: string;
  created: string; // PKT calendar day
  channel: string;
  has_journey: boolean;
  source_type: string | null;
  idx: number | null; // 1 = that customer's first order
  pay: string; // cod | prepaid | unknown
  codes: string[];
  total: number | null;
  sub: number | null; // merchandise after discounts
  disc: number | null;
  city: string | null;
  cancelled: boolean;
  cancel_reason: string | null;
  units: number;
  types: string[];
};

export type JourneyStore = { windowFrom: string; newest: string; byName: Map<string, Journey>; pulled: string; pages: number; fetched: number };

// ---------- GTech: PostEx dispatches and every posted return ----------
export type Dispatch = { dc: string; date: string; order: string; cn: string; cancelled: boolean };

export type ReturnRow = { dc: string; date: string; order: string; refDc: string; cn: string };

export type RtoBuilderRecon = { dispatches: Dispatch[]; returns: ReturnRow[] };

// ---------- courier card ----------
export type PostexLive = Extract<PostexRead, { live: true }>;

export type RtoBuilderRow = { ret: boolean; o: Journey | null };

export type JRow = { ret: boolean; o: Journey };

export type CutOpts = { order?: string[]; top?: number; note?: string };

export type LeverDef = {
  title: string;
  action: string;
  owner?: string;
  segLabel: string;
  seg: (o: Journey) => boolean;
  ref?: (o: Journey) => boolean;
  refLabel?: string;
  share?: number;
  method?: string;
};

export type LeverOut = RtoReport["levers"][number];

export type LeverRec = { lever: LeverOut; signal: boolean; n: number };

// ---------- configuration ----------
export type ReturnsCfg = { cost_per_return_pkr?: number; basis?: string };

export type RtoBuilderTargets = { returns?: ReturnsCfg; next_month?: { month?: string; returns?: ReturnsCfg } };

// ---------- orchestration ----------
export type RtoBuilderGot<T> = { ok: true; value: T } | { ok: false; reason: string };

export type ReturnsFeeds = {
  report: RtoReport | null;
  byChannel: RtoByChannel | null;
  couriers: CourierSummary | null;
};

// ---- lib/live/search-console-feed ----

export type SeoGsc = {
  as_of: string;
  window: string;
  source: string;
  note: string;
  totals: { clicks: number; impressions: number; ctr_pct: number; position: number };
  top_queries?: { q: string; clicks: number; impressions: number; ctr_pct: number; position: number }[];
  top_pages?: { path: string; clicks: number; impressions: number; ctr_pct: number; position: number }[];
};

export type ServiceAccount = { client_email: string; private_key: string };

export type GscRow = { keys?: string[]; clicks: number; impressions: number; ctr: number; position: number };

export type GscResponse = { rows?: GscRow[]; error?: { message?: string } };

// ---- lib/live/self-audit-count ----

/** Why a count day was missed, late or not finished: a reason from the list and a few words. Earlier ones are kept in prev. */
export type CountRemark = { reason: string; note: string; by: string; by_name?: string; role?: string; at: string; prev?: { reason: string; note: string; by: string; at: string }[] };

export type MonthDoc = { store: string; month: string; days: Record<string, Day>; remarks?: Record<string, CountRemark> };

export type Loaded = { store: string; today: string; monthYm: string; rules: SelfAuditRules; book: Book | null; round: RoundDoc; month: MonthDoc; roundBefore: string; monthBefore: string };

export type CountRow = { id: string; design: string; desc: string; colour: string; img: string | null; sizesRequired: boolean; sizes: { bc: string; size: string }[] };

export type CountView = {
  store: string;
  date: string;
  workingToday: boolean;
  /** open | recount | explain | closed | rest | nofeed */
  status: string;
  /** Rows the shop types in now: the whole plan when open, the cards that are off when recounting. Never the book quantities. */
  rows: CountRow[];
  code: string | null;
  area: string | null;
  deadline: string;
  startedAt: string | null;
  submittedAt: string | null;
  onTime: boolean | null;
  unexplained: number;
  /** The cards still off after the recount, each waiting for a reason and a photo. Names only, never the book quantity. */
  explain: CountRow[];
  /** The reasons a shop picks from for such a card (the self-audit config). */
  reasons: Reason[];
};

export type Who = { email: string; name: string };

// ---- lib/live/self-audit-feed ----

export type AuditCardSize = { bc: string; size: string; qty: number; adj: number };

export type SelfAuditCard = {
  id: string;
  design: string;
  desc: string;
  category: string;
  item: string;
  colour: string;
  img: string | null;
  cost: number;
  price: number;
  b: boolean;
  sizes: AuditCardSize[];
  total: number;
  s30: number;
  s90: number;
};

export type AuditShopCards = {
  generated: string;
  as_of: string;
  loc: string;
  name: string;
  totals: { cards: number; units: number; sold_today: number; out_today: number };
  cards: SelfAuditCard[];
  sold_today: Record<string, number>;
  out_today: Record<string, number>;
  in_today: Record<string, number>;
};

export type AuditIndexRow = { loc: string; name: string; cards: number; units: number; sold_today: number; out_today: number };

export type SelfAuditFeedPack = { at: number; generated: string; as_of: string; shops: Map<string, AuditShopCards> };

export type ImagesPage = {
  products: {
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    nodes: {
      featuredMedia?: { preview?: { image?: { url?: string | null } | null } | null } | null;
      media?: { nodes?: { image?: { url?: string | null } | null }[] } | null;
      variants?: { nodes?: { sku?: string | null; barcode?: string | null }[] } | null;
    }[];
  };
};

// ---- lib/live/shop-cash-feed ----

export type ShopCashCardTerminal = { card: number; bills: number };

export type ShopCashPos = {
  bills: number;
  net: number;
  cash: number;
  card: number;
  loyalty: number;
  onacct: number;
  gift: number;
  gift_bills: number;
  refund_cash: number;
  return_bills: number;
  card_by_terminal: Record<string, ShopCashCardTerminal>;
};

export type ShopCashExpense = { code: string; name: string; what: string; amt: number };

export type ShopCashTerminal = { t: string; gtech: number; settle: number; batch: string };

export type ShopCashBank = { type: string; ref: string; amt: number; fund: string };

export type ShopCashDsr = {
  filed: boolean;
  cash?: number;
  card?: number;
  open?: number;
  exp?: number;
  dep?: number;
  to_ho?: number;
  agency?: number;
  net_avail?: number;
  petty_open?: number;
  petty_recv?: number;
  petty_close?: number;
  closed?: boolean;
  voucher?: string;
  remarks?: string;
  expenses?: ShopCashExpense[];
  terminals?: ShopCashTerminal[];
  bank?: ShopCashBank[];
};

export type ShopCashDay = { d: string; pos: ShopCashPos; dsr: ShopCashDsr; rewards: { n: number; amt: number } };

export type ShopCashToday = {
  d: string;
  as_of: string;
  bills: number;
  net: number;
  cash: number;
  card: number;
  card_by_terminal: Record<string, ShopCashCardTerminal>;
};

export type ShopCashLegacy = {
  last_filed: string | null;
  open_cash: number | null;
  net_avail: number | null;
  petty_close: number | null;
  never_filed?: boolean;
};

export type ShopCashShop = { code: string; name: string; legacy: ShopCashLegacy; today: ShopCashToday; days: ShopCashDay[] };

export type ShopCashFeed = {
  generated: string;
  from: string;
  to: string;
  active_month: string;
  note: string;
  expense_categories_seen: { code: string; name: string }[];
  terminals: { code: string; name: string }[];
  shops: ShopCashShop[];
};

// ---- lib/live/shop-ledger ----

/** sales and returns are item-line totals; charged and chargedReturns are the order totals, with each order's own charges and discounts. */
export type EcomPartyDay = { day: string; client: string; sales: number; returns: number; docs: number; charged: number; chargedReturns: number };

export type ShopLedger = {
  from: string;
  to: string;
  generated: string;
  shops: (LedgerShopDay & { name: string; gtech: string })[];
  ecom: ReconRow[];
  ecomParties: EcomPartyDay[];
  /** What the MENDEEZ ECOMM ledger holds on top of finance's invoice and return; null when the ledger is not read. */
  ecomExtra: { debit: number; credit: number } | null;
  failedDays: string[];
  /** Set when the e-commerce ledger could not be read. Shop rows are still filled. */
  ecomError: string | null;
};

// ---- lib/live/shopify-publish ----

export type ShopifyKind = keyof typeof SHOPIFY_KINDS;

/** What the write engine reads from Shopify before and after a change. Only the fields a change can touch or must show. */
export type ShopifySnap = { exists: boolean } & Record<string, unknown>;

/** One row of app_shopify_changes: a change this app made, or tried to make, in Shopify. */
export type ShopifyChange = {
  id: number;
  key: string;
  kind: ShopifyKind;
  target: string;
  title: string;
  batch_id: number | null;
  undo_of: number | null;
  status: "planned" | "done" | "skipped" | "failed" | "undone";
  plan: Record<string, unknown>;
  before: ShopifySnap | null;
  live: ShopifySnap | null;
  error: string;
  by: string;
  by_role: string;
  created_at: string;
  finished_at: string | null;
};

/** A change for a list on a screen. */
export type ShopifyChangeLine = Omit<ShopifyChange, "before" | "live">;

/** `note` is something to tell the person although the change went through. `repeat` = the same change was already done. */
export type ShopifyResult =
  | { ok: true; id: number; target: string; changed: boolean; live: ShopifySnap | null; note: string }
  | { ok: false; id: number | null; error: string; repeat?: boolean };

export type DraftInput = {
  title: string;
  productType: string;
  tags: string[];
  descriptionHtml: string;
  seo: { title: string; description: string };
  metafields: { namespace: string; key: string; type: string; value: string }[];
  sizeChart?: string;
  /** one entry per size; `size` is empty for a product with no sizes */
  variants: { size: string; barcode: string; price: number; compareAt: number | null }[];
};

// ---- lib/live/edit-page ----

/**
 * The switch of the automatic rebuild of /pages/the-edit. `page_hash` is the page as Ata last took it for right. `since` is
 * when it was switched on: only photos uploaded after that are placed.
 */
export type EditAuto = { on: boolean; by?: string; at?: string; since?: string; page_hash?: string };

export type EditPhoto = {
  id: number;
  look_no: number;
  shopify_id: string;
  url: string;
  width: number | null;
  height: number | null;
  bytes: number | null;
  note: string;
  status: "ready" | "taken_off";
  page_change: number | null;
  created_by: string;
  created_at: string;
};

export type EditLook = { no: number; name: string; tab: string; sort: number; pieces: { title: string; url: string }[]; known_issue: string; first_url: string; photos: EditPhoto[] };

export type EditPhotoResult = { ok: true; message: string } | { ok: false; error: string };

export type ImageMedia = { id: string; alt: string | null; mediaContentType: string };

// ---- lib/live/site-health-snapshot ----

export type SiteHealthCheck = {
  label: string;
  path: string;
  status: number;
  ok: boolean;
  ms: number;
  kb: number | null;
  has_brand?: boolean;
  error?: string;
};

export type SiteHealth = {
  refreshed_at: string;
  base: string;
  source: string;
  up: number;
  total: number;
  all_ok: boolean;
  avg_ms: number;
  checks: SiteHealthCheck[];
};

export type OmniSync = {
  refreshed_at: string;
  source: string;
  online_node: string;
  variants_checked: number;
  matched: number;
  unmatched: number;
  match_rate_pct: number;
  aggregation_basis?: { verdict?: string };
  totals: { online: number; network: number; sellable_after_buffer: number; ecom: number; central: number; shops: number; online_vs_sellable_pct: number; online_vs_network_pct: number };
  health: { in_sync: number; real_under_push: number; real_under_push_units: number; real_under_push_pct_of_matched: number; thin_buffered: number; oversell: number; both_zero: number };
  retail_only?: { count: number; hidden_beyond_buffer: number; hidden_units: number };
};

export type SiteHealthRun = { reachable: boolean; value: SiteHealth };

export type OmniVariant = { sku: string | null; inventoryItem: { inventoryLevel: { quantities?: { name: string; quantity: number }[] } | null } | null };

export type OmniPage = { products: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: { variants: { nodes: OmniVariant[] } }[] } };

export type ShopStock = { total: number; ecom: number; central: number; shops: number; shopMap: Record<string, number> };

export type Sellable = ShopStock & { sellable: number };

// App bill: the e-com billing ledger (app_config row billing_ecom). Amounts stay null until someone enters the plan price.
export type AppBillItem = {
  id: number;
  platform: string;
  amount: number | null;
  currency: string;
  billing_cycle: "monthly" | "annual" | "usage" | "one_time" | string;
  status: string;
  notes?: string | null;
};

// ---- lib/live/sti-closed-feed ----

export type StiClosedLine = { barcode: string; design: string; item: string; colour: string; size: string; sent: number; got: number };

export type StiClosed = {
  issue_no: string;
  issue_date: string;
  from_code: string;
  from_name: string;
  to_code: string;
  to_name: string;
  issued_by: string;
  receive_no: string;
  receive_date: string;
  receipts: number;
  days: number | null;
  remarks: string;
  issued: number;
  received: number;
  lines: StiClosedLine[];
};

export type StiClosedFeed = { refreshed_at: string; lookback_days: number; items: StiClosed[] };

// ---- lib/live/stock-ads-guard ----

export type WeakAd = { name: string; campaign: string | null; landing: string; spend_7d: number; status: string | null };

export type LandingRow = {
  landing: string;
  kind: "shoppable" | "weak" | "unverified" | "other";
  ads: number;
  spend_7d: number;
  purchases_7d: number;
  revenue_7d: number;
  roas_7d: number | null;
  cvr_pct: number | null;
};

export type StockAdsGuardFeed = {
  generated: string;
  available: boolean;
  reason: string | null;
  publish_gap: { products: number; with_stock: number; photo_ready: number; est_value_rs: number } | null;
  oversell: { count: number; online_live_pct: number | null } | null;
  weak_landings: {
    spend_7d: number;
    count: number;
    ads: WeakAd[];
    unverified_count: number;
    unverified_spend_7d: number;
    window: string | null;
  } | null;
  landing_table: LandingRow[] | null;
  note: string;
};

export type StockParts = { publish_gap: StockAdsGuardFeed["publish_gap"]; oversell: StockAdsGuardFeed["oversell"] };

export type WeakParts = {
  weak_landings: NonNullable<StockAdsGuardFeed["weak_landings"]>;
  landing_table: LandingRow[];
};

// ---- lib/live/stock-explorer-feed ----

export type StockExplorer = {
  generated: string;
  scope: string;
  note: string;
  cols: readonly string[];
  dims: {
    loc_code: string[];
    loc_name: string[];
    loc_type: string[];
    loc_city: string[];
    design: string[];
    design_desc: string[];
    cat: string[];
    dept: string[];
    cobrand: string[];
    colour: string[];
    size: string[];
    item: string[];
    season: string[];
  };
  totals: { rows: number; units: number; value_cost: number; value_retail: number; locations: number; designs: number; skipped_no_master: number; skipped_units: number; unnamed_locations: string[] };
  rows: (string | number)[][];
};

// ---- lib/live/stock-lookup-feed ----

export type LookupSlot = { q: number; sz: Record<string, number>; col?: Record<string, number> };

export type LookupDesign = { d: string; nm: string; cat: string; bcs: string[]; loc: Record<string, LookupSlot> };

export type LookupVariant = { key: string; d: string; col: string; nm: string; cat: string; bcs: string[]; sizes: Record<string, string>; loc: Record<string, { q: number; sz: Record<string, number> }> };

export type StockLookup = {
  refreshed_at: string;
  source: string;
  note: string;
  locations: Record<string, string>;
  designs: LookupDesign[];
  variants: LookupVariant[];
};

// ---- lib/live/stock-picture-feed ----

export type Num = number;

export type StockPicture = {
  generated: string;
  policy_updated: string | null;
  cover_policy: Record<string, number>;
  winter_rule: string;
  note: string;
  summary: RawRecord;
  buckets: Record<string, { units: Num; cost: Num }>;
  categories: RawRecord[];
  exhausted: { rule: RawRecord; totals: Record<string, RawRecord>; list: RawRecord[]; comeback: RawRecord[] };
  pipeline: RawRecord;
  flow: RawRecord;
  cohort: RawRecord | null;
  accuracy: RawRecord;
  supplier_map: RawRecord;
  data_gaps: RawRecord[];
};

// ---- lib/live/target-progress ----

export type TargetProgressMonth = {
  status?: string;
  label?: string;
  retail?: { total?: number; stores?: { code: string; name: string; target?: number; staff?: { code: string; name?: string; t100?: number }[] }[] };
  ecom?: { target?: number };
};

export type TargetProgressConfig = {
  months?: Record<string, TargetProgressMonth>;
  commission?: { bands?: { min_achievement_pct: number; rate_pct: number }[]; big_bill_bonuses?: { min_bill: number; bonus: number }[] };
};

export type StoreStaff = {
  code: string;
  name: string;
  target: number;
  mtd_here: number;
  mtd_total: number;
  proj_total: number;
  achievement: number;
  rate_pct: number;
  commission_mtd: number;
  bonus_mtd: number;
  big_bills: number;
  payout_mtd: number;
  returns_mtd: number;
  returns_pct: number;
  review_flag: boolean;
  proj_achievement: number;
  proj_rate: number;
  proj_commission: number;
  proj_bonus: number;
  proj_payout: number;
};

export type TargetProgress = {
  generated: string;
  month: string;
  month_label: string;
  days_in_month: number;
  days_elapsed: number;
  pct_month_elapsed: number;
  basis: { from: string; to: string; full_days: number; includes_today: boolean; note: string };
  retail_target: number;
  retail_mtd: number;
  retail_proj: number;
  ecom: { target: number; mtd: number; proj: number; orders_mtd: number; achievement_pct: number | null; basis: string; caveat: string };
  commission: { comm_mtd: number; bonus_mtd: number; payout_mtd: number; payout_proj: number; review_flags: number; review_flag_pct: number };
  stores: {
    code: string;
    name: string;
    target: number;
    mtd: number;
    bills: number;
    units: number;
    proj: number;
    staff: StoreStaff[];
    extras: { code: string; mtd_here: number }[];
  }[];
  note: string;
  active_month: string;
  /** True while Ata has not approved this month: every target is zero and no target pay is worked out. */
  target_pending: boolean;
};

// ---- lib/live/transport-moves-feed ----

export type TransportSti = {
  issue_no: string;
  issue_date: string;
  from: string;
  to: string;
  units: number;
  expected: string;
  received: string;
  receive_no: string;
  cancelled: boolean;
  status: string;
};

export type TransportMove = {
  gp_no: string;
  date: string;
  type: string;
  gptype: string;
  kind: string;
  carrier: string;
  carrier_code: string;
  vehicle: string;
  driver: string;
  remarks: string;
  client_code: string;
  client_name: string;
  destination: string;
  description: string;
  pcs: number;
  cartons: number;
  units: number;
  stis: TransportSti[];
  status: string;
  received_on: string;
  days: number;
  expected: string;
  by: string;
};

export type TransportLoose = { issue_no: string; issue_date: string; from: string; to: string; units: number; received: string; vehicle: string; driver: string };

export type TransportFeed = { generated: string; window_days: number; moves: TransportMove[]; stis_without_gatepass: TransportLoose[] };

// ---- lib/live/warehouse-air ----

export type WarehouseAirRow = {
  issue: string;
  date: string;
  age: number;
  fromCode: string;
  from: string;
  toCode: string;
  to: string;
  units: number;
  flag: "stuck" | "watch" | "transit";
  note: string;
};

export type Saved = Omit<WarehouseAirRow, "age" | "flag" | "note">;

/** A transfer as kept on the server, with its pieces at cost (GTech MasterData.PrimeCost) for the CEO's escalation list. */
export type SavedAirRow = Saved & { cost: number };

export type WarehouseAirPack = { refreshed: string; lookback: number; rows: SavedAirRow[] };

// ---- lib/live/warehouse-inbox ----

export type WarehouseInboxLine = { size: string; qty: number; here: number; central: number; shops: number; bc: string };

/** One design of a stock request, with its own advice. `verdict` is "Looks okay", "Check first" or "Should not send". */
export type WarehouseInboxItem = { name: string; design: string; colour: string; verdict: string; reason: string; lines: WarehouseInboxLine[] };

export type WarehouseInboxRow = {
  id: number;
  version: number;
  shop: string;
  shopCode: string;
  kind: string;
  title: string;
  detail: string;
  asked: number;
  note: string;
  urgent: boolean;
  status: string;
  created: string;
  verdict: string;
  reason: string;
  lines: WarehouseInboxLine[];
  /** Stock requests: one entry per design asked for. Empty for supplies. */
  items: WarehouseInboxItem[];
  repeats: number;
};

export type WarehouseInboxPack = { at: number; demands: RawRecord[]; stockAt: string; lookup: Map<string, RawRecord>; variants: Map<string, RawRecord>; outlets: Map<string, { oh: number; s30: number; s90: number; stage: string; cat: string; net30: number }> };

// ---- lib/live/warehouse-merges ----

export type MergeRow = {
  design: string;
  name: string;
  barcode: string;
  category: string;
  fromCode: string;
  from: string;
  fromStock: number;
  fromSold: number;
  warehouse: boolean;
  toCode: string;
  to: string;
  toStock: number;
  toSold: number;
  units: number;
  kind: string;
};

export type WarehouseMergesPack = { rows: MergeRow[]; refreshed: string };

// ---- lib/live/warehouse-policies ----

export type WarehousePoliciesGap = { field: string; prompt: string };

export type Policy = {
  id: string;
  title: string;
  status: string;
  label: string;
  version: number;
  rule: string;
  lines: string[];
  gaps: WarehousePoliciesGap[];
  chosen: string;
  options: { key: string; title: string; chosen: boolean }[];
  why: string;
  evidence: string[];
};

export type WarehousePoliciesPack = { updated: string; policies: Policy[] };

// ---- lib/live/warehouse-transport ----

export type Sti = { issue: string; date: string; from: string; to: string; units: number; received: string; receipt: string; status: string };

export type WarehouseTransportMove = {
  gp: string; date: string; type: string; kind: string; carrier: string; vehicle: string; driver: string;
  destination: string; client: string; remarks: string; description: string; pcs: number; cartons: number; units: number;
  status: string; received: string; days: number; expected: string; by: string; stis: Sti[]; keys: string[];
};

export type Loose = { issue: string; date: string; from: string; to: string; units: number; received: string; vehicle: string; driver: string };

export type WarehouseTransportEntry = { id: number; date: string; pickup: string; destination: string; goods: string; kind: string; gp: string; charges: number; vehicle: string; remarks: string; by: string };

export type Rate = { destination: string; rate: number };

export type Trip = { id: string; date: string; destination: string; keys: string[]; groupKeys: string[]; gps: string[]; entries: number[]; stis: string[]; origins: string[]; pcs: number; charges: number; kinds: string[]; billed: { bill: string; amount: number; status: string }[] };

export type WarehouseTransportLine = { n: number; date: string; destination: string; amount: number; ref: string; note: string; status: string; how: string; trip: string; gps: string[]; entries: number[]; expected: number | null; from: string; hint: string };

export type WarehouseTransportBill = { id: string; month: string; vendor: string; no: string; date: string; total: number; note: string; status: string; lines: number; linesTotal: number; ties: boolean; matched: number; issues: number; pending: number; payable: number; logged: number; results: WarehouseTransportLine[]; waiting: { date: string; destination: string; refs: string }[]; paidOn: string; paidAmount: number | null; paidRef: string; statusBy: string; statusAt: string; statusNote: string };

export type WarehouseTransportPack = { at: number; generated: string; window: number; moves: WarehouseTransportMove[]; loose: Loose[]; entries: WarehouseTransportEntry[]; rates: Rate[]; rateAt: string; bills: RawRecord[]; storeErrors: string[] };

export type CheckedBill = WarehouseTransportBill;

// ---- lib/live/warehouse ----

export type FlowDay = { day: string; inn: number; out: number };

export type LocStock = { code: string; name: string; units: number; skus: number; note: string };

export type AirSti = {
  issue: string;
  date: string;
  age: number;
  from: string;
  to: string;
  units: number;
  flag: "transit" | "watch" | "stuck";
  note: string;
};

export type WarehouseView = {
  generated: string;
  through: string;
  inToday: number;
  outToday: number;
  in14: number;
  out14: number;
  days: FlowDay[];
  locations: LocStock[];
  airUnits: number;
  airCount: number;
  stuck: number;
  air: AirSti[];
};

// ---- lib/marketing/briefing-rules ----

export type BriefingEntry = {
  generated_at: string;
  text: string;
  numbers: { yesterday_revenue: number; yesterday_orders: number; day_vs_7d_pct: number | null };
};

export type BriefingDoc = { days: Record<string, BriefingEntry> };

export type MetaSnapshot = {
  period: string;
  campaigns: { name: string; status: string; spend: number; purchases: number; roas: number }[];
} | null;

export type Block = { kind: "h1" | "h2" | "li" | "p"; text: string };

// ---- lib/marketing/monthly-rules ----

export type MonthBounds = { month: string; first: string; last: string; days: number; label: string };

export type DayRow = { d: string; orders: number; revenue: number };

export type MarketingMonthSummary = { month: string; days: number; orders: number; revenue: number; aov: number | null };

export type MonthlyReport = { generated_at: string; month: string; label: string; text: string; numbers: { orders: number; revenue: number; aov: number | null } };

export type MonthlyDoc = { reports: Record<string, MonthlyReport> };

export type ReportBlock =
  | { kind: "h1" | "h2" | "h3" | "li" | "p"; text: string }
  | { kind: "table"; header: string[]; rows: string[][] };

// ---- lib/marketing/pulse-rules ----

export type Span = { days: number; orders: number; revenue: number; aov: number };

export type Pulse = {
  today: string;
  yesterday: Span;
  weekAvgRevenue: number;
  weekAvgOrders: number;
  deltaPct: number | null;
};

export type SourceRow = { d: string; source: string; orders: number; revenue: number };

export type ChannelShare = { source: string; label: string; orders: number; revenue: number; aov: number; sharePct: number; ordersPct: number };

export type ChannelMix = { from: string; to: string; orders: number; revenue: number; channels: ChannelShare[] };

// ---- lib/petty-cash-rules ----

export type PettyType = (typeof PETTY_TYPES)[number]["id"];

/** One row of the petty book. The same shape the old JSON file used, plus the shop code. */
export type PettyEntry = {
  id: number | string;
  type: PettyType;
  amount_pkr: number;
  delta_pkr: number;
  description: string;
  invoice_no: string;
  at: string;
  by: string;
  by_name: string;
  shop_code: string;
};

// ---- lib/photo-walk/defs ----

export type StationBase = { label: string; hint: string; rubric: string };

export type ProfileDef = {
  fixed: string[];
  pool: string[];
  pick: number;
  weekly?: string[];
  overrides?: Record<string, StationBase>;
};

export type GpsFlag = "missing" | "ok" | "grey" | "far" | "far_provisional" | "pinned_now";

// ---- lib/photo-walk/verdict ----

export type WalkVerdict = {
  subject_ok: boolean;
  subject_seen: string;
  usable: boolean;
  live: boolean;
  scores: { cleanliness: number | null; lighting: number | null; presentation: number | null; order: number | null };
  issues: { severity: "critical" | "high" | "medium" | "low"; category: string | null; text: string }[];
  rechecks: { n: number; present: boolean | null }[];
  text_read: string;
  faces: boolean;
  vs_reference: "better" | "same" | "worse" | null;
  changes: string[];
  confidence: number | null;
  notes: string;
};

export type ScoreStation = { key: string; status: string; forced?: boolean; attempts?: { dup?: unknown }[]; final?: { verdict?: WalkVerdict | null; source?: string } | null };

export type ScoreWalk = {
  date: string;
  finished_at?: string;
  plan: string[];
  stations: Record<string, ScoreStation>;
  gps?: { flag?: string };
  resumes?: { gps?: { flag?: string } }[];
  remarks?: { opening?: { on_time?: boolean | null } } | null;
};

export type Remarks = {
  opening: { on_time: boolean | null; time: string | null; note: string };
  pos: { ok: boolean | null; note: string };
  deposit: { status: "sealed" | "not_sealed" | "no_deposit" | null; note: string };
  staff: { present: number | null; rostered: number | null; note: string };
  replenishment: { ok: boolean | null; note: string };
  nontrading: { ok: boolean | null; note: string };
};

// ---- lib/photo-walk/vision ----

export type VisionImage = { data: string; mediaType: "image/jpeg" };

// ---- lib/projection/engine ----

// ---------------------------------------------------------------------------------------------
// Eid windows
export type EidWindow = [key: string, from: string, to: string];

// ---------------------------------------------------------------------------------------------
// Series helpers (pure)
export type Series = Record<string, number>;

export type Multipliers = Record<(typeof EVENT_KEYS)[number], number | null>;

// ---------------------------------------------------------------------------------------------
// Inputs and outputs
export type ProjectionLogSnapshot = {
  taken_on: string;
  stores: Record<string, { name: string; rec: number; low: number; high: number; A: number | null; B: number | null }>;
  network: { rec: number; low: number; high: number };
  ecom?: { rec: number; low: number; high: number };
  revised_on?: string;
  revised_by?: string;
  revised_note?: string;
  engine_original?: { network: unknown; ecom?: unknown };
};

export type ProjectionLog = { note: string; snapshots: Record<string, ProjectionLogSnapshot> };

export type Scenario = { id: string; label: string; kind: "close" | "open"; code?: string; from: string; monthly_pkr?: number };

export type ProjectionInput = {
  /** PKT date the run is for (the last day of the retail feed, which is partial today). */
  asOf: string;
  /** PKT stamp of the run, copied into the output. */
  generated: string;
  /** targets.store_map: GTech location code -> shop name. */
  storeMap: Record<string, string>;
  /** targets.months: the approved monthly targets (for the already-approved line on the proposal). */
  targetMonths: Record<string, { approved?: boolean; approved_by?: string; retail?: { total?: number }; ecom?: { target?: number } } | undefined>;
  /** Per-day retail rows: s gross sales, ret returns, u units, rtu returned units. */
  shopDay: { d: string; loc: string; s: number; ret: number; u: number; rtu: number }[];
  /** Outlet stock by shop, from the live stock feed (stage, on hand, price). Null when unavailable. */
  stock: { generated: string | null; items: Record<string, { oh: number; price: number | null; stage: string }[]> } | null;
  /** E-com booked revenue per day (GTech). */
  ecomDaily: { d: string; revenue: number }[];
  /** E-com booked revenue per month from the history before the GTech daily feed, if any. */
  ecomMonthly: { month: string; booked: number; partial?: boolean }[] | null;
  /** Month-to-date progress for the current month. Null when unavailable. */
  progress: { month: string; days_elapsed: number; ecom: { mtd: number } } | null;
  scenarios: Scenario[];
  log: ProjectionLog;
};

export type ProjectionOutput = Record<string, unknown> & {
  proposal: Record<string, unknown> | null;
  log_months: string[];
  frozen_now: boolean;
};

export type ComputeResult = { out: ProjectionOutput; log: ProjectionLog };

// ---- lib/projection/plan ----

export type PlanTier = (typeof TIERS)[number];

export type PlanInput = {
  period: string; // YYYY-MM, must be the projection's proposal month
  tier: string;
  stores: Record<string, string>; // code -> the decided target, as typed
  ecom: string | null; // decided e-com target, or null to leave e-com as it is
};

export type PlanRecs = {
  period: string; // the projection's proposal month
  stores: Record<string, number | null>; // recommended per shop, from the projection's chosen tier
  ecom: number | null;
};

export type PlanRow = { recommended: number | null; decided: number };

export type ValidPlan = { period: string; tier: PlanTier; stores: Record<string, PlanRow>; ecom: { recommended: number | null; decided: number } | null };

export type TargetsDoc = Record<string, unknown> & {
  store_map?: Record<string, string>;
  months?: Record<string, Record<string, unknown>>;
  /** Targets somebody other than Ata typed, by month. Nothing reads them as a target until Ata approves them. */
  proposed?: Record<string, TargetProposal>;
};

export type ProposedTarget = { target: number; by: string; at: string };
export type TargetProposal = { by: string; at: string; reason: string; source: string; stores: Record<string, ProposedTarget>; ecom: ProposedTarget | null };

/**
 * Writes an approved month into the targets document. A future month is stored as 'proposed' (the promote-month job
 * activates it on the 1st). The current month activates at once and closes the one before it. A shop's staff split is
 * carried forward from the latest month that has one, scaled to the new target, and marked as pending.
 */
// The loose shape of one month in the targets document, as far as applyPlan reads and writes it.
export type TargetChange = { prev: number; at: string; by: string };

export type StaffSplit = { code: string; name: string; t100?: number };

export type StoreTarget = {
  code: string;
  name?: string;
  target?: number;
  recommended?: number | null;
  staff_count?: number;
  staff?: StaffSplit[];
  changes?: TargetChange[];
  set_by?: string;
  set_at?: string;
  split_by?: string;
  split_at?: string;
  split_pending?: boolean;
};

export type MonthTargets = Record<string, unknown> & {
  status?: string;
  retail?: { total: number; stores: StoreTarget[] };
  ecom?: { target?: number; changes?: TargetChange[] } & Record<string, unknown>;
};

export type CeoDecision = {
  id: string;
  kind: "plan";
  period: string;
  subject: "ALL";
  recommended: number | null;
  decided: number;
  tier: PlanTier;
  stores: Record<string, PlanRow>;
  ecom: ValidPlan["ecom"];
  delta_pct: number | null;
  /** "set" is only in old records: numbers typed by somebody who does not approve, before those became proposals. */
  status: "approved" | "set";
  note: string | null;
  by: string;
  at: string;
  superseded_at?: string;
};

// ---- lib/projection/push ----

export type PushTier = { network: number; ecom?: number; stores: Record<string, number> };

export type Proposal = {
  label: string;
  frozen: boolean;
  taken_on: string;
  tiers: { low: PushTier; rec: PushTier; high: PushTier };
  already_approved: { retail_total?: number; by?: string } | null;
};

export type ProjectionDoc = { proposal: Proposal | null; stores: { code: string; name: string }[] };

// ---- lib/projection/stored ----

// The shape of the 'projection' document as the nightly run stores it (app_config). Only the parts the approval uses.
export type TierNumbers = { network: number; stores: Record<string, number>; ecom?: number | null };

export type StoredProjection = {
  generated: string;
  as_of: string;
  proposal: {
    month: string;
    label: string;
    frozen: boolean;
    taken_on: string;
    tiers: { low: TierNumbers; rec: TierNumbers; high: TierNumbers };
    already_approved: { retail_total?: number; ecom?: number; by?: string } | null;
  } | null;
  stores: { code: string; name: string }[];
};

// ---- lib/push-allocator ----

export type Pools = { rn: boolean; b5: boolean; b3: boolean; sale: boolean; b2g1: boolean };

export type Capacity = { names: Record<string, string>; working_ceiling: Record<string, number>; physical_max: Record<string, number> };

export type Colourway = {
  key: string; design: string; colour: string; cat: string; item: string; desc: string;
  pct: number; offer: string; depth: number; age: number; oneSize: boolean; nSizes: number;
  sizes: Record<string, { bc: string; avail: number }>;
};

export type PushAllocatorAgg = { s30: number; s90: number; oh: number };

export type ShopProfile = {
  code: string; name: string; onhand: number; incoming: number; wc: number | null; pmax: number | null;
  cat: Record<string, PushAllocatorAgg>; design: Record<string, PushAllocatorAgg>; catSize: Record<string, number>;
};

export type Model = { shops: Record<string, ShopProfile>; cw: Colourway[]; netDesign: Record<string, number>; netCatSize: Record<string, number>; generated: string };

export type Line = {
  shop: string; shop_name: string; barcode: string; design: string; desc: string; item: string; cat: string; colour: string; size: string;
  units: number; pct: number; offer: string; pass: number | string; why: string;
};

export type ShopResult = {
  code: string; name: string; requested: number; allocated: number; lo: number; hi: number; sets: number; colourways: number; categories: number;
  bonus_units: number; sale_units: number; on_hand: number; incoming: number; projected: number; working_ceiling: number | null; physical_max: number | null;
  status: "ok" | "capped" | "over-max" | "over-ceiling"; shortfall: string; by_cat: Record<string, number>;
};

export type AllocResult = {
  lines: Line[]; shops: ShopResult[]; totals: { units: number; bonus_units: number; sale_units: number; lines: number; requested: number };
  tol: number; generated: string; ledger: Record<string, number>; truncated: boolean; red?: boolean; over_max?: boolean;
};

export type Pass = 0 | 1 | 2 | 3;

export type ShopState = {
  code: string; name: string; P: ShopProfile; T: number; lo: number; hi: number; got: number; sets: number;
  share: Record<string, number>; budget: Record<string, number>; catGot: Record<string, number>; lines: Record<string, Line>;
  byDesign: Record<string, number>; cws: Record<string, 1>; cats: Record<string, 1>; capped: boolean; ptr: Record<string, number>;
  ranked: Record<string, Colourway[]>; exhausted1: boolean; passes: Record<string, number>;
};

// ---- lib/push-params ----

export type ParsedPush = {
  requests: Record<string, number>;
  pools: Pools;
  tol: number;
  note: string;
  expect: number | null;
};

// ---- lib/whatsapp ----

export type WaTypeId = (typeof WHATSAPP_TYPES)[number]["id"];

export type WaStatus = "queued" | "sending" | "sent" | "failed" | "unsure" | "stopped" | "preview" | "no_recipient";

/** Whether a message may go out now, or the reason it may not. Only "open" sends. */
export type WaGate = "open" | "quiet" | "stopped" | "preview" | "no_provider" | "no_quiet_hours" | "unreadable";

/** `to` is a number in digits with the country code, or a group's name. */
export type WaRecipient = { name: string; to: string; group: boolean };

export type WaSettings = {
  stopped: boolean;
  preview: boolean;
  /** when sending was last turned on; nothing written before it is sent. Null while it is off. */
  live_since: string | null;
  /** Pakistan time, HH:MM. Null until somebody fills it in, and nothing is sent until then. */
  quiet: { from: string; to: string } | null;
  recipients: Record<WaTypeId, WaRecipient[]>;
  /** a person's login email to their number, for messages that go to the person they are about */
  people: Record<string, string>;
};

export type WaAbout = { kind: "question" | "task"; id: string };

export type WaMessage = {
  type: WaTypeId;
  /** names the event, so the same event twice is one message */
  key: string;
  body: string;
  /** the email of the person, or the job, that wrote it */
  by: string;
  person?: { email: string; name: string };
  to?: WaRecipient;
  /** what a reply to this message belongs to */
  about?: WaAbout;
};

/** What became of a message handed to the outbox. "repeat" = this event was written before. */
export type WaQueued = WaStatus | "repeat" | "not_set_up" | "failed";

export type WaRow = {
  id: number;
  event_key: string;
  type: WaTypeId;
  recipient: string;
  recipient_name: string;
  is_group: boolean;
  body: string;
  live: boolean;
  status: WaStatus;
  created_by: string;
  created_at: string;
  not_before: string | null;
  attempts: number;
  claim_id: string | null;
  claimed_at: string | null;
  sent_at: string | null;
  provider: string;
  provider_id: string;
  error: string;
  about_kind: "" | WaAbout["kind"];
  about_id: string;
};

export type WaRun = { gate: WaGate; sent: number; retry: number; failed: number; unsure: number };

export type WaOutgoing = { to: string; group: boolean; text: string; /** the same for every try of one message, for a provider that can drop repeats */ key: string };

/** A WhatsApp provider: one function. It throws WaNotSent (lib/whatsapp/provider.ts) when it knows the message did not go. */
export type WaProvider = { name: string; send(message: WaOutgoing): Promise<{ id: string }> };

export type WaInbound = { id: string; from: string; name: string; text: string; /** the provider's time of the message */ at: string; /** the message it answers, if it quotes one */ quoted: string };

export type WaReply = {
  id: string;
  received_at: string;
  from_number: string;
  from_name: string;
  body: string;
  outbox_id: number | null;
  about_kind: "" | WaAbout["kind"];
  about_id: string;
  reviewed_at: string | null;
  reviewed_by: string;
};

// ---- lib/records/aisha ----

export type Stored = {
  id: string;
  to: string;
  name: string;
  last4: string;
  text: string;
  at: string;
  direction: "in" | "out";
  flag: (typeof AISHA_FLAGS)[number];
};

export type MessageRow = {
  id: string;
  to_number: string;
  name: string;
  last4: string;
  text: string;
  at: string;
  direction: Stored["direction"];
  flag: Stored["flag"];
};

export type AishaCard = Omit<Stored, "to">;

// ---- lib/records/approvals ----

export type ApprovalType = (typeof APPROVAL_TYPES)[number]["id"];

export type ApprovalStatus = "pending" | "approved" | "rejected" | "cancelled";

export type Approval = {
  id: string;
  type: ApprovalType;
  title: string;
  amount: number | null;
  note: string;
  status: ApprovalStatus;
  raisedBy: string;
  raisedAt: string;
  decidedBy: string;
  decidedAt: string;
  decisionNote: string;
  /** The role of the raiser when they raised it: a refund raised by production goes to Ata. */
  raisedByRole: string;
  /** The first of two approvers (purchase orders), once they said yes. */
  firstBy: string;
  firstAt: string;
  /** Pictures given with the request: paths in the private file store. */
  evidence: string[];
  gtechPo: string;
};

export type ApprovalRow = {
  id: string;
  type: ApprovalType;
  title: string;
  amount: number | null;
  note: string;
  status: ApprovalStatus;
  raised_by: string;
  raised_at: string;
  decided_by: string;
  decided_at: string | null;
  decision_note: string;
  // added by supabase/migrations/0021_approval_chain.sql; missing until it is run
  raised_by_role?: string;
  first_by?: string;
  first_at?: string | null;
  evidence?: string[];
  gtech_po?: string;
};

// ---- lib/records/bank ----

export type AccountRow = { id: string; bank: string; last4: string };

export type LineRow = {
  account_id: string; id: string; date: string; description: string; debit: number; credit: number; category: string;
  ref: string; balance: number | null; note: string; seq: number;
};

export type BookRow = { id: string; doc: BookEntry };

// ---- lib/records/complaints ----

export type Complaint = {
  id: number;
  shop: string;
  shopName: string;
  item: string;
  note: string;
  verdict: "" | "justified" | "not_justified";
  status: "open" | "closed";
  created_at: string;
  updated_at: string;
  updated_by: string;
};

export type ComplaintsComplaintRow = {
  id: number;
  shop: string;
  shop_name: string;
  item: string;
  note: string;
  verdict: Complaint["verdict"];
  status: Complaint["status"];
  created_at: string;
  updated_at: string;
  updated_by: string;
};

// ---- lib/records/control-reviews ----

export type CardReview = { reviewed_at: string; reviewed_by: string; reviewed_by_name?: string; note?: string };

export type Escalation = { at: string; by: string; by_name?: string; card: string; title: string; value: string; note?: string; task_id?: string };

export type ControlReviewDoc = Record<string, unknown> & { cards?: Record<string, CardReview>; escalations?: Escalation[] };

// ---- lib/records/cost-overrides ----

export type StoredCost = { id: string; doc: CostDoc; version: number };

// ---- lib/records/demands ----

export type StoredDemand = { id: number; version: number; doc: DemandDoc };

// ---- lib/records/ecom-desk ----

export type EcomDeskOutcome = "confirmed" | "no_answer" | "call_back" | "cancel" | "fake";

export type EcomDeskIssue = { id: number; order: string; type: string; note: string; at: string; by: string; open: boolean };

export type OutcomeRow = { order_ref: string; status: EcomDeskOutcome; at: string; by: string };

/** One saved call result in app_ecom_outcome_log (every result, not only the latest). */
export type OutcomeLogRow = { id: number; order_ref: string; status: EcomDeskOutcome; at: string; by: string };

/** An order's call history: oldest first. `tries` counts no-answer and call-back results. */
export type OutcomeStory = { tries: number; hist: { s: EcomDeskOutcome; at: string; by: string }[] };

/** A Shopify variant that carries a barcode, with the product it belongs to. */
export type BarcodeOwner = { barcode: string; productId: string; title: string; status: string };

/** A stored PostEx per-parcel read (app_postex_detail). */
export type PostexDetailRow = { cn: string; kind: "hist" | "pay"; read_at: number; st: string | null; doc: unknown };

export type IssueRow = { id: number; order_ref: string; type: string; note: string; at: string; by: string; open: boolean };

// ---- lib/records/finance-inputs ----

/** One save of the profit adjustment. `by` is empty for a figure typed before authors were kept. */
export type AdjustmentEntry = { amount: number | null; note: string; by: string; at: string };

/** `ready` is false until supabase/migrations/0023_finance_guards.sql has been run: the adjustment then shows but cannot be saved. */
export type FinanceInputs = { inputGst: number | null; adjustment: number | null; note: string; adjustmentBy: string; adjustmentAt: string; log: AdjustmentEntry[]; ready: boolean };

export type DbRow = { input_gst: number | null; adjustment: number | null; note: string; adjustment_by?: string; adjustment_at?: string | null; adjustment_log?: AdjustmentEntry[] };

// ---- lib/records/giftkarte ----

export type GiftkarteRecord = { id: string; doc: GiftkarteSettlement; version: number; updated_at: string; updated_by: string | null };

// ---- lib/records/looks ----

export type Look = { id: string; title: string; pieces: string; note: string; status: "planned" | "shot" | "posted"; at: string };

export type LookRow = {
  id: string;
  title: string;
  pieces: string;
  note: string;
  status: Look["status"];
  at: string;
};

// ---- lib/records/outlet-targets ----

export type StaffTarget = { code: string; name: string; target: number };

// ---- lib/records/petty-cash ----

export type PettyStore = {
  store_name?: string;
  float_pkr: number;
  float_set_by?: string | null;
  float_set_at?: string | null;
  last_topup_request_at?: string | null;
  next_entry_id?: number;
};

export type PettyConfig = {
  schema_version?: number | null;
  trigger_pct?: number | null;
  topup_reminder_hours?: number | null;
  stores: Record<string, PettyStore>;
};

// ---- lib/records/photo-defects ----

export type Defect = {
  id: string;
  store: string;
  date: string;
  walk_id: string | null;
  source: "ai" | "manager" | "asm" | "reanalyse";
  station: string | null;
  severity: string;
  category: string;
  text: string;
  photo: string | null;
  status: "open" | "fixed_claimed" | "evidence" | "closed";
  opened_at: string;
  opened_by: string;
  last_seen: string;
  seen_count: number;
  seen: { date: string; walk_id: string | null; photo: string | null; role: string }[];
  evidence?: { date: string; walk_id: string | null; photo: string | null; by: string; role: string };
  fixed_at?: string;
  fixed_by?: string;
  claim_contradicted?: string;
  reopened?: string;
  reopen_note?: string;
  recurrence_of: string | null;
  recurrences: number;
  recurred?: string;
  closed_at?: string;
  closed_by?: string;
  close_note?: string;
  closed_on_evidence?: boolean;
  category_by?: string;
  [key: string]: unknown;
};

export type Finding = {
  station: string | null;
  photo: string | null;
  rechecks: { id: string | null; present: boolean | null }[];
  issues: { severity: string; category?: string | null; text: string }[];
  manual?: boolean;
};

export type PhotoDefectsRow = { id: string; doc: Defect; version: number };

// ---- lib/records/photo-visit ----

export type ShelfTarget = { barcode: string; design: string; name: string; sold_30d: number; found: boolean | null };

export type ComplaintCount = { open: number; awaiting_verdict: number };

export type Visit = {
  cash: { drawer_counted: number; petty_counted: number | null; drawer_book: number | null; petty_book: number | null; drawer_diff: number | null; petty_diff: number | null; note: string } | null;
  obs: { staff_present: string[]; staff_expected: number | null; footfall: "quiet" | "normal" | "busy" | null; blocker: string; customer: string; targets_known: boolean | null } | null;
  shelf: ShelfTarget[];
  rewards_reviewed: number;
  checks: { attendance_working: boolean; attendance_records: boolean; attendance_note: string; repairs_note: string; grooming_note: string } | null;
  // The register's counts are re-read when the form is submitted; the ASM ticks that he has read them.
  complaints: { open: number; awaiting_verdict: number; reviewed: boolean; note: string | null };
  submitted_at: string | null;
  by: string | null;
};

export type StockLine = { oh: number; s30: number; bc: string; d: string; nm: string };

// ---- lib/records/photo-walk ----

export type Attempt = {
  at: string;
  by: string;
  photo_id: string;
  bytes: number;
  hash: string;
  verdict: WalkVerdict | null;
  ai_error: string | null;
  dup: { date: string; station: string; bits: number } | null;
  retake_reason: string | null;
  reference: { photo_id: string; date: string } | null;
  rechecks: { id: string | null; present: boolean | null }[];
};

export type WalkStation = {
  key: string;
  status: "open" | "received" | "retake" | "skipped" | "done";
  attempts: Attempt[];
  final?: Attempt | null;
  forced?: boolean;
  retakes?: number;
  done_at?: string;
  skip_reason?: string;
  skipped_at?: string;
  optional?: boolean;
  // The ASM's OK / not OK on an accepted picture (visit only).
  review?: { by: string; ok: boolean; note: string; at: string } | null;
};

export type WalkDoc = {
  id: string;
  // "manager" is the shop's own daily walk (PW-…). "asm" is head office's visit to the shop (PWA-…).
  role: "manager" | "asm";
  visit?: Visit;
  store: string;
  store_name: string;
  date: string;
  by: string;
  by_name: string;
  started_at: string;
  gps: { lat: number | null; lng: number | null; acc: number | null; dist_m: number | null; flag: string };
  plan: string[];
  stations: Record<string, WalkStation>;
  status: "open" | "done";
  updated_at?: string;
  form?: { category: string; note: string; at: string };
  remarks?: Remarks | null;
  finished_at?: string;
  scores?: ReturnType<typeof scoreWalk>;
};

export type PinDoc = { lat: number; lng: number; acc: number | null; set_by: string; set_at: string; provisional: boolean; confirmed_by?: string; confirmed_at?: string };

// ---- lib/records/photo-walks ----

/** One walk as the app wrote it (the same shape as the old monthly file's entries). */
export type PhotoWalksWalkDoc = Record<string, unknown> & { store?: string; date?: string };

export type PhotoWalksPinDoc =Record<string, unknown> & { provisional?: boolean; set_at?: string; confirmed_at?: string };

// ---- lib/records/po-decisions ----

export type PoDecision = { status: "approved" | "rejected" | "on_hold"; at: string; by: string; note: string };

export type DecisionRow = {
  kind: "fabric" | "trims";
  po: string;
  status: PoDecision["status"];
  note: string;
  by: string;
  at: string;
};

// ---- lib/records/questions ----

export type QuestionRow = { id: string; status: string; doc: QuestionDoc; version: number; updated_at: string };

// ---- lib/records/roster ----

export type RosterShopDoc = { manager: string | null; staff: string[]; manager_pending?: { name?: string } | boolean; no_manager?: boolean };

export type RosterLogEntry = { at: string; by: string; month: string; first_save: boolean; after_lock_day: boolean; changes: unknown[] };

export type RosterMonthDoc = { at: string; shops: Record<string, RosterShopDoc>; log?: RosterLogEntry[] };

// ---- lib/records/self-audit ----

export type SelfAuditDoc = Record<string, unknown>;

// ---- lib/records/shop-cash ----

export type CashDoc = Record<string, unknown> & { id: string; store: string; type: string; date: string; void?: boolean };

/** The fields the cash-book rules read (lib/shop-cash-rules.ts). */
export type CashRuleEntry = { id: string; type: string; date: string; at: string; void: boolean; ofId: string; category: string };

// ---- lib/records/shop-requests ----

export type ShopRequestDoc = Record<string, unknown> & { id: string; store_code?: string; status?: string };

// ---- lib/records/tasks ----

export type Task = {
  id: string;
  title: string;
  team: (typeof TEAMS)[number];
  /** The assignee's email (lower case), as live's assigned_to. Older rows may hold a plain name. */
  owner: string;
  due: string;
  priority: "low" | "medium" | "high" | "urgent";
  status: (typeof TASK_STATUSES)[number];
  at: string;
  /** The other people on the task, lower-case emails. Empty on a task for one person. */
  assignees: string[];
  description: string;
  /** Who gave the task (live's assigned_by). */
  assignedBy: string;
  notes: string;
  responseType: "none" | "short" | "sheet";
  sheetUrl: string;
  answer: string;
  answeredAt: string;
  answeredBy: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  /** When it was marked done; empty while open. */
  completedAt: string;
};

export type TaskRow = {
  id: string;
  title: string;
  team: Task["team"];
  owner: string;
  due: string;
  priority: Task["priority"];
  status: Task["status"];
  at: string;
  description?: string;
  assigned_by?: string;
  notes?: string;
  response_type?: Task["responseType"];
  sheet_url?: string;
  answer?: string;
  answered_at?: string | null;
  answered_by?: string;
  created_by?: string;
  updated_at?: string | null;
  updated_by?: string;
  completed_at?: string | null;
  /** only once 0034_workforce.sql is run */
  assignees?: string[] | null;
};

/** A comment, a link to a supporting document, or a change, on one task (app_task_events). */
export type TaskEvent = { id: number; task_id: string; at: string; by: string; kind: "comment" | "link" | "change"; body: string; meta: Record<string, string> };

// ---- lib/records/transport-bills ----

export type BillHistory = { from: string; to: string; by: string; at: string; note: string };

export type BillDoc = Record<string, unknown> & {
  id: string;
  month: string;
  vendor: string;
  bill_no: string;
  bill_date: string;
  total: number;
  note: string;
  lines: Record<string, unknown>[];
  status: string;
  by: string;
  at: string;
  history?: BillHistory[];
};

// ---- lib/records/transport ----

export type TripDoc = Record<string, unknown> & { id: number; date: string; deleted?: { by: string; at: string; reason: string } };

// ---- lib/rm-pay-form ----

export type RmTier = { min_achievement_pct: number; amount: number };

/** One regional manager's pay for a month, worked out. Finance only. */
export type RmPayRow = {
  key: string;
  label: string;
  manager: string;
  net: number;
  target: number;
  achievement: number | null;
  shopsAtGate: number;
  shopsNeeded: number;
  tier: number | null;
  amount: number;
  why: string;
};

export type RmPayDoc = {
  _what?: string;
  from: string;
  tiers: RmTier[];
  gate?: string;
  [key: string]: unknown;
};

export type RmPayResult = { ok: true; value: RmPayDoc } | { ok: false; error: string };

// ---- lib/roster-placement ----

export type RosterShop = { manager?: string | null; staff?: unknown[] };

export type PlacedStaff = { code: string; name?: string; t100?: number };

export type PlacedStore = { code: string; name: string; target?: number; staff?: PlacedStaff[] };

// ---- lib/roster-rules ----

export type RosterPowers = { canEdit: boolean; headOffice: boolean; admin: boolean };

export type ShopPlacement = { manager: string | null; staff: string[] };

export type RosterChange = { shop: string; manager_from?: string | null; manager_to?: string | null; added?: string[]; removed?: string[] };

// ---- lib/roster-sync-rules ----

export type SyncShop = { manager?: unknown; staff?: unknown; manager_pending?: unknown; no_manager?: unknown } & Record<string, unknown>;

export type SyncMonth = { at?: unknown; by?: unknown; shops?: Record<string, SyncShop> };

export type MonthStatus = "same" | "new" | "changed" | "only_here";

export type PersonChange = { code: string; from: string; to: string; fromManager: boolean; toManager: boolean };

export type ShopFlagChange = { shop: string; text: string };

export type MonthDiff = {
  month: string;
  status: MonthStatus;
  oldAt: string;
  oldBy: string;
  liveAt: string;
  /** mendeez-live saved this month after the old app last did: syncing would overwrite that edit. */
  editedHere: boolean;
  people: PersonChange[];
  flags: ShopFlagChange[];
  /** Fingerprint of the old app's month as compared, so a save only applies what was previewed. */
  stamp: string;
};

export type Norm = { manager: string; staff: string[]; pending: string; none: boolean };

// ---- lib/self-audit-rules ----

/** A reason a shop picks for a card that is still off. `ur` is the same reason in Urdu, shown beside the English. */
export type Reason = { key: string; label: string; ur?: string };

export type CalendarArea = { key: string; label: string; cats: string[]; split?: { cat: string; of: number; part: number } };

export type SelfAuditRules = {
  start_date: string;
  cards_per_day: number;
  block_slack: number;
  mixup_recount_pieces: number;
  block_tolerance_cap: number;
  mixup_value_cap_pkr: number;
  working_days: number[];
  holidays: string[];
  deadline: string;
  deadline_friday: string;
  size_check_pct: number;
  a_class_per_day: number;
  a_class_top_pct: number;
  new_arrival_days: number;
  new_arrivals_per_day: number;
  tolerance: { min_system: number; pieces: number };
  repeat_found_days: number;
  unresolved_after_days: number;
  continuous_rounds: boolean;
  photo_code: boolean;
  exclude_categories: string[];
  category_order: string[];
  reasons: Reason[];
  calendar: CalendarArea[];
  calendar_start: string;
};

// ---- records (the shapes the finance dashboard wrote, kept as they were) ----
export type PlanEntry = { id: string; kind: string; sizes_required: boolean; var_id: string | null; sizes: { bc: string; size: string }[] };

export type SizeRow = { bc: string; size: string; expected: number; counted: number };

export type Compared = { expected: number; counted: number; diff: number; status: string; sizes: SizeRow[] | null };

export type Result = Compared & {
  final: string | null;
  var_id: string | null;
  sold_today: number;
  out_today: number;
  in_today: number;
  kind: string;
  cat: string | null;
  cost: number;
  recount: (Compared & { at: string }) | null;
  block?: string;
  var_diff?: number;
};

export type BlockJudge = {
  cat: string;
  cards: number;
  ids: string[];
  system: number;
  counted: number;
  net: number;
  value_net: number;
  tol: number;
  off: string[];
  status: string;
  phase: string;
  mix_ups: { id: string; diff: number }[];
  recount: string[];
  variances: Record<string, number>;
};

export type Day = {
  date: string;
  store: string;
  status: string;
  code: string | null;
  round_no: number | null;
  created_at: string;
  created_by: string;
  started_at: string | null;
  submitted_at: string | null;
  closed_at: string | null;
  by: string | null;
  by_name: string | null;
  plan: PlanEntry[];
  block: { key: string; label: string } | null;
  counts: Record<string, { n: number; sizes: Record<string, number> | null; at: string }>;
  results: Record<string, Result>;
  pending: string[];
  unexplained: string[];
  blocks?: Record<string, BlockJudge>;
  stock_generated: string | null;
  on_time: boolean | null;
  time_min: number | null;
};

export type Round = {
  no: number;
  started: string;
  order?: string[];
  counted: Record<string, string>;
  completed: string | null;
  mode?: string;
  blocks?: Record<string, { label: string; cats: string[]; ids: string[] }>;
  block_order?: string[];
  blocks_done?: Record<string, string>;
  ended?: string;
};

export type Variance = {
  id: string;
  store: string;
  date: string;
  card: string;
  status: string;
  diff: number;
  expected: number;
  counted: number;
  opened_at: string;
  closed_at?: string;
  closed_how?: string;
  repeat_found?: boolean;
  recount?: { date: string; counted: number; expected: number; diff: number; status: string; sizes: SizeRow[] | null } | null;
  recount_confirmed?: boolean;
  [key: string]: unknown;
};

export type RoundDoc = { store: string | null; rounds: Round[]; variances: Variance[]; next_var: number; found_history: Record<string, string[]> };

/** The shop's cards as the stock feed gives them, indexed by card id ("design|colour"). */
export type Book = {
  generated: string | null;
  cards: SelfAuditCard[];
  byId: Record<string, SelfAuditCard>;
  sold_today: Record<string, number>;
  out_today: Record<string, number>;
  in_today: Record<string, number>;
};

// ---- the actions ----
/** Counts typed in the form: a total per card, or one number per size. null = not typed. */
export type Counts = Record<string, { n: number | null; sizes: Record<string, number | null> | null }>;

export type VarUpdate = { var_id: string; cmp: Compared; date: string; ts: string };

export type SelfAuditOutcome = { ok: true; counted: string[]; varUpdates: VarUpdate[] } | { ok: false; code: string; left?: number };

// ---- lib/services/auth ----

export type Payload = { email?: string; exp?: number; iat?: number; sid?: string };

// ---- lib/services/cache ----

export type CacheCell = { at: number; value: unknown };

export type CacheStore = {
  cells: Map<string, CacheCell>;
  running: Map<string, Promise<unknown>>;
  /** the last builder seen for each key, so the refresh button can rebuild a feed without the page's arguments */
  builders: Map<string, Builder>;
  /** saved copies being read from the feed store, so one cold key is read once */
  loading: Map<string, Promise<void>>;
  /** keys cleared by a save: their saved copy predates the save and must not be read back */
  dropped: Set<string>;
};

export type Builder = { build: () => Promise<unknown>; persist: boolean };

export type CacheOptions = {
  /**
   * Seconds past the TTL during which the old value is still returned at once, while one
   * rebuild runs behind the page. Unset means the caller waits for the rebuild, which is
   * what anything that must not be late needs (the users table, an access token).
   *
   * Only a page's own read takes the old value. A feed read from inside another feed's
   * build always waits for a current one, so a rebuild is never made from late inputs and
   * a feed's "saved at" stamp stays true.
   */
  staleSeconds?: number;
  /**
   * Also keep a copy in the feed store (lib/services/feed-store.ts, Supabase), so a server that has just started reads
   * it instead of building the feed. For the heavy GTech feeds only: a feed that reads Supabase gains nothing.
   */
  persist?: boolean;
};

export type RebuildResult = { status: "done" | "running" | "recent" | "failed" | "none" };

// ---- lib/services/email-code ----

/** "recent" means Supabase already emailed this address a code in the last minute, so it did not send another. */
export type SendResult = "ok" | "recent" | "rate" | "config" | "send";

export type AuthError = { msg?: string; error_description?: string; message?: string; error_code?: string };

// ---- lib/services/feed-store ----

export type FeedStoreRow = { payload: string; built_at: string; version: string };

// ---- lib/services/user-activity ----

export type UserEventKind = "page" | "leave" | "signin_failed" | "session_ended";

export type UserEvent = {
  at: string;
  email: string;
  sid: string | null;
  kind: UserEventKind;
  path: string | null;
  detail: string | null;
  ip: string | null;
  user_agent: string | null;
};

/** Reads from the events table. `ready` is false when the table does not exist yet (or could not be read). */
export type UserEventsRead = { rows: UserEvent[]; ready: boolean };

export type Device = { kind: "Phone" | "Tablet" | "Computer" | ""; os: string; browser: string };

/** One page in a journey: when it was opened and how long the person stayed (null when unknown). */
export type JourneyStep = { at: string; path: string; label: string; ms: number | null };

/** One sign-in with everything the screens show about it. */
export type SessionView = {
  id: string;
  method: string;
  signedIn: string;
  lastSeen: string;
  signedOut: string | null;
  ip: string | null;
  device: Device;
  ms: number;
  open: boolean;
  steps: JourneyStep[];
};

// ---- lib/services/user-profiles ----

export type UserProfile = Partial<Record<"title" | "department" | "phone" | "city" | "joined" | "about", string>> & {
  updated_at?: string;
  updated_by?: string;
};

// ---- lib/services/login-log ----

export type LoginMethod = "code" | "password";

export type LoginRow = {
  id?: string;
  email: string;
  method: string;
  signed_in_at: string;
  last_seen_at: string;
  signed_out_at: string | null;
  ip: string | null;
  user_agent: string | null;
};

// ---- lib/services/rate-limit ----

export type RateLimitEntry = { count: number; since: number };

/** One save of a settings document, as listed on the Config screen. */
export type ConfigChange = { id: number; at: string; by: string; screen: string };

// ---- lib/services/timing ----

export type TimingKind = "sql" | "supabase" | "gl" | "cache";

// ---- lib/shop-cash-rules ----

export type CashType = (typeof CASH_TYPES)[number]["id"];

export type RewardEntry = { type: string; amount: number; date: string; category: string; purchaseDate: string };

/** The few fields the petty box arithmetic reads from a cash-book entry (lib/petty-box.ts). */
export type PettyBoxEntry = { id?: string; type: string; date: string; at: string; amount: number; target?: string; petty?: number; void?: boolean };

export type DupEntry = { type: string; date: string; amount: number; at: string; ref?: string; terminal?: string; void?: boolean };

// ---- lib/stock-request-rules ----

/** The part of a lookup variant this module reads. */
export type StockVariant = {
  key: string;
  d: string;
  col: string;
  nm: string;
  cat: string;
  bcs: string[];
  sizes: Record<string, string>;
  loc: Record<string, { q: number; sz: Record<string, number> }>;
};

export type StockSelection = { key: string; lines: { size: string; qty: number }[] };

/** One line of a barcode list after reading: the barcode and how many pieces. */
export type BarcodeLine = { bc: string; qty: number };

/** What a barcode in the list is, from the stock list: shown to the shop before it sends. */
export type BarcodeMatch = { bc: string; qty: number; asked: number; avail: number; design: string; name: string; colour: string; size: string };

/** A barcode of the list that is not sent: the warehouse holds none of it, or it is not in the stock list at all. */
export type BarcodeLeft = { bc: string; asked: number; name: string; why: "none" | "unknown" };

export type BarcodeCheck = { ok: true; rows: BarcodeMatch[]; left: BarcodeLeft[]; designs: number; pieces: number } | { ok: false; error: string; left?: BarcodeLeft[] };

export type StockRaise = { shop: { code: string; name: string }; by: { email: string; name: string }; at: string; note: string; priority: string };

// ---- lib/transport-rules ----

export type RateRow = { destination: string; rate: string };

export type CleanRate = { destination: string; rate: number };

export type BillLineRow = { date: string; ref: string; destination: string; amount: string; note: string };

export type BillInput = { month: string; vendor: string; bill_no: string; bill_date: string; total: string; note: string; lines: BillLineRow[] };

export type CleanBillLine = { date: string; ref: string; destination: string; amount: number; note: string };

export type CleanBill = { month: string; vendor: string; bill_no: string; bill_date: string; total: number; note: string; lines: CleanBillLine[] };

export type BillActor = { canPay: boolean; canDispute: boolean };

export type PaymentInput = { paid_on: string; amount: string; ref: string };

export type CleanPayment = { paid_on: string; amount: number; ref: string };

// ---- lib/treasury-form ----

export type TreasuryItem = Record<string, string | number>;

export type TreasuryDoc = Record<string, unknown> & {
  payables?: TreasuryItem[];
  receivables?: TreasuryItem[];
  notes?: string;
  drive_folder_url?: string;
  assumptions?: Record<string, unknown> & { cash_collection_pct?: number };
};

export type TreasuryFormFieldDef = { name: string; label: string; kind: "text" | "int" | "date" | "enum"; required?: boolean; options?: string[] };

export type TreasuryResult = { ok: true; value: TreasuryDoc } | { ok: false; error: string };

// ---- lib/records/studio ----

export type StudioQuality = "fast" | "best";

/** A Mendeez model. `images` are storage paths; the first one is the main picture. */
export type StudioModel = { id: string; name: string; description: string; images: string[]; created_by: string; created_at: string };

export type StudioProject = { id: string; title: string; note: string; created_by: string; created_at: string };

export type StudioTake = { id: string; frame_id: string; path: string; model_name: string; outfit_title: string; quality: StudioQuality; created_by: string; created_at: string };

export type StudioFrame = {
  id: string;
  project_id: string;
  position: number;
  ref_path: string;
  width: number;
  height: number;
  model_id: string | null;
  /** A Shopify picture address, a storage path the studio wrote, or "" when no outfit is picked. */
  outfit_url: string;
  outfit_title: string;
  direction: string;
  background: string;
  chosen_take: string | null;
  takes: StudioTake[];
};

export type StudioFrameSettings = { model_id: string | null; outfit_url: string; outfit_title: string; direction: string; background: string };

export type StudioProduct = { title: string; images: string[] };

export type StudioUsage = { used: number; limit: number };
/** A finished photo ad the designer saved: the picture with its text, at one ad size. */
export type StudioAd = { id: string; project_id: string; frame_id: string; path: string; size: string; headline: string; created_by: string; created_at: string };

// ---- lib/services/studio-video ----

export type StudioClipStatus = "queued" | "running" | "saving" | "done" | "failed";

export type StudioClip = {
  id: string;
  project_id: string;
  frame_id: string;
  take_path: string;
  provider: "higgsfield" | "byteplus";
  model: string;
  request_id: string;
  status_url: string;
  status: StudioClipStatus;
  error: string;
  path: string;
  prompt: string;
  movement: string;
  camera: string;
  seconds: number;
  resolution: string;
  cost_usd: number;
  created_by: string;
  created_at: string;
  updated_at: string;
};

/** What the Studio page knows about video: null when the clips table is missing. */
export type StudioVideoState = {
  clips: StudioClip[];
  /** Keys of STUDIO_VIDEO_MODELS whose service has a key. Empty when no video key is set. */
  models: string[];
  spentUsd: number;
  limitUsd: number;
} | null;

// ---- lib/live/ceo-creative ----

/** One Studio video as the CEO sees it: how far it is, and its pictures and clips to look at. */
export type CeoStudioVideo = {
  id: string;
  title: string;
  note: string;
  by: string;
  started: string;
  /** When a picture or clip was last made for it. */
  lastWork: string;
  frames: number;
  /** Frames that have a new picture. */
  pictured: number;
  clipsDone: number;
  clipsMaking: number;
  /** The chosen picture of each frame, in storyboard order. */
  pictures: string[];
  /** Finished clips: the video file and the picture it started from. */
  clips: { path: string; poster: string }[];
  /** Saved photo ads, newest first. */
  ads: { path: string; size: string; headline: string }[];
};

export type CeoStudioView = {
  videos: CeoStudioVideo[];
  totalVideos: number;
  models: { name: string; image: string | null }[];
  picturesThisMonth: number;
  pictureLimit: number;
  /** Photo ads saved since the first of this month (Pakistan time). */
  adsThisMonth: number;
  /** null when the clips table is not set up. */
  video: { clipsThisMonth: number; spentUsd: number; limitUsd: number } | null;
};

export type CeoPipelineJob = { id: string; what: string; format: string; channel: string; status: string; due: string | null; late: boolean; image: string | null };

export type CeoPostedJob = { id: string; what: string; format: string; channel: string; on: string; link: string | null; image: string | null };

export type CeoPipelineView = {
  week: string;
  counts: { todo: number; shot: number; made: number; posted: number };
  open: CeoPipelineJob[];
  posted: CeoPostedJob[];
  postedThisWeek: number;
  postedThisMonth: number;
  /** Posted this month, by format ("reel", "grid post", ...), biggest first. */
  byFormat: { format: string; count: number }[];
};

// ---- lib/services/competitors ----

export type IgPost = { permalink: string; caption: string; kind: "reel" | "carousel" | "photo"; likes: number | null; comments: number; at: string; image: string | null };

/** One Instagram account as a scan saw it. The averages cover the posts of the last COMPETITOR_DAYS days. */
export type IgAccount = {
  username: string;
  name: string;
  followers: number;
  posts: number;
  perWeek: number;
  reels: number;
  carousels: number;
  photos: number;
  /** null when the account hides its like counts. */
  avgLikes: number | null;
  avgComments: number;
  /** Likes and comments per post for every 1,000 followers. null when likes are hidden or there are no posts. */
  per1k: number | null;
  top: IgPost[];
};

export type CreativeIdea = { title: string; make: string; why: string };

export type CompetitorIdeas = { summary: string; gaps: string[]; models: CreativeIdea[]; posts: CreativeIdea[]; videos: CreativeIdea[] };

/** A competitor: its Instagram username, and its Facebook Page id when known (needed to read its ads). */
export type Competitor = { username: string; pageId: string | null };

export type AdLibraryAd = { id: string; text: string; title: string; started: string; /** Days it has been running. */ days: number; platforms: string[] };

/** One competitor's ads from a scan. `error` says why they could not be read, "" when they were. */
export type CompetitorAds = { username: string; pageId: string | null; ads: AdLibraryAd[]; error: string };

export type CompetitorScan = {
  at: string;
  by: string;
  us: IgAccount | null;
  accounts: IgAccount[];
  /** Accounts that could not be read, with the reason. */
  failed: { username: string; error: string }[];
  /** Missing in scans made before ads were read. */
  ads?: CompetitorAds[];
  ideas: CompetitorIdeas | null;
  ideasError: string;
};

// ---- lib/live/ad-channels ----

export type AdChannelId = "tiktok" | "snapchat" | "google";

export type AdChannelPeriod = { spend: number; purchases: number; revenue: number };

/** One channel's figures as pulled on `asOf` (YYYY-MM-DD, Pakistan date), in the ad account's own currency. */
export type AdChannelSnapshot = {
  accountId: string;
  currency: "PKR" | "USD";
  asOf: string;
  month: AdChannelPeriod;
  week: AdChannelPeriod;
};

export type AdChannelsDoc = Partial<Record<AdChannelId, AdChannelSnapshot>>;

// ---- lib/services/staff-logins, staff-passkeys, staff-attendance ----

/** One login's staff details. `hash` is "s1$salt$key" (scrypt), absent until a password is set. */
export type StaffLogin = {
  mobile: string;
  employee_id: string;
  hash?: string;
  pass_at?: string;
  updated_at?: string;
  updated_by?: string;
  /** the shop code or office pin HR set as this person's place to check in; without it, the shop the login is locked to */
  place?: string;
};

export type StaffPasskey = {
  id: string;
  publicKey: string;
  counter: number;
  transports?: string[];
  device: string;
  added_at: string;
  used_at?: string;
  /** Checking in: waiting for HR, the one phone that counts, or turned off. Absent on a key from before this rule = waiting. It never changes signing in. */
  checkin?: "waiting" | "ok" | "off";
  decided_by?: string;
  decided_at?: string;
  /** the browser it was added in (a random id kept in a cookie), to notice one phone used by two people */
  device_id?: string;
};

/** What HR should look at on a check-in. It is evidence only: the check-in still counts and pay does not change. */
export type AttendanceFlag = { k: "network" | "jump" | "shared"; note: string };

export type AttendancePlace = { id: string; name: string; lat: number; lng: number; radius: number };

export type AttendanceRow = {
  id: number;
  at: string;
  day: string;
  email: string;
  employee_id: string | null;
  kind: "in" | "out";
  place: string;
  place_name: string | null;
  dist_m: number | null;
  /** only on HR's reads, and only once 0028_check_in_flags.sql is run */
  flags?: AttendanceFlag[] | null;
};

export type AttendanceResult = { ok: true; message: string } | { ok: false; message: string };

// ---- lib/open-orders ----

export type PoAnswerStatus = (typeof PO_ANSWER_STATUSES)[number];

export type OpenOrderLine = {
  po_no: string;
  kind: "po" | "production";
  po_date: string;
  age_days: number;
  supplier: string;
  design_no: string;
  design_desc: string;
  category: string;
  colour?: string;
  pcs: number;
  received: number;
  remaining: number;
  amount_pkr: number;
  first_receipt: string;
  last_receipt: string;
  wop_no?: string | null;
};

export type ReceiptWithoutPo = { rec_no: string; rec_date: string; supplier: string; design_no: string; design_desc: string; category: string; qty: number };

export type ReceiptOrphanPo = { rec_no: string; po_no: string; rec_date: string; supplier: string; qty: number };

export type OpenOrdersFeed = { generated: string; orders: OpenOrderLine[]; receipts_without_po: ReceiptWithoutPo[]; receipts_orphan_po: ReceiptOrphanPo[] };

export type PoAnswer = { status: PoAnswerStatus; qty_remaining: number | null; promised_date: string | null; note: string; at: string; by: string; by_name?: string; week: string };

export type PoLink = { po_no: string | null; reason: string; at: string; by: string; by_name?: string };

export type PoWeekStamp = { at: string; by: string; by_name?: string; open_pos: number; remaining: number };

export type PoConfirmDoc = {
  confirmations: Record<string, PoAnswer>;
  weeks: Record<string, PoWeekStamp>;
  links: Record<string, PoLink>;
  history: (PoAnswer & { po_no: string; previous: string | null })[];
  [key: string]: unknown;
};

export type PoView = {
  po_no: string;
  po_date: string;
  age_days: number;
  supplier: string;
  kind: "po" | "production";
  wop_no: string | null;
  lines: OpenOrderLine[];
  pcs: number;
  received: number;
  remaining: number;
  amount_pkr: number;
  categories: string[];
  first_receipt: string;
  last_receipt: string;
  status: PoAnswerStatus | "unconfirmed";
  promised_date: string | null;
  qty_remaining: number | null;
  note: string;
  answered_at: string | null;
  answered_by: string | null;
  answered_week: string | null;
  needs_answer: boolean;
  flags: string[];
  grace_days: number;
  counted: boolean;
};

export type OpenOrdersView = {
  today: string;
  week: string;
  attested: boolean;
  attested_at: string | null;
  attested_by: string | null;
  grace_days: number;
  grace_days_production: number;
  totals: {
    pos: number;
    remaining: number;
    counted_remaining: number;
    excluded_remaining: number;
    need_answer: number;
    past_promised: number;
    receipts_without_po: number;
    receipts_without_po_unlinked: number;
    orphan_po_receipts: number;
    production: { cards: number; remaining: number; counted: number };
    amount_pkr: number;
  };
  pos: PoView[];
  receipts_without_po: (ReceiptWithoutPo & { link: PoLink | null })[];
  receipts_orphan_po: ReceiptOrphanPo[];
  weeks: ({ week: string } & PoWeekStamp)[];
  feed_generated: string | null;
};

// ---- lib/buy-order ----

export type PoDraftStatus = "draft" | "sent" | "received" | "cancelled";

export type PoDraftLine = {
  cat: string;
  design: string | null;
  pcs: number;
  sizes: Record<string, number>;
  cost_each: number;
  moq_note: string | null;
  need?: number;
  lead?: number;
  cover?: number | null;
};

export type PoDraft = {
  id: string;
  supplier: string;
  note: string;
  lines: PoDraftLine[];
  pcs: number;
  cost: number;
  status: PoDraftStatus;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
  by_name?: string;
  status_at?: string;
  status_by?: string;
  /** Ata said yes to this order as it stands. Adding a line takes it away. */
  ok?: { by: string; at: string };
};

export type PoDraftsDoc = { drafts: PoDraft[]; next_id: number; asks?: BuyAsk[]; [key: string]: unknown };

// ---- the open-to-buy as a limit (lib/buy-limit, lib/live/buy-limits) ----

/** One category for a supplier's draft, as addDraftLine takes it. */
export type PoLineInput = { supplier: string; cat: string; pcs: number; sizes: { size: string; pieces: number }[]; cost_each: number; moq_note: string | null; need: number; lead: number; cover: number | null; note: string };

/** What Ata is asked: to let a line in that passes the open-to-buy ("line"), or to let a draft be sent ("send"). */
export type BuyAsk = {
  id: string;
  kind: "line" | "send";
  /** kind "line": what is added once Ata approves */
  line?: PoLineInput;
  /** kind "send": the draft */
  draft?: string;
  reason: string;
  by: string;
  by_name: string;
  at: string;
  status: "waiting" | "approved" | "declined" | "withdrawn";
  decided_by?: string;
  decided_at?: string;
  /** Ata's words */
  note?: string;
};

/** Both null when not set. sendLimit is private to Ata: it never leaves the server for anybody else. */
export type BuyLimits = { ceiling: number | null; sendLimit: number | null };

/** What an ask does if approved now: the order's cost and the total drafted and sent. `print` tells whether that changed. */
export type BuyAskEffect = { draft: string; supplier: string; lines: PoDraftLine[]; cost: number; total: number; print: string };

/** The orders part of the Buy tab, for one person. */
export type BuyDesk = {
  drafts: PoDraft[];
  asks: BuyAsk[];
  /** this month's ceiling; null = not set, so there is no limit */
  ceiling: number | null;
  month: string;
  /** the last ceiling, when it was set for an earlier month */
  earlier: { month: string; amount: number } | null;
  /** drafts that need Ata before they are sent */
  needsAta: string[];
  /** Ata only; left out for everybody else */
  sendLimit?: number | null;
};

// ---- admin expenses (lib/services/admin-expenses) ----

export type AdminExpenseHead = (typeof ADMIN_EXPENSE_HEADS)[number]["key"];

export type AdminExpense = {
  id: string;
  /** YYYY-MM-DD, the day of the expense */
  date: string;
  /** Account titles & explanation */
  title: string;
  amount: number;
  head: AdminExpenseHead;
  by: string;
  by_name: string;
  /** ISO time it was entered */
  at: string;
  /** "draft": entered but not sent yet, visible to the person who entered it only */
  status: "draft" | "waiting" | "approved" | "rejected";
  /** ISO time the person pressed Send for approval */
  sent_at?: string;
  /** an app_cash_slips id: the receipt photo, read only through /api/admin-expenses/receipt */
  receipt?: string;
  decided_by?: string;
  decided_at?: string;
  note?: string;
  /** posted to GTech by finance: the voucher number there, who typed it and when */
  posted?: ExpensePosting;
  /** voucher numbers typed before and corrected, oldest first */
  posted_before?: ExpensePosting[];
};

export type ExpensePosting = { voucher: string; by: string; at: string };

/** One month of the sheet, keyed by entry id. */
export type AdminExpenseMonth = Record<string, AdminExpense>;

// ---- feedback (lib/services/feedback) ----

export type FeedbackKind = (typeof FEEDBACK_KINDS)[number]["key"];
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number]["key"];

export type Feedback = {
  id: string;
  /** ISO time it was sent */
  at: string;
  email: string;
  name: string;
  kind: FeedbackKind;
  /** the page the person came from, e.g. /outlets/audit */
  page: string;
  text: string;
  /** the language spoken, when the text came from a voice note written out by Gemini */
  voice?: string;
  /** storage paths of attached screenshots (feedback/...), read through /api/feedback/shot */
  shots?: string[];
  status: FeedbackStatus;
  reply?: string;
  reply_by?: string;
  reply_at?: string;
};

export type FeedbackMonth = Record<string, Feedback>;

// ---- lib/hr/* (HR people: leave, pay items, attendance marks, policy) ----

export type HrLeaveType = {
  id: string;
  name: string;
  /** days a year; 0 on an unpaid type means no balance */
  days: number;
  paid: boolean;
  half_ok: boolean;
  /** a person who joined this year gets days in proportion to the months left */
  prorate: boolean;
  /** days of notice a request needs; 0 = none */
  notice_days: number;
  /** most days in one request; 0 = no limit */
  max_run: number;
  note: string;
};

export type HrPayCutPolicy = {
  /** days a month the daily rate divides by */
  divisor: number;
  /** HH:MM the shift starts, unless the person's HR file has its own */
  shift_start: string;
  late_grace_mins: number;
  /** arriving this many minutes after the start is shown to HR as "very late"; only HR marks a half day */
  half_day_after_mins: number;
  absent_cut_days: number;
  half_day_cut_days: number;
  unpaid_leave_cut_days: number;
  /** the cuts together never take more than this share of gross */
  max_cut_pct: number;
};

export type HrHoliday = { date: string; name: string };

export type HrPolicy = {
  leave_types: HrLeaveType[];
  holidays: HrHoliday[];
  /** 0 = Sunday ... 6 = Saturday */
  week_off: number[];
  /** how many days back a person may ask for leave themselves */
  backdate_days: number;
  pay_cut: HrPayCutPolicy;
  updated_at?: string;
  updated_by?: string;
};

export type HrLeaveStatus = "pending" | "approved" | "rejected" | "cancelled";

export type HrLeaveRequest = {
  id: string;
  employee_id: string;
  email: string;
  name: string;
  type: string;
  from: string;
  to: string;
  days: number;
  half: "" | "am" | "pm";
  reason: string;
  status: HrLeaveStatus;
  source: "self" | "hr";
  by: string;
  /** the login that added it for someone, so that login does not also approve it */
  by_email?: string;
  /** true when only Ata or finance may decide it (HR's own record, or HR's record is not known) */
  held?: boolean;
  at: string;
  decided_by?: string;
  decided_at?: string;
  decision_note?: string;
};

export type HrLeaveGrant = { id: string; employee_id: string; type: string; days: number; note: string; by: string; at: string };

export type HrLeaveDoc = { requests: HrLeaveRequest[]; grants: HrLeaveGrant[] };

export type HrLeaveBalance = { type: HrLeaveType; entitled: number; granted: number; used: number; pending: number; left: number };

export type HrPayItem = {
  id: string;
  employee_id: string;
  kind: "add" | "cut";
  type: string;
  amount: number;
  note: string;
  by: string;
  at: string;
  /** set on items the system made: "policy" for pay cuts applied from the policy */
  source?: "policy";
  /** who approved it, when it needed Ata or finance */
  approved_by?: string;
};

export type HrPayDoc = { items: HrPayItem[] };

export type HrRecurring = {
  id: string;
  employee_id: string;
  kind: "add" | "cut";
  type: string;
  amount: number;
  /** YYYY-MM it starts, and the last YYYY-MM it applies ("" = until stopped) */
  from: string;
  to: string;
  note: string;
  by: string;
  at: string;
  approved_by?: string;
};

export type HrLoan = {
  id: string;
  employee_id: string;
  kind: "loan" | "advance";
  total: number;
  instalment: number;
  /** YYYY-MM of the first instalment */
  start: string;
  /** set when HR stops it early: the last YYYY-MM an instalment is taken */
  stop?: string;
  note: string;
  by: string;
  at: string;
  approved_by?: string;
};

export type HrRecurringDoc = { items: HrRecurring[]; loans: HrLoan[] };

export type HrIncrement = { date: string; from: number; to: number; note: string; by: string };

/** One change to pay or leave, as data, so it can wait for approval outside the pay documents and be made later. */
export type HrChange =
  | { op: "item-add"; period: string; item: HrPayItem }
  | { op: "item-del"; period: string; id: string }
  /** replaces the policy's cut for one person and cycle; no item = take it away */
  | { op: "cut"; period: string; employee_id: string; item: HrPayItem | null }
  | { op: "rec-add"; item: HrRecurring }
  | { op: "rec-stop"; id: string; last: string }
  | { op: "loan-add"; loan: HrLoan }
  | { op: "loan-stop"; id: string; last: string }
  | { op: "grant"; year: string; grant: HrLeaveGrant }
  | { op: "leave-cancel"; year: string; id: string; by: string; at: string; note: string }
  | { op: "increment"; employee_id: string; inc: HrIncrement }
  | { op: "link"; employee_id: string; email: string };

export type HrChangeStatus = "waiting" | "approved" | "declined" | "withdrawn";

export type HrChangeRequest = {
  id: string;
  employee_id: string;
  name: string;
  change: HrChange;
  /** what it does, in words */
  text: string;
  amount: number;
  by: string;
  by_email: string;
  at: string;
  status: HrChangeStatus;
  decided_by?: string;
  decided_at?: string;
  note?: string;
  /** approved, but the pay document could not be saved yet: approving again finishes it */
  unfinished?: boolean;
};

export type HrChangeDoc = { items: HrChangeRequest[] };

export type HrFile = {
  shift_start?: string;
  probation_end?: string;
  confirmed_on?: string;
  contract_end?: string;
  emergency_name?: string;
  emergency_phone?: string;
  address?: string;
  notes?: string;
  increments?: HrIncrement[];
  updated_at?: string;
  updated_by?: string;
};

export type HrAttStatus = "present" | "late" | "half" | "absent" | "wfh";

export type HrAttMark = { status: HrAttStatus; late_mins?: number; note: string; by: string; at: string };

/** key is `${employee id}|${YYYY-MM-DD}` */
export type HrAttDoc = { marks: Record<string, HrAttMark> };

export type HrDayState = "present" | "late" | "half" | "absent" | "leave" | "leave-unpaid" | "wfh" | "off" | "holiday" | "none" | "future";

export type HrDayLine = { day: string; state: HrDayState; mins_late: number; source: "mark" | "checkin" | "leave" | "calendar" | ""; note: string };

export type HrMonthAttendance = {
  days: HrDayLine[];
  working_days: number;
  present: number;
  late: number;
  late_mins: number;
  half: number;
  absent: number;
  leave_paid: number;
  leave_unpaid: number;
  none: number;
  /** true when any day came from a mark or a check-in; false means the payroll file's counts are used */
  recorded: boolean;
};

export type HrCutLine = { label: string; days: number; amount: number };

export type HrCutResult = { daily: number; lines: HrCutLine[]; days: number; amount: number; capped: boolean };

export type HrPayslip = {
  period: string;
  employee_id: string;
  file: { gross: number; net: number; penalty: number; loan: number; advance: number; ot_amount: number } | null;
  adds: HrPayItem[];
  cuts: HrPayItem[];
  add_total: number;
  cut_total: number;
  /** file net plus added pay minus cuts; null when the person is not on the payroll file of that month */
  net: number | null;
};

export type HrFeedback = { id: string; kind: "praise" | "concern" | "note"; text: string; by: string; at: string };

// ---- vendor aging (lib/vendor-aging.ts, lib/live/vendor-aging.ts) ----
export type VendorAgingData = {
  vendors: { code: string; name: string; inactive: boolean }[];
  /** opening balance at 31 Dec 2022: positive = owed to the vendor */
  openings: { vendor: string; amount: number }[];
  /** purchase bills: `date` is the invoice date, `posted` the day it entered the books */
  bills: { vendor: string; no: string; date: string; posted: string; amount: number }[];
  /** payments and returns */
  credits: { vendor: string; date: string; amount: number }[];
  generated: string;
};
export type VendorAgingRow = {
  code: string;
  name: string;
  payable: number;
  buckets: number[];
  /** part of the last bucket that no bill covers */
  unallocated: number;
  invoices: { no: string; date: string; amount: number; allocated: number; age: number }[];
  /** switched off in GTech, but still owed */
  inactive: boolean;
};
export type VendorAgingReport = { asOf: string; rows: VendorAgingRow[]; total: number; buckets: number[]; unallocated: number };

// ---- petty cash sheets (lib/petty-sheet, lib/services/petty-sheets) ----

export type PettySheetLine = {
  sr: number;
  /** YYYY-MM-DD */
  date: string;
  branch: string;
  category: string;
  description: string;
  voucher: string;
  amount: number;
  requested_by: string;
  remarks: string;
  /** ids of its bill photos. Only on sheets sent on 28 December 2026; pictures are no longer kept */
  photos?: string[];
};

/** One entry as it is typed (or read from a photo), before it is checked. */
export type PettyDraftLine = Omit<PettySheetLine, "sr" | "amount" | "photos"> & { amount: string; photos: string[] };

export type PettySheetStatus = "waiting" | "approved" | "rejected" | "returned" | "replaced" | "deleted";

export type PettySheetEvent = { at: string; by: string; by_name: string; action: "submitted" | "edited" | "approved" | "rejected" | "returned" | "replaced" | "deleted"; note?: string; /** an edit, change by change */ changes?: string[] };

export type PettySheet = {
  id: string;
  file_name: string;
  by: string;
  by_name: string;
  /** ISO time it was sent */
  at: string;
  status: PettySheetStatus;
  lines: PettySheetLine[];
  total: number;
  decided_by?: string;
  decided_by_name?: string;
  decided_at?: string;
  note?: string;
  /** typed on the page, so there is no uploaded file behind it */
  typed?: true;
  /** the sent-back sheet this one corrects */
  replaces?: string;
  /** the audit trail, oldest first; only ever added to */
  history: PettySheetEvent[];
};

export type PettySheetCheck = { ok: boolean; problems: string[]; lines: PettySheetLine[]; total: number };

// ---- cheques (Cheques, Production > Cheques) ----

export type ChequeFields = { issue_date: string; vendor: string; amount: number };

export type ChequeEvent = { at: string; by: string; by_name: string; action: "added" | "edited" | "cleared" | "not_cleared"; before?: ChequeFields };

export type Cheque = ChequeFields & {
  id: string;
  cleared: boolean;
  /** id of the picture, when one was taken */
  photo?: string;
  /** who did what and when, oldest first; only ever added to */
  history: ChequeEvent[];
};

/** What the picture reader found. A box it could not read is empty. */
export type ChequeRead = { issue_date: string; vendor: string; amount: string };

/** The answer to "Check the bill" on the staff till reward form. `flag` is "" when the reward can be paid, else why not. */
export type RewardCheck = {
  flag: string;
  purchase?: {
    day: string;
    customer: string;
    phone: string;
    sellers: { name: string; pct: number; rs: number }[];
    bills: { no: string; time: string; customer: string; phone: string; net: number; cash: number; card: number }[];
    net: number;
    reward: number;
    paid: number;
    due: number;
    what: string;
  };
};

// ---- notices (Notice board, login page) ----

export type NoticeFields = { title: string; body: string; pinned: boolean; ends_on: string | null };

export type Notice = NoticeFields & { id: string; created_by: string; created_at: string; updated_by: string; updated_at: string };

/** What the login page gets: no names or emails of the people who wrote it. */
export type PublicNotice = Pick<Notice, "id" | "title" | "body" | "pinned" | "created_at">;

// ---- lib/pay-scope, lib/desk-level ----

/** Whose commission pay a login sees. `regions`: the regional managers' own pay; `file`: may download it. */
export type PayScope = { all: boolean; shops: string[]; regions: "all" | string[]; file: boolean };

export type DeskLevel = "team" | "finance" | "ceo" | "view";

// ---- tie-out (lib/finance/tie-out, lib/finance/old-new) ----

export type TieFigure = "retailDay" | "retailMonth" | "onlineDay" | "onlineMonth" | "allDay" | "allMonth";

/** One figure of one feed. `by` holds every shop the feed knows, with 0 for a shop that sold nothing. */
export type TieValue = { total: number; by?: Record<string, number> };

/** What one feed says, or why it cannot be compared now. */
export type TieFeed = { name: string; at: string; figures: Partial<Record<TieFigure, TieValue>>; why?: string };

export type TieStatus = "ok" | "amber" | "red" | "skipped";

export type TieSide = { name: string; at: string; value: number | null };

export type TieCheck = {
  id: string;
  title: string;
  status: TieStatus;
  left: TieSide;
  /** `value` has the GiftKarte bills added, so the two sides can be read against each other. */
  right: TieSide;
  gift: number;
  diff: number | null;
  /** The shops over the limit, largest first. */
  shops: { name: string; left: number; right: number; diff: number }[];
  note: string;
};

export type TieReport = { yesterday: string; checks: TieCheck[] };

export type OldNewItem = "shops_day" | "shops_month" | "online_day" | "online_month" | "all_day" | "all_month";

/** One side of the old-against-new comparison: sales by day (and shop), or why there are none. */
export type OldNewSide = { at: string; rows: { d: string; shop: string; v: number }[] } | { why: string };

/** One row of app_tieout_lines, as it is written. */
export type TieoutLineNew = {
  line_key: string;
  day: string;
  item: OldNewItem;
  shop_code: string;
  shop_name: string;
  status: "same" | "different" | "not_compared";
  old_value: number | null;
  new_value: number | null;
  difference: number | null;
  /** Over the limit, so a person has to explain it. */
  counts: boolean;
  why: string;
  old_as_of: string;
  new_as_of: string;
};

export type TieoutReason = { id: number; reason: string; by_name: string; by_email: string; at: string };

export type TieoutLine = TieoutLineNew & { id: number; reasons: TieoutReason[] };

/** clean = compared, nothing to explain; explained = every difference has a reason; open = one has none. */
export type TieoutDayState = "clean" | "explained" | "open" | "not_compared" | "missing";

export type TieoutDay = { day: string; working: boolean; state: TieoutDayState; lines: TieoutLine[] };

/** `full`: the comparison has been running for the whole 14 days. */
export type TieoutRun = { from: string; to: string; since: string; clean: number; full: boolean; passed: boolean; days: TieoutDay[] };

// ---- Today, the home page (lib/today-board.ts, lib/shop-checklist.ts, lib/live/waiting.ts) ----

/** One shop's bills in one clock hour of one day. */
export type BillHour = { day: string; loc: string; hour: number; sales: number };
/** One shop's sales on one day, after returns. */
export type ShopDaySales = { day: string; loc: string; net: number; bills: number };
/** Online orders of one day as entered in GTech. */
export type OnlineDaySales = { day: string; orders: number; net: number };
/** Online orders placed (Shopify order time): per Pakistan day, the value in each of the 24 hours. */
export type OnlineHours = { generated: string; days: Record<string, { orders: number; hours: number[] }> };

export type TodayFigure = { net: number; target: number | null; pct: number | null };
export type TodayMonthFigure = TodayFigure & { pace: number | null };
/** `ok`: the month has targets. `none`: nobody has approved or set them. `unread`: the targets could not be read. */
export type TodayTargetState = "ok" | "none" | "unread";

export type TodayInput = {
  today: string;
  /** hours since midnight in Pakistan, with the minutes as a fraction */
  now: number;
  /** the shops in view; null for head office, which also sees online */
  codes: string[] | null;
  /** each null when its feed could not be read */
  retail: RetailToday | null;
  month: Pick<RetailPeriod, "shops" | "net"> | null;
  targets: { state: "ok"; shops: Record<string, number>; online: number } | { state: "none" | "unread" };
  /** what each weekday sells against the others, Sunday first */
  weights: number[] | null;
  online: OnlineDaySales[] | null;
  onlineHours: OnlineHours | null;
  bills: BillHour[] | null;
  days: ShopDaySales[] | null;
};

export type TodayShopLine = {
  code: string;
  name: string;
  today: TodayFigure & { bills: number };
  month: TodayMonthFigure & { need: number | null };
  yesterday: TodayFigure | null;
  rank: number | null;
};
export type TodayHour = { hour: number; label: string; shops: number; online: number; lastWeek: number; target: number | null };
export type TodayDay = { day: string; net: number; target: number | null; bills: number };

export type TodayBoard = {
  day: string;
  now: number;
  monthLabel: string;
  /** days after today that are left in the month */
  left: number;
  scoped: boolean;
  targetState: TodayTargetState;
  today: {
    shops: (TodayFigure & { bills: number; units: number; returns: number }) | null;
    online: (TodayFigure & { orders: number }) | null;
    /** shops and online together; null unless both were read */
    total: TodayFigure | null;
  };
  month: {
    shops: (TodayMonthFigure & { need: number | null; togo: number | null }) | null;
    online: (TodayMonthFigure & { orders: number }) | null;
    total: TodayFigure | null;
  };
  yesterday: TodayFigure | null;
  hours: { rows: TodayHour[]; withOnline: boolean; targetNow: number | null; lastWeekNow: number; lastWeekDay: string } | null;
  days: TodayDay[] | null;
  shops: TodayShopLine[] | null;
  /** plain names of what could not be read just now */
  unread: string[];
};

/** `unknown`: it could not be read, which is never the same as done. `none`: nothing to do today. */
export type CheckState = "done" | "todo" | "late" | "none" | "unknown";
export type CheckLine = { key: "cash" | "dsr" | "walk" | "count" | "demand" | "transfers"; title: string; state: CheckState; detail: string; href: string };

export type WaitingLine = { key: string; title: string; detail: string; href: string };
export type Waiting = { lines: WaitingLine[]; more: number; unread: string[]; ceo: boolean };

// ---- company target and its split over the shops (lib/projection/board.ts) ----

export type BoardPlan = { months: Record<string, { total: number; by: string; at: string }>; updated?: string };

/** One line of the split: a shop, or Online. Null means the figure could not be read. */
export type SplitLine = {
  code: string;
  /** the suggestion for the month */
  past: number | null;
  /** the average of the best full months of the last twelve */
  best: number | null;
  /** fast and medium pieces in the shop now, and the pieces a month at the suggestion needs */
  units: number | null;
  need: number | null;
};
export type BoardSplit = { shares: Record<string, number>; leftOut: string[]; noStock: string[]; shortOfStock: string[] };

export type SuggestionMonth = {
  rec: number;
  low: number;
  high: number;
  A: number | null;
  B: number | null;
  smly: number | null;
  trend_raw?: number | null;
  rate90_per_day?: number | null;
  eid?: { extra: number } | null;
  stock?: { asp: number | null; units_fast_medium: number } | null;
};
/** The parts of the projection the targets page reads. */
export type SuggestionDoc = {
  last_complete_month: string;
  stores: { code: string; name: string; history: Record<string, number>; months: Record<string, SuggestionMonth | undefined> }[];
  ecom: { history: Record<string, number>; trend_raw: number | null; rate_per_day: number; months: Record<string, SuggestionMonth | undefined> } | null;
};

export type TargetReviewRow = {
  code: string;
  name: string;
  share: number | null;
  /** how far the share is from the suggestion, in % */
  gap: number | null;
  rec: number | null;
  low: number | null;
  high: number | null;
  /** the target of the last approved month before this one */
  last: number | null;
  /** the approved target of the month itself */
  approved: number | null;
  proposed: number | null;
  sold: number | null;
  soldPct: number | null;
  cover: number | null;
  flags: string[];
  why: string;
};
export type TargetReview = {
  rows: TargetReviewRow[];
  split: BoardSplit | null;
  lastMonth: string;
  /** the day the suggestion was frozen, or empty when it is worked out live */
  frozenOn: string;
};

// ---- Planning: the stock report on two pages, month to month, what sells together ----

export type StockReportParams = { view?: string; win?: string; scope?: string; cat?: string; status?: string; q?: string; n?: string; by?: string; page?: string };
/** `base`: the page the report is on, for its links. */
export type StockReportQuery = RetailStockQuery & { base: string };

/** One category in one month. Net sales carry GST, returns are taken off. */
export type MonthSalesRow = { ym: string; cat: string; shopNet: number; shopUnits: number; onlineNet: number; onlineUnits: number };
/** `shopMonths` and `onlineOrders` say which months GTech holds at all: a month it does not hold is unknown, not zero. */
export type MonthSalesFeed = { generated: string; today: string; rows: MonthSalesRow[]; shopMonths: string[]; onlineOrders: Record<string, number> };
/** app_config ecom_monthly_history: what Shopify booked by month. `partial` is set on a month that was pulled before it ended. */
export type OnlineHistory = { months?: { month: string; orders?: number; booked?: number; partial?: string }[] };

export type MonthChannel = "shops" | "online" | "all";
export type MonthMeasure = "net" | "units";
/** `month`: 1 to 12, or 0 for the year to date. */
export type MonthQuery = { year: number; channel: MonthChannel; measure: MonthMeasure; cat: string; month: number; growth: number };
/** null is "not known", never zero. */
export type MonthPair = { before: number | null; now: number | null; growth: number | null };
export type MonthCompareLine = MonthPair & { month: number; state: "done" | "running" | "ahead"; plan: number | null; planOnLastYear: boolean };
export type MonthToMonth = {
  query: MonthQuery;
  years: number[];
  /** the last finished month of the year, 0 when none is */
  done: number;
  lines: MonthCompareLine[];
  toDate: MonthPair;
  planYear: number | null;
  categories: (MonthPair & { cat: string })[];
  period: "done" | "running" | "ahead";
  /** months of the two years whose online sales are Shopify's total, or not known */
  shopifyMonths: string[];
  unknownMonths: string[];
};

export type SoldTogether = { a: string; b: string; together: number; billsA: number; billsB: number; shareA: number; shareB: number };
export type StockCorrection = { code: string; name: string; short: number; shortValue: number; over: number; overValue: number; net: number; last: string };
export type PlanningExtra = { generated: string; pairs: SoldTogether[]; corrections: StockCorrection[] };

// ---- HR & Workforce ----

/** start and end are HH:MM in Pakistan; an end at or before the start is the next day. days: 0 = Sunday ... 6 = Saturday. */
export type WfShift = { id: string; name: string; start: string; end: string; days: number[]; grace_mins: number; active: boolean };

/** What a manager scores, 1 to 5. The weights make the overall score. */
export type WfCriterion = { id: string; name: string; weight: number };

export type WfSettings = {
  /** the location switch for the whole company; off means nobody's phone is asked */
  tracking_on: boolean;
  ping_every_mins: number;
  /** a sign-in counts from this many minutes before the shift starts */
  early_mins: number;
  /** location rows are deleted after this many days */
  keep_days: number;
  shifts: WfShift[];
  /** the shift of a person without one of their own; "" = none */
  default_shift: string;
  /** employee id to shift id */
  assign: Record<string, string>;
  criteria: WfCriterion[];
  updated_at?: string;
  updated_by?: string;
};

export type WfProfile = {
  email?: string;
  phone?: string;
  /** employee id of the person they report to */
  manager_id?: string;
  type?: string;
  status?: string;
  updated_at?: string;
  updated_by?: string;
};

export type WfConsent = { agreed: boolean; version: number; at: string; /** also agreed to readings by the Android app while it is closed */ closed?: boolean };
/** A phone whose Android app sends shift location with the app closed: whose it is, and when it was turned on. */
export type WfDevice = { email: string; at: string };

/** One person of the workforce: their row on the payroll file, with what the app knows on top. */
export type WfPerson = {
  id: string;
  name: string;
  designation: string;
  department: string;
  branch: string;
  joined: string | null;
  /** the login linked to this employee id on Users > Staff logins; "" when none is */
  email: string;
  shift: WfShift | null;
  profile: WfProfile;
};

export type WfPing = { id: number; at: string; day: string; email: string; employee_id: string; lat: number; lng: number; acc: number | null; place: string; dist_m: number | null; inside: boolean };

export type WfDay = {
  employee_id: string;
  day: string;
  email: string;
  shift_id: string;
  shift_start: string;
  shift_end: string;
  first_in_at: string | null;
  last_in_at: string | null;
  last_at: string | null;
  last_inside: boolean | null;
  pings: number;
  outside: number;
};

/** "not_seen": the shift is over and the phone was never seen at the place. Never "absent": HR decides that. */
export type WfDayState = "on_time" | "late" | "waiting" | "not_seen" | "upcoming" | "leave" | "off" | "holiday" | "no_shift";

export type WfShiftPhase = "off" | "before" | "early" | "on" | "after";

export type WfMeetingStatus = "upcoming" | "ongoing" | "completed" | "cancelled";

export type WfActionItem = {
  id: string;
  text: string;
  owner: string;
  due: string;
  done: boolean;
  task_id?: string;
  /** suggested by the agents from the transcript */
  ai?: boolean;
  /** what the task of this item gets as its priority; "medium" when left out */
  priority?: Task["priority"];
  /** how sure the assigning agent was of the owner, and its reason */
  sure?: "high" | "medium" | "low";
  why?: string;
  /** the words of the transcript this rests on */
  quote?: string;
  /** the checking agent read the transcript and found this was really asked for */
  checked?: boolean;
};

/** One agent's part in reading a transcript: whether it answered, how long it took, and what it did in a few words. */
export type WfAgentStep = { agent: "summary" | "actions" | "plan" | "assign" | "check"; ok: boolean; ms: number; note: string };

/** One task the agents planned from what a manager wrote, waiting for the manager to check it and give it out. */
export type WfPlanItem = { id: string; text: string; owner: string; due: string; priority: Task["priority"]; sure: "high" | "medium" | "low"; why: string; quote: string; checked: boolean };
/** A manager's plan from the task agents: what they wrote, and the tasks not given out yet. */
export type WfTaskPlan = { brief: string; team: string; at: string; by: string; items: WfPlanItem[]; steps: WfAgentStep[] };

/** What Gemini wrote from a meeting's transcript. The transcript itself is in its own column, not in the document. */
export type WfMeetingAi = { summary: string; decisions: string[]; at: string; by: string; chars: number; steps?: WfAgentStep[] };

/**
 * A recording kept where the meeting platform saved it; the app holds the link and who may open it. consent_by is who
 * said that everyone in the meeting was told it was being recorded.
 */
export type WfRecording = {
  id: string;
  title: string;
  url: string;
  recorded_on: string;
  duration_mins: number;
  /** "people" = everyone invited; "managers" = only the people who run Workforce; else the listed emails too */
  share: "people" | "managers";
  shared_with: string[];
  consent_by: string;
  added_by: string;
  at: string;
};

export type WfMeetingDoc = {
  title: string;
  description: string;
  agenda: string;
  host: string;
  people: string[];
  /** departments invited as a whole */
  teams: string[];
  link: string;
  place: string;
  notes: string;
  summary: string;
  actions: WfActionItem[];
  recordings: WfRecording[];
  /** the participants are told in the invite that this meeting will be recorded */
  recorded: boolean;
  created_by: string;
  created_at: string;
  updated_by?: string;
  ai?: WfMeetingAi;
};

export type WfMeetingRow = { id: string; starts_at: string; ends_at: string; cancelled: boolean; doc: WfMeetingDoc; updated_at: string; transcript?: string | null };
export type WfMeeting = WfMeetingDoc & { id: string; starts_at: string; ends_at: string; cancelled: boolean; updated_at: string };

export type WfReview = { id: string; employee_id: string; scores: Record<string, number>; comment: string; shared: boolean; by: string; at: string };
export type WfReviewDoc = { reviews: WfReview[] };

export type WfPayStatus = (typeof import("@/lib/constants").WF_PAY_STATUSES)[number];
export type WfPayrunRow = { status: WfPayStatus; paid_on: string; by: string; at: string };
export type WfPayrunDoc = { rows: Record<string, WfPayrunRow>; started_by?: string; started_at?: string };

export type WfTaskStats = { assigned: number; completed: number; pending: number; overdue: number; cancelled: number; rate: number | null; on_time: number | null };
