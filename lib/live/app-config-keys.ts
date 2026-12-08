// The documents stored in the Supabase table app_config. Each key is one JSON document that Atta edits on /config.
// The list is the single source of truth: the editor, the seed script (scripts/seed-app-config.mjs) and every reader use
// these names. Add a key here before reading it anywhere.
export const CONFIG_KEYS = [
  // Targets and capacity
  { key: "targets", label: "Sales targets: stores, staff, active month" },
  { key: "shop_capacity", label: "Shop capacity ceilings (units)" },
  { key: "category_targets", label: "Category targets" },
  { key: "perf_targets", label: "Performance targets" },
  { key: "ecom_targets", label: "E-com targets and per-item cost basis" },
  { key: "bestsellers_target", label: "Bestsellers target" },
  { key: "target_allocations", label: "Target allocations by shop" },
  { key: "targets_committed", label: "Committed targets" },
  { key: "calendar", label: "Marketing calendar" },
  { key: "bounty_plan", label: "Bounty plan (old-stock bounty)" },
  { key: "bounty_stock", label: "Bounty stock list" },
  { key: "push_plan", label: "Push-to-shops plans (locked, not cost)" },
  { key: "projection", label: "Projection: the nightly recommendation (computed, not edited)" },
  { key: "projection_log", label: "Projection: frozen recommendations on the 15th (never edited)" },
  { key: "projection_scenarios", label: "Projection: what-if scenarios (close or open a shop)" },
  { key: "ceo_decisions", label: "CEO decisions: approved plans and targets (the record of what was chosen)" },
  { key: "ecom_monthly_history", label: "E-com booked by month, before the GTech daily feed (history for the projection)" },
  { key: "card_entries", label: "Dollar card: top-ups and spends typed by e-com, reviewed by finance (entered on E-com > Card Balances, not here)" },

  // Planning and buying
  { key: "moq_reference", label: "MOQ and lead time per category" },
  { key: "planning_reference", label: "Planning reference: discontinue and core lists" },
  { key: "buy_policy", label: "Buy policy" },
  { key: "ads_policy", label: "Ads policy" },
  { key: "audit_desk_config", label: "Audit desk configuration" },
  { key: "po_confirmations", label: "PO confirmations" },
  { key: "segment_targets", label: "Outlet segment targets" },
  { key: "discount_plan", label: "Discount plan" },
  { key: "discount_plan_rules", label: "Discount plan rules" },

  // Pay and money settings (restricted to the access screen; never shown to shop logins)
  { key: "rm_pay", label: "Regional manager pay: tiers and gate" },

  // E-commerce and marketing
  { key: "campaign_plan", label: "Campaign plan" },
  { key: "campaign_plan_notes", label: "Campaign plan notes" },
  { key: "billing_ecom", label: "E-com billing lines" },
  { key: "gl_classification", label: "GL classification (P&L mapping)" },

  // Retail and outlets
  { key: "complaints", label: "Complaints book" },
  { key: "red_november", label: "Red November settings" },
  { key: "red_november_offers", label: "Red November offers" },
  { key: "outlet_demands", label: "Outlet demand book" },

  // Warehouse
  { key: "transport_rates", label: "Transport rate card: agreed rate per destination" },

  // Finance
  { key: "finance_pl_audited", label: "Audited P&L by month: Shoaib's management accounts (imported, never edited here)" },
  { key: "finance_controls", label: "Finance control cards: red, amber and green thresholds per card" },

  // Marketing
  { key: "feed_health_alerts", label: "Feed health: which feed problems were pushed today (written by the check, never edited)" },
  { key: "morning_watch", label: "CEO morning brief: the last 30, written on demand (never edited)" },
  { key: "marketing_briefings", label: "Marketing morning briefings: the last 14 days, written on demand (never edited)" },

  // Policies, one document per area
  { key: "policy_ecom", label: "Policy: e-commerce" },
  { key: "policy_factory", label: "Policy: factory" },
  { key: "policy_finance", label: "Policy: finance" },
  { key: "policy_hr", label: "Policy: HR" },
  { key: "policy_marketing", label: "Policy: marketing" },
  { key: "policy_outlets", label: "Policy: outlets" },
  { key: "policy_planning", label: "Policy: planning" },
  { key: "policy_retail", label: "Policy: retail" },
  { key: "policy_warehouse", label: "Policy: warehouse" },
] as const;

export type ConfigKey = (typeof CONFIG_KEYS)[number]["key"];

export function isConfigKey(k: string): k is ConfigKey {
  return CONFIG_KEYS.some((c) => c.key === k);
}
