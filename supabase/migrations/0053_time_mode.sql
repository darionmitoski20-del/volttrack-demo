-- How the crew records hours: 'clock' = Clock in / Clock out (with location), 'manual' = "Add today's hours". One or the other.
alter table public.companies add column if not exists time_mode text not null default 'clock' check (time_mode in ('clock', 'manual'));
