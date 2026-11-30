-- 0CUONG SCORING SYSTEM — Migration 0010: remove cross-table RLS recursion
-- RLS policies must not query scoring_sessions/session_settings recursively.
-- Read-only SECURITY DEFINER predicates centralize those checks with row_security
-- disabled (the migration/function owner must have BYPASSRLS).

begin;

create or replace function public.is_class_member_of_session(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select exists (
    select 1
    from public.scoring_sessions s
    where s.id = p_session_id
      and public.is_class_member(s.class_id)
  );
$$;

create or replace function public.is_session_published(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select exists (
    select 1 from public.scoring_sessions s
    where s.id = p_session_id and s.status = 'PUBLISHED'
  );
$$;

create or replace function public.can_view_live_session_results(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select exists (
    select 1
    from public.scoring_sessions s
    join public.session_settings ss on ss.session_id = s.id
    where s.id = p_session_id
      and s.status = 'OPEN'
      and ss.show_live_results = true
  );
$$;

create or replace function public.can_view_public_session_results(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select exists (
    select 1
    from public.scoring_sessions s
    join public.session_settings ss on ss.session_id = s.id
    where s.id = p_session_id
      and s.status = 'PUBLISHED'
      and ss.allow_public_results = true
  );
$$;

create or replace function public.class_has_public_published_results(p_class_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select exists (
    select 1
    from public.scoring_sessions s
    join public.session_settings ss on ss.session_id = s.id
    where s.class_id = p_class_id
      and s.status = 'PUBLISHED'
      and ss.allow_public_results = true
  );
$$;

revoke all on function public.is_class_member_of_session(uuid) from public, anon;
revoke all on function public.is_session_published(uuid) from public, anon;
revoke all on function public.can_view_live_session_results(uuid) from public, anon;
revoke all on function public.can_view_public_session_results(uuid) from public, anon;
revoke all on function public.class_has_public_published_results(uuid) from public, anon;

grant execute on function public.is_class_member_of_session(uuid) to authenticated;
grant execute on function public.is_session_published(uuid) to authenticated;
grant execute on function public.can_view_live_session_results(uuid) to authenticated;
grant execute on function public.can_view_public_session_results(uuid) to authenticated;
grant execute on function public.class_has_public_published_results(uuid) to authenticated;

-- Classes/groups visible to class members or when published results are public.
drop policy if exists groups_select on public.groups;
create policy groups_select on public.groups
  for select to authenticated
  using (
    public.is_active_user()
    and (
      public.is_class_member(class_id)
      or public.class_has_public_published_results(class_id)
    )
  );

-- Sessions: member, class member, or explicitly public published session.
drop policy if exists sessions_select on public.scoring_sessions;
create policy sessions_select on public.scoring_sessions
  for select to authenticated
  using (
    public.is_active_user()
    and (
      public.is_session_member(id)
      or public.is_class_member(class_id)
      or public.can_view_public_session_results(id)
    )
  );

-- Session settings: assigned member, any member of the owning class, or public.
drop policy if exists session_settings_select on public.session_settings;
create policy session_settings_select on public.session_settings
  for select to authenticated
  using (
    public.is_active_user()
    and (
      public.is_session_member(session_id)
      or public.is_class_member_of_session(session_id)
      or public.can_view_public_session_results(session_id)
    )
  );

-- Rubric: same audience as session/settings; no inline subquery to sessions.
drop policy if exists rubric_select on public.rubric_criteria;
create policy rubric_select on public.rubric_criteria
  for select to authenticated
  using (
    public.is_active_user()
    and (
      public.is_session_member(session_id)
      or public.is_class_member_of_session(session_id)
      or public.can_view_public_session_results(session_id)
    )
  );

-- Ballots: evaluator, manager, assigned evaluator allowed to view results, or public published.
drop policy if exists ballots_select on public.ballots;
create policy ballots_select on public.ballots
  for select to authenticated
  using (
    public.is_active_user()
    and voided_at is null
    and (
      evaluator_id = auth.uid()
      or public.can_manage_session(session_id)
      or (
        public.is_session_member(session_id)
        and (
          public.can_view_live_session_results(session_id)
          or public.is_session_published(session_id)
        )
      )
      or public.can_view_public_session_results(session_id)
    )
  );

-- Score rows inherit the same visibility from their parent ballot without
-- embedding another SELECT against scoring_sessions/session_settings.
drop policy if exists ballot_scores_select on public.ballot_scores;
create policy ballot_scores_select on public.ballot_scores
  for select to authenticated
  using (
    public.is_active_user()
    and exists (
      select 1
      from public.ballots b
      where b.id = ballot_scores.ballot_id
        and b.voided_at is null
        and (
          b.evaluator_id = auth.uid()
          or public.can_manage_session(b.session_id)
          or (
            public.is_session_member(b.session_id)
            and (
              public.can_view_live_session_results(b.session_id)
              or public.is_session_published(b.session_id)
            )
          )
          or public.can_view_public_session_results(b.session_id)
        )
    )
  );

commit;
