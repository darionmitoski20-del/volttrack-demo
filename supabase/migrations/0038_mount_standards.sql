-- ============================================================================
-- VoltTrack — 0038 company mounting-height standards
--
-- Plan Reader reads mounting heights from the legend and notes. When a plan
-- does not give one (e.g. data outlets), the owner sets the company standard
-- once; it is used on every plan. Key = device name in lower case
-- (letters and digits only), value = the height text, e.g. "18\" AFF".
-- Owners already may update companies (companies_update policy).
-- ============================================================================

alter table public.companies add column if not exists mount_standards jsonb not null default '{}'::jsonb;
