-- 0CUONG SCORING SYSTEM — Migration 0017: RLS InitPlan optimization
-- Replace row-by-row auth.uid() calls in the eight Supabase Advisor policies
-- with scalar subqueries. Authorization predicates and policy scope are unchanged.

begin;

drop policy if exists attachments_delete on public.attachments;
create policy attachments_delete on public.attachments
  for delete to authenticated
  using (
    private.is_active_user()
    and (
      uploader_id = (select auth.uid())
      or private.can_manage_class(class_id)
    )
  );

drop policy if exists attachments_insert on public.attachments;
create policy attachments_insert on public.attachments
  for insert to authenticated
  with check (
    private.is_active_user()
    and uploader_id = (select auth.uid())
    and private.is_class_member(class_id)
  );

drop policy if exists ballot_scores_select on public.ballot_scores;
create policy ballot_scores_select on public.ballot_scores
  for select to authenticated
  using (
    private.is_active_user()
    and exists (
      select 1
      from public.ballots b
      where b.id = ballot_scores.ballot_id
        and b.voided_at is null
        and (
          b.evaluator_id = (select auth.uid())
          or private.can_manage_session(b.session_id)
          or (
            private.is_session_member(b.session_id)
            and (
              private.can_view_live_session_results(b.session_id)
              or private.is_session_published(b.session_id)
            )
          )
          or private.can_view_public_session_results(b.session_id)
        )
    )
  );

drop policy if exists ballots_select on public.ballots;
create policy ballots_select on public.ballots
  for select to authenticated
  using (
    private.is_active_user()
    and voided_at is null
    and (
      evaluator_id = (select auth.uid())
      or private.can_manage_session(session_id)
      or (
        private.is_session_member(session_id)
        and (
          private.can_view_live_session_results(session_id)
          or private.is_session_published(session_id)
        )
      )
      or private.can_view_public_session_results(session_id)
    )
  );

drop policy if exists classes_delete on public.classes;
create policy classes_delete on public.classes
  for delete to authenticated
  using (
    private.is_active_user()
    and (
      private.is_super_admin()
      or owner_id = (select auth.uid())
    )
  );

drop policy if exists classes_insert on public.classes;
create policy classes_insert on public.classes
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and private.current_system_role() = any (
      array[
        'SUPER_ADMIN'::public.system_role,
        'ADMIN'::public.system_role,
        'TEACHER'::public.system_role
      ]
    )
  );

drop policy if exists profiles_update_self_or_super on public.profiles;
create policy profiles_update_self_or_super on public.profiles
  for update to authenticated
  using (
    (
      id = (select auth.uid())
      and private.is_active_user()
    )
    or private.is_super_admin()
    or private.can_manage_profile(id)
  )
  with check (
    (
      id = (select auth.uid())
      and private.is_active_user()
    )
    or private.is_super_admin()
    or private.can_manage_profile(id)
  );

drop policy if exists sessions_insert on public.scoring_sessions;
create policy sessions_insert on public.scoring_sessions
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and private.can_manage_class(class_id)
  );

commit;
