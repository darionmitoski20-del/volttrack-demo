-- "Garage" is now called "Storage" in the app. Tables, bucket and functions keep their old names.
-- Only one visible text in the database used the word: a sample chat message of the demo.
do $$
declare r record;
begin
  for r in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prokind = 'f'
      and p.prosrc like '%connectors from the garage, I will log it.%'
  loop
    execute replace(pg_get_functiondef(r.oid), 'connectors from the garage, I will log it.', 'connectors from storage, I will log it.');
  end loop;
end $$;

update public.chat_messages
   set content = replace(content, 'connectors from the garage, I will log it.', 'connectors from storage, I will log it.')
 where content like '%connectors from the garage, I will log it.%';

-- check: both numbers must be 0
select (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname in ('public', 'private') and p.prosrc ilike '%from the garage%') as functions_left,
       (select count(*) from public.chat_messages where content ilike '%from the garage%') as messages_left;
