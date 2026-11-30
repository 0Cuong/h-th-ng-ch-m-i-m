import { computeBackoffDelay, createIdempotencyKey } from '@/lib/utils/retry';
import type { PendingSubmission, SyncState } from '@/types/domain';

export function computeBallotPayloadHash(params: {
  sessionId: string;
  targetGroupId: string;
  scores: Record<string, number>;
  note: string;
}): string {
  const sortedScores = Object.keys(params.scores)
    .sort()
    .map((k) => `${k}:${Number(params.scores[k]).toFixed(2)}`)
    .join('|');
  const raw = `${params.sessionId}::${params.targetGroupId}::${sortedScores}::${params.note.trim()}`;
  // Deterministic 53-bit FNV/cyrb hash for quick client payload comparison
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export function createPendingSubmission(params: {
  ownerUserId: string;
  sessionId: string;
  targetGroupId: string;
  targetGroupName: string;
  scores: Record<string, number>;
  note: string;
  idempotencyKey?: string;
}): PendingSubmission {
  const now = new Date().toISOString();
  return {
    id: createIdempotencyKey('sub'),
    ownerUserId: params.ownerUserId,
    idempotencyKey: params.idempotencyKey || createIdempotencyKey('ballot'),
    payloadHash: computeBallotPayloadHash({
      sessionId: params.sessionId,
      targetGroupId: params.targetGroupId,
      scores: params.scores,
      note: params.note,
    }),
    sessionId: params.sessionId,
    targetGroupId: params.targetGroupId,
    targetGroupName: params.targetGroupName,
    scores: { ...params.scores },
    note: params.note,
    syncState: 'PENDING_SYNC',
    attempts: 0,
    createdAt: now,
    updatedAt: now,
  };
}

export const MAX_AUTOMATIC_SYNC_RETRIES = 6;

export function transitionSyncState(
  item: PendingSubmission,
  nextState: SyncState,
  errorMessage?: string,
  retryable = false,
): PendingSubmission {
  const now = Date.now();
  const attempts =
    nextState === 'FAILED' || nextState === 'CONFLICT'
      ? item.attempts + 1
      : item.attempts;
  const nextAttemptAt =
    nextState === 'FAILED' && retryable && attempts <= MAX_AUTOMATIC_SYNC_RETRIES
      ? new Date(now + computeBackoffDelay(attempts - 1)).toISOString()
      : undefined;

  return {
    ...item,
    syncState: nextState,
    attempts,
    nextAttemptAt,
    lastError: errorMessage,
    updatedAt: new Date(now).toISOString(),
  };
}

export function isAutomaticRetryDue(item: PendingSubmission, now = Date.now()): boolean {
  if (item.syncState !== 'FAILED' || !item.nextAttemptAt) return false;
  const retryAt = Date.parse(item.nextAttemptAt);
  return Number.isFinite(retryAt) && retryAt <= now;
}

export function shouldRetainPendingItem(item: PendingSubmission): boolean {
  // Retain DRAFT, PENDING_SYNC, SYNCING, FAILED, CONFLICT, AUTH_REQUIRED until synced or explicitly discarded
  return item.syncState !== 'SYNCED';
}

export function isItemOwnedByUser(item: PendingSubmission, userId: string | null | undefined): boolean {
  if (!userId) return false;
  // Legacy queue items written before ownerUserId existed must not silently auto-submit as a different user
  return item.ownerUserId === userId;
}

export function isSyncableQueueItem(item: PendingSubmission, userId: string | null | undefined): boolean {
  if (!isItemOwnedByUser(item, userId)) return false;
  return item.syncState === 'PENDING_SYNC' || item.syncState === 'FAILED' || item.syncState === 'AUTH_REQUIRED';
}
export const SYNCING_STALE_AFTER_MS = 2 * 60 * 1000;

/**
 * A tab may be closed after persisting SYNCING but before it records the result.
 * Recover only old leases; active queue workers remain protected by the cross-tab
 * lock and the server-side idempotency key.
 */
export function isStaleSyncingSubmission(
  item: PendingSubmission,
  now = Date.now(),
  staleAfterMs = SYNCING_STALE_AFTER_MS,
): boolean {
  if (item.syncState !== 'SYNCING') return false;
  const updatedAt = Date.parse(item.updatedAt);
  return !Number.isFinite(updatedAt) || now - updatedAt >= staleAfterMs;
}

export function recoverStaleSyncingSubmission(
  item: PendingSubmission,
  now = Date.now(),
  staleAfterMs = SYNCING_STALE_AFTER_MS,
): PendingSubmission {
  if (!isStaleSyncingSubmission(item, now, staleAfterMs)) return item;
  return {
    ...item,
    syncState: 'PENDING_SYNC',
    lastError: 'Lần đồng bộ trước bị gián đoạn. Phiếu được khôi phục và sẽ thử lại bằng cùng idempotency key.',
    updatedAt: new Date(now).toISOString(),
  };
}

