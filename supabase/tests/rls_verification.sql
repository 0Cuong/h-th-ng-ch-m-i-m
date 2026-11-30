-- CHẤM ĐIỂM & NHẬN XÉT DỰ ÁN STEAM NGỮ VĂN 12 — Adversarial Security & Integrity Verification
-- Chạy trong một transaction (tự động ROLLBACK ở cuối) trên Supabase SQL Editor hoặc psql để kiểm chứng toàn bộ:
--   1. RLS trên mọi bảng public + không có broad FOR ALL policy + audit_logs bất biến
--   2. Thu hồi quyền EXECUTE khỏi PUBLIC / anon
--   3. Mô phỏng đa vai trò (SUPER_ADMIN, ADMIN, TEACHER_A, TEACHER_B, JUDGE_G1, GROUP_MEMBER, VIEWER, DISABLED, ANON)
--      để kiểm chứng cô lập lớp, chống tự chấm, chống leo thang, máy trạng thái phiên, khóa Rubric, và idempotency conflict.

begin;

-- 1. Assert RLS enabled on every public table
do $$
declare
  tbl record;
begin
  for tbl in
    select tablename, rowsecurity
    from pg_tables
    where schemaname = 'public'
  loop
    if not tbl.rowsecurity then
      raise exception 'SECURITY FAILURE: RLS is disabled on public.%', tbl.tablename;
    end if;
  end loop;
  raise notice 'PASS 1: RLS enabled on all public tables.';
end $$;

-- 2. Assert no dangerous FOR ALL policies exist
do $$
declare
  pol record;
begin
  for pol in
    select tablename, policyname, cmd
    from pg_policies
    where schemaname = 'public' and cmd = 'ALL'
  loop
    raise exception 'SECURITY FAILURE: Broad FOR ALL policy found on %.%: %', pol.tablename, pol.policyname, pol.cmd;
  end loop;
  raise notice 'PASS 2: No broad FOR ALL policies detected.';
end $$;

-- 3. Verify immutable audit_logs has no UPDATE or DELETE policies
do $$
begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'audit_logs'
      and cmd in ('UPDATE', 'DELETE')
  ) then
    raise exception 'SECURITY FAILURE: audit_logs must not allow UPDATE or DELETE.';
  end if;
  raise notice 'PASS 3: audit_logs is immutable.';
end $$;

-- 3b. Verify RLS auth.uid() lookups use InitPlan-friendly scalar subqueries.
do $$
declare
  v_policy record;
  v_expression text;
begin
  for v_policy in
    select * from (values
      ('attachments', 'attachments_delete'),
      ('attachments', 'attachments_insert'),
      ('ballot_scores', 'ballot_scores_select'),
      ('ballots', 'ballots_select'),
      ('classes', 'classes_delete'),
      ('classes', 'classes_insert'),
      ('profiles', 'profiles_update_self_or_super'),
      ('scoring_sessions', 'sessions_insert')
    ) as expected(tablename, policyname)
  loop
    select coalesce(qual, '') || ' ' || coalesce(with_check, '')
      into v_expression
    from pg_policies
    where schemaname = 'public'
      and tablename = v_policy.tablename
      and policyname = v_policy.policyname;

    if v_expression is null then
      raise exception 'PERFORMANCE FAILURE: expected policy %.% does not exist.',
        v_policy.tablename, v_policy.policyname;
    end if;

    if position('select auth.uid()' in lower(v_expression)) = 0 then
      raise exception 'PERFORMANCE FAILURE: policy %.% must use (select auth.uid()) for InitPlan evaluation.',
        v_policy.tablename, v_policy.policyname;
    end if;
  end loop;
  raise notice 'PASS 3b: all eight targeted policies use InitPlan-friendly auth.uid() subqueries.';
end $$;

-- 4. Verify anon does NOT hold EXECUTE privilege on critical RPCs or trigger functions
do $$
begin
  if has_function_privilege('anon', 'public.submit_ballot_tx(uuid, uuid, jsonb, text, text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.submit_ballot_tx(uuid, uuid, jsonb, text, text, uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.can_submit_session_ballot(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.can_submit_session_ballot(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.submit_ballot_tx(uuid, uuid, jsonb, text, text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.submit_ballot_tx(uuid, uuid, jsonb, text, text, uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.transition_session_status(uuid, public.session_status, text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.import_legacy_ballots_tx(uuid, jsonb, jsonb, boolean)', 'EXECUTE')
     or has_function_privilege('anon', 'public.prevent_profile_privilege_escalation()', 'EXECUTE')
     or exists (
       select 1
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private')
         and p.prosecdef = true
         and has_function_privilege('anon', p.oid, 'EXECUTE')
     )
  then
    raise exception 'SECURITY FAILURE: anon holds unexpected EXECUTE privilege on sensitive or SECURITY DEFINER functions.';
  end if;

  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and p.prosecdef = true
      and not exists (
        select 1 from unnest(coalesce(p.proconfig, array[]::text[])) cfg
        where cfg like 'search_path=%'
      )
  ) then
    raise exception 'SECURITY FAILURE: a SECURITY DEFINER function has no pinned search_path.';
  end if;

  raise notice 'PASS 4: anon EXECUTE is revoked from SECURITY DEFINER functions and each one pins search_path.';
end $$;

-- 4b. Function search paths are pinned and obsolete Storage RPC helper removed.
do $$
declare
  v_search_path text[];
begin
  select proconfig into v_search_path
  from pg_proc
  where oid = 'public.set_updated_at()'::regprocedure;

  if v_search_path is null or not (v_search_path @> array['search_path=pg_catalog']) then
    raise exception 'SECURITY FAILURE: set_updated_at must pin search_path to pg_catalog.';
  end if;

  if to_regprocedure('public.is_safe_uuid(text)') is not null then
    raise exception 'SECURITY FAILURE: obsolete is_safe_uuid helper is still exposed.';
  end if;

  raise notice 'PASS 4b: Trigger helper search_path is pinned and obsolete Storage helper is removed.';
end $$;

-- 5. Verify multi-persona DB constraints, anti-self-scoring, cross-class isolation, and state machine
--    Note: Uses dummy auth.users inserts inside rolled-back transaction (requires postgres/service_role in SQL Editor).
do $$
declare
  v_super uuid := gen_random_uuid();
  v_teacher_a uuid := gen_random_uuid();
  v_teacher_b uuid := gen_random_uuid();
  v_judge_g1 uuid := gen_random_uuid();
  v_member_g1 uuid := gen_random_uuid();
  v_disabled uuid := gen_random_uuid();
  v_class_a uuid := gen_random_uuid();
  v_class_b uuid := gen_random_uuid();
  v_group_a1 uuid := gen_random_uuid();
  v_group_a2 uuid := gen_random_uuid();
  v_group_b1 uuid := gen_random_uuid();
  v_created_class uuid;
  v_sess_a uuid;
  v_sess_b uuid;
  v_bad_sess uuid;
  v_visible integer;
  v_history_count integer;
  v_history_scores jsonb;
  v_crit_1 uuid;
  v_crit_2 uuid;
  v_ballot public.ballots;
  v_blocked boolean;
begin
  -- Create synthetic auth.users (triggers handle_new_user -> defaults to VIEWER)
  insert into auth.users (id, email)
  values
    (v_super, 'verify_super@example.test'),
    (v_teacher_a, 'verify_ta@example.test'),
    (v_teacher_b, 'verify_tb@example.test'),
    (v_judge_g1, 'verify_jg1@example.test'),
    (v_member_g1, 'verify_mg1@example.test'),
    (v_disabled, 'verify_disabled@example.test');

  update public.profiles set system_role = 'SUPER_ADMIN', is_active = true where id = v_super;
  update public.profiles set system_role = 'TEACHER', is_active = true where id in (v_teacher_a, v_teacher_b);
  update public.profiles set system_role = 'JUDGE', is_active = true where id = v_judge_g1;
  update public.profiles set system_role = 'GROUP_MEMBER', is_active = true where id = v_member_g1;
  update public.profiles set system_role = 'TEACHER', is_active = false where id = v_disabled;

  -- Setup Class A (Teacher A) and Class B (Teacher B)
  insert into public.classes (id, name, school_year, owner_id)
  values
    (v_class_a, 'Verify Class A', '2025-2026', v_teacher_a),
    (v_class_b, 'Verify Class B', '2025-2026', v_teacher_b);

  insert into public.groups (id, class_id, code, name, display_order)
  values
    (v_group_a1, v_class_a, 'G1', 'Group A1', 1),
    (v_group_a2, v_class_a, 'G2', 'Group A2', 2),
    (v_group_b1, v_class_b, 'G1', 'Group B1', 1);

  -- Switch JWT context to Teacher A and verify atomic class creation.
  perform set_config('request.jwt.claim.sub', v_teacher_a::text, true);
  perform set_config('role', 'authenticated', true);

  v_created_class := (public.create_class_tx(
    'Atomic class test',
    'Class creation must include owner membership',
    '2026-2027'
  )).id;
  if not exists (
    select 1 from public.class_members cm
    where cm.class_id = v_created_class and cm.user_id = v_teacher_a and cm.member_role = 'TEACHER'
  ) then
    raise exception 'INTEGRITY FAILURE: create_class_tx did not create owner membership.';
  end if;

  v_sess_a := (public.create_session_tx(
    v_class_a,
    'Phiên kiểm thử A',
    'Test',
    '{"teacher_weight_enabled": true, "self_scoring_enabled": false, "allow_ballot_editing": true}'::jsonb,
    '[{"code":"TC1","name":"Tiêu chí 1","max_score":60,"default_score":50},{"code":"TC2","name":"Tiêu chí 2","max_score":40,"default_score":30}]'::jsonb
  )).id;

  select id into v_crit_1 from public.rubric_criteria where session_id = v_sess_a and code = 'TC1';
  select id into v_crit_2 from public.rubric_criteria where session_id = v_sess_a and code = 'TC2';

  -- Create a second-class session as the database owner for cross-class attachment tests.
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.scoring_sessions (class_id, title, status, created_by)
  values (v_class_b, 'Phiên kiểm thử B', 'DRAFT', v_teacher_b)
  returning id into v_sess_b;

  -- A group from Class B must not be attachable to a Class A session.
  perform set_config('role', 'postgres', true);
  v_blocked := false;
  begin
    insert into public.session_members (session_id, user_id, role, group_id, is_active)
    values (v_sess_a, v_member_g1, 'GROUP_MEMBER', v_group_b1, true);
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'INTEGRITY FAILURE: a Class B group was attached to a Class A session member!';
  end if;

  v_blocked := false;
  begin
    insert into public.ballots (
      session_id, evaluator_id, evaluator_role, target_group_id, status,
      total_score, note, idempotency_key, is_legacy_unverified
    )
    values (
      v_sess_a, v_teacher_a, 'TEACHER', v_group_b1, 'SUBMITTED',
      100, 'cross-class test', 'cross-class-ballot-test', false
    );
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'INTEGRITY FAILURE: a Class B group was used as a Class A ballot target!';
  end if;

  -- Valid metadata path for a group and session in Class A remains accepted.
  insert into public.attachments (
    class_id, session_id, group_id, uploader_id, storage_bucket,
    storage_path, file_name, mime_type, file_size
  )
  values (
    v_class_a, v_sess_a, v_group_a1, v_teacher_a, 'project-assets',
    v_class_a::text || '/' || v_group_a1::text || '/valid.txt',
    'valid.txt', 'text/plain', 1
  );

  -- Cross-class group reference must fail even when all three foreign keys exist.
  v_blocked := false;
  begin
    insert into public.attachments (
      class_id, session_id, group_id, uploader_id, storage_bucket,
      storage_path, file_name, mime_type, file_size
    )
    values (
      v_class_a, v_sess_a, v_group_b1, v_teacher_a, 'project-assets',
      v_class_a::text || '/' || v_group_b1::text || '/bad-group.txt',
      'bad-group.txt', 'text/plain', 1
    );
  exception when check_violation then
    if position('ATTACHMENT_SCOPE_VIOLATION' in sqlerrm) = 0 then raise; end if;
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'INTEGRITY FAILURE: attachment accepted a group from another class!';
  end if;

  -- Session and class must also match.
  v_blocked := false;
  begin
    insert into public.attachments (
      class_id, session_id, group_id, uploader_id, storage_bucket,
      storage_path, file_name, mime_type, file_size
    )
    values (
      v_class_a, v_sess_b, v_group_a1, v_teacher_a, 'project-assets',
      v_class_a::text || '/' || v_group_a1::text || '/bad-session.txt',
      'bad-session.txt', 'text/plain', 1
    );
  exception when check_violation then
    if position('ATTACHMENT_SCOPE_VIOLATION' in sqlerrm) = 0 then raise; end if;
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'INTEGRITY FAILURE: attachment accepted a session from another class!';
  end if;

  -- Storage path must be rooted in the same class and group recorded in metadata.
  v_blocked := false;
  begin
    insert into public.attachments (
      class_id, session_id, group_id, uploader_id, storage_bucket,
      storage_path, file_name, mime_type, file_size
    )
    values (
      v_class_a, v_sess_a, v_group_a1, v_teacher_a, 'project-assets',
      v_class_b::text || '/' || v_group_a1::text || '/bad-path.txt',
      'bad-path.txt', 'text/plain', 1
    );
  exception when check_violation then
    if position('ATTACHMENT_PATH_SCOPE_VIOLATION' in sqlerrm) = 0 then raise; end if;
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'INTEGRITY FAILURE: attachment accepted a cross-class Storage path!';
  end if;

  perform set_config('request.jwt.claim.sub', v_teacher_a::text, true);
  perform set_config('role', 'authenticated', true);

  -- Test 0: authenticated users cannot insert a session that is already OPEN.
  v_blocked := false;
  begin
    insert into public.scoring_sessions (class_id, title, status, created_by)
    values (v_class_a, 'Direct OPEN must fail', 'OPEN', v_teacher_a);
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'INTEGRITY FAILURE: direct INSERT created an OPEN session!';
  end if;

  -- Test 0b: transition to OPEN must reject a rubric whose total is not 100.
  v_bad_sess := (public.create_session_tx(
    v_class_a,
    'Phiên rubric sai tổng',
    'Expected to remain DRAFT',
    '{}'::jsonb,
    '[{"code":"TC1","name":"Tiêu chí thiếu điểm","max_score":60,"default_score":30}]'::jsonb
  )).id;
  v_blocked := false;
  begin
    perform public.transition_session_status(v_bad_sess, 'OPEN', '');
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'INTEGRITY FAILURE: session with a 60-point rubric was opened!';
  end if;

  -- Safe UUID parser must return NULL, not throw, for malformed Storage folder names.
  if public.safe_uuid('not-a-uuid') is not null then
    raise exception 'SECURITY FAILURE: safe_uuid accepted malformed input!';
  end if;

  -- Open session
  perform public.transition_session_status(v_sess_a, 'OPEN', '');

  -- Reset role to postgres to assign members cleanly
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.session_members (session_id, user_id, role, group_id, is_active)
  values
    (v_sess_a, v_judge_g1, 'JUDGE', v_group_a1, true),
    (v_sess_a, v_member_g1, 'GROUP_MEMBER', v_group_a2, true);

  -- The insert above intentionally runs as postgres with an empty JWT subject.
  -- Restore the evaluator identity before testing its authenticated capability.
  perform set_config('request.jwt.claim.sub', v_judge_g1::text, true);
  -- Authoritative session capability must mirror the exact backend eligibility rules.
  if not public.can_submit_session_ballot(v_sess_a) then
    raise exception 'PERMISSION FAILURE: assigned active Judge was not recognized as eligible.';
  end if;

  perform set_config('request.jwt.claim.sub', v_member_g1::text, true);
  if public.can_submit_session_ballot(v_sess_a) then
    raise exception 'PERMISSION FAILURE: GROUP_MEMBER was recognized as an eligible evaluator.';
  end if;

  perform set_config('request.jwt.claim.sub', v_teacher_b::text, true);
  if public.can_submit_session_ballot(v_sess_a) then
    raise exception 'PERMISSION FAILURE: Teacher from another class was recognized as an eligible evaluator.';
  end if;

  perform set_config('request.jwt.claim.sub', v_disabled::text, true);
  if public.can_submit_session_ballot(v_sess_a) then
    raise exception 'PERMISSION FAILURE: Disabled account was recognized as an eligible evaluator.';
  end if;

  perform set_config('request.jwt.claim.sub', v_judge_g1::text, true);

  -- Test A0: a queue item owned by Teacher A must not be submitted after the
  -- browser has switched to Judge G1, even if the current caller is otherwise valid.
  perform set_config('request.jwt.claim.sub', v_judge_g1::text, true);
  perform set_config('role', 'authenticated', true);
  v_blocked := false;
  begin
    perform public.submit_ballot_tx(
      v_sess_a,
      v_group_a2,
      jsonb_build_object(v_crit_1::text, 50, v_crit_2::text, 30),
      '',
      'idem-wrong-owner',
      v_teacher_a
    );
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'SECURITY FAILURE: ballot queue accepted a mismatched expected evaluator!';
  end if;

  -- Test A: Self-scoring by JUDGE_G1 on G1 must fail
  v_blocked := false;
  begin
    perform public.submit_ballot_tx(v_sess_a, v_group_a1, jsonb_build_object(v_crit_1::text, 50, v_crit_2::text, 30), '', 'idem-self', v_judge_g1);
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'SECURITY FAILURE: JUDGE_G1 was allowed to self-score G1!';
  end if;

  -- Test B: Valid peer scoring by JUDGE_G1 on G2 succeeds & ignores forged total
  v_ballot := public.submit_ballot_tx(v_sess_a, v_group_a2, jsonb_build_object(v_crit_1::text, 50.5, v_crit_2::text, 32), 'Good', 'idem-valid-1', v_judge_g1);
  if v_ballot.total_score <> 82.5 then
    raise exception 'INTEGRITY FAILURE: Server computed wrong total_score %', v_ballot.total_score;
  end if;

  -- Test C: Reusing same idempotency_key with DIFFERENT payload must raise CONFLICT.
  v_blocked := false;
  begin
    perform public.submit_ballot_tx(v_sess_a, v_group_a2, jsonb_build_object(v_crit_1::text, 60, v_crit_2::text, 40), 'Tampered', 'idem-valid-1', v_judge_g1);
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'SECURITY FAILURE: Idempotency key accepted differing payload!';
  end if;

  -- Test C2: a previous key must remain idempotent after a later allowed revision.
  v_ballot := public.submit_ballot_tx(
    v_sess_a,
    v_group_a2,
    jsonb_build_object(v_crit_1::text, 60, v_crit_2::text, 40),
    'Edited revision',
    'idem-valid-2',
    v_judge_g1
  );
  if v_ballot.revision <> 2 or v_ballot.total_score <> 100 then
    raise exception 'INTEGRITY FAILURE: second ballot revision was not stored correctly.';
  end if;

  perform set_config('role', 'postgres', true);
  select count(*) into v_history_count
  from public.ballot_revision_history
  where ballot_id = v_ballot.id and revision = 1;
  select scores into v_history_scores
  from public.ballot_revision_history
  where ballot_id = v_ballot.id and revision = 1;
  if v_history_count <> 1
     or (v_history_scores ->> v_crit_1::text)::numeric <> 50.5
     or (v_history_scores ->> v_crit_2::text)::numeric <> 32
  then
    raise exception 'INTEGRITY FAILURE: previous ballot revision scores were not preserved.';
  end if;
  perform set_config('role', 'authenticated', true);

  v_ballot := public.submit_ballot_tx(
    v_sess_a,
    v_group_a2,
    jsonb_build_object(v_crit_1::text, 50.5, v_crit_2::text, 32),
    'Good',
    'idem-valid-1',
    v_judge_g1
  );
  if v_ballot.revision <> 2 or v_ballot.total_score <> 100 then
    raise exception 'INTEGRITY FAILURE: replaying an older key reverted or duplicated the latest ballot.';
  end if;

  -- Test D: GROUP_MEMBER cannot submit ballot
  perform set_config('request.jwt.claim.sub', v_member_g1::text, true);
  v_blocked := false;
  begin
    perform public.submit_ballot_tx(v_sess_a, v_group_a1, jsonb_build_object(v_crit_1::text, 50, v_crit_2::text, 30), '', 'idem-gm', v_member_g1);
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'SECURITY FAILURE: GROUP_MEMBER was allowed to submit a ballot!';
  end if;

  -- Test E: Teacher B cannot access Class A scoring data or import into its session.
  perform set_config('request.jwt.claim.sub', v_teacher_b::text, true);
  select count(*) into v_visible
  from public.ballots
  where session_id = v_sess_a;
  if v_visible <> 0 then
    raise exception 'SECURITY FAILURE: Teacher B read % ballots from Class A!', v_visible;
  end if;

  v_blocked := false;
  begin
    perform public.import_legacy_ballots_tx(v_sess_a, '[]'::jsonb, '{}'::jsonb, false);
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'SECURITY FAILURE: Teacher B imported legacy data into Class A!';
  end if;

  v_blocked := false;
  begin
    perform public.transition_session_status(v_sess_a, 'LOCKED', '');
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'SECURITY FAILURE: Teacher B transitioned Class A session!';
  end if;

  -- Non-manager must not enumerate the email/profile of another class.
  select count(*) into v_visible
  from public.profiles
  where id = v_teacher_a;
  if v_visible <> 0 then
    raise exception 'PRIVACY FAILURE: Teacher B read a profile outside managed classes!';
  end if;

  if to_regprocedure('public.find_active_profile_by_email(text)') is not null then
    raise exception 'PRIVACY FAILURE: unrestricted email lookup signature is still exposed!';
  end if;

  v_blocked := false;
  begin
    perform * from public.find_active_profile_by_email(v_class_a, 'verify_ta@example.test');
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'PRIVACY FAILURE: Teacher B looked up a profile in a class they do not manage!';
  end if;

  -- Test F: Self privilege escalation blocked
  v_blocked := false;
  begin
    update public.profiles set system_role = 'SUPER_ADMIN' where id = v_teacher_b;
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'SECURITY FAILURE: Teacher B escalated own role to SUPER_ADMIN!';
  end if;

  -- Test G: Disabled user can read only its own status row, but cannot update or access others.
  perform set_config('request.jwt.claim.sub', v_disabled::text, true);
  select count(*) into v_visible from public.profiles where id = v_disabled;
  if v_visible <> 1 then
    raise exception 'AUTH FAILURE: Disabled account cannot read its own profile status.';
  end if;
  select count(*) into v_visible from public.profiles where id = v_teacher_a;
  if v_visible <> 0 then
    raise exception 'SECURITY FAILURE: Disabled account read another user profile.';
  end if;

  v_blocked := false;
  begin
    perform public.update_my_profile_tx('Disabled Attacker', 'dark', true);
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'SECURITY FAILURE: Disabled account updated profile!';
  end if;

  -- Test H: State machine prevents PUBLISHED -> OPEN or direct status update
  perform set_config('request.jwt.claim.sub', v_teacher_a::text, true);
  perform public.transition_session_status(v_sess_a, 'PUBLISHED', '');
  v_blocked := false;
  begin
    perform public.transition_session_status(v_sess_a, 'OPEN', 'Bypass');
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'INTEGRITY FAILURE: Session transitioned PUBLISHED -> OPEN!';
  end if;

  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'PASS 5: All multi-persona RLS, anti-self-scoring, cross-class isolation, idempotency, and state machine checks passed.';
end $$;

rollback;
