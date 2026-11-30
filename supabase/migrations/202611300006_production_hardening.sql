-- CHẤM ĐIỂM & NHẬN XÉT DỰ ÁN STEAM NGỮ VĂN 12 — Migration 0006: Production Hardening
-- Bao gồm:
--   1. Schema additive (payload_hash, voided_at/by/reason, config_version, audit_logs scope, global comment index)
--   2. Khóa active check (is_active = true) trên toàn bộ RLS helpers & RPC
--   3. Chống leo thang đặc quyền & audit log tự động trên profiles
--   4. Máy trạng thái phiên nghiêm ngặt + khóa trực tiếp status + tách quy tắc chấm vs cờ hiển thị
--   5. Ràng buộc nhất quán chéo lớp/phiên (session_members, ballots, attachments)
--   6. RPC submit_ballot_tx (FOR SHARE + payload_hash idempotency + unknown key reject + step check)
--   7. RPC create_session_tx, update_my_profile_tx, update_session_settings_tx, soft-void delete_ballot_tx
--   8. Thu hẹp RLS profiles/audit_logs/storage và khóa EXECUTE privileges

-- ============================================================================
-- 1. ADDITIVE SCHEMA & INDEX HARDENING
-- ============================================================================

alter table public.ballots
  add column if not exists payload_hash text,
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references public.profiles(id) on delete set null,
  add column if not exists void_reason text not null default '';

alter table public.session_settings
  add column if not exists config_version integer not null default 1 check (config_version >= 1);

alter table public.audit_logs
  add column if not exists class_id uuid,
  add column if not exists session_id uuid;

create index if not exists idx_audit_logs_class on public.audit_logs(class_id, created_at desc);
create index if not exists idx_audit_logs_session on public.audit_logs(session_id, created_at desc);
create index if not exists idx_ballots_active_session on public.ballots(session_id, target_group_id)
  where voided_at is null;

-- Rebuild unique ballot indexes so soft-voided ballots do not block valid re-submission or re-import
drop index if exists public.uq_ballots_session_evaluator_group;
create unique index uq_ballots_session_evaluator_group
  on public.ballots(session_id, evaluator_id, target_group_id)
  where evaluator_id is not null and is_legacy_unverified = false and voided_at is null;

drop index if exists public.uq_ballots_legacy_source;
create unique index uq_ballots_legacy_source
  on public.ballots(session_id, legacy_source_id)
  where legacy_source_id is not null and voided_at is null;

-- Deduplicate any legacy duplicate global comment templates (where session_id is null)
delete from public.comment_templates a
using public.comment_templates b
where a.session_id is null
  and b.session_id is null
  and a.tier = b.tier
  and (a.created_at > b.created_at or (a.created_at = b.created_at and a.id::text > b.id::text));

create unique index if not exists uq_comment_templates_global_tier
  on public.comment_templates(tier)
  where session_id is null;

-- ============================================================================
-- 2. SAFE HELPERS & RLS PREDICATES (WITH STRICT is_active = true ENFORCEMENT)
-- ============================================================================

create or replace function public.is_safe_uuid(p_text text)
returns boolean
language sql
immutable
as $$
  select coalesce(p_text, '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
$$;

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_active = true
  );
$$;

create or replace function public.current_system_role()
returns public.system_role
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select system_role from public.profiles where id = auth.uid() and is_active = true;
$$;

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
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
set search_path = public, pg_temp
as $$
  select
    public.is_super_admin()
    or exists (
      select 1 from public.classes c
      join public.profiles p on p.id = c.owner_id
      where c.id = p_class_id
        and c.owner_id = auth.uid()
        and p.is_active = true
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
set search_path = public, pg_temp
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
set search_path = public, pg_temp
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
set search_path = public, pg_temp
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

create or replace function public.can_access_profile(p_target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    p_target_user_id = auth.uid()
    or public.is_super_admin()
    or (
      public.is_active_user()
      and (
        exists (
          select 1
          from public.class_members cm_target
          where cm_target.user_id = p_target_user_id
            and public.is_class_member(cm_target.class_id)
        )
        or exists (
          select 1
          from public.session_members sm_target
          where sm_target.user_id = p_target_user_id
            and public.is_session_member(sm_target.session_id)
        )
        or exists (
          select 1
          from public.classes c
          where c.owner_id = p_target_user_id
            and public.is_class_member(c.id)
        )
      )
    );
$$;

-- ============================================================================
-- 3. HARDENED TRIGGERS (PROFILES, SESSIONS, SETTINGS, CROSS-CLASS FK, BALLOTS)
-- ============================================================================

create or replace function public.prevent_profile_privilege_escalation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller public.profiles;
begin
  if auth.uid() is null then
    return new;
  end if;

  select * into v_caller
  from public.profiles
  where id = auth.uid();

  if not found or not v_caller.is_active then
    raise exception 'AUTH_ERROR: Tài khoản hiện tại không tồn tại hoặc đã bị vô hiệu hóa.';
  end if;

  -- Protect immutable identity fields unless Super Admin
  if v_caller.system_role <> 'SUPER_ADMIN' then
    if new.email is distinct from old.email or new.created_at is distinct from old.created_at then
      raise exception 'PERMISSION_ERROR: Không được phép thay đổi email hoặc thời gian tạo hồ sơ.';
    end if;
  end if;

  -- Protect system_role & is_active strictly
  if v_caller.system_role = 'SUPER_ADMIN' then
    if new.id = auth.uid() and (new.system_role is distinct from old.system_role or new.is_active = false) then
      raise exception 'PERMISSION_ERROR: Super Admin không thể tự hạ quyền hoặc tự vô hiệu hóa chính mình.';
    end if;
  elsif v_caller.system_role = 'ADMIN' then
    if new.system_role is distinct from old.system_role or new.is_active is distinct from old.is_active then
      if new.id = auth.uid() then
        raise exception 'PERMISSION_ERROR: Không thể tự thay đổi vai trò hoặc trạng thái của chính mình.';
      end if;
      if old.system_role in ('SUPER_ADMIN', 'ADMIN') or new.system_role in ('SUPER_ADMIN', 'ADMIN') then
        raise exception 'PERMISSION_ERROR: Admin không thể sửa tài khoản Admin/Super Admin hoặc nâng quyền lên Admin/Super Admin.';
      end if;
    end if;
  else
    if new.system_role is distinct from old.system_role then
      raise exception 'PERMISSION_ERROR: Chỉ Super Admin hoặc Admin mới có quyền thay đổi vai trò hệ thống.';
    end if;
    if new.is_active is distinct from old.is_active then
      raise exception 'PERMISSION_ERROR: Chỉ Super Admin hoặc Admin mới có quyền khóa/mở khóa tài khoản.';
    end if;
  end if;

  -- Record audit log whenever role or active status changes
  if new.system_role is distinct from old.system_role or new.is_active is distinct from old.is_active then
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    values (
      auth.uid(),
      'PROFILE_PRIVILEGE_CHANGED',
      'profiles',
      new.id::text,
      jsonb_build_object(
        'before_role', old.system_role,
        'after_role', new.system_role,
        'before_active', old.is_active,
        'after_active', new.is_active
      )
    );
  end if;

  return new;
end;
$$;

-- Protect scoring_sessions.status & published_at from direct REST UPDATE bypass
create or replace function public.guard_session_status_direct_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and current_setting('app.allow_session_status_change', true) is distinct from 'true' then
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
  return new;
end;
$$;

drop trigger if exists trg_guard_session_status_direct_update on public.scoring_sessions;
create trigger trg_guard_session_status_direct_update
  before update on public.scoring_sessions
  for each row execute function public.guard_session_status_direct_update();

-- Guard session_settings scoring rules vs display flags
create or replace function public.guard_session_settings_immutability()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status public.session_status;
  v_rules_changed boolean;
begin
  select status into v_status
  from public.scoring_sessions
  where id = new.session_id;

  if v_status is null then
    raise exception 'VALIDATION_ERROR: Phiên chấm không tồn tại.';
  end if;

  v_rules_changed :=
    new.teacher_weight_enabled is distinct from old.teacher_weight_enabled
    or new.teacher_weight_multiplier is distinct from old.teacher_weight_multiplier
    or new.self_scoring_enabled is distinct from old.self_scoring_enabled
    or new.allow_ballot_editing is distinct from old.allow_ballot_editing
    or new.scoring_increment is distinct from old.scoring_increment
    or new.rounding_precision is distinct from old.rounding_precision;

  if v_rules_changed and auth.uid() is not null then
    if v_status in ('OPEN', 'PUBLISHED', 'ARCHIVED') then
      raise exception 'VALIDATION_ERROR: Không thể thay đổi quy tắc chấm điểm khi phiên đang ở trạng thái %.', v_status;
    end if;
    if v_status = 'LOCKED' and current_setting('app.allow_locked_settings_edit', true) is distinct from 'true' then
      raise exception 'VALIDATION_ERROR: Phiên đang LOCKED — phải dùng update_session_settings_tx kèm lý do hợp lệ để chỉnh sửa quy tắc.';
    end if;
    new.config_version := coalesce(old.config_version, 1) + 1;
  end if;

  if v_status = 'ARCHIVED' and auth.uid() is not null and (
    new.show_live_results is distinct from old.show_live_results
    or new.allow_public_results is distinct from old.allow_public_results
  ) then
    raise exception 'VALIDATION_ERROR: Phiên đã ARCHIVED không thể thay đổi cài đặt hiển thị.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_session_settings_immutability on public.session_settings;
create trigger trg_guard_session_settings_immutability
  before update on public.session_settings
  for each row execute function public.guard_session_settings_immutability();

-- Cross-class referential consistency triggers
create or replace function public.validate_session_member_class_match()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session_class uuid;
  v_group_class uuid;
begin
  if new.group_id is null then
    return new;
  end if;

  select class_id into v_session_class from public.scoring_sessions where id = new.session_id;
  select class_id into v_group_class from public.groups where id = new.group_id;

  if v_session_class is null or v_group_class is null or v_session_class <> v_group_class then
    raise exception 'VALIDATION_ERROR: Nhóm đại diện (%) không thuộc cùng lớp với phiên chấm.', new.group_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_validate_session_member_class_match on public.session_members;
create trigger trg_validate_session_member_class_match
  before insert or update on public.session_members
  for each row execute function public.validate_session_member_class_match();

create or replace function public.validate_ballot_class_match()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session_class uuid;
  v_group_class uuid;
begin
  select class_id into v_session_class from public.scoring_sessions where id = new.session_id;
  select class_id into v_group_class from public.groups where id = new.target_group_id;

  if v_session_class is null or v_group_class is null or v_session_class <> v_group_class then
    raise exception 'VALIDATION_ERROR: Nhóm được chấm không thuộc lớp học của phiên này.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_validate_ballot_class_match on public.ballots;
create trigger trg_validate_ballot_class_match
  before insert or update on public.ballots
  for each row execute function public.validate_ballot_class_match();

create or replace function public.validate_attachment_class_match()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session_class uuid;
  v_group_class uuid;
begin
  if new.session_id is not null then
    select class_id into v_session_class from public.scoring_sessions where id = new.session_id;
    if v_session_class is distinct from new.class_id then
      raise exception 'VALIDATION_ERROR: Phiên đính kèm không thuộc lớp đã chọn.';
    end if;
  end if;
  if new.group_id is not null then
    select class_id into v_group_class from public.groups where id = new.group_id;
    if v_group_class is distinct from new.class_id then
      raise exception 'VALIDATION_ERROR: Nhóm đính kèm không thuộc lớp đã chọn.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_validate_attachment_class_match on public.attachments;
create trigger trg_validate_attachment_class_match
  before insert or update on public.attachments
  for each row execute function public.validate_attachment_class_match();

-- Strengthen rubric immutability & score validation search_path
create or replace function public.guard_rubric_immutability()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_session_id uuid;
  sess_status public.session_status;
  ballot_count integer;
begin
  target_session_id := coalesce(new.session_id, old.session_id);

  select status into sess_status
  from public.scoring_sessions
  where id = target_session_id;

  if sess_status is null then
    raise exception 'VALIDATION_ERROR: Phiên chấm không tồn tại.';
  end if;

  if sess_status <> 'DRAFT' then
    raise exception 'VALIDATION_ERROR: Không thể sửa hoặc xóa tiêu chí Rubric khi phiên đã rời trạng thái DRAFT.';
  end if;

  select count(*) into ballot_count
  from public.ballots
  where session_id = target_session_id;

  if ballot_count > 0 then
    raise exception 'VALIDATION_ERROR: Phiên đã phát sinh phiếu chấm, Rubric đã bị khóa để bảo toàn lịch sử.';
  end if;

  return coalesce(new, old);
end;
$$;

create or replace function public.validate_ballot_score_entry()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  crit_max numeric(6,2);
  crit_session uuid;
  ballot_session uuid;
  inc numeric(4,2);
begin
  select max_score, session_id into crit_max, crit_session
  from public.rubric_criteria
  where id = new.criterion_id;

  if crit_max is null then
    raise exception 'VALIDATION_ERROR: Tiêu chí chấm điểm không tồn tại.';
  end if;

  select session_id into ballot_session
  from public.ballots
  where id = new.ballot_id;

  if ballot_session is distinct from crit_session then
    raise exception 'VALIDATION_ERROR: Tiêu chí không thuộc phiên chấm của phiếu này.';
  end if;

  if new.score < 0 or new.score > crit_max then
    raise exception 'VALIDATION_ERROR: Điểm tiêu chí (%) vượt ngoài khoảng [0, %].', new.score, crit_max;
  end if;

  select coalesce(scoring_increment, 0.50) into inc
  from public.session_settings
  where session_id = ballot_session;

  if inc > 0 and mod(round(new.score * 100)::bigint, round(inc * 100)::bigint) <> 0 then
    raise exception 'VALIDATION_ERROR: Điểm (%) phải là bội số của bước nhảy %.', new.score, inc;
  end if;

  return new;
end;
$$;

-- ============================================================================
-- 4. HARDENED RPCs
-- ============================================================================

-- 4.1 Safe self-profile update RPC
create or replace function public.update_my_profile_tx(
  p_full_name text,
  p_theme_preference text default null,
  p_reduced_motion boolean default null
)
returns public.profiles
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
begin
  if v_uid is null then
    raise exception 'AUTH_ERROR: Yêu cầu đăng nhập.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or not v_profile.is_active then
    raise exception 'AUTH_ERROR: Tài khoản không tồn tại hoặc đã bị vô hiệu hóa.';
  end if;

  if char_length(trim(coalesce(p_full_name, ''))) < 1 then
    raise exception 'VALIDATION_ERROR: Họ tên không được để trống.';
  end if;

  if p_theme_preference is not null and p_theme_preference not in ('light', 'dark', 'system') then
    raise exception 'VALIDATION_ERROR: Tùy chọn giao diện không hợp lệ.';
  end if;

  update public.profiles
  set
    full_name = trim(p_full_name),
    theme_preference = coalesce(p_theme_preference, theme_preference),
    reduced_motion = coalesce(p_reduced_motion, reduced_motion)
  where id = v_uid
  returning * into v_profile;

  return v_profile;
end;
$$;

-- 4.2 Exact email lookup for class/session membership assignment (no bulk PII dump)
create or replace function public.find_active_profile_by_email(p_email text)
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
declare
  v_role public.system_role;
begin
  v_role := public.current_system_role();
  if v_role is null or v_role not in ('SUPER_ADMIN', 'ADMIN', 'TEACHER') then
    raise exception 'PERMISSION_ERROR: Chỉ Admin hoặc Giáo viên đang hoạt động mới có quyền tra cứu thành viên theo email.';
  end if;

  return query
  select p.id, p.full_name, p.email, p.system_role, p.is_active
  from public.profiles p
  where lower(p.email) = lower(trim(coalesce(p_email, '')))
    and p.is_active = true
  limit 1;
end;
$$;

-- 4.3 Atomic session wizard RPC
create or replace function public.create_session_tx(
  p_class_id uuid,
  p_title text,
  p_description text default '',
  p_settings jsonb default '{}'::jsonb,
  p_criteria jsonb default '[]'::jsonb
)
returns public.scoring_sessions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_session public.scoring_sessions;
  v_crit jsonb;
  v_idx integer := 0;
  v_max_score numeric(6,2);
  v_default_score numeric(6,2);
begin
  if v_uid is null then
    raise exception 'AUTH_ERROR: Yêu cầu đăng nhập.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or not v_profile.is_active then
    raise exception 'AUTH_ERROR: Tài khoản không tồn tại hoặc đã bị vô hiệu hóa.';
  end if;

  if not public.can_manage_class(p_class_id) then
    raise exception 'PERMISSION_ERROR: Bạn không có quyền tạo phiên chấm cho lớp này.';
  end if;

  if char_length(trim(coalesce(p_title, ''))) < 3 then
    raise exception 'VALIDATION_ERROR: Tên phiên chấm phải có ít nhất 3 ký tự.';
  end if;

  if p_criteria is null or jsonb_typeof(p_criteria) <> 'array' or jsonb_array_length(p_criteria) = 0 then
    raise exception 'VALIDATION_ERROR: Phải cấu hình ít nhất 1 tiêu chí Rubric.';
  end if;

  insert into public.scoring_sessions (
    class_id, title, description, status, created_by
  )
  values (
    p_class_id,
    trim(p_title),
    coalesce(trim(p_description), ''),
    'DRAFT',
    v_uid
  )
  returning * into v_session;

  insert into public.session_settings (
    session_id,
    teacher_weight_enabled,
    teacher_weight_multiplier,
    self_scoring_enabled,
    allow_ballot_editing,
    show_live_results,
    allow_public_results,
    scoring_increment,
    rounding_precision,
    config_version
  )
  values (
    v_session.id,
    coalesce((p_settings ->> 'teacher_weight_enabled')::boolean, false),
    coalesce((p_settings ->> 'teacher_weight_multiplier')::numeric(5,2), 2.00),
    coalesce((p_settings ->> 'self_scoring_enabled')::boolean, false),
    coalesce((p_settings ->> 'allow_ballot_editing')::boolean, false),
    coalesce((p_settings ->> 'show_live_results')::boolean, true),
    coalesce((p_settings ->> 'allow_public_results')::boolean, false),
    coalesce((p_settings ->> 'scoring_increment')::numeric(4,2), 0.50),
    coalesce((p_settings ->> 'rounding_precision')::smallint, 2),
    1
  );

  insert into public.session_members (session_id, user_id, role, is_active)
  values (v_session.id, v_uid, 'TEACHER', true)
  on conflict (session_id, user_id) do update
  set role = 'TEACHER', is_active = true;

  for v_crit in select * from jsonb_array_elements(p_criteria)
  loop
    v_idx := v_idx + 1;
    v_max_score := (v_crit ->> 'max_score')::numeric(6,2);
    v_default_score := coalesce((v_crit ->> 'default_score')::numeric(6,2), 0);

    if v_max_score is null or v_max_score <= 0 then
      raise exception 'VALIDATION_ERROR: Điểm tối đa của tiêu chí thứ % phải > 0.', v_idx;
    end if;
    if v_default_score < 0 or v_default_score > v_max_score then
      raise exception 'VALIDATION_ERROR: Điểm mặc định tiêu chí thứ % phải nằm trong [0, %].', v_idx, v_max_score;
    end if;

    insert into public.rubric_criteria (
      session_id,
      code,
      name,
      description,
      max_score,
      default_score,
      strength_phrase,
      improve_phrase,
      display_order,
      is_required
    )
    values (
      v_session.id,
      coalesce(nullif(trim(v_crit ->> 'code'), ''), 'TC' || v_idx),
      coalesce(nullif(trim(v_crit ->> 'name'), ''), 'Tiêu chí ' || v_idx),
      coalesce(v_crit ->> 'description', ''),
      v_max_score,
      v_default_score,
      coalesce(v_crit ->> 'strength_phrase', ''),
      coalesce(v_crit ->> 'improve_phrase', ''),
      coalesce((v_crit ->> 'display_order')::integer, v_idx),
      coalesce((v_crit ->> 'is_required')::boolean, true)
    );
  end loop;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, class_id, session_id, metadata)
  values (
    v_uid,
    'SESSION_CREATED',
    'scoring_sessions',
    v_session.id::text,
    p_class_id,
    v_session.id,
    jsonb_build_object('title', v_session.title, 'criteria_count', v_idx)
  );

  return v_session;
end;
$$;

-- 4.4 Safe Session Settings Update RPC (enforces reason & audit on LOCKED rule edits)
create or replace function public.update_session_settings_tx(
  p_session_id uuid,
  p_patch jsonb,
  p_reason text default ''
)
returns public.session_settings
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_session public.scoring_sessions;
  v_old public.session_settings;
  v_new public.session_settings;
  v_rules_touched boolean;
begin
  if v_uid is null then
    raise exception 'AUTH_ERROR: Yêu cầu đăng nhập.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or not v_profile.is_active then
    raise exception 'AUTH_ERROR: Tài khoản không tồn tại hoặc đã bị vô hiệu hóa.';
  end if;

  select * into v_session
  from public.scoring_sessions
  where id = p_session_id
  for update;

  if not found then
    raise exception 'VALIDATION_ERROR: Phiên chấm không tồn tại.';
  end if;

  if not public.can_manage_session(p_session_id) then
    raise exception 'PERMISSION_ERROR: Không có quyền thay đổi cấu hình phiên chấm.';
  end if;

  select * into v_old from public.session_settings where session_id = p_session_id for update;
  if not found then
    raise exception 'VALIDATION_ERROR: Không tìm thấy cấu hình phiên.';
  end if;

  v_rules_touched :=
    (p_patch ? 'teacher_weight_enabled' and (p_patch ->> 'teacher_weight_enabled')::boolean is distinct from v_old.teacher_weight_enabled)
    or (p_patch ? 'teacher_weight_multiplier' and (p_patch ->> 'teacher_weight_multiplier')::numeric(5,2) is distinct from v_old.teacher_weight_multiplier)
    or (p_patch ? 'self_scoring_enabled' and (p_patch ->> 'self_scoring_enabled')::boolean is distinct from v_old.self_scoring_enabled)
    or (p_patch ? 'allow_ballot_editing' and (p_patch ->> 'allow_ballot_editing')::boolean is distinct from v_old.allow_ballot_editing)
    or (p_patch ? 'scoring_increment' and (p_patch ->> 'scoring_increment')::numeric(4,2) is distinct from v_old.scoring_increment)
    or (p_patch ? 'rounding_precision' and (p_patch ->> 'rounding_precision')::smallint is distinct from v_old.rounding_precision);

  if v_rules_touched and v_session.status = 'LOCKED' then
    if char_length(trim(coalesce(p_reason, ''))) < 5 then
      raise exception 'VALIDATION_ERROR: Khi phiên đang LOCKED, thay đổi quy tắc tính điểm bắt buộc phải ghi rõ lý do (ít nhất 5 ký tự).';
    end if;
    perform set_config('app.allow_locked_settings_edit', 'true', true);
  end if;

  update public.session_settings
  set
    teacher_weight_enabled = coalesce((p_patch ->> 'teacher_weight_enabled')::boolean, teacher_weight_enabled),
    teacher_weight_multiplier = coalesce((p_patch ->> 'teacher_weight_multiplier')::numeric(5,2), teacher_weight_multiplier),
    self_scoring_enabled = coalesce((p_patch ->> 'self_scoring_enabled')::boolean, self_scoring_enabled),
    allow_ballot_editing = coalesce((p_patch ->> 'allow_ballot_editing')::boolean, allow_ballot_editing),
    show_live_results = coalesce((p_patch ->> 'show_live_results')::boolean, show_live_results),
    allow_public_results = coalesce((p_patch ->> 'allow_public_results')::boolean, allow_public_results),
    scoring_increment = coalesce((p_patch ->> 'scoring_increment')::numeric(4,2), scoring_increment),
    rounding_precision = coalesce((p_patch ->> 'rounding_precision')::smallint, rounding_precision)
  where session_id = p_session_id
  returning * into v_new;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, class_id, session_id, metadata)
  values (
    v_uid,
    'SESSION_SETTINGS_UPDATED',
    'session_settings',
    p_session_id::text,
    v_session.class_id,
    p_session_id,
    jsonb_build_object(
      'reason', trim(coalesce(p_reason, '')),
      'config_version', v_new.config_version,
      'patch', p_patch
    )
  );

  return v_new;
end;
$$;

-- 4.5 Hardened submit_ballot_tx (FOR SHARE lock, strict idempotency + payload_hash, unknown key reject, step check)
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
  v_has_member boolean := false;
  v_existing public.ballots;
  v_ballot public.ballots;
  v_idem text;
  v_payload_hash text;
  v_total numeric(7,2) := 0;
  v_crit record;
  v_raw_val text;
  v_score numeric(6,2);
  v_inc numeric(4,2);
  v_eval_role public.session_member_role;
  v_unknown_key text;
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
  v_payload_hash := encode(
    digest(
      p_session_id::text || '|' || p_target_group_id::text || '|' || p_scores::text || '|' || coalesce(trim(p_note), ''),
      'sha256'
    ),
    'hex'
  );

  -- Strict idempotent replay check (scoped to caller + session + target group + payload)
  select * into v_existing
  from public.ballots
  where idempotency_key = v_idem;

  if found then
    if v_existing.evaluator_id is distinct from v_uid then
      raise exception 'PERMISSION_ERROR: Khóa đồng bộ không thuộc tài khoản đang đăng nhập.';
    end if;
    if v_existing.session_id <> p_session_id
      or v_existing.target_group_id <> p_target_group_id
      or (v_existing.payload_hash is not null and v_existing.payload_hash <> v_payload_hash)
    then
      raise exception 'CONFLICT: Khóa đồng bộ đã được dùng cho một phiếu chấm khác.';
    end if;
    if v_existing.voided_at is not null then
      raise exception 'CONFLICT: Phiếu chấm ứng với khóa đồng bộ này đã bị hủy trước đó.';
    end if;
    return v_existing;
  end if;

  -- Lock session row in SHARE mode so transition_session_status (FOR UPDATE) waits cleanly and prevents races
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

  v_inc := coalesce(v_settings.scoring_increment, 0.50);

  -- Verify target group belongs to session's class
  if not exists (
    select 1 from public.groups
    where id = p_target_group_id and class_id = v_session.class_id
  ) then
    raise exception 'VALIDATION_ERROR: Nhóm được chấm không thuộc lớp của phiên này.';
  end if;

  -- Check caller membership in this session explicitly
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

  -- Enforce self-scoring rule
  if v_has_member
    and v_member.group_id is not null
    and v_member.group_id = p_target_group_id
    and coalesce(v_settings.self_scoring_enabled, false) = false
  then
    raise exception 'PERMISSION_ERROR: Phiên chấm không cho phép thành viên tự chấm cho nhóm của mình.';
  end if;

  -- Reject unexpected criterion keys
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

  -- Validate all required rubric criteria, increment step, and compute total_score strictly server-side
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

  -- Check existing active non-legacy ballot for (session_id, evaluator_id, target_group_id)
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
      session_id,
      evaluator_id,
      evaluator_role,
      target_group_id,
      status,
      total_score,
      note,
      idempotency_key,
      payload_hash,
      is_legacy_unverified,
      revision,
      submitted_at
    )
    values (
      p_session_id,
      v_uid,
      v_eval_role,
      p_target_group_id,
      'SUBMITTED',
      v_total,
      coalesce(p_note, ''),
      v_idem,
      v_payload_hash,
      false,
      1,
      now()
    )
    returning * into v_ballot;
  end if;

  -- Insert validated individual scores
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
      'evaluator_role', v_eval_role
    )
  );

  return v_ballot;
end;
$$;

-- 4.6 Hardened transition_session_status RPC (full state machine + FOR UPDATE + optional reason)
drop function if exists public.transition_session_status(uuid, public.session_status);
create or replace function public.transition_session_status(
  p_session_id uuid,
  p_next_status public.session_status,
  p_reason text default ''
)
returns public.scoring_sessions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_session public.scoring_sessions;
  v_prev_status public.session_status;
  v_crit_count integer;
  v_crit_total numeric(8,2);
begin
  if v_uid is null then
    raise exception 'AUTH_ERROR: Yêu cầu đăng nhập.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or not v_profile.is_active then
    raise exception 'AUTH_ERROR: Tài khoản không tồn tại hoặc đã bị vô hiệu hóa.';
  end if;

  select * into v_session
  from public.scoring_sessions
  where id = p_session_id
  for update;

  if not found then
    raise exception 'VALIDATION_ERROR: Phiên chấm không tồn tại.';
  end if;

  if not public.can_manage_session(p_session_id) then
    raise exception 'PERMISSION_ERROR: Không có quyền thay đổi trạng thái phiên.';
  end if;

  v_prev_status := v_session.status;
  if v_prev_status = p_next_status then
    raise exception 'VALIDATION_ERROR: Phiên đã đang ở trạng thái %.', p_next_status;
  end if;

  -- Strict complete state machine enforcement
  if v_prev_status = 'ARCHIVED' then
    raise exception 'VALIDATION_ERROR: Phiên đã lưu trữ (ARCHIVED) không thể đổi trạng thái.';
  elsif v_prev_status = 'DRAFT' and p_next_status not in ('OPEN', 'ARCHIVED') then
    raise exception 'VALIDATION_ERROR: Từ DRAFT chỉ có thể chuyển sang OPEN hoặc ARCHIVED.';
  elsif v_prev_status = 'OPEN' and p_next_status not in ('LOCKED', 'PUBLISHED', 'ARCHIVED') then
    raise exception 'VALIDATION_ERROR: Từ OPEN không thể quay về %.', p_next_status;
  elsif v_prev_status = 'LOCKED' and p_next_status not in ('OPEN', 'PUBLISHED', 'ARCHIVED') then
    raise exception 'VALIDATION_ERROR: Từ LOCKED không thể chuyển sang %.', p_next_status;
  elsif v_prev_status = 'PUBLISHED' and p_next_status not in ('LOCKED', 'ARCHIVED') then
    raise exception 'VALIDATION_ERROR: Phiên đã PUBLISHED chỉ có thể chuyển sang LOCKED (kèm lý do) hoặc ARCHIVED.';
  end if;

  if (v_prev_status = 'LOCKED' and p_next_status = 'OPEN')
     or (v_prev_status = 'PUBLISHED' and p_next_status = 'LOCKED')
  then
    if char_length(trim(coalesce(p_reason, ''))) < 5 then
      raise exception 'VALIDATION_ERROR: Chuyển từ % sang % bắt buộc phải nhập lý do (ít nhất 5 ký tự).', v_prev_status, p_next_status;
    end if;
  end if;

  if p_next_status in ('OPEN', 'PUBLISHED') then
    select count(*), coalesce(sum(max_score), 0)
    into v_crit_count, v_crit_total
    from public.rubric_criteria
    where session_id = p_session_id;

    if v_crit_count = 0 or v_crit_total <= 0 then
      raise exception 'VALIDATION_ERROR: Phải có ít nhất 1 tiêu chí Rubric với tổng điểm > 0 trước khi mở hoặc công bố phiên.';
    end if;
  end if;

  perform set_config('app.allow_session_status_change', 'true', true);

  update public.scoring_sessions
  set
    status = p_next_status,
    published_at = case when p_next_status = 'PUBLISHED' then coalesce(published_at, now()) else published_at end
  where id = p_session_id
  returning * into v_session;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, class_id, session_id, metadata)
  values (
    v_uid,
    'SESSION_STATUS_CHANGED',
    'scoring_sessions',
    p_session_id::text,
    v_session.class_id,
    p_session_id,
    jsonb_build_object(
      'prev_status', v_prev_status,
      'next_status', p_next_status,
      'reason', trim(coalesce(p_reason, ''))
    )
  );

  return v_session;
end;
$$;

-- 4.7 Hardened Soft-Void Ballot RPC (preserves immutable score snapshot & enforces lifecycle/reason)
drop function if exists public.delete_ballot_tx(uuid);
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

  select * into v_ballot
  from public.ballots
  where id = p_ballot_id and voided_at is null
  for update;

  if not found then
    return false;
  end if;

  select * into v_session
  from public.scoring_sessions
  where id = v_ballot.session_id
  for share;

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

-- 4.8 Hardened Legacy LocalStorage Import RPC (class-scoped auth, DRAFT-only, strict validation without silent clamp)
create or replace function public.import_legacy_ballots_tx(
  p_session_id uuid,
  p_ballots jsonb,
  p_works jsonb default '{}'::jsonb,
  p_teacher_weight boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_session public.scoring_sessions;
  v_settings public.session_settings;
  v_item jsonb;
  v_group public.groups;
  v_crit public.rubric_criteria;
  v_ballot_id uuid;
  v_source_id text;
  v_eval_code text;
  v_target_code text;
  v_imported integer := 0;
  v_skipped integer := 0;
  v_idx integer := 0;
  v_errors jsonb := '[]'::jsonb;
  v_row_valid boolean;
  v_row_err text;
  v_total numeric(7,2);
  v_score numeric(6,2);
  v_inc numeric(4,2);
  v_crit_key text;
  v_raw_val text;
  v_work_key text;
  v_work_title text;
begin
  if v_uid is null then
    raise exception 'AUTH_ERROR: Yêu cầu đăng nhập.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or not v_profile.is_active then
    raise exception 'AUTH_ERROR: Tài khoản không tồn tại hoặc đã bị vô hiệu hóa.';
  end if;

  select * into v_session
  from public.scoring_sessions
  where id = p_session_id
  for update;

  if not found then
    raise exception 'VALIDATION_ERROR: Phiên chấm không tồn tại.';
  end if;

  -- Class-scoped authorization (never trust global role across classes)
  if not (public.is_super_admin() or public.can_manage_class(v_session.class_id)) then
    raise exception 'PERMISSION_ERROR: Chỉ Super Admin hoặc Giáo viên quản lý lớp của phiên này mới có thể nhập dữ liệu cũ.';
  end if;

  if v_session.status <> 'DRAFT' then
    raise exception 'VALIDATION_ERROR: Chỉ có thể nhập dữ liệu cũ vào phiên đang ở trạng thái DRAFT (trạng thái hiện tại: %).', v_session.status;
  end if;

  if p_ballots is not null and jsonb_typeof(p_ballots) <> 'array' then
    raise exception 'VALIDATION_ERROR: Danh sách phiếu import phải là mảng JSON.';
  end if;

  select * into v_settings from public.session_settings where session_id = p_session_id;
  v_inc := coalesce(v_settings.scoring_increment, 0.50);

  if p_works is not null and jsonb_typeof(p_works) = 'object' then
    for v_work_key, v_work_title in
      select key, value from jsonb_each_text(p_works)
    loop
      update public.groups
      set project_title = v_work_title
      where class_id = v_session.class_id
        and code = v_work_key
        and nullif(trim(v_work_title), '') is not null;
    end loop;
  end if;

  if p_teacher_weight then
    update public.session_settings
    set teacher_weight_enabled = true
    where session_id = p_session_id;
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_ballots, '[]'::jsonb))
  loop
    v_idx := v_idx + 1;
    v_row_valid := true;
    v_row_err := null;

    if jsonb_typeof(v_item) <> 'object' then
      v_skipped := v_skipped + 1;
      v_errors := v_errors || jsonb_build_object('index', v_idx, 'error', 'Phần tử không phải JSON object');
      continue;
    end if;

    v_source_id := nullif(trim(v_item ->> 'id'), '');
    v_eval_code := coalesce(nullif(trim(v_item ->> 'evaluator'), ''), 'LEGACY');
    v_target_code := nullif(trim(v_item ->> 'targetGroup'), '');

    if v_source_id is null or v_target_code is null then
      v_skipped := v_skipped + 1;
      v_errors := v_errors || jsonb_build_object('index', v_idx, 'error', 'Thiếu id hoặc targetGroup');
      continue;
    end if;

    if exists (
      select 1 from public.ballots
      where session_id = p_session_id and legacy_source_id = v_source_id and voided_at is null
    ) then
      v_skipped := v_skipped + 1;
      v_errors := v_errors || jsonb_build_object('index', v_idx, 'source_id', v_source_id, 'error', 'Trùng mã phiếu legacy đã import');
      continue;
    end if;

    select * into v_group
    from public.groups
    where class_id = v_session.class_id and code = v_target_code;

    if not found then
      v_skipped := v_skipped + 1;
      v_errors := v_errors || jsonb_build_object('index', v_idx, 'source_id', v_source_id, 'error', 'Không tìm thấy nhóm ' || v_target_code);
      continue;
    end if;

    v_total := 0;
    for v_crit in
      select * from public.rubric_criteria where session_id = p_session_id
    loop
      v_crit_key := lower(v_crit.code);
      v_raw_val := v_item -> 'scores' ->> v_crit_key;

      if v_raw_val is null or trim(v_raw_val) = '' then
        if v_crit.is_required then
          v_row_valid := false;
          v_row_err := 'Thiếu điểm tiêu chí ' || v_crit.code;
          exit;
        else
          v_score := 0;
        end if;
      else
        begin
          v_score := v_raw_val::numeric(6,2);
        exception when others then
          v_row_valid := false;
          v_row_err := 'Điểm không hợp lệ ở tiêu chí ' || v_crit.code;
          exit;
        end;
      end if;

      if v_score < 0 or v_score > v_crit.max_score then
        v_row_valid := false;
        v_row_err := 'Điểm tiêu chí ' || v_crit.code || ' vượt khoảng [0, ' || v_crit.max_score || ']';
        exit;
      end if;

      if v_inc > 0 and mod(round(v_score * 100)::bigint, round(v_inc * 100)::bigint) <> 0 then
        v_row_valid := false;
        v_row_err := 'Điểm tiêu chí ' || v_crit.code || ' không đúng bước nhảy ' || v_inc;
        exit;
      end if;

      v_total := v_total + v_score;
    end loop;

    if not v_row_valid then
      v_skipped := v_skipped + 1;
      v_errors := v_errors || jsonb_build_object('index', v_idx, 'source_id', v_source_id, 'error', v_row_err);
      continue;
    end if;

    insert into public.ballots (
      session_id,
      evaluator_id,
      evaluator_role,
      target_group_id,
      status,
      total_score,
      note,
      idempotency_key,
      is_legacy_unverified,
      legacy_evaluator_code,
      legacy_timestamp,
      legacy_source_id
    )
    values (
      p_session_id,
      null,
      case when v_eval_code = 'GV' then 'TEACHER'::public.session_member_role else 'JUDGE'::public.session_member_role end,
      v_group.id,
      'SUBMITTED',
      v_total,
      coalesce(v_item ->> 'note', ''),
      'legacy_' || p_session_id::text || '_' || v_source_id || '_' || gen_random_uuid()::text,
      true,
      v_eval_code,
      v_item ->> 'timestamp',
      v_source_id
    )
    returning id into v_ballot_id;

    for v_crit in
      select * from public.rubric_criteria where session_id = p_session_id
    loop
      v_crit_key := lower(v_crit.code);
      v_score := coalesce(nullif(trim(v_item -> 'scores' ->> v_crit_key), '')::numeric(6,2), 0);
      insert into public.ballot_scores (ballot_id, criterion_id, score)
      values (v_ballot_id, v_crit.id, v_score);
    end loop;

    v_imported := v_imported + 1;
  end loop;

  insert into public.legacy_import_logs (
    session_id, imported_by, total_detected, total_imported, total_skipped, status, details
  )
  values (
    p_session_id,
    v_uid,
    jsonb_array_length(coalesce(p_ballots, '[]'::jsonb)),
    v_imported,
    v_skipped,
    'COMPLETED',
    jsonb_build_object('teacher_weight_enabled', p_teacher_weight, 'errors', v_errors)
  );

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, class_id, session_id, metadata)
  values (
    v_uid,
    'LEGACY_DATA_IMPORTED',
    'scoring_sessions',
    p_session_id::text,
    v_session.class_id,
    p_session_id,
    jsonb_build_object('imported', v_imported, 'skipped', v_skipped, 'error_count', jsonb_array_length(v_errors))
  );

  return jsonb_build_object('imported', v_imported, 'skipped', v_skipped, 'errors', v_errors);
end;
$$;

-- ============================================================================
-- 5. SCOPED RLS POLICIES (PROFILES, CLASSES, BALLOTS, AUDIT_LOGS, STORAGE)
-- ============================================================================

-- 5.1 Profiles SELECT scoped to self, SUPER_ADMIN, or shared active class/session members
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (public.can_access_profile(id));

-- 5.2 Classes DELETE checks active owner or active SUPER_ADMIN
drop policy if exists classes_delete on public.classes;
create policy classes_delete on public.classes
  for delete to authenticated
  using (
    public.is_super_admin()
    or (owner_id = auth.uid() and public.is_active_user())
  );

-- 5.3 Ballots & Ballot Scores SELECT check active user & exclude voided ballots
drop policy if exists ballots_select on public.ballots;
create policy ballots_select on public.ballots
  for select to authenticated
  using (
    voided_at is null
    and public.is_active_user()
    and (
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
    )
  );

drop policy if exists ballot_scores_select on public.ballot_scores;
create policy ballot_scores_select on public.ballot_scores
  for select to authenticated
  using (
    public.is_active_user()
    and exists (
      select 1 from public.ballots b
      where b.id = ballot_scores.ballot_id
        and b.voided_at is null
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

-- 5.4 Attachments DELETE checks active user
drop policy if exists attachments_delete on public.attachments;
create policy attachments_delete on public.attachments
  for delete to authenticated
  using (
    public.is_active_user()
    and (uploader_id = auth.uid() or public.can_manage_class(class_id))
  );

-- 5.5 Audit Logs SELECT strictly scoped (SUPER_ADMIN sees all; class/session managers see ONLY their scoped events)
drop policy if exists audit_logs_select on public.audit_logs;
create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (
    public.is_super_admin()
    or (class_id is not null and public.can_manage_class(class_id))
    or (session_id is not null and public.can_manage_session(session_id))
  );

-- 5.6 Storage policies guarded against malformed non-UUID folder paths (prevents SQL 22P02 error)
drop policy if exists "Authenticated class members can view project assets" on storage.objects;
create policy "Authenticated class members can view project assets"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'project-assets'
    and public.is_active_user()
    and (
      public.is_super_admin()
      or (
        public.is_safe_uuid((storage.foldername(name))[1])
        and public.is_class_member((storage.foldername(name))[1]::uuid)
      )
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
      or (
        public.is_safe_uuid((storage.foldername(name))[1])
        and public.is_class_member((storage.foldername(name))[1]::uuid)
      )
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
      or (
        public.is_safe_uuid((storage.foldername(name))[1])
        and public.can_manage_class((storage.foldername(name))[1]::uuid)
      )
    )
  );

-- ============================================================================
-- 6. LOCK DOWN FUNCTION EXECUTE PRIVILEGES (REVOKE PUBLIC / ANON)
-- ============================================================================

-- Trigger functions (only invoked by PostgreSQL triggers, never directly callable)
revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.prevent_profile_privilege_escalation() from public, anon, authenticated;
revoke all on function public.guard_rubric_immutability() from public, anon, authenticated;
revoke all on function public.validate_ballot_score_entry() from public, anon, authenticated;
revoke all on function public.guard_session_status_direct_update() from public, anon, authenticated;
revoke all on function public.guard_session_settings_immutability() from public, anon, authenticated;
revoke all on function public.validate_session_member_class_match() from public, anon, authenticated;
revoke all on function public.validate_ballot_class_match() from public, anon, authenticated;
revoke all on function public.validate_attachment_class_match() from public, anon, authenticated;

-- RLS helpers & public RPCs (callable only by authenticated users)
revoke all on function public.is_safe_uuid(text) from public, anon;
revoke all on function public.is_active_user() from public, anon;
revoke all on function public.current_system_role() from public, anon;
revoke all on function public.is_super_admin() from public, anon;
revoke all on function public.can_manage_class(uuid) from public, anon;
revoke all on function public.is_class_member(uuid) from public, anon;
revoke all on function public.can_manage_session(uuid) from public, anon;
revoke all on function public.is_session_member(uuid) from public, anon;
revoke all on function public.can_access_profile(uuid) from public, anon;

grant execute on function public.is_safe_uuid(text) to authenticated;
grant execute on function public.is_active_user() to authenticated;
grant execute on function public.current_system_role() to authenticated;
grant execute on function public.is_super_admin() to authenticated;
grant execute on function public.can_manage_class(uuid) to authenticated;
grant execute on function public.is_class_member(uuid) to authenticated;
grant execute on function public.can_manage_session(uuid) to authenticated;
grant execute on function public.is_session_member(uuid) to authenticated;
grant execute on function public.can_access_profile(uuid) to authenticated;

revoke all on function public.update_my_profile_tx(text, text, boolean) from public, anon;
grant execute on function public.update_my_profile_tx(text, text, boolean) to authenticated;

revoke all on function public.find_active_profile_by_email(text) from public, anon;
grant execute on function public.find_active_profile_by_email(text) to authenticated;

revoke all on function public.create_session_tx(uuid, text, text, jsonb, jsonb) from public, anon;
grant execute on function public.create_session_tx(uuid, text, text, jsonb, jsonb) to authenticated;

revoke all on function public.update_session_settings_tx(uuid, jsonb, text) from public, anon;
grant execute on function public.update_session_settings_tx(uuid, jsonb, text) to authenticated;

revoke all on function public.submit_ballot_tx(uuid, uuid, jsonb, text, text) from public, anon;
grant execute on function public.submit_ballot_tx(uuid, uuid, jsonb, text, text) to authenticated;

revoke all on function public.transition_session_status(uuid, public.session_status, text) from public, anon;
grant execute on function public.transition_session_status(uuid, public.session_status, text) to authenticated;

revoke all on function public.delete_ballot_tx(uuid, text) from public, anon;
grant execute on function public.delete_ballot_tx(uuid, text) to authenticated;

revoke all on function public.import_legacy_ballots_tx(uuid, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.import_legacy_ballots_tx(uuid, jsonb, jsonb, boolean) to authenticated;
