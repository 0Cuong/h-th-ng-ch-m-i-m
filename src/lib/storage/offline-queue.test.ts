import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBallotPayloadHash,
  createPendingSubmission,
  isAutomaticRetryDue,
  isItemOwnedByUser,
  isStaleSyncingSubmission,
  isSyncableQueueItem,
  recoverStaleSyncingSubmission,
  shouldRetainPendingItem,
  transitionSyncState,
} from './offline-queue';
import { computeBackoffDelay, createIdempotencyKey } from '../utils/retry';

test('offline queue creates unique idempotency keys, deterministic payloadHash, and preserves non-synced states', () => {
  const k1 = createIdempotencyKey('ballot');
  const k2 = createIdempotencyKey('ballot');
  assert.notEqual(k1, k2);

  const hashA = computeBallotPayloadHash({
    sessionId: 'sess-1',
    targetGroupId: 'G1',
    scores: { tc2: 24, tc1: 28 },
    note: '  Offline test  ',
  });
  const hashB = computeBallotPayloadHash({
    sessionId: 'sess-1',
    targetGroupId: 'G1',
    scores: { tc1: 28, tc2: 24 },
    note: 'Offline test',
  });
  assert.equal(hashA, hashB);

  const item = createPendingSubmission({
    ownerUserId: 'user-a',
    sessionId: 'sess-1',
    targetGroupId: 'G1',
    targetGroupName: 'Nhóm 1',
    scores: { tc1: 28, tc2: 24, tc3: 12, tc4: 8, tc5: 8 },
    note: 'Offline test',
    idempotencyKey: 'fixed-idem-1',
  });

  assert.equal(item.idempotencyKey, 'fixed-idem-1');
  assert.equal(item.ownerUserId, 'user-a');
  assert.equal(item.syncState, 'PENDING_SYNC');
  assert.equal(shouldRetainPendingItem(item), true);
  assert.equal(isItemOwnedByUser(item, 'user-a'), true);
  assert.equal(isItemOwnedByUser(item, 'user-b'), false);
  assert.equal(isSyncableQueueItem(item, 'user-a'), true);
  assert.equal(isSyncableQueueItem(item, 'user-b'), false);

  const syncing = transitionSyncState(item, 'SYNCING');
  assert.equal(syncing.attempts, 0);
  assert.equal(isSyncableQueueItem(syncing, 'user-a'), false);
  assert.equal(isStaleSyncingSubmission(syncing, Date.parse(syncing.updatedAt) + 30_000), false);
  assert.equal(isStaleSyncingSubmission(syncing, Date.parse(syncing.updatedAt) + 180_000), true);
  const recovered = recoverStaleSyncingSubmission(syncing, Date.parse(syncing.updatedAt) + 180_000);
  assert.equal(recovered.syncState, 'PENDING_SYNC');
  assert.equal(recovered.idempotencyKey, syncing.idempotencyKey);
  assert.equal(isSyncableQueueItem(recovered, 'user-a'), true);
  const recoveredImmediatelyAfterLock = recoverStaleSyncingSubmission(
    syncing,
    Date.parse(syncing.updatedAt) + 10,
    0,
  );
  assert.equal(recoveredImmediatelyAfterLock.syncState, 'PENDING_SYNC');
  assert.equal(recoveredImmediatelyAfterLock.idempotencyKey, syncing.idempotencyKey);

  const authReq = transitionSyncState(syncing, 'AUTH_REQUIRED', 'Session expired');
  assert.equal(authReq.attempts, 0);
  assert.equal(isSyncableQueueItem(authReq, 'user-a'), true);

  const failed = transitionSyncState(item, 'FAILED', 'Network timeout', true);
  assert.equal(failed.attempts, 1);
  assert.equal(failed.syncState, 'FAILED');
  assert.ok(failed.nextAttemptAt);
  assert.equal(isAutomaticRetryDue(failed, Date.parse(failed.nextAttemptAt!) - 1), false);
  assert.equal(isAutomaticRetryDue(failed, Date.parse(failed.nextAttemptAt!) + 1), true);
  assert.equal(shouldRetainPendingItem(failed), true);

  const permanentFailure = transitionSyncState(item, 'FAILED', 'Permission denied', false);
  assert.equal(permanentFailure.nextAttemptAt, undefined);
  assert.equal(isAutomaticRetryDue(permanentFailure), false);

  const conflict = transitionSyncState(failed, 'CONFLICT', 'Phiếu đã tồn tại trên server');
  assert.equal(conflict.attempts, 2);
  assert.equal(shouldRetainPendingItem(conflict), true);
  assert.equal(isSyncableQueueItem(conflict, 'user-a'), false);

  const synced = transitionSyncState(item, 'SYNCED');
  assert.equal(shouldRetainPendingItem(synced), false);
});

test('computeBackoffDelay stays within exponential + jitter bounds', () => {
  const d0 = computeBackoffDelay(0, 400, 8000);
  const d2 = computeBackoffDelay(2, 400, 8000);
  assert.ok(d0 >= 400 && d0 <= 500);
  assert.ok(d2 >= 1600 && d2 <= 2000);
});
