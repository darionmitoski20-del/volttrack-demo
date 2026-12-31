-- 0083: Pipe Bender was removed from the app; its on/off switch goes too.
alter table public.companies drop column if exists bender_enabled;
