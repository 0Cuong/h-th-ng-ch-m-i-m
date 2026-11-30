-- 0CUONG SCORING SYSTEM — Migration 0013: publish session membership changes
-- The scoring UI obtains eligibility from can_submit_session_ballot(). Keep its
-- cache in sync when a user is assigned, removed, activated, or has their role changed.

begin;

do $publication$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1
       from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'session_members'
     )
  then
    alter publication supabase_realtime add table public.session_members;
  end if;
end
$publication$;

commit;
