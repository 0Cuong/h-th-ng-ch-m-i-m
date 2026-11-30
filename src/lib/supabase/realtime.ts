import type { RealtimeChannel } from '@supabase/supabase-js';
import { getSupabaseClient } from './client';
import type { RealtimeConnectionState } from '@/types/domain';

export interface RealtimeSubscriptionOptions {
  sessionId: string;
  classId?: string;
  onChange: (reasons: string[]) => void;
  onStatusChange: (state: RealtimeConnectionState) => void;
}

/**
 * Creates a single scoped Supabase Realtime channel per session with strict cleanup,
 * class-scoped group filtering, 250ms change batching, and reconnect authoritative refetch.
 */
export function subscribeToSessionRealtime(
  options: RealtimeSubscriptionOptions,
): () => void {
  const client = getSupabaseClient();
  if (!client) {
    options.onStatusChange('UNAVAILABLE');
    return () => undefined;
  }

  let hasConnectedOnce = false;
  let disposed = false;
  let batchTimer: ReturnType<typeof setTimeout> | null = null;
  const pendingReasons = new Set<string>();

  const scheduleNotify = (reason: string, immediate = false) => {
    if (disposed) return;
    pendingReasons.add(reason);
    if (immediate) {
      if (batchTimer) {
        clearTimeout(batchTimer);
        batchTimer = null;
      }
      const list = Array.from(pendingReasons);
      pendingReasons.clear();
      options.onChange(list);
      return;
    }
    if (!batchTimer) {
      batchTimer = setTimeout(() => {
        batchTimer = null;
        if (disposed || pendingReasons.size === 0) return;
        const list = Array.from(pendingReasons);
        pendingReasons.clear();
        options.onChange(list);
      }, 250);
    }
  };

  options.onStatusChange('CONNECTING');

  const channelName = `session-sync-${options.sessionId}-${options.classId ?? 'no-class'}`;
  let builder: RealtimeChannel = client
    .channel(channelName)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'ballots',
        filter: `session_id=eq.${options.sessionId}`,
      },
      () => scheduleNotify('ballots'),
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'scoring_sessions',
        filter: `id=eq.${options.sessionId}`,
      },
      () => scheduleNotify('scoring_sessions'),
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'session_settings',
        filter: `session_id=eq.${options.sessionId}`,
      },
      () => scheduleNotify('session_settings'),
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'session_members',
        filter: `session_id=eq.${options.sessionId}`,
      },
      () => scheduleNotify('session_members'),
    );

  if (options.classId) {
    builder = builder.on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'groups',
        filter: `class_id=eq.${options.classId}`,
      },
      () => scheduleNotify('groups'),
    );
  }

  const channel = builder.subscribe((status) => {
    if (disposed) return;

    if (status === 'SUBSCRIBED') {
      options.onStatusChange('CONNECTED');
      if (hasConnectedOnce) {
        scheduleNotify('reconnect', true);
      }
      hasConnectedOnce = true;
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      options.onStatusChange(hasConnectedOnce ? 'RECONNECTING' : 'UNAVAILABLE');
    } else if (status === 'CLOSED') {
      options.onStatusChange('DISCONNECTED');
    }
  });

  return () => {
    disposed = true;
    if (batchTimer) {
      clearTimeout(batchTimer);
      batchTimer = null;
    }
    pendingReasons.clear();
    void client.removeChannel(channel);
  };
}
