-- 0CUONG SCORING SYSTEM — Migration 0012: authoritative session scoring capability
-- The UI previously inferred permission from partial session-member data and could
-- enable the submit control for an Admin/Teacher who could read a class but was not
-- the class owner/teacher and was not an eligible session evaluator. This predicate
-- mirrors the server-side submit eligibility check without exposing role data.

begin;

create or replace function public.can_submit_session_ballot(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select
    public.is_active_user()
    and exists (
      select 1
      from public.scoring_sessions s
      where s.id = p_session_id
        and s.status = 'OPEN'
        and (
          public.can_manage_class(s.class_id)
          or exists (
            select 1
            from public.session_members sm
            join public.profiles p on p.id = sm.user_id
            where sm.session_id = s.id
              and sm.user_id = auth.uid()
              and sm.is_active = true
              and sm.role in ('TEACHER', 'JUDGE')
              and p.is_active = true
          )
        )
    );
$$;

revoke all on function public.can_submit_session_ballot(uuid) from public, anon;
grant execute on function public.can_submit_session_ballot(uuid) to authenticated;

commit;
