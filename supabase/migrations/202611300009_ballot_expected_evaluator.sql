-- 0CUONG SCORING SYSTEM — Migration 0009: bind ballot submission to the expected evaluator
-- Prevent a queue item created by account A from being submitted after the browser
-- switches to account B while a queue worker is already running.

begin;

-- The previous five-argument implementation remains as an internal function.
-- It is no longer directly executable by PostgREST's authenticated role.
revoke all on function public.submit_ballot_tx(uuid, uuid, jsonb, text, text)
  from public, anon, authenticated;

create or replace function public.submit_ballot_tx(
  p_session_id uuid,
  p_target_group_id uuid,
  p_scores jsonb,
  p_note text,
  p_idempotency_key text,
  p_expected_evaluator_id uuid
)
returns public.ballots
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'AUTH_ERROR: Bạn cần đăng nhập để gửi phiếu chấm.';
  end if;

  if p_expected_evaluator_id is null
     or p_expected_evaluator_id is distinct from auth.uid()
  then
    raise exception 'AUTH_ERROR: Tài khoản hiện tại không khớp với tài khoản đã tạo phiếu chờ đồng bộ. Hãy đăng nhập đúng tài khoản sở hữu phiếu.';
  end if;

  -- The internal implementation derives evaluator identity from auth.uid(),
  -- validates authorization and state, and enforces server-side idempotency.
  return public.submit_ballot_tx(
    p_session_id,
    p_target_group_id,
    p_scores,
    p_note,
    p_idempotency_key
  );
end;
$$;

revoke all on function public.submit_ballot_tx(uuid, uuid, jsonb, text, text, uuid)
  from public, anon;
grant execute on function public.submit_ballot_tx(uuid, uuid, jsonb, text, text, uuid)
  to authenticated;

commit;
