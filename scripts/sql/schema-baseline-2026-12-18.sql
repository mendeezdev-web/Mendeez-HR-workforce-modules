-- Schema baseline of the production database (public schema), read from Supabase on 2026-12-18 from catalog queries (columns, defaults, keys, checks).

-- A record in git so the database can be rebuilt or reviewed. Not meant to be run on production; if it is, it changes nothing (tables and foreign keys are skipped when they exist).
-- Known gap: app_hr_bank_reveals.id defaults to nextval('app_hr_bank_reveals_id_seq'), and identity/auto-number settings of other id columns were not captured, so a rebuild from this file alone needs those added.

-- Not captured here: indexes other than primary/unique keys, row level security policies, functions and triggers (see 0019_lock_public_key.sql for RLS and grants).

-- 89 tables.



create table if not exists public.app_approvals (
  id text not null,
  type text not null,
  title text not null,
  amount integer,
  note text default ''::text not null,
  status text not null,
  raised_by text default ''::text not null,
  raised_at timestamp with time zone default now() not null,
  decided_by text default ''::text not null,
  decided_at timestamp with time zone,
  decision_note text default ''::text not null,
  constraint app_approvals_pkey PRIMARY KEY (id),
  constraint app_approvals_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text]))),
  constraint app_approvals_type_check CHECK ((type = ANY (ARRAY['foc'::text, 'po'::text, 'petty'::text, 'refund'::text])))
);

alter table public.app_approvals enable row level security;

create table if not exists public.app_bank_accounts (
  id text not null,
  bank text not null,
  last4 text not null,
  created_at timestamp with time zone default now() not null,
  title text default ''::text not null,
  gl_code text default ''::text not null,
  constraint app_bank_accounts_pkey PRIMARY KEY (id)
);

alter table public.app_bank_accounts enable row level security;

create table if not exists public.app_bank_book (
  id text not null,
  account text not null,
  entry_date date not null,
  doc jsonb not null,
  created_at timestamp with time zone default now() not null,
  constraint app_bank_book_pkey PRIMARY KEY (id)
);

alter table public.app_bank_book enable row level security;

create table if not exists public.app_bank_lines (
  account_id text not null,
  id text not null,
  "date" date not null,
  description text not null,
  debit numeric default 0 not null,
  credit numeric default 0 not null,
  category text not null,
  ref text default ''::text not null,
  balance numeric,
  note text default ''::text not null,
  seq integer default 0 not null,
  "file" text default ''::text not null,
  imported_by text default ''::text not null,
  imported_at timestamp with time zone default now() not null,
  constraint app_bank_lines_pkey PRIMARY KEY (account_id, id)
);

alter table public.app_bank_lines enable row level security;

create table if not exists public.app_card_answers (
  merchant text not null,
  verdict text not null,
  constraint app_card_answers_pkey PRIMARY KEY (merchant),
  constraint app_card_answers_verdict_check CHECK ((verdict = ANY (ARRAY['business'::text, 'not_business'::text])))
);

alter table public.app_card_answers enable row level security;

create table if not exists public.app_card_rows (
  id bigint not null,
  upload_id bigint not null,
  d date not null,
  kind text not null,
  merchant_raw text,
  merchant_key text,
  usd numeric not null,
  pkr numeric,
  constraint app_card_rows_check CHECK ((((kind = 'charge'::text) AND (merchant_raw IS NOT NULL) AND (merchant_key IS NOT NULL) AND (pkr IS NULL)) OR ((kind = 'topup'::text) AND (merchant_raw IS NULL) AND (merchant_key IS NULL)))),
  constraint app_card_rows_kind_check CHECK ((kind = ANY (ARRAY['charge'::text, 'topup'::text]))),
  constraint app_card_rows_pkey PRIMARY KEY (id),
  constraint app_card_rows_pkr_check CHECK (((pkr IS NULL) OR (pkr >= (0)::numeric))),
  constraint app_card_rows_usd_check CHECK ((usd >= (0)::numeric))
);

alter table public.app_card_rows enable row level security;

create table if not exists public.app_card_seen (
  pair_id text not null,
  "by" text default ''::text not null,
  "at" timestamp with time zone default now() not null,
  constraint app_card_seen_pkey PRIMARY KEY (pair_id)
);

alter table public.app_card_seen enable row level security;

create table if not exists public.app_card_uploads (
  id bigint not null,
  "at" timestamp with time zone default now() not null,
  "by" text default ''::text not null,
  row_count integer not null,
  last_date date not null,
  balance_usd numeric,
  complete boolean default false not null,
  constraint app_card_uploads_pkey PRIMARY KEY (id),
  constraint app_card_uploads_row_count_check CHECK ((row_count >= 0))
);

alter table public.app_card_uploads enable row level security;

create table if not exists public.app_cash_slips (
  id text not null,
  shop_code text not null,
  entry_id text default ''::text not null,
  content_type text default 'image/jpeg'::text not null,
  bytes integer not null,
  sha256 text default ''::text not null,
  data bytea not null,
  created_at timestamp with time zone default now() not null,
  created_by text,
  constraint app_cash_slips_pkey PRIMARY KEY (id)
);

alter table public.app_cash_slips enable row level security;

create table if not exists public.app_ceo_notes (
  id bigint not null,
  "at" timestamp with time zone default now() not null,
  question text not null,
  answer text not null,
  constraint app_ceo_notes_answer_check CHECK ((char_length(answer) <= 4000)),
  constraint app_ceo_notes_pkey PRIMARY KEY (id),
  constraint app_ceo_notes_question_check CHECK ((char_length(question) <= 500))
);

alter table public.app_ceo_notes enable row level security;

create table if not exists public.app_commission_history (
  month text not null,
  closed_at timestamp with time zone default now() not null,
  closed_by text not null,
  rates_from text default 'current'::text not null,
  summary jsonb not null,
  feed jsonb not null,
  ledger jsonb not null,
  constraint app_commission_history_month_check CHECK ((month ~ '^\d{4}-\d{2}$'::text)),
  constraint app_commission_history_pkey PRIMARY KEY (month)
);

alter table public.app_commission_history enable row level security;

create table if not exists public.app_complaints (
  id bigint not null,
  shop text not null,
  shop_name text not null,
  item text not null,
  note text default ''::text not null,
  verdict text default ''::text not null,
  status text not null,
  created_at text not null,
  updated_at text not null,
  updated_by text default ''::text not null,
  constraint app_complaints_pkey PRIMARY KEY (id),
  constraint app_complaints_status_check CHECK ((status = ANY (ARRAY['open'::text, 'closed'::text]))),
  constraint app_complaints_verdict_check CHECK ((verdict = ANY (ARRAY[''::text, 'justified'::text, 'not_justified'::text])))
);

alter table public.app_complaints enable row level security;

create table if not exists public.app_config (
  "key" text not null,
  value jsonb not null,
  updated_by text,
  updated_at timestamp with time zone default now() not null,
  constraint app_config_pkey PRIMARY KEY (key)
);

alter table public.app_config enable row level security;

create table if not exists public.app_config_history (
  id bigint not null,
  "at" timestamp with time zone default now() not null,
  "key" text not null,
  "by" text not null,
  screen text not null,
  "before" jsonb,
  "after" jsonb not null,
  constraint app_config_history_pkey PRIMARY KEY (id)
);

alter table public.app_config_history enable row level security;

create table if not exists public.app_control_reviews (
  id text not null,
  period text default ''::text not null,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text,
  constraint app_control_reviews_pkey PRIMARY KEY (id)
);

alter table public.app_control_reviews enable row level security;

create table if not exists public.app_cost_overrides (
  id text not null,
  sku text default ''::text not null,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text,
  constraint app_cost_overrides_pkey PRIMARY KEY (id)
);

alter table public.app_cost_overrides enable row level security;

create table if not exists public.app_courier_clear_log (
  id bigint not null,
  "at" timestamp with time zone default now() not null,
  act text not null,
  "key" text not null,
  "by" text not null,
  note text default ''::text not null,
  awaiting boolean default false not null,
  was jsonb,
  constraint app_courier_clear_log_act_check CHECK ((act = ANY (ARRAY['clear'::text, 'approve'::text, 'reject'::text, 'reopen'::text]))),
  constraint app_courier_clear_log_pkey PRIMARY KEY (id)
);

alter table public.app_courier_clear_log enable row level security;

create table if not exists public.app_courier_clears (
  "key" text not null,
  doc jsonb not null,
  updated_at timestamp with time zone default now() not null,
  constraint app_courier_clears_pkey PRIMARY KEY (key)
);

alter table public.app_courier_clears enable row level security;

create table if not exists public.app_courier_rows (
  id bigint not null,
  cn text not null,
  status text not null,
  order_ref text default ''::text not null,
  kind text not null,
  uploaded_at timestamp with time zone default now() not null,
  constraint app_courier_rows_pkey PRIMARY KEY (id)
);

alter table public.app_courier_rows enable row level security;

create table if not exists public.app_courier_runs (
  id integer not null,
  courier text not null,
  label text default ''::text not null,
  file_name text default ''::text not null,
  by_email text default ''::text not null,
  by_name text default ''::text not null,
  "at" timestamp with time zone default now() not null,
  recheck_of integer,
  removed jsonb,
  summary jsonb not null,
  result jsonb not null,
  compact jsonb default '[]'::jsonb not null,
  constraint app_courier_runs_pkey PRIMARY KEY (id)
);

alter table public.app_courier_runs enable row level security;

create table if not exists public.app_courier_statements (
  id bigint not null,
  courier text not null,
  label text default ''::text not null,
  file_name text default ''::text not null,
  ref text default ''::text not null,
  by_email text default ''::text not null,
  by_name text default ''::text not null,
  "at" timestamp with time zone default now() not null,
  summary jsonb default '{}'::jsonb not null,
  statement jsonb default '{}'::jsonb not null,
  rows jsonb default '[]'::jsonb not null,
  returns jsonb default '[]'::jsonb not null,
  sig bigint,
  removed jsonb,
  paid_keys text[] default '{}'::text[] not null,
  ret_keys text[] default '{}'::text[] not null,
  constraint app_courier_statements_pkey PRIMARY KEY (id)
);

alter table public.app_courier_statements enable row level security;

create table if not exists public.app_creative_history (
  id bigint not null,
  "by" text not null,
  "at" text not null,
  what text not null,
  constraint app_creative_history_pkey PRIMARY KEY (id)
);

alter table public.app_creative_history enable row level security;

create table if not exists public.app_creative_job_ads (
  job_id text not null,
  pos integer not null,
  ad_id text not null,
  constraint app_creative_job_ads_pkey PRIMARY KEY (job_id, pos),
  constraint app_creative_job_ads_pos_check CHECK ((pos >= 1))
);

alter table public.app_creative_job_ads enable row level security;

create table if not exists public.app_creative_job_formats (
  job_id text not null,
  pos integer not null,
  format text not null,
  constraint app_creative_job_formats_format_check CHECK ((format = ANY (ARRAY['reel'::text, 'story'::text, 'grid post'::text, 'carousel ad'::text, 'static ad'::text, 'video ad'::text, 'other'::text]))),
  constraint app_creative_job_formats_pkey PRIMARY KEY (job_id, pos),
  constraint app_creative_job_formats_pos_check CHECK ((pos >= 1))
);

alter table public.app_creative_job_formats enable row level security;

create table if not exists public.app_creative_job_links (
  job_id text not null,
  pos integer not null,
  url text not null,
  constraint app_creative_job_links_pkey PRIMARY KEY (job_id, pos),
  constraint app_creative_job_links_pos_check CHECK ((pos >= 1))
);

alter table public.app_creative_job_links enable row level security;

create table if not exists public.app_creative_job_notes (
  job_id text not null,
  pos integer not null,
  "by" text not null,
  "at" text not null,
  note text not null,
  constraint app_creative_job_notes_pkey PRIMARY KEY (job_id, pos),
  constraint app_creative_job_notes_pos_check CHECK ((pos >= 1))
);

alter table public.app_creative_job_notes enable row level security;

create table if not exists public.app_creative_jobs (
  id text not null,
  seq bigint not null,
  week date not null,
  source text not null,
  candidate_id text,
  signal text not null,
  score numeric,
  design text,
  description text default ''::text not null,
  title text,
  cat text,
  format text not null,
  channel text default ''::text not null,
  message text default ''::text not null,
  why text default ''::text not null,
  needs_shoot boolean default false not null,
  status text not null,
  sort_order integer not null,
  due date,
  due_by date,
  item_base text,
  adset_id text,
  adset_name text,
  adset_campaign text,
  ads_at_request_taken boolean default false not null,
  offer_text text,
  dropped boolean default false not null,
  status_by text,
  status_at text,
  shot_at text,
  made_at text,
  posted_at text,
  edited_by text,
  edited_at text,
  added_by text default ''::text not null,
  added_at text not null,
  constraint app_creative_jobs_format_check CHECK ((format = ANY (ARRAY['reel'::text, 'story'::text, 'grid post'::text, 'carousel ad'::text, 'static ad'::text, 'video ad'::text, 'other'::text]))),
  constraint app_creative_jobs_pkey PRIMARY KEY (id),
  constraint app_creative_jobs_seq_key UNIQUE (seq),
  constraint app_creative_jobs_source_check CHECK ((source = ANY (ARRAY['engine'::text, 'creative'::text, 'request'::text, 'editor'::text]))),
  constraint app_creative_jobs_status_check CHECK ((status = ANY (ARRAY['todo'::text, 'shot'::text, 'made'::text, 'posted'::text, 'skipped'::text])))
);

alter table public.app_creative_jobs enable row level security;

create table if not exists public.app_creative_settings (
  id smallint not null,
  brand_notes text default ''::text not null,
  week_jobs integer default 21 not null,
  updated_at text default ''::text not null,
  constraint app_creative_settings_id_check CHECK ((id = 1)),
  constraint app_creative_settings_pkey PRIMARY KEY (id),
  constraint app_creative_settings_week_jobs_check CHECK (((week_jobs >= 3) AND (week_jobs <= 40)))
);

alter table public.app_creative_settings enable row level security;

create table if not exists public.app_creative_weeks (
  week date not null,
  built_at text default ''::text not null,
  built_from text,
  constraint app_creative_weeks_pkey PRIMARY KEY (week)
);

alter table public.app_creative_weeks enable row level security;

create table if not exists public.app_demands (
  id bigint not null,
  shop text not null,
  shop_name text not null,
  what text not null,
  qty integer not null,
  status text not null,
  reason text default ''::text not null,
  created_at text not null,
  updated_at text not null,
  updated_by text default ''::text not null,
  kind text default 'supply'::text not null,
  priority text default 'normal'::text not null,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  constraint app_demands_pkey PRIMARY KEY (id),
  constraint app_demands_qty_check CHECK ((qty > 0)),
  constraint app_demands_status_check CHECK ((status = ANY (ARRAY['requested'::text, 'approved'::text, 'declined'::text, 'on_way'::text, 'received'::text, 'cancelled'::text])))
);

alter table public.app_demands enable row level security;

create table if not exists public.app_desk_items (
  id text not null,
  place text not null,
  kind text not null,
  what text not null,
  owner text default ''::text not null,
  due text default ''::text not null,
  cost integer,
  status text not null,
  "at" timestamp with time zone default now() not null,
  constraint app_desk_items_kind_check CHECK ((kind = ANY (ARRAY['Repair'::text, 'IT fault'::text, 'Admin'::text]))),
  constraint app_desk_items_pkey PRIMARY KEY (id),
  constraint app_desk_items_status_check CHECK ((status = ANY (ARRAY['open'::text, 'done'::text, 'declined'::text])))
);

alter table public.app_desk_items enable row level security;

create table if not exists public.app_dev_requests (
  id text not null,
  title text not null,
  status text default 'new'::text not null,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text,
  constraint app_dev_requests_pkey PRIMARY KEY (id)
);

alter table public.app_dev_requests enable row level security;

create table if not exists public.app_ecom_issues (
  id bigint not null,
  order_ref text not null,
  type text not null,
  note text default ''::text not null,
  "at" text not null,
  "by" text default ''::text not null,
  open boolean default true not null,
  constraint app_ecom_issues_pkey PRIMARY KEY (id),
  constraint app_ecom_issues_type_check CHECK ((type = ANY (ARRAY['late'::text, 'wrong'::text, 'quality'::text, 'size'::text, 'refund'::text, 'rider'::text, 'other'::text])))
);

alter table public.app_ecom_issues enable row level security;

create table if not exists public.app_ecom_outcome_log (
  id bigint not null,
  created_at timestamp with time zone default now() not null,
  order_ref text not null,
  status text not null,
  "at" text not null,
  "by" text not null,
  constraint app_ecom_outcome_log_pkey PRIMARY KEY (id)
);

alter table public.app_ecom_outcome_log enable row level security;

create table if not exists public.app_ecom_outcomes (
  order_ref text not null,
  status text not null,
  "at" text not null,
  "by" text default ''::text not null,
  constraint app_ecom_outcomes_pkey PRIMARY KEY (order_ref),
  constraint app_ecom_outcomes_status_check CHECK ((status = ANY (ARRAY['confirmed'::text, 'no_answer'::text, 'call_back'::text, 'cancel'::text, 'fake'::text])))
);

alter table public.app_ecom_outcomes enable row level security;

create table if not exists public.app_feed_cache (
  "key" text not null,
  payload text not null,
  built_at timestamp with time zone not null,
  version text not null,
  bytes integer default 0 not null,
  constraint app_feed_cache_pkey PRIMARY KEY (key)
);

alter table public.app_feed_cache enable row level security;

create table if not exists public.app_finance_inputs (
  month text not null,
  input_gst numeric,
  adjustment numeric,
  note text default ''::text not null,
  updated_at timestamp with time zone default now() not null,
  constraint app_finance_inputs_month_check CHECK ((month ~ '^\d{4}-\d{2}$'::text)),
  constraint app_finance_inputs_pkey PRIMARY KEY (month)
);

alter table public.app_finance_inputs enable row level security;

create table if not exists public.app_followups (
  id text not null,
  status text default 'open'::text not null,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text,
  constraint app_followups_pkey PRIMARY KEY (id)
);

alter table public.app_followups enable row level security;

create table if not exists public.app_giftkarte_settlements (
  id text not null,
  period text default ''::text not null,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text,
  constraint app_giftkarte_settlements_pkey PRIMARY KEY (id)
);

alter table public.app_giftkarte_settlements enable row level security;

create table if not exists public.app_hr_bank (
  period text not null,
  employee_id text not null,
  bank_name text default ''::text not null,
  bank_account text default ''::text not null,
  bank_acc_title text default ''::text not null,
  imported_at timestamp with time zone default now() not null,
  constraint app_hr_bank_pkey PRIMARY KEY (period, employee_id)
);

alter table public.app_hr_bank enable row level security;

create table if not exists public.app_hr_bank_reveals (
  id bigint default nextval('app_hr_bank_reveals_id_seq'::regclass) not null,
  revealed_at timestamp with time zone default now() not null,
  revealed_by text not null,
  revealed_by_name text default ''::text not null,
  period text not null,
  employee_id text not null,
  employee_name text default ''::text not null,
  constraint app_hr_bank_reveals_pkey PRIMARY KEY (id)
);

alter table public.app_hr_bank_reveals enable row level security;

create table if not exists public.app_hr_payroll (
  period text not null,
  doc jsonb not null,
  source text default ''::text not null,
  imported_at timestamp with time zone default now() not null,
  imported_by text,
  constraint app_hr_payroll_pkey PRIMARY KEY (period)
);

alter table public.app_hr_payroll enable row level security;

create table if not exists public.app_influencer_posts (
  id bigint not null,
  influencer_id bigint not null,
  post_date date not null,
  format text not null,
  content_url text,
  topic text,
  likes integer default 0 not null,
  comments integer default 0 not null,
  saves integer default 0 not null,
  shares integer default 0 not null,
  estimated_reach integer,
  notes text,
  created_at timestamp with time zone default now() not null,
  created_by text default ''::text not null,
  constraint app_influencer_posts_comments_check CHECK ((comments >= 0)),
  constraint app_influencer_posts_estimated_reach_check CHECK (((estimated_reach IS NULL) OR (estimated_reach > 0))),
  constraint app_influencer_posts_format_check CHECK ((format = ANY (ARRAY['still'::text, 'reel'::text, 'video'::text, 'story'::text, 'carousel'::text]))),
  constraint app_influencer_posts_likes_check CHECK ((likes >= 0)),
  constraint app_influencer_posts_pkey PRIMARY KEY (id),
  constraint app_influencer_posts_saves_check CHECK ((saves >= 0)),
  constraint app_influencer_posts_shares_check CHECK ((shares >= 0))
);

alter table public.app_influencer_posts enable row level security;

create table if not exists public.app_influencers (
  id bigint not null,
  name text not null,
  handle text,
  type text not null,
  niche text,
  city text,
  followers integer,
  fee_pkr integer,
  notes text,
  active boolean default true not null,
  created_at timestamp with time zone default now() not null,
  created_by text default ''::text not null,
  updated_at timestamp with time zone,
  updated_by text,
  constraint app_influencers_fee_pkr_check CHECK (((fee_pkr IS NULL) OR (fee_pkr > 0))),
  constraint app_influencers_followers_check CHECK (((followers IS NULL) OR (followers > 0))),
  constraint app_influencers_pkey PRIMARY KEY (id),
  constraint app_influencers_type_check CHECK ((type = ANY (ARRAY['human'::text, 'ai_persona'::text])))
);

alter table public.app_influencers enable row level security;

create table if not exists public.app_looks (
  id text not null,
  title text not null,
  pieces text default ''::text not null,
  note text default ''::text not null,
  status text not null,
  "at" timestamp with time zone default now() not null,
  constraint app_looks_pkey PRIMARY KEY (id),
  constraint app_looks_status_check CHECK ((status = ANY (ARRAY['planned'::text, 'shot'::text, 'posted'::text])))
);

alter table public.app_looks enable row level security;

create table if not exists public.app_messages (
  id text not null,
  to_number text default ''::text not null,
  name text default ''::text not null,
  last4 text default ''::text not null,
  text text default ''::text not null,
  "at" text not null,
  direction text not null,
  flag text default ''::text not null,
  constraint app_messages_direction_check CHECK ((direction = ANY (ARRAY['in'::text, 'out'::text]))),
  constraint app_messages_flag_check CHECK ((flag = ANY (ARRAY[''::text, 'follow'::text, 'done'::text]))),
  constraint app_messages_pkey PRIMARY KEY (id)
);

alter table public.app_messages enable row level security;

create table if not exists public.app_morning_briefs (
  brief_date date not null,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text,
  constraint app_morning_briefs_pkey PRIMARY KEY (brief_date)
);

alter table public.app_morning_briefs enable row level security;

create table if not exists public.app_outlet_targets (
  month text not null,
  shop_code text not null,
  target numeric not null,
  set_at text not null,
  set_by text default ''::text not null,
  constraint app_outlet_targets_month_check CHECK ((month ~ '^\d{4}-\d{2}$'::text)),
  constraint app_outlet_targets_pkey PRIMARY KEY (month, shop_code),
  constraint app_outlet_targets_target_check CHECK ((target > (0)::numeric))
);

alter table public.app_outlet_targets enable row level security;

create table if not exists public.app_petty_cash (
  id text not null,
  entry_date date,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text,
  constraint app_petty_cash_pkey PRIMARY KEY (id)
);

alter table public.app_petty_cash enable row level security;

create table if not exists public.app_photo_files (
  id text not null,
  walk_id text not null,
  shop_code text default ''::text not null,
  station text default ''::text not null,
  content_type text default 'image/jpeg'::text not null,
  bytes integer not null,
  sha256 text default ''::text not null,
  data bytea not null,
  created_at timestamp with time zone default now() not null,
  created_by text,
  constraint app_photo_files_pkey PRIMARY KEY (id)
);

alter table public.app_photo_files enable row level security;

create table if not exists public.app_photo_walk_defects (
  id text not null,
  shop_code text default ''::text not null,
  status text default 'open'::text not null,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text,
  constraint app_photo_walk_defects_pkey PRIMARY KEY (id)
);

alter table public.app_photo_walk_defects enable row level security;

create table if not exists public.app_photo_walk_digests (
  id text not null,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text,
  constraint app_photo_walk_digests_pkey PRIMARY KEY (id)
);

alter table public.app_photo_walk_digests enable row level security;

create table if not exists public.app_photo_walk_pins (
  id text not null,
  shop_code text default ''::text not null,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text,
  constraint app_photo_walk_pins_pkey PRIMARY KEY (id)
);

alter table public.app_photo_walk_pins enable row level security;

create table if not exists public.app_photo_walks (
  id text not null,
  shop_code text default ''::text not null,
  walk_date date not null,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text,
  constraint app_photo_walks_pkey PRIMARY KEY (id)
);

alter table public.app_photo_walks enable row level security;

create table if not exists public.app_po_decisions (
  kind text not null,
  po text not null,
  status text not null,
  note text default ''::text not null,
  "by" text default ''::text not null,
  "at" text not null,
  constraint app_po_decisions_kind_check CHECK ((kind = ANY (ARRAY['fabric'::text, 'trims'::text]))),
  constraint app_po_decisions_pkey PRIMARY KEY (kind, po),
  constraint app_po_decisions_status_check CHECK ((status = ANY (ARRAY['approved'::text, 'rejected'::text, 'on_hold'::text])))
);

alter table public.app_po_decisions enable row level security;

create table if not exists public.app_policy_changes (
  id text not null,
  policy_id text not null,
  change text not null,
  proposed_by_email text default ''::text not null,
  proposed_at timestamp with time zone default now() not null,
  status text not null,
  ai_review text,
  decision text,
  decided_by text,
  decided_at timestamp with time zone,
  constraint app_policy_changes_change_check CHECK ((char_length(change) <= 4000)),
  constraint app_policy_changes_decision_check CHECK ((decision = ANY (ARRAY['approved'::text, 'rejected'::text]))),
  constraint app_policy_changes_pkey PRIMARY KEY (id),
  constraint app_policy_changes_status_check CHECK ((status = 'pending_ai_review'::text))
);

alter table public.app_policy_changes enable row level security;

create table if not exists public.app_policy_edits (
  id text not null,
  rule text not null,
  "at" timestamp with time zone default now() not null,
  constraint app_policy_edits_id_check CHECK ((id ~ '^[A-Z0-9-]{3,24}$'::text)),
  constraint app_policy_edits_pkey PRIMARY KEY (id),
  constraint app_policy_edits_rule_check CHECK ((char_length(rule) <= 800))
);

alter table public.app_policy_edits enable row level security;

create table if not exists public.app_postex_detail (
  cn text not null,
  kind text not null,
  read_at bigint not null,
  st text,
  doc jsonb not null,
  constraint app_postex_detail_kind_check CHECK ((kind = ANY (ARRAY['hist'::text, 'pay'::text]))),
  constraint app_postex_detail_pkey PRIMARY KEY (cn, kind)
);

alter table public.app_postex_detail enable row level security;

create table if not exists public.app_publish_log (
  id bigint not null,
  "at" timestamp with time zone default now() not null,
  kind text not null,
  "by" text default ''::text not null,
  batch_id bigint,
  product_id text,
  handle text,
  title text,
  ok_count integer,
  failed_count integer,
  central_units integer,
  constraint app_publish_log_kind_check CHECK ((kind = ANY (ARRAY['uploader_drafts'::text, 'uploader_publish'::text, 'catalog_publish'::text]))),
  constraint app_publish_log_pkey PRIMARY KEY (id)
);

alter table public.app_publish_log enable row level security;

create table if not exists public.app_questions (
  id text not null,
  status text default 'open'::text not null,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text,
  constraint app_questions_pkey PRIMARY KEY (id)
);

alter table public.app_questions enable row level security;

create table if not exists public.app_recordings (
  id text not null,
  period text default ''::text not null,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text,
  constraint app_recordings_pkey PRIMARY KEY (id)
);

alter table public.app_recordings enable row level security;

create table if not exists public.app_reminders (
  id text not null,
  due_at timestamp with time zone,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text,
  constraint app_reminders_pkey PRIMARY KEY (id)
);

alter table public.app_reminders enable row level security;

create table if not exists public.app_rm_pay (
  id text not null,
  person text default ''::text not null,
  month text default ''::text not null,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text,
  constraint app_rm_pay_pkey PRIMARY KEY (id)
);

alter table public.app_rm_pay enable row level security;

create table if not exists public.app_roster_months (
  month text not null,
  doc jsonb not null,
  updated_at timestamp with time zone default now() not null,
  constraint app_roster_months_pkey PRIMARY KEY (month)
);

alter table public.app_roster_months enable row level security;

create table if not exists public.app_self_audit_docs (
  "key" text not null,
  shop text not null,
  month text,
  doc jsonb not null,
  updated_at timestamp with time zone default now() not null,
  constraint app_self_audit_docs_pkey PRIMARY KEY (key)
);

alter table public.app_self_audit_docs enable row level security;

create table if not exists public.app_shop_cash_entries (
  id text not null,
  store text not null,
  type text not null,
  entry_date text default ''::text not null,
  doc jsonb not null,
  created_at timestamp with time zone default now() not null,
  constraint app_shop_cash_entries_pkey PRIMARY KEY (id)
);

alter table public.app_shop_cash_entries enable row level security;

create table if not exists public.app_shop_requests (
  id text not null,
  store_code text default ''::text not null,
  status text default 'new'::text not null,
  doc jsonb not null,
  updated_at timestamp with time zone default now() not null,
  constraint app_shop_requests_pkey PRIMARY KEY (id)
);

alter table public.app_shop_requests enable row level security;

create table if not exists public.app_sms_sends (
  id text not null,
  sent_at timestamp with time zone,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text,
  constraint app_sms_sends_pkey PRIMARY KEY (id)
);

alter table public.app_sms_sends enable row level security;

create table if not exists public.app_spend_items (
  id bigint not null,
  platform text not null,
  category text not null,
  amount numeric,
  currency text not null,
  billing_cycle text not null,
  card_label text,
  status text not null,
  next_charge_date date,
  notes text,
  entered_by text default ''::text not null,
  entered_at timestamp with time zone default now() not null,
  updated_by text,
  updated_at timestamp with time zone,
  constraint app_spend_items_amount_check CHECK (((amount IS NULL) OR (amount >= (0)::numeric))),
  constraint app_spend_items_billing_cycle_check CHECK ((billing_cycle = ANY (ARRAY['monthly'::text, 'annual'::text, 'usage'::text, 'one_time'::text]))),
  constraint app_spend_items_category_check CHECK ((category = ANY (ARRAY['ad_spend'::text, 'subscription'::text, 'usage'::text, 'fees'::text, 'one_time'::text]))),
  constraint app_spend_items_currency_check CHECK ((currency = ANY (ARRAY['USD'::text, 'PKR'::text]))),
  constraint app_spend_items_pkey PRIMARY KEY (id),
  constraint app_spend_items_status_check CHECK ((status = ANY (ARRAY['active'::text, 'upcoming'::text, 'forecast'::text, 'cancelled'::text])))
);

alter table public.app_spend_items enable row level security;

create table if not exists public.app_stockout_memory (
  id text not null,
  shop_code text default ''::text not null,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text,
  constraint app_stockout_memory_pkey PRIMARY KEY (id)
);

alter table public.app_stockout_memory enable row level security;

create table if not exists public.app_store_space (
  shop_code text not null,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text,
  constraint app_store_space_pkey PRIMARY KEY (shop_code)
);

alter table public.app_store_space enable row level security;

create table if not exists public.app_studio_clips (
  id text not null,
  project_id text not null,
  frame_id text not null,
  take_path text not null,
  provider text not null,
  model text not null,
  request_id text default ''::text not null,
  status_url text default ''::text not null,
  status text default 'queued'::text not null,
  error text default ''::text not null,
  path text default ''::text not null,
  prompt text default ''::text not null,
  movement text default ''::text not null,
  camera text default ''::text not null,
  seconds integer default 5 not null,
  resolution text default '720p'::text not null,
  cost_usd numeric(8,3) default 0 not null,
  created_by text not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  constraint app_studio_clips_pkey PRIMARY KEY (id)
);

alter table public.app_studio_clips enable row level security;

create table if not exists public.app_studio_frames (
  id text not null,
  project_id text not null,
  position integer default 0 not null,
  ref_path text not null,
  width integer default 0 not null,
  height integer default 0 not null,
  model_id text,
  outfit_url text default ''::text not null,
  outfit_title text default ''::text not null,
  direction text default ''::text not null,
  background text default ''::text not null,
  chosen_take text,
  created_by text not null,
  created_at timestamp with time zone default now() not null,
  constraint app_studio_frames_pkey PRIMARY KEY (id)
);

alter table public.app_studio_frames enable row level security;

create table if not exists public.app_studio_generations (
  id bigint not null,
  "at" timestamp with time zone default now() not null,
  by_email text not null,
  kind text not null,
  quality text default 'fast'::text not null,
  constraint app_studio_generations_pkey PRIMARY KEY (id)
);

alter table public.app_studio_generations enable row level security;

create table if not exists public.app_studio_models (
  id text not null,
  name text not null,
  description text default ''::text not null,
  images jsonb default '[]'::jsonb not null,
  archived boolean default false not null,
  created_by text not null,
  created_at timestamp with time zone default now() not null,
  constraint app_studio_models_pkey PRIMARY KEY (id)
);

alter table public.app_studio_models enable row level security;

create table if not exists public.app_studio_projects (
  id text not null,
  title text not null,
  note text default ''::text not null,
  archived boolean default false not null,
  created_by text not null,
  created_at timestamp with time zone default now() not null,
  constraint app_studio_projects_pkey PRIMARY KEY (id)
);

alter table public.app_studio_projects enable row level security;

create table if not exists public.app_studio_takes (
  id text not null,
  frame_id text not null,
  path text not null,
  model_name text default ''::text not null,
  outfit_title text default ''::text not null,
  quality text default 'fast'::text not null,
  created_by text not null,
  created_at timestamp with time zone default now() not null,
  constraint app_studio_takes_pkey PRIMARY KEY (id)
);

alter table public.app_studio_takes enable row level security;

create table if not exists public.app_tasks (
  id text not null,
  title text not null,
  team text not null,
  owner text default ''::text not null,
  due text default ''::text not null,
  priority text not null,
  status text not null,
  "at" timestamp with time zone default now() not null,
  constraint app_tasks_pkey PRIMARY KEY (id),
  constraint app_tasks_priority_check CHECK ((priority = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text]))),
  constraint app_tasks_status_check CHECK ((status = ANY (ARRAY['todo'::text, 'doing'::text, 'blocked'::text, 'done'::text]))),
  constraint app_tasks_team_check CHECK ((team = ANY (ARRAY['general'::text, 'retail'::text, 'warehouse'::text, 'planning'::text, 'ecom'::text, 'finance'::text, 'marketing'::text, 'hr'::text])))
);

alter table public.app_tasks enable row level security;

create table if not exists public.app_transport_bills (
  id text not null,
  bill_date date,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text,
  constraint app_transport_bills_pkey PRIMARY KEY (id)
);

alter table public.app_transport_bills enable row level security;

create table if not exists public.app_transport_trips (
  id integer not null,
  doc jsonb not null,
  created_at timestamp with time zone default now() not null,
  constraint app_transport_trips_pkey PRIMARY KEY (id)
);

alter table public.app_transport_trips enable row level security;

create table if not exists public.app_treasury (
  id text not null,
  period text default ''::text not null,
  doc jsonb default '{}'::jsonb not null,
  version integer default 1 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text,
  constraint app_treasury_pkey PRIMARY KEY (id)
);

alter table public.app_treasury enable row level security;

create table if not exists public.app_upload_batches (
  id bigint not null,
  label text default ''::text not null,
  "by" text not null,
  "at" text not null,
  status text not null,
  stock_at text,
  drafted_at text,
  drafted_by text,
  approval_by text,
  approval_at text,
  constraint app_upload_batches_pkey PRIMARY KEY (id),
  constraint app_upload_batches_status_check CHECK ((status = ANY (ARRAY['checked'::text, 'drafts'::text, 'live'::text])))
);

alter table public.app_upload_batches enable row level security;

create table if not exists public.app_upload_product_sizes (
  product_id bigint not null,
  position integer not null,
  size text not null,
  barcode text not null,
  constraint app_upload_product_sizes_pkey PRIMARY KEY (product_id, "position"),
  constraint app_upload_product_sizes_position_check CHECK (("position" >= 0))
);

alter table public.app_upload_product_sizes enable row level security;

create table if not exists public.app_upload_products (
  id bigint not null,
  batch_id bigint not null,
  position integer not null,
  "key" text not null,
  design text default ''::text not null,
  colour text default ''::text not null,
  title text default ''::text not null,
  product_type text default ''::text not null,
  price numeric,
  compare_at numeric,
  tags text[] default '{}'::text[] not null,
  fabric text default ''::text not null,
  factory boolean default false not null,
  description_in text default ''::text not null,
  on_hand numeric default 0 not null,
  gtech_name text default ''::text not null,
  rule_block text[] default '{}'::text[] not null,
  rule_approve text[] default '{}'::text[] not null,
  rule_warn text[] default '{}'::text[] not null,
  ai_verdict text,
  ai_reasons text[],
  ai_fix text,
  ai_description text,
  ai_seo_description text,
  status text not null,
  shopify_id text,
  handle text,
  note text,
  live_at text,
  error text,
  constraint app_upload_products_ai_verdict_check CHECK ((ai_verdict = ANY (ARRAY['pass'::text, 'fix'::text, 'block'::text, 'unavailable'::text]))),
  constraint app_upload_products_batch_id_position_key UNIQUE (batch_id, "position"),
  constraint app_upload_products_pkey PRIMARY KEY (id),
  constraint app_upload_products_position_check CHECK (("position" >= 0)),
  constraint app_upload_products_status_check CHECK ((status = ANY (ARRAY['ready'::text, 'blocked'::text, 'draft'::text, 'live'::text, 'failed'::text])))
);

alter table public.app_upload_products enable row level security;

create table if not exists public.app_users (
  email text not null,
  full_name text default ''::text not null,
  role text not null,
  shop_code text default ''::text not null,
  active boolean default true not null,
  updated_by text,
  updated_at timestamp with time zone default now() not null,
  territory text,
  department text,
  constraint app_users_pkey PRIMARY KEY (email),
  constraint app_users_territory_check CHECK (((territory IS NULL) OR (territory = ANY (ARRAY['south'::text, 'central'::text]))))
);

alter table public.app_users enable row level security;

create table if not exists public.login_attempts (
  id bigint not null,
  "key" text not null,
  "at" timestamp with time zone default now() not null,
  constraint login_attempts_pkey PRIMARY KEY (id)
);

alter table public.login_attempts enable row level security;

create table if not exists public.login_sessions (
  id uuid default gen_random_uuid() not null,
  email text not null,
  method text default 'code'::text not null,
  signed_in_at timestamp with time zone default now() not null,
  last_seen_at timestamp with time zone default now() not null,
  signed_out_at timestamp with time zone,
  ip text,
  user_agent text,
  constraint login_sessions_pkey PRIMARY KEY (id)
);

alter table public.login_sessions enable row level security;

create table if not exists public.staff_attendance (
  id bigint not null,
  "at" timestamp with time zone default now() not null,
  day date not null,
  email text not null,
  employee_id text,
  kind text not null,
  place text not null,
  place_name text,
  dist_m integer,
  lat double precision,
  lng double precision,
  acc double precision,
  ip text,
  user_agent text,
  constraint staff_attendance_kind_check CHECK ((kind = ANY (ARRAY['in'::text, 'out'::text]))),
  constraint staff_attendance_pkey PRIMARY KEY (id)
);

alter table public.staff_attendance enable row level security;

create table if not exists public.user_events (
  id bigint not null,
  "at" timestamp with time zone default now() not null,
  email text not null,
  sid uuid,
  kind text not null,
  path text,
  detail text,
  ip text,
  user_agent text,
  constraint user_events_pkey PRIMARY KEY (id)
);

alter table public.user_events enable row level security;


-- Foreign keys (each one is skipped if it already exists, so running this file on a database that has them is harmless)

do $$ begin alter table public.app_bank_lines add constraint app_bank_lines_account_id_fkey FOREIGN KEY (account_id) REFERENCES app_bank_accounts(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;

do $$ begin alter table public.app_card_rows add constraint app_card_rows_upload_id_fkey FOREIGN KEY (upload_id) REFERENCES app_card_uploads(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;

do $$ begin alter table public.app_creative_job_ads add constraint app_creative_job_ads_job_id_fkey FOREIGN KEY (job_id) REFERENCES app_creative_jobs(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;

do $$ begin alter table public.app_creative_job_formats add constraint app_creative_job_formats_job_id_fkey FOREIGN KEY (job_id) REFERENCES app_creative_jobs(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;

do $$ begin alter table public.app_creative_job_links add constraint app_creative_job_links_job_id_fkey FOREIGN KEY (job_id) REFERENCES app_creative_jobs(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;

do $$ begin alter table public.app_creative_job_notes add constraint app_creative_job_notes_job_id_fkey FOREIGN KEY (job_id) REFERENCES app_creative_jobs(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;

do $$ begin alter table public.app_creative_jobs add constraint app_creative_jobs_week_fkey FOREIGN KEY (week) REFERENCES app_creative_weeks(week) ON DELETE CASCADE; exception when duplicate_object then null; end $$;

do $$ begin alter table public.app_influencer_posts add constraint app_influencer_posts_influencer_id_fkey FOREIGN KEY (influencer_id) REFERENCES app_influencers(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;

do $$ begin alter table public.app_photo_files add constraint app_photo_files_walk_id_fkey FOREIGN KEY (walk_id) REFERENCES app_photo_walks(id); exception when duplicate_object then null; end $$;

do $$ begin alter table public.app_studio_clips add constraint app_studio_clips_frame_id_fkey FOREIGN KEY (frame_id) REFERENCES app_studio_frames(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;

do $$ begin alter table public.app_studio_clips add constraint app_studio_clips_project_id_fkey FOREIGN KEY (project_id) REFERENCES app_studio_projects(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;

do $$ begin alter table public.app_studio_frames add constraint app_studio_frames_project_id_fkey FOREIGN KEY (project_id) REFERENCES app_studio_projects(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;

do $$ begin alter table public.app_studio_takes add constraint app_studio_takes_frame_id_fkey FOREIGN KEY (frame_id) REFERENCES app_studio_frames(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;

do $$ begin alter table public.app_upload_product_sizes add constraint app_upload_product_sizes_product_id_fkey FOREIGN KEY (product_id) REFERENCES app_upload_products(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;

do $$ begin alter table public.app_upload_products add constraint app_upload_products_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES app_upload_batches(id) ON DELETE CASCADE; exception when duplicate_object then null; end $$;
