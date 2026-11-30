#!/usr/bin/env bash
set -Eeuo pipefail

DB_URL="${1:-${DB_URL:-}}"
if [[ -z "$DB_URL" ]]; then
  echo "ERROR: pass the local Supabase DB_URL as the first argument or environment variable." >&2
  exit 2
fi
if ! command -v psql >/dev/null 2>&1; then
  echo "ERROR: psql is required." >&2
  exit 2
fi

SESSION_ID="22222222-2222-4222-8222-222222221217"
DUPLICATE_KEY="ci-concurrency-duplicate-key"
LOCK_RACE_KEY="ci-concurrency-submit-vs-lock"

EVALUATOR_ID="$(psql "$DB_URL" -XAtq --set ON_ERROR_STOP=1 --command \
  "select created_by from public.scoring_sessions where id = '$SESSION_ID'")"
GROUP_1_ID="$(psql "$DB_URL" -XAtq --set ON_ERROR_STOP=1 --command \
  "select id from public.groups where class_id = (select class_id from public.scoring_sessions where id = '$SESSION_ID') and code = 'G1'")"
GROUP_2_ID="$(psql "$DB_URL" -XAtq --set ON_ERROR_STOP=1 --command \
  "select id from public.groups where class_id = (select class_id from public.scoring_sessions where id = '$SESSION_ID') and code = 'G2'")"
SCORES_JSON="$(psql "$DB_URL" -XAtq --set ON_ERROR_STOP=1 --command \
  "select coalesce(jsonb_object_agg(id::text, default_score), '{}'::jsonb)::text from public.rubric_criteria where session_id = '$SESSION_ID'")"

for value in "$EVALUATOR_ID" "$GROUP_1_ID" "$GROUP_2_ID" "$SCORES_JSON"; do
  if [[ -z "$value" ]]; then
    echo "ERROR: seeded class/session/evaluator/group/rubric fixtures are incomplete." >&2
    exit 1
  fi
done

if [[ "$(psql "$DB_URL" -XAtq --set ON_ERROR_STOP=1 --command "select status from public.scoring_sessions where id = '$SESSION_ID'")" != "OPEN" ]]; then
  echo "ERROR: concurrency tests require the seeded session to be OPEN." >&2
  exit 1
fi

run_duplicate_submit() {
  local label="$1"
  psql "$DB_URL" -XAtq --set ON_ERROR_STOP=1 \
    --set evaluator="$EVALUATOR_ID" \
    --set session_id="$SESSION_ID" \
    --set group_id="$GROUP_1_ID" \
    --set scores="$SCORES_JSON" <<'SQL'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', :'evaluator', true);
select (public.submit_ballot_tx(
  :'session_id'::uuid,
  :'group_id'::uuid,
  :'scores'::jsonb,
  'Concurrent idempotency regression',
  'ci-concurrency-duplicate-key',
  :'evaluator'::uuid
)).id;
commit;
SQL
}

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

# Two independent PostgreSQL connections send the exact same key and payload.
# Both requests must succeed and resolve to one durable ballot/idempotency row.
run_duplicate_submit first >"$TMP_DIR/duplicate-1.log" 2>&1 &
PID_1=$!
run_duplicate_submit second >"$TMP_DIR/duplicate-2.log" 2>&1 &
PID_2=$!
wait "$PID_1"
wait "$PID_2"

BALLOT_COUNT="$(psql "$DB_URL" -XAtq --set ON_ERROR_STOP=1 --command \
  "select count(*) from public.ballots where idempotency_key = '$DUPLICATE_KEY'")"
KEY_COUNT="$(psql "$DB_URL" -XAtq --set ON_ERROR_STOP=1 --command \
  "select count(*) from public.ballot_idempotency_keys where idempotency_key = '$DUPLICATE_KEY'")"
if [[ "$BALLOT_COUNT" != "1" || "$KEY_COUNT" != "1" ]]; then
  echo "FAIL: duplicate concurrent submit created ballot_count=$BALLOT_COUNT key_count=$KEY_COUNT" >&2
  cat "$TMP_DIR"/duplicate-*.log >&2
  exit 1
fi
echo "PASS: two independent submits with the same idempotency key created exactly one ballot."

# Hold a row-level UPDATE lock from connection A, then send a submit from
# connection B. The submit must wait for the lock and observe the committed
# LOCKED state; it must not commit using a stale OPEN snapshot.
LOCK_LOG="$TMP_DIR/lock.log"
SUBMIT_LOG="$TMP_DIR/submit.log"
psql "$DB_URL" -XAt --set ON_ERROR_STOP=1 \
  --set session_id="$SESSION_ID" \
  --set evaluator="$EVALUATOR_ID" >"$LOCK_LOG" 2>&1 <<'SQL' &
begin;
select id from public.scoring_sessions where id = :'session_id'::uuid for update;
\echo LOCK_ACQUIRED
select pg_sleep(2);
set local role authenticated;
select set_config('request.jwt.claim.sub', :'evaluator', true);
select id from public.transition_session_status(
  :'session_id'::uuid,
  'LOCKED'::public.session_status,
  'Concurrent lock regression'
);
commit;
SQL
LOCK_PID=$!

LOCK_READY=false
for _ in $(seq 1 100); do
  if grep -q "LOCK_ACQUIRED" "$LOCK_LOG"; then
    LOCK_READY=true
    break
  fi
  if ! kill -0 "$LOCK_PID" 2>/dev/null; then
    cat "$LOCK_LOG" >&2
    echo "FAIL: lock transaction exited before acquiring the session row." >&2
    wait "$LOCK_PID" || true
    exit 1
  fi
  sleep 0.05
done
if [[ "$LOCK_READY" != "true" ]]; then
  kill "$LOCK_PID" 2>/dev/null || true
  wait "$LOCK_PID" || true
  cat "$LOCK_LOG" >&2
  echo "FAIL: timed out waiting for the lock transaction." >&2
  exit 1
fi

set +e
psql "$DB_URL" -XAt --set ON_ERROR_STOP=1 \
  --set evaluator="$EVALUATOR_ID" \
  --set session_id="$SESSION_ID" \
  --set group_id="$GROUP_2_ID" \
  --set scores="$SCORES_JSON" >"$SUBMIT_LOG" 2>&1 <<'SQL'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', :'evaluator', true);
select (public.submit_ballot_tx(
  :'session_id'::uuid,
  :'group_id'::uuid,
  :'scores'::jsonb,
  'Submit racing with session lock',
  'ci-concurrency-submit-vs-lock',
  :'evaluator'::uuid
)).id;
commit;
SQL
SUBMIT_STATUS=$?
set -e

wait "$LOCK_PID"

SESSION_STATUS="$(psql "$DB_URL" -XAtq --set ON_ERROR_STOP=1 --command \
  "select status from public.scoring_sessions where id = '$SESSION_ID'")"
RACE_BALLOT_COUNT="$(psql "$DB_URL" -XAtq --set ON_ERROR_STOP=1 --command \
  "select count(*) from public.ballots where idempotency_key = '$LOCK_RACE_KEY'")"

if [[ "$SUBMIT_STATUS" -eq 0 || "$SESSION_STATUS" != "LOCKED" || "$RACE_BALLOT_COUNT" != "0" ]]; then
  echo "FAIL: submit-vs-lock race status=$SUBMIT_STATUS session=$SESSION_STATUS ballot_count=$RACE_BALLOT_COUNT" >&2
  echo "--- lock transaction ---" >&2
  cat "$LOCK_LOG" >&2
  echo "--- submit transaction ---" >&2
  cat "$SUBMIT_LOG" >&2
  exit 1
fi
if ! grep -Eqi "status.*LOCKED|đang ở trạng thái LOCKED|LOCKED.*không thể gửi" "$SUBMIT_LOG"; then
  echo "FAIL: submit was rejected, but not with the expected locked-session validation." >&2
  cat "$SUBMIT_LOG" >&2
  exit 1
fi

echo "PASS: submit waited for the concurrent lock and was rejected after the session became LOCKED."
echo "PASS: independent-connection concurrency regression completed."
