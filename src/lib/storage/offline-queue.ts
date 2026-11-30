import { createIdempotencyKey } from '@/lib/utils/retry';
import type { PendingSubmission, SyncState } from '@/types/domain';

export function createPendingSubmission(params: {
  sessionId: string;
  targetGroupId: string;
  targetGroupName: string;
  scores: Record<string, number>;
  note: string;
}): PendingSubmission {
  const now = new Date().toISOString();
  return {
    id: createIdempotencyKey('sub'),
    idempotencyKey: createIdempotencyKey('ballot'),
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

export function transitionSyncState(
  item: PendingSubmission,
  nextState: SyncState,
  errorMessage?: string,
): PendingSubmission {
  return {
    ...item,
    syncState: nextState,
    attempts:
      nextState === 'FAILED' || nextState === 'CONFLICT'
        ? item.attempts + 1
        : item.attempts,
    lastError: errorMessage,
    updatedAt: new Date().toISOString(),
  };
}

export function shouldRetainPendingItem(item: PendingSubmission): boolean {
  // Never discard FAILED or CONFLICT items automatically until user resolves or deletes them
  return item.syncState !== 'SYNCED';
}
