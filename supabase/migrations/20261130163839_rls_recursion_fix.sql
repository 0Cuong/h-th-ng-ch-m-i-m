-- 0CUONG SCORING SYSTEM — Migration 0008: break recursive RLS session helper chain
-- Root cause: is_session_member() used to call can_manage_session(), which reads
-- scoring_sessions. sessions_select also called is_session_member(), causing
-- scoring_sessions -> is_session_member -> can_manage_session -> scoring_sessions.
-- Keep membership and management as separate predicates and compose them in policies.

begin;

-- This predicate answers only "is the current active user assigned to this session?"
-- It must not query scoring_sessions or call can_manage_session.
create or replace function public.is_session_member(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    public.is_active_user()
    and exists (
      select 1
      from public.session_members sm
      join public.profiles p on p.id = sm.user_id
      where sm.session_id = p_session_id
        and sm.user_id = auth.uid()
        and sm.is_active = true
        and p.is_active = true
    );
$$;

revoke all on function public.is_session_member(uuid) from public, anon;
grant execute on function public.is_session_member(uuid) to authenticated;

-- Session listing must not call can_manage_session from inside its own RLS
-- predicate. Class managers are checked directly via is_class_member(class_id).
drop policy if exists sessions_select on public.scoring_sessions;
create policy sessions_select on public.scoring_sessions
  for select to authenticated
  using (
    public.is_active_user()
    and (
      public.is_session_member(id)
      or public.is_class_member(class_id)
      or (
        status = 'PUBLISHED'
        and exists (
          select 1
          from public.session_settings ss
          where ss.session_id = scoring_sessions.id
            and ss.allow_public_results = true
        )
      )
    )
  );

-- Managers retain roster access independently of being a session evaluator.
drop policy if exists session_members_select on public.session_members;
create policy session_members_select on public.session_members
  for select to authenticated
  using (
    public.is_active_user()
    and (
      public.is_session_member(session_id)
      or public.can_manage_session(session_id)
    )
  );

-- Keep global templates available while allowing managers to read templates
-- scoped to the sessions they manage.
drop policy if exists comment_templates_select on public.comment_templates;
create policy comment_templates_select on public.comment_templates
  for select to authenticated
  using (
    public.is_active_user()
    and (
      session_id is null
      or public.is_session_member(session_id)
      or public.can_manage_session(session_id)
    )
  );

commit;
