-- Bids comes with the Business plan. The demo shows the Pro plan, so it has no bids.
create or replace function public.demo_reset() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.demo_reset_seeded();
  perform public.demo_fill();
  delete from job_sites where company_id = public.demo_company_id() and status = 'bid';  -- the bids go with them
  delete from bids where company_id = public.demo_company_id();
  delete from notifications where company_id = public.demo_company_id();
end $$;
revoke all on function public.demo_reset() from public, anon, authenticated;

-- the demo that is open right now
delete from job_sites where company_id = public.demo_company_id() and status = 'bid';
delete from bids where company_id = public.demo_company_id();
