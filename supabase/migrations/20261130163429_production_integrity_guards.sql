-- 0Cuong Scoring System — Migration 0007: final integrity, identity and locking guards
-- Additive migration. Does not rewrite migrations already applied.
-- Main goals:
--   * authenticated users can only INSERT DRAFT sessions
--   * sessions cannot OPEN/PUBLISH unless they have settings and a 100-point rubric
--   * every ballot idempotency key is remembered across revisions
--   * submit and void lock rows in the same order
--   * profile visibility and Admin updates are class-manager scoped
--   * malformed Storage paths never rely on SQL boolean short-circuiting

begin;

-- ============================================================================
-- 1. IMMUTABLE IDEMPOTENCY KEY HISTORY
-- ============================================================================
create table if not exists public.ballot_idempotency_keys (
  idempotency_key text primary key check (char_length(idempotency_key) between 1 and 200),
  evaluator_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid not null references public.scoring_sessions(id) on delete cascade,
  target_group_id uuid not null references public.groups(id) on delete cascade,
  payload_hash text,
  ballot_id uuid not null references public.ballots(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists idx_ballot_idempotency_ballot
  on public.ballot_idempotency_keys(ballot_id);

-- Preserve the exact prior scores and note whenever an editable ballot advances
-- to a new revision. The ballots row remains the current view only.
create table if not exists public.ballot_revision_history (
  id bigint generated always as identity primary key,
  ballot_id uuid not null references public.ballots(id) on delete cascade,
  revision integer not null,
  evaluator_id uuid references public.profiles(id) on delete set null,
  evaluator_role public.session_member_role not null,
  session_id uuid not null references public.scoring_sessions(id) on delete cascade,
  target_group_id uuid not null references public.groups(id) on delete cascade,
  total_score numeric(7,2) not null,
  note text not null default '',
  scores jsonb not null default '{}'::jsonb,
  idempotency_key text,
  payload_hash text,
  submitted_at timestamptz,
  superseded_at timestamptz not null default now(),
  superseded_by uuid references public.profiles(id) on delete set null,
  unique (ballot_id, revision)
);

create index if not exists idx_ballot_revision_history_session
  on public.ballot_revision_history(session_id, target_group_id, ballot_id);

alter table public.ballot_idempotency_keys enable row level security;
alter table public.ballot_revision_history enable row level security;
revoke all on table public.ballot_idempotency_keys from public, anon, authenticated;
revoke all on table public.ballot_revision_history from public, anon, authenticated;

-- Backfill current keys. Older rows with a NULL payload_hash are deliberately
-- retained as unknown-payload keys; retries using them will conflict safely
-- instead of being accepted as an arbitrary payload.
insert into public.ballot_idempotency_keys (
  idempotency_key, evaluator_id, session_id, target_group_id, payload_hash, ballot_id
)
select
  b.idempotency_key, b.evaluator_id, b.session_id, b.target_group_id, b.payload_hash, b.id
from public.ballots b
where b.evaluator_id is not null
  and b.is_legacy_unverified = false
  and nullif(trim(b.idempotency_key), '') is not null
on conflict (idempotency_key) do nothing;

create or replace function public.remember_ballot_idempotency_key()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.is_legacy_unverified or new.evaluator_id is null then
    return new;
  end if;

  if nullif(trim(new.idempotency_key), '') is null then
    raise exception 'VALIDATION_ERROR: Phiếu chấm chính thức phải có idempotency key hợp lệ.';
  end if;

  insert into public.ballot_idempotency_keys (
    idempotency_key, evaluator_id, session_id, target_group_id, payload_hash, ballot_id
  )
  values (
    new.idempotency_key, new.evaluator_id, new.session_id, new.target_group_id, new.payload_hash, new.id
  )
  on conflict (idempotency_key) do nothing;

  if not exists (
    select 1
    from public.ballot_idempotency_keys k
    where k.idempotency_key = new.idempotency_key
      and k.evaluator_id = new.evaluator_id
      and k.session_id = new.session_id
      and k.target_group_id = new.target_group_id
      and k.payload_hash is not distinct from new.payload_hash
      and k.ballot_id = new.id
  ) then
    raise exception 'CONFLICT: Idempotency key đã được sử dụng cho phiếu chấm khác hoặc payload khác.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_remember_ballot_idempotency_key on public.ballots;
create trigger trg_remember_ballot_idempotency_key
  after insert or update on public.ballots
  for each row execute function public.remember_ballot_idempotency_key();

-- ============================================================================
-- 2. SAFE UUID PARSING FOR STORAGE POLICIES
-- ============================================================================
create or replace function public.safe_uuid(p_text text)
returns uuid
language plpgsql
immutable
set search_path = pg_catalog
as $$
begin
  if p_text is null or btrim(p_text) = '' then
    return null;
  end if;
  return p_text::uuid;
exception
  when invalid_text_representation then
    return null;
end;
$$;

drop policy if exists "Authenticated class members can view project assets" on storage.objects;
create policy "Authenticated class members can view project assets"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'project-assets'
    and public.is_active_user()
    and (
      public.is_super_admin()
      or public.is_class_member(public.safe_uuid((storage.foldername(name))[1]))
    )
  );

drop policy if exists "Authenticated class members can upload project assets" on storage.objects;
create policy "Authenticated class members can upload project assets"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'project-assets'
    and public.is_active_user()
    and (
      public.is_super_admin()
      or public.is_class_member(public.safe_uuid((storage.foldername(name))[1]))
    )
  );

drop policy if exists "Uploaders or class managers can delete project assets" on storage.objects;
create policy "Uploaders or class managers can delete project assets"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'project-assets'
    and public.is_active_user()
    and (
      owner = auth.uid()
      or public.can_manage_class(public.safe_uuid((storage.foldername(name))[1]))
    )
  );

-- ============================================================================
-- 3. SESSION INSERT / UPDATE GATES
-- ============================================================================
create or replace function public.guard_session_insert_draft()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null then
    if new.created_by is distinct from auth.uid() then
      raise exception 'PERMISSION_ERROR: Người tạo phiên phải là tài khoản đang đăng nhập.';
    end if;
    if new.status <> 'DRAFT' or new.published_at is not null then
      raise exception 'PERMISSION_ERROR: Phiên mới phải được tạo ở trạng thái DRAFT. Hãy dùng transition_session_status để mở hoặc công bố phiên.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_session_insert_draft on public.scoring_sessions;
create trigger trg_guard_session_insert_draft
  before insert on public.scoring_sessions
  for each row execute function public.guard_session_insert_draft();

create or replace function public.guard_session_status_direct_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_criteria_count integer;
  v_rubric_total numeric(8,2);
  v_previous_scores jsonb;
  v_revision_history_id bigint;
begin
  if auth.uid() is not null
     and current_setting('app.allow_session_status_change', true) is distinct from 'true'
  then
    if new.status is distinct from old.status or new.published_at is distinct from old.published_at then
      raise exception 'PERMISSION_ERROR: Phải sử dụng transition_session_status để thay đổi trạng thái phiên chấm.';
    end if;
    if new.class_id is distinct from old.class_id or new.created_by is distinct from old.created_by then
      raise exception 'PERMISSION_ERROR: Không được phép thay đổi lớp học hoặc người tạo phiên.';
    end if;
    if old.status in ('PUBLISHED', 'ARCHIVED') then
      raise exception 'VALIDATION_ERROR: Phiên đã % không thể chỉnh sửa trực tiếp thông tin.', old.status;
    end if;
  end if;

  if new.status is distinct from old.status and new.status in ('OPEN', 'PUBLISHED') then
    select count(*), coalesce(sum(max_score), 0)
    into v_criteria_count, v_rubric_total
    from public.rubric_criteria
    where session_id = new.id;

    if v_criteria_count = 0 or v_rubric_total <> 100 then
      raise exception 'VALIDATION_ERROR: Chỉ được mở hoặc công bố phiên khi Rubric có ít nhất một tiêu chí và tổng điểm đúng 100 (hiện tại: %).', v_rubric_total;
    end if;

    if not exists (
      select 1 from public.session_settings ss where ss.session_id = new.id
    ) then
      raise exception 'VALIDATION_ERROR: Phiên phải có session_settings trước khi mở hoặc công bố.';
    end if;
  end if;

  return new;
end;
$$;

-- ============================================================================
-- 4. BLOCK GROUP CLASS REASSIGNMENT AFTER REFERENCES EXIST
-- ============================================================================
create or replace function public.guard_group_class_reassignment()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.class_id is distinct from old.class_id then
    if exists (select 1 from public.session_members sm where sm.group_id = old.id)
       or exists (select 1 from public.ballots b where b.target_group_id = old.id)
       or exists (select 1 from public.attachments a where a.group_id = old.id)
    then
      raise exception 'VALIDATION_ERROR: Không thể chuyển nhóm sang lớp khác sau khi nhóm đã được liên kết với phiên chấm, phiếu hoặc tệp minh chứng.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_group_class_reassignment on public.groups;
create trigger trg_guard_group_class_reassignment
  before update of class_id on public.groups
  for each row execute function public.guard_group_class_reassignment();

-- ============================================================================
-- 5. CLASS-MANAGER-SCOPED PROFILE VISIBILITY AND ADMIN UPDATES
-- ============================================================================
-- Validate group/session scope on every write path, including legacy import and direct table writes.
create or replace function public.guard_ballot_group_scope()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session_class_id uuid;
  v_group_class_id uuid;
begin
  select class_id into v_session_class_id
  from public.scoring_sessions
  where id = new.session_id;

  if not found then
    raise exception 'VALIDATION_ERROR: Phiên chấm của phiếu không tồn tại.';
  end if;

  select class_id into v_group_class_id
  from public.groups
  where id = new.target_group_id
  for share;

  if not found or v_group_class_id is distinct from v_session_class_id then
    raise exception 'VALIDATION_ERROR: Nhóm mục tiêu không thuộc lớp của phiên chấm.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_ballot_group_scope_insert on public.ballots;
create trigger trg_guard_ballot_group_scope_insert
  before insert on public.ballots
  for each row execute function public.guard_ballot_group_scope();

drop trigger if exists trg_guard_ballot_group_scope_update on public.ballots;
create trigger trg_guard_ballot_group_scope_update
  before update of session_id, target_group_id on public.ballots
  for each row execute function public.guard_ballot_group_scope();

create or replace function public.guard_session_member_group_scope()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session_class_id uuid;
  v_group_class_id uuid;
begin
  if new.group_id is null then
    return new;
  end if;

  select class_id into v_session_class_id
  from public.scoring_sessions
  where id = new.session_id;

  if not found then
    raise exception 'VALIDATION_ERROR: Phiên chấm của thành viên không tồn tại.';
  end if;

  select class_id into v_group_class_id
  from public.groups
  where id = new.group_id
  for share;

  if not found or v_group_class_id is distinct from v_session_class_id then
    raise exception 'VALIDATION_ERROR: Nhóm của thành viên không thuộc lớp của phiên chấm.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_session_member_group_scope_insert on public.session_members;
create trigger trg_guard_session_member_group_scope_insert
  before insert on public.session_members
  for each row execute function public.guard_session_member_group_scope();

drop trigger if exists trg_guard_session_member_group_scope_update on public.session_members;
create trigger trg_guard_session_member_group_scope_update
  before update of session_id, group_id on public.session_members
  for each row execute function public.guard_session_member_group_scope();

create or replace function public.can_access_profile(p_target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    -- A disabled account may read only its own profile so the client can
    -- distinguish DISABLED_ACCOUNT from a missing profile and sign out safely.
    p_target_user_id = auth.uid()
    or (
      public.is_active_user()
      and (
        public.is_super_admin()
        or exists (
          select 1
          from public.class_members cm
          where cm.user_id = p_target_user_id
            and public.can_manage_class(cm.class_id)
        )
        or exists (
          select 1
          from public.scoring_sessions s
          join public.session_members sm on sm.session_id = s.id
          where sm.user_id = p_target_user_id
            and public.can_manage_class(s.class_id)
        )
        or exists (
          select 1
          from public.classes c
          where c.owner_id = p_target_user_id
            and public.can_manage_class(c.id)
        )
      )
    );
$$;

create or replace function public.can_manage_profile(p_target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    public.is_active_user()
    and public.current_system_role() = 'ADMIN'
    and p_target_user_id <> auth.uid()
    and exists (
      select 1
      from public.profiles target
      where target.id = p_target_user_id
        and target.system_role not in ('SUPER_ADMIN', 'ADMIN')
        and (
          exists (
            select 1 from public.class_members cm
            where cm.user_id = target.id
              and public.can_manage_class(cm.class_id)
          )
          or exists (
            select 1 from public.session_members sm
            join public.scoring_sessions s on s.id = sm.session_id
            where sm.user_id = target.id
              and public.can_manage_class(s.class_id)
          )
          or exists (
            select 1 from public.classes c
            where c.owner_id = target.id
              and public.can_manage_class(c.id)
          )
        )
    );
$$;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (public.can_access_profile(id));

drop policy if exists profiles_update_self_or_super on public.profiles;
create policy profiles_update_self_or_super on public.profiles
  for update to authenticated
  using (
    (id = auth.uid() and public.is_active_user())
    or public.is_super_admin()
    or public.can_manage_profile(id)
  )
  with check (
    (id = auth.uid() and public.is_active_user())
    or public.is_super_admin()
    or public.can_manage_profile(id)
  );

-- Exact email lookup is only allowed in the caller's managed class context.
-- A profile that belongs to, owns, or is assigned to an unrelated class is not
-- returned; class managers cannot use this RPC to enumerate other class rosters.
drop function if exists public.find_active_profile_by_email(text);
drop function if exists public.find_active_profile_by_email(uuid, text);
create or replace function public.find_active_profile_by_email(
  p_class_id uuid,
  p_email text
)
returns table (
  id uuid,
  full_name text,
  email text,
  system_role public.system_role,
  is_active boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'AUTH_ERROR: Yêu cầu tài khoản đang hoạt động.';
  end if;
  if not public.can_manage_class(p_class_id) then
    raise exception 'PERMISSION_ERROR: Không có quyền quản lý thành viên của lớp này.';
  end if;
  if nullif(trim(coalesce(p_email, '')), '') is null then
    raise exception 'VALIDATION_ERROR: Email tra cứu không được để trống.';
  end if;

  return query
  select p.id, p.full_name, p.email, p.system_role, p.is_active
  from public.profiles p
  where lower(p.email) = lower(trim(p_email))
    and p.is_active = true
    and not exists (
      select 1 from public.class_members cm
      where cm.user_id = p.id
        and not public.can_manage_class(cm.class_id)
    )
    and not exists (
      select 1
      from public.session_members sm
      join public.scoring_sessions s on s.id = sm.session_id
      where sm.user_id = p.id
        and not public.can_manage_class(s.class_id)
    )
    and not exists (
      select 1 from public.classes c
      where c.owner_id = p.id
        and not public.can_manage_class(c.id)
    )
  limit 1;
end;
$$;

-- ============================================================================
-- 6. REPLACE SUBMIT RPC WITH HISTORICAL IDEMPOTENCY + ADVISORY KEY LOCK
-- ============================================================================
create or replace function public.submit_ballot_tx(
  p_session_id uuid,
  p_target_group_id uuid,
  p_scores jsonb,
  p_note text default '',
  p_idempotency_key text default null
)
returns public.ballots
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_session public.scoring_sessions;
  v_settings public.session_settings;
  v_member public.session_members;
  v_target_group public.groups;
  v_has_member boolean := false;
  v_existing public.ballots;
  v_ballot public.ballots;
  v_key public.ballot_idempotency_keys;
  v_idem text;
  v_payload_hash text;
  v_total numeric(7,2) := 0;
  v_crit record;
  v_raw_val text;
  v_score numeric(6,2);
  v_inc numeric(4,2);
  v_eval_role public.session_member_role;
  v_unknown_key text;
  v_criteria_count integer;
  v_rubric_total numeric(8,2);
  v_previous_scores jsonb;
  v_revision_history_id bigint;
begin
  if v_uid is null then
    raise exception 'AUTH_ERROR: Bạn cần đăng nhập để gửi phiếu chấm.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or not v_profile.is_active then
    raise exception 'AUTH_ERROR: Tài khoản không tồn tại hoặc đã bị vô hiệu hóa.';
  end if;

  if p_scores is null or jsonb_typeof(p_scores) <> 'object' then
    raise exception 'VALIDATION_ERROR: Dữ liệu điểm phải là một đối tượng JSON hợp lệ.';
  end if;

  v_idem := coalesce(nullif(trim(p_idempotency_key), ''), gen_random_uuid()::text);
  if char_length(v_idem) > 200 then
    raise exception 'VALIDATION_ERROR: Idempotency key vượt quá độ dài cho phép.';
  end if;

  v_payload_hash := encode(
    digest(
      p_session_id::text || '|' || p_target_group_id::text || '|' || p_scores::text || '|' || coalesce(trim(p_note), ''),
      'sha256'
    ),
    'hex'
  );

  -- Serialize concurrent requests carrying the same key. hash collisions only
  -- cause extra serialization; the unique key remains the correctness guard.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_idem, 0));

  select * into v_key
  from public.ballot_idempotency_keys
  where idempotency_key = v_idem;

  if found then
    if v_key.evaluator_id is distinct from v_uid then
      raise exception 'PERMISSION_ERROR: Khóa đồng bộ không thuộc tài khoản đang đăng nhập.';
    end if;
    if v_key.session_id is distinct from p_session_id
       or v_key.target_group_id is distinct from p_target_group_id
       or v_key.payload_hash is distinct from v_payload_hash
    then
      raise exception 'CONFLICT: Khóa đồng bộ đã được dùng cho một phiếu hoặc payload khác.';
    end if;

    select * into v_existing
    from public.ballots
    where id = v_key.ballot_id;

    if not found or v_existing.voided_at is not null then
      raise exception 'CONFLICT: Phiếu chấm gắn với khóa đồng bộ này không còn hiệu lực.';
    end if;

    return v_existing;
  end if;

  -- Same lock order as transition_session_status and delete_ballot_tx:
  -- session first, ballot second.
  select * into v_session
  from public.scoring_sessions
  where id = p_session_id
  for share;

  if not found then
    raise exception 'VALIDATION_ERROR: Phiên chấm không tồn tại.';
  end if;

  if v_session.status <> 'OPEN' then
    raise exception 'VALIDATION_ERROR: Phiên chấm hiện đang ở trạng thái %, không thể gửi phiếu mới.', v_session.status;
  end if;

  select * into v_settings
  from public.session_settings
  where session_id = p_session_id;

  if not found then
    raise exception 'VALIDATION_ERROR: Phiên chấm chưa có cấu hình settings hợp lệ.';
  end if;

  v_inc := coalesce(v_settings.scoring_increment, 0.50);

  select count(*), coalesce(sum(max_score), 0)
  into v_criteria_count, v_rubric_total
  from public.rubric_criteria
  where session_id = p_session_id;

  if v_criteria_count = 0 or v_rubric_total <> 100 then
    raise exception 'VALIDATION_ERROR: Rubric phiên chấm phải có tổng điểm đúng 100 trước khi gửi phiếu.';
  end if;

  -- Lock the target row so moving a referenced group to another class
  -- cannot race between validation and ballot insertion.
  select * into v_target_group
  from public.groups
  where id = p_target_group_id
  for share;

  if not found or v_target_group.class_id is distinct from v_session.class_id then
    raise exception 'VALIDATION_ERROR: Nhóm được chấm không thuộc lớp của phiên này.';
  end if;

  select * into v_member
  from public.session_members
  where session_id = p_session_id and user_id = v_uid and is_active = true;
  v_has_member := found;

  if v_profile.system_role = 'SUPER_ADMIN' then
    v_eval_role := 'TEACHER';
  elsif exists (
    select 1 from public.classes c
    where c.id = v_session.class_id and c.owner_id = v_uid
  ) or exists (
    select 1 from public.class_members cm
    where cm.class_id = v_session.class_id and cm.user_id = v_uid and cm.member_role = 'TEACHER'
  ) then
    v_eval_role := 'TEACHER';
  elsif v_has_member and v_member.role in ('TEACHER', 'JUDGE') then
    v_eval_role := v_member.role;
  else
    raise exception 'PERMISSION_ERROR: Tài khoản không có quyền chấm điểm trong phiên này (chỉ TEACHER hoặc JUDGE được phân công).';
  end if;

  if v_has_member
     and v_member.group_id is not null
     and v_member.group_id = p_target_group_id
     and coalesce(v_settings.self_scoring_enabled, false) = false
  then
    raise exception 'PERMISSION_ERROR: Phiên chấm không cho phép thành viên tự chấm cho nhóm của mình.';
  end if;

  select k into v_unknown_key
  from jsonb_object_keys(p_scores) as k
  where not exists (
    select 1 from public.rubric_criteria rc
    where rc.session_id = p_session_id and rc.id::text = k
  )
  limit 1;

  if v_unknown_key is not null then
    raise exception 'VALIDATION_ERROR: Tiêu chí "%" không thuộc Rubric của phiên chấm này.', v_unknown_key;
  end if;

  for v_crit in
    select * from public.rubric_criteria
    where session_id = p_session_id
    order by display_order asc
  loop
    v_raw_val := p_scores ->> v_crit.id::text;
    if v_raw_val is null or trim(v_raw_val) = '' then
      if v_crit.is_required then
        raise exception 'VALIDATION_ERROR: Thiếu điểm cho tiêu chí % (%).', v_crit.code, v_crit.name;
      else
        v_score := 0;
      end if;
    else
      begin
        v_score := v_raw_val::numeric(6,2);
      exception when others then
        raise exception 'VALIDATION_ERROR: Giá trị điểm không hợp lệ cho tiêu chí %.', v_crit.code;
      end;
    end if;

    if v_score < 0 or v_score > v_crit.max_score then
      raise exception 'VALIDATION_ERROR: Điểm tiêu chí % phải nằm trong [0, %].', v_crit.code, v_crit.max_score;
    end if;

    if v_inc > 0 and mod(round(v_score * 100)::bigint, round(v_inc * 100)::bigint) <> 0 then
      raise exception 'VALIDATION_ERROR: Điểm tiêu chí % (%) phải là bội số của bước nhảy %.', v_crit.code, v_score, v_inc;
    end if;

    v_total := v_total + v_score;
  end loop;

  -- Serialize concurrent writes for the same evaluator/session/target even if
  -- separate devices generated different idempotency keys.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      p_session_id::text || ':' || v_uid::text || ':' || p_target_group_id::text,
      1
    )
  );

  select * into v_existing
  from public.ballots
  where session_id = p_session_id
    and evaluator_id = v_uid
    and target_group_id = p_target_group_id
    and is_legacy_unverified = false
    and voided_at is null
  for update;

  if found then
    if not coalesce(v_settings.allow_ballot_editing, false) then
      raise exception 'CONFLICT: Bạn đã gửi phiếu chấm cho nhóm này và phiên không cho phép sửa lại.';
    end if;

    select coalesce(jsonb_object_agg(criterion_id::text, score), '{}'::jsonb)
    into v_previous_scores
    from public.ballot_scores
    where ballot_id = v_existing.id;

    insert into public.ballot_revision_history (
      ballot_id, revision, evaluator_id, evaluator_role, session_id, target_group_id,
      total_score, note, scores, idempotency_key, payload_hash, submitted_at, superseded_by
    )
    values (
      v_existing.id, v_existing.revision, v_existing.evaluator_id, v_existing.evaluator_role,
      v_existing.session_id, v_existing.target_group_id, v_existing.total_score,
      coalesce(v_existing.note, ''), coalesce(v_previous_scores, '{}'::jsonb),
      v_existing.idempotency_key, v_existing.payload_hash, v_existing.submitted_at, v_uid
    )
    returning id into v_revision_history_id;

    update public.ballots
    set
      total_score = v_total,
      note = coalesce(p_note, ''),
      evaluator_role = v_eval_role,
      idempotency_key = v_idem,
      payload_hash = v_payload_hash,
      revision = revision + 1,
      submitted_at = now()
    where id = v_existing.id
    returning * into v_ballot;

    delete from public.ballot_scores where ballot_id = v_ballot.id;
  else
    insert into public.ballots (
      session_id, evaluator_id, evaluator_role, target_group_id, status,
      total_score, note, idempotency_key, payload_hash, is_legacy_unverified,
      revision, submitted_at
    )
    values (
      p_session_id, v_uid, v_eval_role, p_target_group_id, 'SUBMITTED',
      v_total, coalesce(p_note, ''), v_idem, v_payload_hash, false,
      1, now()
    )
    returning * into v_ballot;
  end if;

  for v_crit in
    select * from public.rubric_criteria
    where session_id = p_session_id
    order by display_order asc
  loop
    v_raw_val := nullif(trim(p_scores ->> v_crit.id::text), '');
    v_score := coalesce(v_raw_val::numeric(6,2), 0);
    insert into public.ballot_scores (ballot_id, criterion_id, score)
    values (v_ballot.id, v_crit.id, v_score);
  end loop;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, class_id, session_id, metadata)
  values (
    v_uid,
    case when v_ballot.revision > 1 then 'BALLOT_UPDATED' else 'BALLOT_SUBMITTED' end,
    'ballots',
    v_ballot.id::text,
    v_session.class_id,
    p_session_id,
    jsonb_build_object(
      'session_id', p_session_id,
      'target_group_id', p_target_group_id,
      'total_score', v_total,
      'revision', v_ballot.revision,
      'evaluator_role', v_eval_role,
      'payload_hash', v_payload_hash,
      'superseded_revision', case when v_revision_history_id is null then null else v_ballot.revision - 1 end,
      'revision_history_id', v_revision_history_id
    )
  );

  return v_ballot;
end;
$$;

-- ============================================================================
-- 7. VOID RPC WITH THE SAME SESSION -> BALLOT LOCK ORDER AS SUBMIT
-- ============================================================================
drop function if exists public.delete_ballot_tx(uuid, text);
create or replace function public.delete_ballot_tx(
  p_ballot_id uuid,
  p_reason text default ''
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_ballot public.ballots;
  v_session public.scoring_sessions;
  v_session_id uuid;
  v_scores_snapshot jsonb;
  v_can_manage boolean;
begin
  if v_uid is null then
    raise exception 'AUTH_ERROR: Yêu cầu đăng nhập.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or not v_profile.is_active then
    raise exception 'AUTH_ERROR: Tài khoản không tồn tại hoặc đã bị vô hiệu hóa.';
  end if;

  -- Read the session identifier without taking the ballot lock first.
  select session_id into v_session_id
  from public.ballots
  where id = p_ballot_id;

  if not found then
    return false;
  end if;

  select * into v_session
  from public.scoring_sessions
  where id = v_session_id
  for share;

  if not found then
    raise exception 'VALIDATION_ERROR: Phiên chấm của phiếu không còn tồn tại.';
  end if;

  -- Lock the ballot only after the session lock, matching submit_ballot_tx.
  select * into v_ballot
  from public.ballots
  where id = p_ballot_id
    and session_id = v_session_id
    and voided_at is null
  for update;

  if not found then
    return false;
  end if;

  v_can_manage := public.can_manage_session(v_ballot.session_id);

  if v_session.status in ('PUBLISHED', 'ARCHIVED') then
    raise exception 'VALIDATION_ERROR: Không thể hủy/xóa phiếu khi phiên đang ở trạng thái %.', v_session.status;
  end if;

  if v_session.status = 'LOCKED' then
    if not v_can_manage then
      raise exception 'PERMISSION_ERROR: Chỉ quản lý phiên hoặc Super Admin mới có quyền hủy phiếu khi phiên đang LOCKED.';
    end if;
    if char_length(trim(coalesce(p_reason, ''))) < 5 then
      raise exception 'VALIDATION_ERROR: Hủy phiếu khi phiên đang LOCKED bắt buộc phải nhập lý do (ít nhất 5 ký tự).';
    end if;
  else
    if not v_can_manage and v_ballot.evaluator_id is distinct from v_uid then
      raise exception 'PERMISSION_ERROR: Không có quyền hủy phiếu chấm này.';
    end if;
  end if;

  select coalesce(jsonb_object_agg(criterion_id::text, score), '{}'::jsonb)
  into v_scores_snapshot
  from public.ballot_scores
  where ballot_id = p_ballot_id;

  update public.ballots
  set
    status = 'VOIDED',
    voided_at = now(),
    voided_by = v_uid,
    void_reason = coalesce(nullif(trim(p_reason), ''), 'Hủy phiếu theo thao tác người dùng hợp lệ')
  where id = p_ballot_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, class_id, session_id, metadata)
  values (
    v_uid,
    'BALLOT_VOIDED',
    'ballots',
    p_ballot_id::text,
    v_session.class_id,
    v_ballot.session_id,
    jsonb_build_object(
      'session_id', v_ballot.session_id,
      'target_group_id', v_ballot.target_group_id,
      'evaluator_id', v_ballot.evaluator_id,
      'evaluator_role', v_ballot.evaluator_role,
      'total_score', v_ballot.total_score,
      'note', v_ballot.note,
      'scores', v_scores_snapshot,
      'reason', trim(coalesce(p_reason, ''))
    )
  );

  return true;
end;
$$;

-- ============================================================================
-- 8. PRIVILEGES
-- ============================================================================
revoke all on function public.remember_ballot_idempotency_key() from public, anon, authenticated;
revoke all on function public.safe_uuid(text) from public, anon;
grant execute on function public.safe_uuid(text) to authenticated;

revoke all on function public.guard_session_insert_draft() from public, anon, authenticated;
revoke all on function public.guard_group_class_reassignment() from public, anon, authenticated;
revoke all on function public.guard_session_status_direct_update() from public, anon, authenticated;
revoke all on function public.guard_ballot_group_scope() from public, anon, authenticated;
revoke all on function public.guard_session_member_group_scope() from public, anon, authenticated;

revoke all on function public.can_manage_profile(uuid) from public, anon;
grant execute on function public.can_manage_profile(uuid) to authenticated;
-- can_access_profile retains the grant assigned in migration 0006.
grant execute on function public.can_access_profile(uuid) to authenticated;

revoke all on function public.find_active_profile_by_email(uuid, text) from public, anon;
grant execute on function public.find_active_profile_by_email(uuid, text) to authenticated;

revoke all on function public.submit_ballot_tx(uuid, uuid, jsonb, text, text) from public, anon;
grant execute on function public.submit_ballot_tx(uuid, uuid, jsonb, text, text) to authenticated;

revoke all on function public.delete_ballot_tx(uuid, text) from public, anon;
grant execute on function public.delete_ballot_tx(uuid, text) to authenticated;


-- ============================================================================
-- 9. ATOMIC CLASS CREATION (CLASS + OWNER MEMBERSHIP)
-- ============================================================================
create or replace function public.create_class_tx(
  p_name text,
  p_description text default '',
  p_school_year text default '2025-2026'
)
returns public.classes
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_class public.classes;
begin
  if v_uid is null then
    raise exception 'AUTH_ERROR: Yêu cầu đăng nhập để tạo lớp học.';
  end if;

  select * into v_profile
  from public.profiles
  where id = v_uid;

  if not found or not v_profile.is_active then
    raise exception 'AUTH_ERROR: Tài khoản không tồn tại hoặc đã bị vô hiệu hóa.';
  end if;

  if v_profile.system_role not in ('SUPER_ADMIN', 'ADMIN', 'TEACHER') then
    raise exception 'PERMISSION_ERROR: Chỉ Super Admin, Admin hoặc Teacher mới được tạo lớp học.';
  end if;

  if char_length(trim(coalesce(p_name, ''))) not between 2 and 120 then
    raise exception 'VALIDATION_ERROR: Tên lớp phải có từ 2 đến 120 ký tự.';
  end if;

  insert into public.classes (name, description, school_year, owner_id)
  values (
    trim(p_name),
    coalesce(trim(p_description), ''),
    coalesce(nullif(trim(p_school_year), ''), '2025-2026'),
    v_uid
  )
  returning * into v_class;

  insert into public.class_members (class_id, user_id, member_role)
  values (v_class.id, v_uid, 'TEACHER')
  on conflict (class_id, user_id) do update
    set member_role = excluded.member_role;

  insert into public.audit_logs (
    actor_id, action, entity_type, entity_id, class_id, metadata
  )
  values (
    v_uid, 'CLASS_CREATED', 'classes', v_class.id::text, v_class.id,
    jsonb_build_object('name', v_class.name, 'school_year', v_class.school_year)
  );

  return v_class;
end;
$$;

revoke all on function public.create_class_tx(text, text, text) from public, anon;
grant execute on function public.create_class_tx(text, text, text) to authenticated;

-- ============================================================================
-- 10. FIX MUTABLE SEARCH PATH WARNINGS ON LEGACY TRIGGER / STORAGE HELPERS
-- ============================================================================
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$function$;

-- All Storage policies that used this permissive parser were replaced above
-- with safe_uuid(). Remove the obsolete helper to prevent direct RPC exposure.
drop function if exists public.is_safe_uuid(text);

commit;
