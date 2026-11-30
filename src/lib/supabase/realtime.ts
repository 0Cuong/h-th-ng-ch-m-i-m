import type { RealtimeChannel } from '@supabase/supabase-js';
import { getSupabaseClient } from './client';
import type { RealtimeConnectionState } from '@/types/domain';

export interface RealtimeSubscriptionOptions {
  sessionId: string;
  onChange: (table: string) => void;
  onStatusChange: (state: RealtimeConnectionState) => void;
}

/**
 * Creates a single scoped Supabase Realtime channel per session with strict cleanup
 * and automatic full-refetch notification upon reconnect.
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

  options.onStatusChange('CONNECTING');

  const channelName = `session-sync-${options.sessionId}`;
  const channel: RealtimeChannel = client
    .channel(channelName)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'ballots',
        filter: `session_id=eq.${options.sessionId}`,
      },
      () => {
        if (!disposed) options.onChange('ballots');
      },
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'ballot_scores',
      },
      () => {
        if (!disposed) options.onChange('ballot_scores');
      },
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'scoring_sessions',
        filter: `id=eq.${options.sessionId}`,
      },
      () => {
        if (!disposed) options.onChange('scoring_sessions');
      },
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'session_settings',
        filter: `session_id=eq.${options.sessionId}`,
      },
      () => {
        if (!disposed) options.onChange('session_settings');
      },
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'groups',
      },
      () => {
        if (!disposed) options.onChange('groups');
      },
    )
    .subscribe((status) => {
      if (disposed) return;

      if (status === 'SUBSCRIBED') {
        options.onStatusChange('CONNECTED');
        if (hasConnectedOnce) {
          // Force authoritative refetch after reconnection so missed events are reconciled
          options.onChange('reconnect');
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
    void client.removeChannel(channel);
  };
}
