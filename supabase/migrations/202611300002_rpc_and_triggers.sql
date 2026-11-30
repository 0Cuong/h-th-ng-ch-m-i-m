-- 0Cuong Scoring System — Migration 0002: Triggers, Validation, and Transaction-Safe RPCs

-- 1. Prevent privilege escalation on profiles (non-SUPER_ADMIN cannot alter system_role or is_active)
create or replace function public.prevent_profile_privilege_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_role public.system_role;
begin
  if auth.uid() is null then
    -- Service role / migration context
    return new;
  end if;

  select system_role into caller_role
  from public.profiles
  where id = auth.uid();

  if caller_role is distinct from 'SUPER_ADMIN' then
    if new.system_role is distinct from old.system_role then
      raise exception 'PERMISSION_ERROR: Chỉ Super Admin mới có quyền thay đổi vai trò hệ thống.';
    end if;
    if new.is_active is distinct from old.is_active then
      raise exception 'PERMISSION_ERROR: Chỉ Super Admin mới có quyền khóa/mở khóa tài khoản.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_profile_privilege_escalation on public.profiles;
create trigger trg_prevent_profile_privilege_escalation
  before update on public.profiles
  for each row execute function public.prevent_profile_privilege_escalation();

-- 2. Lock rubric_criteria mutations once session has left DRAFT or already has ballots
create or replace function public.guard_rubric_immutability()
returns trigger
language plpgsql
security definer
set search_path = public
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

drop trigger if exists trg_guard_rubric_immutability on public.rubric_criteria;
create trigger trg_guard_rubric_immutability
  before insert or update or delete on public.rubric_criteria
  for each row execute function public.guard_rubric_immutability();

-- 3. Validate ballot_scores against rubric max_score and session increment
create or replace function public.validate_ballot_score_entry()
returns trigger
language plpgsql
security definer
set search_path = public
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

  if inc > 0 and mod(round(new.score * 100), round(inc * 100)) <> 0 then
    raise exception 'VALIDATION_ERROR: Điểm (%) phải là bội số của bước nhảy %.', new.score, inc;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_validate_ballot_score_entry on public.ballot_scores;
create trigger trg_validate_ballot_score_entry
  before insert or update on public.ballot_scores
  for each row execute function public.validate_ballot_score_entry();

-- 4. Server-authoritative ballot submission RPC (never trusts client evaluator_id or total_score)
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
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_session public.scoring_sessions;
  v_settings public.session_settings;
  v_member public.session_members;
  v_existing public.ballots;
  v_ballot public.ballots;
  v_idem text;
  v_total numeric(7,2) := 0;
  v_crit record;
  v_raw_val text;
  v_score numeric(6,2);
  v_eval_role public.session_member_role;
begin
  if v_uid is null then
    raise exception 'AUTH_ERROR: Bạn cần đăng nhập để gửi phiếu chấm.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or not v_profile.is_active then
    raise exception 'AUTH_ERROR: Tài khoản không tồn tại hoặc đã bị vô hiệu hóa.';
  end if;

  v_idem := coalesce(nullif(trim(p_idempotency_key), ''), gen_random_uuid()::text);

  -- Idempotent replay check
  select * into v_existing
  from public.ballots
  where idempotency_key = v_idem;
  if found then
    return v_existing;
  end if;

  select * into v_session
  from public.scoring_sessions
  where id = p_session_id;
  if not found then
    raise exception 'VALIDATION_ERROR: Phiên chấm không tồn tại.';
  end if;

  if v_session.status <> 'OPEN' then
    raise exception 'VALIDATION_ERROR: Phiên chấm hiện đang ở trạng thái %, không thể gửi phiếu mới.', v_session.status;
  end if;

  select * into v_settings
  from public.session_settings
  where session_id = p_session_id;

  -- Verify target group belongs to session's class
  if not exists (
    select 1 from public.groups
    where id = p_target_group_id and class_id = v_session.class_id
  ) then
    raise exception 'VALIDATION_ERROR: Nhóm được chấm không thuộc lớp của phiên này.';
  end if;

  -- Check caller authorization in this session
  select * into v_member
  from public.session_members
  where session_id = p_session_id and user_id = v_uid and is_active = true;

  if v_profile.system_role = 'SUPER_ADMIN' then
    v_eval_role := 'TEACHER';
  elsif exists (
    select 1 from public.classes c
    where c.id = v_session.class_id and c.owner_id = v_uid
  ) then
    v_eval_role := 'TEACHER';
  elsif found and v_member.role in ('TEACHER', 'JUDGE') then
    v_eval_role := v_member.role;
  else
    raise exception 'PERMISSION_ERROR: Tài khoản không có quyền chấm điểm trong phiên này.';
  end if;

  -- Enforce self-scoring rule
  if found and v_member.group_id = p_target_group_id and coalesce(v_settings.self_scoring_enabled, false) = false then
    raise exception 'PERMISSION_ERROR: Phiên chấm không cho phép thành viên tự chấm cho nhóm của mình.';
  end if;

  -- Validate all required rubric criteria and compute total_score strictly server-side
  for v_crit in
    select * from public.rubric_criteria
    where session_id = p_session_id
    order by display_order asc
  loop
    v_raw_val := p_scores ->> v_crit.id::text;
    if v_raw_val is null then
      if v_crit.is_required then
        raise exception 'VALIDATION_ERROR: Thiếu điểm cho tiêu chí % (%).', v_crit.code, v_crit.name;
      else
        v_score := 0;
      end if;
    else
      v_score := v_raw_val::numeric(6,2);
    end if;

    if v_score < 0 or v_score > v_crit.max_score then
      raise exception 'VALIDATION_ERROR: Điểm tiêu chí % phải nằm trong [0, %].', v_crit.code, v_crit.max_score;
    end if;

    v_total := v_total + v_score;
  end loop;

  -- Check existing ballot for (session_id, evaluator_id, target_group_id)
  select * into v_existing
  from public.ballots
  where session_id = p_session_id
    and evaluator_id = v_uid
    and target_group_id = p_target_group_id
    and is_legacy_unverified = false;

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
      false,
      1,
      now()
    )
    returning * into v_ballot;
  end if;

  -- Insert individual scores
  for v_crit in
    select * from public.rubric_criteria
    where session_id = p_session_id
    order by display_order asc
  loop
    v_raw_val := p_scores ->> v_crit.id::text;
    v_score := coalesce(v_raw_val::numeric(6,2), 0);

    insert into public.ballot_scores (ballot_id, criterion_id, score)
    values (v_ballot.id, v_crit.id, v_score);
  end loop;

  -- Record immutable audit log
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    v_uid,
    case when v_ballot.revision > 1 then 'BALLOT_UPDATED' else 'BALLOT_SUBMITTED' end,
    'ballots',
    v_ballot.id::text,
    jsonb_build_object(
      'session_id', p_session_id,
      'target_group_id', p_target_group_id,
      'total_score', v_total,
      'revision', v_ballot.revision
    )
  );

  return v_ballot;
end;
$$;

-- 5. Transition session status with state-machine validation
create or replace function public.transition_session_status(
  p_session_id uuid,
  p_next_status public.session_status
)
returns public.scoring_sessions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_session public.scoring_sessions;
  v_crit_count integer;
begin
  if v_uid is null then
    raise exception 'AUTH_ERROR: Yêu cầu đăng nhập.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  select * into v_session from public.scoring_sessions where id = p_session_id;
  if not found then
    raise exception 'VALIDATION_ERROR: Phiên chấm không tồn tại.';
  end if;

  if v_profile.system_role <> 'SUPER_ADMIN' and not exists (
    select 1 from public.classes c
    where c.id = v_session.class_id and (
      c.owner_id = v_uid or exists (
        select 1 from public.class_members cm
        where cm.class_id = c.id and cm.user_id = v_uid and cm.member_role = 'TEACHER'
      )
    )
  ) then
    raise exception 'PERMISSION_ERROR: Không có quyền thay đổi trạng thái phiên.';
  end if;

  if p_next_status = 'OPEN' then
    select count(*) into v_crit_count from public.rubric_criteria where session_id = p_session_id;
    if v_crit_count = 0 then
      raise exception 'VALIDATION_ERROR: Phải có ít nhất 1 tiêu chí Rubric trước khi mở phiên chấm.';
    end if;
  end if;

  -- State machine validation
  if v_session.status = 'ARCHIVED' then
    raise exception 'VALIDATION_ERROR: Phiên đã lưu trữ (ARCHIVED) không thể đổi trạng thái.';
  end if;

  if v_session.status = 'DRAFT' and p_next_status not in ('OPEN', 'ARCHIVED') then
    raise exception 'VALIDATION_ERROR: Từ DRAFT chỉ có thể chuyển sang OPEN hoặc ARCHIVED.';
  end if;

  update public.scoring_sessions
  set
    status = p_next_status,
    published_at = case when p_next_status = 'PUBLISHED' then coalesce(published_at, now()) else published_at end
  where id = p_session_id
  returning * into v_session;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    v_uid,
    'SESSION_STATUS_CHANGED',
    'scoring_sessions',
    p_session_id::text,
    jsonb_build_object('next_status', p_next_status)
  );

  return v_session;
end;
$$;

-- 6. Safe ballot deletion RPC
create or replace function public.delete_ballot_tx(p_ballot_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_ballot public.ballots;
  v_session public.scoring_sessions;
begin
  if v_uid is null then
    raise exception 'AUTH_ERROR: Yêu cầu đăng nhập.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  select * into v_ballot from public.ballots where id = p_ballot_id;
  if not found then
    return false;
  end if;

  select * into v_session from public.scoring_sessions where id = v_ballot.session_id;
  if v_session.status in ('LOCKED', 'PUBLISHED', 'ARCHIVED') and v_profile.system_role <> 'SUPER_ADMIN' then
    raise exception 'VALIDATION_ERROR: Không thể xóa phiếu khi phiên đang ở trạng thái %.', v_session.status;
  end if;

  if v_profile.system_role <> 'SUPER_ADMIN' and v_ballot.evaluator_id <> v_uid and not exists (
    select 1 from public.classes c
    where c.id = v_session.class_id and c.owner_id = v_uid
  ) then
    raise exception 'PERMISSION_ERROR: Không có quyền xóa phiếu chấm này.';
  end if;

  delete from public.ballots where id = p_ballot_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    v_uid,
    'BALLOT_DELETED',
    'ballots',
    p_ballot_id::text,
    jsonb_build_object('session_id', v_ballot.session_id, 'target_group_id', v_ballot.target_group_id)
  );

  return true;
end;
$$;

-- 7. Transaction-safe Legacy LocalStorage Import RPC (never assigns legacy codes to importer's evaluator_id)
create or replace function public.import_legacy_ballots_tx(
  p_session_id uuid,
  p_ballots jsonb,
  p_works jsonb default '{}'::jsonb,
  p_teacher_weight boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_session public.scoring_sessions;
  v_item jsonb;
  v_group public.groups;
  v_crit public.rubric_criteria;
  v_ballot_id uuid;
  v_source_id text;
  v_eval_code text;
  v_target_code text;
  v_imported integer := 0;
  v_skipped integer := 0;
  v_total numeric(7,2);
  v_score numeric(6,2);
  v_crit_key text;
  v_work_key text;
  v_work_title text;
begin
  if v_uid is null then
    raise exception 'AUTH_ERROR: Yêu cầu đăng nhập.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  select * into v_session from public.scoring_sessions where id = p_session_id;
  if not found then
    raise exception 'VALIDATION_ERROR: Phiên chấm không tồn tại.';
  end if;

  if v_profile.system_role not in ('SUPER_ADMIN', 'ADMIN', 'TEACHER') and not exists (
    select 1 from public.classes c where c.id = v_session.class_id and c.owner_id = v_uid
  ) then
    raise exception 'PERMISSION_ERROR: Chỉ Giáo viên hoặc Quản trị viên mới có thể nhập dữ liệu cũ.';
  end if;

  -- Update group project_title if provided in p_works
  for v_work_key, v_work_title in
    select key, value from jsonb_each_text(coalesce(p_works, '{}'::jsonb))
  loop
    update public.groups
    set project_title = v_work_title
    where class_id = v_session.class_id
      and code = v_work_key
      and nullif(trim(v_work_title), '') is not null;
  end loop;

  -- Optionally apply teacher weight setting
  if p_teacher_weight then
    update public.session_settings
    set teacher_weight_enabled = true
    where session_id = p_session_id;
  end if;

  -- Import each legacy ballot
  for v_item in select * from jsonb_array_elements(coalesce(p_ballots, '[]'::jsonb))
  loop
    v_source_id := v_item ->> 'id';
    v_eval_code := coalesce(v_item ->> 'evaluator', 'LEGACY');
    v_target_code := v_item ->> 'targetGroup';

    if v_source_id is null or v_target_code is null then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    -- Skip duplicates
    if exists (
      select 1 from public.ballots
      where session_id = p_session_id and legacy_source_id = v_source_id
    ) then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    select * into v_group
    from public.groups
    where class_id = v_session.class_id and code = v_target_code;

    if not found then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    v_total := 0;
    for v_crit in
      select * from public.rubric_criteria where session_id = p_session_id
    loop
      v_crit_key := lower(v_crit.code);
      v_score := coalesce((v_item -> 'scores' ->> v_crit_key)::numeric(6,2), 0);
      if v_score < 0 then v_score := 0; end if;
      if v_score > v_crit.max_score then v_score := v_crit.max_score; end if;
      v_total := v_total + v_score;
    end loop;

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
      null, -- Preserve legacy identity as unverified rather than impersonating importer
      case when v_eval_code = 'GV' then 'TEACHER'::public.session_member_role else 'JUDGE'::public.session_member_role end,
      v_group.id,
      'SUBMITTED',
      v_total,
      coalesce(v_item ->> 'note', ''),
      'legacy_' || p_session_id::text || '_' || v_source_id,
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
      v_score := coalesce((v_item -> 'scores' ->> v_crit_key)::numeric(6,2), 0);
      if v_score < 0 then v_score := 0; end if;
      if v_score > v_crit.max_score then v_score := v_crit.max_score; end if;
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
    jsonb_build_object('teacher_weight_enabled', p_teacher_weight)
  );

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    v_uid,
    'LEGACY_DATA_IMPORTED',
    'scoring_sessions',
    p_session_id::text,
    jsonb_build_object('imported', v_imported, 'skipped', v_skipped)
  );

  return jsonb_build_object('imported', v_imported, 'skipped', v_skipped);
end;
$$;
