import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPendingSubmission,
  shouldRetainPendingItem,
  transitionSyncState,
} from './offline-queue';
import { computeBackoffDelay, createIdempotencyKey } from '../utils/retry';

test('offline queue creates unique idempotency keys and preserves failed/conflict drafts', () => {
  const k1 = createIdempotencyKey('ballot');
  const k2 = createIdempotencyKey('ballot');
  assert.notEqual(k1, k2);

  const item = createPendingSubmission({
    sessionId: 'sess-1',
    targetGroupId: 'G1',
    targetGroupName: 'Nhóm 1',
    scores: { tc1: 28, tc2: 24, tc3: 12, tc4: 8, tc5: 8 },
    note: 'Offline test',
  });

  assert.equal(item.syncState, 'PENDING_SYNC');
  assert.equal(shouldRetainPendingItem(item), true);

  const failed = transitionSyncState(item, 'FAILED', 'Network timeout');
  assert.equal(failed.attempts, 1);
  assert.equal(failed.syncState, 'FAILED');
  assert.equal(shouldRetainPendingItem(failed), true);

  const conflict = transitionSyncState(failed, 'CONFLICT', 'Phiếu đã tồn tại trên server');
  assert.equal(conflict.attempts, 2);
  assert.equal(shouldRetainPendingItem(conflict), true);

  const synced = transitionSyncState(item, 'SYNCED');
  assert.equal(shouldRetainPendingItem(synced), false);
});

test('computeBackoffDelay stays within exponential + jitter bounds', () => {
  const d0 = computeBackoffDelay(0, 400, 8000);
  const d2 = computeBackoffDelay(2, 400, 8000);
  assert.ok(d0 >= 400 && d0 <= 500);
  assert.ok(d2 >= 1600 && d2 <= 2000);
});
