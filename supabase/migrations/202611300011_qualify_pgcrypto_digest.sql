-- 0CUONG SCORING SYSTEM — Migration 0011: qualify pgcrypto in privileged RPC
-- pgcrypto is installed in Supabase's extensions schema. SECURITY DEFINER functions
-- pin search_path to public/pg_temp, so digest must be schema-qualified rather than
-- broadening the function search_path.

begin;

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
    extensions.digest(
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

-- The 6-argument public wrapper added in migration 0009 calls this internal RPC.
-- Keep the internal overload unavailable to API roles.
revoke all on function public.submit_ballot_tx(uuid, uuid, jsonb, text, text)
  from public, anon, authenticated;

grant execute on function public.submit_ballot_tx(uuid, uuid, jsonb, text, text, uuid)
  to authenticated;

commit;
