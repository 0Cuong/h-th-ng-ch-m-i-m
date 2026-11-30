-- 0Cuong Scoring System — Migration 0003: Row Level Security (RLS) & Realtime Publication

-- 1. Helper security functions (SECURITY DEFINER with pinned search_path)
create or replace function public.current_system_role()
returns public.system_role
language sql
stable
security definer
set search_path = public
as $$
  select system_role from public.profiles where id = auth.uid() and is_active = true;
$$;

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and system_role = 'SUPER_ADMIN' and is_active = true
  );
$$;

create or replace function public.can_manage_class(p_class_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_super_admin()
    or exists (
      select 1 from public.classes c
      where c.id = p_class_id and c.owner_id = auth.uid()
    )
    or exists (
      select 1 from public.class_members cm
      join public.profiles p on p.id = cm.user_id
      where cm.class_id = p_class_id
        and cm.user_id = auth.uid()
        and p.is_active = true
        and cm.member_role = 'TEACHER'
    );
$$;

create or replace function public.is_class_member(p_class_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.can_manage_class(p_class_id)
    or exists (
      select 1 from public.class_members cm
      join public.profiles p on p.id = cm.user_id
      where cm.class_id = p_class_id
        and cm.user_id = auth.uid()
        and p.is_active = true
    );
$$;

create or replace function public.can_manage_session(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.scoring_sessions s
    where s.id = p_session_id and public.can_manage_class(s.class_id)
  );
$$;

create or replace function public.is_session_member(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.can_manage_session(p_session_id)
    or exists (
      select 1 from public.session_members sm
      join public.profiles p on p.id = sm.user_id
      where sm.session_id = p_session_id
        and sm.user_id = auth.uid()
        and sm.is_active = true
        and p.is_active = true
    );
$$;

-- 2. Enable RLS on ALL public tables
alter table public.profiles enable row level security;
alter table public.classes enable row level security;
alter table public.class_members enable row level security;
alter table public.groups enable row level security;
alter table public.scoring_sessions enable row level security;
alter table public.session_settings enable row level security;
alter table public.session_members enable row level security;
alter table public.rubric_criteria enable row level security;
alter table public.comment_templates enable row level security;
alter table public.ballots enable row level security;
alter table public.ballot_scores enable row level security;
alter table public.attachments enable row level security;
alter table public.audit_logs enable row level security;
alter table public.legacy_import_logs enable row level security;

-- 3. Profiles policies
create policy profiles_select on public.profiles
  for select to authenticated
  using (
    id = auth.uid()
    or public.is_super_admin()
    or public.current_system_role() in ('ADMIN', 'TEACHER')
  );

create policy profiles_update_self_or_super on public.profiles
  for update to authenticated
  using (id = auth.uid() or public.is_super_admin())
  with check (id = auth.uid() or public.is_super_admin());

-- 4. Classes policies
create policy classes_select on public.classes
  for select to authenticated
  using (public.is_class_member(id));

create policy classes_insert on public.classes
  for insert to authenticated
  with check (
    owner_id = auth.uid()
    and public.current_system_role() in ('SUPER_ADMIN', 'ADMIN', 'TEACHER')
  );

create policy classes_update on public.classes
  for update to authenticated
  using (public.can_manage_class(id))
  with check (public.can_manage_class(id));

create policy classes_delete on public.classes
  for delete to authenticated
  using (public.is_super_admin() or owner_id = auth.uid());

-- 5. Class Members policies
create policy class_members_select on public.class_members
  for select to authenticated
  using (public.is_class_member(class_id));

create policy class_members_insert on public.class_members
  for insert to authenticated
  with check (public.can_manage_class(class_id));

create policy class_members_update on public.class_members
  for update to authenticated
  using (public.can_manage_class(class_id))
  with check (public.can_manage_class(class_id));

create policy class_members_delete on public.class_members
  for delete to authenticated
  using (public.can_manage_class(class_id));

-- 6. Groups policies
create policy groups_select on public.groups
  for select to authenticated
  using (
    public.is_class_member(class_id)
    or exists (
      select 1 from public.scoring_sessions s
      join public.session_settings ss on ss.session_id = s.id
      where s.class_id = groups.class_id
        and s.status = 'PUBLISHED'
        and ss.allow_public_results = true
    )
  );

create policy groups_insert on public.groups
  for insert to authenticated
  with check (public.can_manage_class(class_id));

create policy groups_update on public.groups
  for update to authenticated
  using (public.can_manage_class(class_id))
  with check (public.can_manage_class(class_id));

create policy groups_delete on public.groups
  for delete to authenticated
  using (
    public.can_manage_class(class_id)
    and not exists (
      select 1 from public.ballots b where b.target_group_id = groups.id
    )
  );

-- 7. Scoring Sessions policies
create policy sessions_select on public.scoring_sessions
  for select to authenticated
  using (
    public.is_session_member(id)
    or public.is_class_member(class_id)
    or (
      status = 'PUBLISHED'
      and exists (
        select 1 from public.session_settings ss
        where ss.session_id = scoring_sessions.id and ss.allow_public_results = true
      )
    )
  );

create policy sessions_insert on public.scoring_sessions
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.can_manage_class(class_id)
  );

create policy sessions_update on public.scoring_sessions
  for update to authenticated
  using (public.can_manage_session(id))
  with check (public.can_manage_session(id));

create policy sessions_delete on public.scoring_sessions
  for delete to authenticated
  using (public.can_manage_session(id) and status = 'DRAFT');

-- 8. Session Settings policies
create policy session_settings_select on public.session_settings
  for select to authenticated
  using (
    public.is_session_member(session_id)
    or exists (
      select 1 from public.scoring_sessions s
      where s.id = session_settings.session_id
        and (public.is_class_member(s.class_id) or (s.status = 'PUBLISHED' and session_settings.allow_public_results = true))
    )
  );

create policy session_settings_insert on public.session_settings
  for insert to authenticated
  with check (public.can_manage_session(session_id));

create policy session_settings_update on public.session_settings
  for update to authenticated
  using (public.can_manage_session(session_id))
  with check (public.can_manage_session(session_id));

-- 9. Session Members policies
create policy session_members_select on public.session_members
  for select to authenticated
  using (public.is_session_member(session_id));

create policy session_members_insert on public.session_members
  for insert to authenticated
  with check (public.can_manage_session(session_id));

create policy session_members_update on public.session_members
  for update to authenticated
  using (public.can_manage_session(session_id))
  with check (public.can_manage_session(session_id));

create policy session_members_delete on public.session_members
  for delete to authenticated
  using (public.can_manage_session(session_id));

-- 10. Rubric Criteria policies
create policy rubric_select on public.rubric_criteria
  for select to authenticated
  using (
    public.is_session_member(session_id)
    or exists (
      select 1 from public.scoring_sessions s
      join public.session_settings ss on ss.session_id = s.id
      where s.id = rubric_criteria.session_id
        and (public.is_class_member(s.class_id) or (s.status = 'PUBLISHED' and ss.allow_public_results = true))
    )
  );

create policy rubric_insert on public.rubric_criteria
  for insert to authenticated
  with check (public.can_manage_session(session_id));

create policy rubric_update on public.rubric_criteria
  for update to authenticated
  using (public.can_manage_session(session_id))
  with check (public.can_manage_session(session_id));

create policy rubric_delete on public.rubric_criteria
  for delete to authenticated
  using (public.can_manage_session(session_id));

-- 11. Comment Templates policies
create policy comment_templates_select on public.comment_templates
  for select to authenticated
  using (session_id is null or public.is_session_member(session_id));

create policy comment_templates_insert on public.comment_templates
  for insert to authenticated
  with check (
    (session_id is null and public.is_super_admin())
    or (session_id is not null and public.can_manage_session(session_id))
  );

create policy comment_templates_update on public.comment_templates
  for update to authenticated
  using (
    (session_id is null and public.is_super_admin())
    or (session_id is not null and public.can_manage_session(session_id))
  );

-- 12. Ballots policies (mutations go through submit_ballot_tx / delete_ballot_tx)
create policy ballots_select on public.ballots
  for select to authenticated
  using (
    evaluator_id = auth.uid()
    or public.can_manage_session(session_id)
    or exists (
      select 1 from public.scoring_sessions s
      join public.session_settings ss on ss.session_id = s.id
      where s.id = ballots.session_id
        and (
          (s.status = 'OPEN' and ss.show_live_results = true and public.is_session_member(s.id))
          or (s.status = 'PUBLISHED' and (public.is_session_member(s.id) or ss.allow_public_results = true))
        )
    )
  );

-- 13. Ballot Scores policies
create policy ballot_scores_select on public.ballot_scores
  for select to authenticated
  using (
    exists (
      select 1 from public.ballots b
      where b.id = ballot_scores.ballot_id
        and (
          b.evaluator_id = auth.uid()
          or public.can_manage_session(b.session_id)
          or exists (
            select 1 from public.scoring_sessions s
            join public.session_settings ss on ss.session_id = s.id
            where s.id = b.session_id
              and (
                (s.status = 'OPEN' and ss.show_live_results = true and public.is_session_member(s.id))
                or (s.status = 'PUBLISHED' and (public.is_session_member(s.id) or ss.allow_public_results = true))
              )
          )
        )
    )
  );

-- 14. Attachments policies
create policy attachments_select on public.attachments
  for select to authenticated
  using (public.is_class_member(class_id));

create policy attachments_insert on public.attachments
  for insert to authenticated
  with check (
    uploader_id = auth.uid()
    and public.is_class_member(class_id)
  );

create policy attachments_delete on public.attachments
  for delete to authenticated
  using (uploader_id = auth.uid() or public.can_manage_class(class_id));

-- 15. Audit Logs policies (read-only for authorized admins/teachers, immutable to all users)
create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (
    public.is_super_admin()
    or public.current_system_role() in ('ADMIN', 'TEACHER')
  );

-- 16. Legacy Import Logs policies
create policy legacy_import_logs_select on public.legacy_import_logs
  for select to authenticated
  using (public.can_manage_session(session_id));

-- 17. Enable Realtime publication on core scoring tables
do $$
begin
  alter publication supabase_realtime add table public.ballots;
exception when duplicate_object then null; end $$;

do $$
begin
  alter publication supabase_realtime add table public.ballot_scores;
exception when duplicate_object then null; end $$;

do $$
begin
  alter publication supabase_realtime add table public.scoring_sessions;
exception when duplicate_object then null; end $$;

do $$
begin
  alter publication supabase_realtime add table public.session_settings;
exception when duplicate_object then null; end $$;

do $$
begin
  alter publication supabase_realtime add table public.groups;
exception when duplicate_object then null; end $$;
