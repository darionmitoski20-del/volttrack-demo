-- ============================================================================
-- VoltTrack — 0043 owner can turn the Bids feature on or off
--
-- Off hides Bids from the menu, the dashboard and the /app/bids pages.
-- Existing bids are kept; turning it back on shows them again.
-- ============================================================================

alter table public.companies
  add column if not exists bids_enabled boolean not null default true;
