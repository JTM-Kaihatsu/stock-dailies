-- Operational record of the daily sweep, so "did it work, and what happened
-- to the email" can be answered from the database instead of Render's log
-- text. Added after a 9-day outage (an invalid Anthropic key failed every
-- capture, Nov 20-28) went unnoticed, and after emails silently never
-- arrived because the server had no sender configured.

-- One row per sweep day (same America/New_York date scheduler_runs claims):
-- how many tickers were attempted, how many succeeded, and why the rest
-- failed. `alert_*` records whether a failure alert email was sent.
create table if not exists sweep_results (
  run_date date primary key,
  started_at timestamptz not null,
  finished_at timestamptz not null default now(),
  tickers_total integer not null,
  tickers_ok integer not null,
  -- [{ticker, stage, reason, error}], one per failed ticker.
  failures jsonb not null default '[]'::jsonb,
  alert_sent boolean not null default false,
  alert_note text
);

-- One row per digest decision for a user: a daily-sweep evaluation or a
-- manual "send me a test email". `outcome` is one of: sent, failed (see
-- `error`), no-events (nothing newly BUY/SELL), no-email (no address on the
-- account), not-configured (sender/API key missing on the server).
create table if not exists notification_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  run_date date,
  user_id uuid not null,
  kind text not null default 'daily' check (kind in ('daily', 'test')),
  outcome text not null,
  events integer not null default 0,
  tickers text[] not null default '{}',
  error text
);

create index if not exists notification_log_user_created_idx on notification_log (user_id, created_at desc);

alter table sweep_results enable row level security;
alter table notification_log enable row level security;
grant select, insert, update on sweep_results to service_role;
grant select, insert on notification_log to service_role;
grant usage, select on all sequences in schema public to service_role;
