import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { APP_CONFIG } from '@/app/app-config';
import { useAuth } from '@/features/authentication/auth-context';
import { computeWeightedGroupStats, getRubricMaxTotal, sortStatsByRank } from '@/lib/analytics/scoring';
import { subscribeToSessionRealtime } from '@/lib/supabase/realtime';
import { supabaseApi } from '@/services/supabase-api';
import { useApp } from '@/stores/app-context';

export function useActiveScoringData(preferredSource?: 'cloud' | 'sandbox') {
  const queryClient = useQueryClient();
  const { status: authStatus } = useAuth();
  const { sandbox, setRealtimeState } = useApp();

  const canUseCloud = APP_CONFIG.isSupabaseConfigured && authStatus === 'AUTHENTICATED';
  const [source, setSource] = useState<'cloud' | 'sandbox'>(
    preferredSource ?? (canUseCloud ? 'cloud' : 'sandbox'),
  );
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');

  const effectiveSource = canUseCloud ? source : 'sandbox';
  const isCloud = canUseCloud && effectiveSource === 'cloud';

  const classesQuery = useQuery({
    queryKey: ['classes'],
    queryFn: ({ signal }) => supabaseApi.listClasses(signal),
    enabled: isCloud,
  });

  const sessionsQuery = useQuery({
    queryKey: ['sessions', 'ALL'],
    queryFn: ({ signal }) => supabaseApi.listSessions(undefined, signal),
    enabled: isCloud,
  });

  const activeSessionId = useMemo(() => {
    if (!isCloud) return sandbox.settings.session_id;
    if (selectedSessionId) return selectedSessionId;
    const list = sessionsQuery.data ?? [];
    return (
      list.find((s) => s.status === 'OPEN')?.id ??
      list.find((s) => s.status === 'PUBLISHED')?.id ??
      list[0]?.id ??
      ''
    );
  }, [isCloud, sandbox.settings.session_id, selectedSessionId, sessionsQuery.data]);

  const bundleQuery = useQuery({
    queryKey: ['session-bundle', activeSessionId],
    queryFn: ({ signal }) => supabaseApi.getSessionBundle(activeSessionId, signal),
    enabled: isCloud && Boolean(activeSessionId),
  });

  const ballotsQuery = useQuery({
    queryKey: ['ballots', activeSessionId],
    queryFn: ({ signal }) => supabaseApi.listBallotsBySession(activeSessionId, { signal }),
    enabled: isCloud && Boolean(activeSessionId),
  });

  const activeClassId = bundleQuery.data?.session.class_id;

  useEffect(() => {
    if (!isCloud || !activeSessionId) {
      setRealtimeState('DISCONNECTED');
      return;
    }
    const unsub = subscribeToSessionRealtime({
      sessionId: activeSessionId,
      classId: activeClassId,
      onStatusChange: setRealtimeState,
      onChange: () => {
        void queryClient.invalidateQueries({ queryKey: ['ballots', activeSessionId] });
        void queryClient.invalidateQueries({ queryKey: ['session-bundle', activeSessionId] });
      },
    });
    return unsub;
  }, [activeClassId, activeSessionId, isCloud, queryClient, setRealtimeState]);

  const groups = useMemo(
    () => (isCloud ? bundleQuery.data?.groups ?? [] : sandbox.groups),
    [bundleQuery.data?.groups, isCloud, sandbox.groups],
  );
  const criteria = useMemo(
    () => (isCloud ? bundleQuery.data?.criteria ?? [] : sandbox.criteria),
    [bundleQuery.data?.criteria, isCloud, sandbox.criteria],
  );
  const ballots = useMemo(
    () =>
      (isCloud ? ballotsQuery.data ?? [] : sandbox.ballots).filter(
        (b) => b.status !== 'VOIDED' && !b.voided_at,
      ),
    [ballotsQuery.data, isCloud, sandbox.ballots],
  );
  const settings = useMemo(
    () => (isCloud && bundleQuery.data ? bundleQuery.data.settings : sandbox.settings),
    [bundleQuery.data, isCloud, sandbox.settings],
  );
  const templates = useMemo(
    () => (isCloud && bundleQuery.data ? bundleQuery.data.templates : sandbox.templates),
    [bundleQuery.data, isCloud, sandbox.templates],
  );

  const stats = useMemo(
    () =>
      computeWeightedGroupStats({
        groups,
        criteria,
        ballots,
        settings,
        templates,
      }),
    [ballots, criteria, groups, settings, templates],
  );

  const rankedStats = useMemo(() => sortStatsByRank(stats), [stats]);
  const maxTotal = useMemo(() => getRubricMaxTotal(criteria), [criteria]);

  const activeSession = isCloud ? bundleQuery.data?.session : undefined;
  const activeClass = isCloud
    ? (classesQuery.data ?? []).find((c) => c.id === activeSession?.class_id)
    : undefined;

  return {
    canUseCloud,
    isCloud,
    source: effectiveSource,
    setSource,
    sessions: sessionsQuery.data ?? [],
    activeSessionId,
    setSelectedSessionId,
    activeSession,
    className: activeClass?.name ?? 'Lớp 12A17 — THPT Lương Văn Can',
    sessionTitle: activeSession?.title ?? 'Dự án STEAM Ngữ Văn 12 (Thực hành cục bộ)',
    groups,
    criteria,
    ballots,
    settings,
    templates,
    stats,
    rankedStats,
    maxTotal,
    isLoading: isCloud && (sessionsQuery.isLoading || bundleQuery.isLoading || ballotsQuery.isLoading),
    refetch: () => {
      if (isCloud && activeSessionId) {
        void queryClient.invalidateQueries({ queryKey: ['ballots', activeSessionId] });
        void queryClient.invalidateQueries({ queryKey: ['session-bundle', activeSessionId] });
      }
    },
  };
}
