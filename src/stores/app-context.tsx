import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_COMMENT_TEMPLATES,
  DEFAULT_SESSION_SETTINGS,
  LEGACY_DEFAULT_CRITERIA,
  LEGACY_DEFAULT_GROUPS,
  LEGACY_DEMO_BALLOTS,
  LEGACY_DEMO_WORKS,
  SANDBOX_SESSION_ID,
} from '@/constants/legacy-seed';
import { useAuth } from '@/features/authentication/auth-context';
import { useSystemReducedMotion } from '@/lib/gsap/motion';
import {
  enqueueAndClearDraftTx,
  listPendingSubmissions,
  loadPreferences,
  loadSandboxState,
  putPendingSubmission,
  removePendingSubmission,
  savePreferences,
  saveSandboxState,
  withQueueSyncLease,
  type SandboxStateRecord,
} from '@/lib/storage/indexeddb';
import {
  createPendingSubmission,
  isItemOwnedByUser,
  isSyncableQueueItem,
  isAutomaticRetryDue,
  recoverStaleSyncingSubmission,
  transitionSyncState,
} from '@/lib/storage/offline-queue';
import { classifyError } from '@/lib/utils/errors';
import { createIdempotencyKey } from '@/lib/utils/retry';
import { supabaseApi } from '@/services/supabase-api';
import type {
  BallotRecord,
  CommentTemplate,
  GroupEntity,
  PendingSubmission,
  RealtimeConnectionState,
  RubricCriterion,
  ThemeMode,
} from '@/types/domain';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  message: string;
}

interface AppContextValue {
  isOnline: boolean;
  theme: ThemeMode;
  setTheme: (next: ThemeMode) => void;
  reducedMotionPref: boolean;
  effectiveReducedMotion: boolean;
  setReducedMotionPref: (next: boolean) => void;
  realtimeState: RealtimeConnectionState;
  setRealtimeState: (state: RealtimeConnectionState) => void;
  lastSyncedAt: string | null;
  markSyncedNow: () => void;
  toasts: ToastMessage[];
  pushToast: (type: ToastMessage['type'], message: string) => void;
  dismissToast: (id: string) => void;
  // Offline queue (strictly scoped to signed-in ownerUserId)
  pendingSubmissions: PendingSubmission[];
  allStoredQueueCount: number;
  enqueueOfflineBallot: (params: {
    sessionId: string;
    targetGroupId: string;
    targetGroupName: string;
    scores: Record<string, number>;
    note: string;
    idempotencyKey?: string;
    draftKey?: string;
  }) => Promise<PendingSubmission>;
  syncPendingQueue: (force?: boolean) => Promise<{ synced: number; failed: number }>;
  removePendingItem: (id: string) => Promise<void>;
  // Local Sandbox state (explicitly labeled as local IndexedDB practice mode)
  sandbox: SandboxStateRecord;
  sandboxReady: boolean;
  submitSandboxBallot: (params: {
    evaluatorCode: string;
    targetGroupId: string;
    scores: Record<string, number>;
    note: string;
    workTitle?: string;
  }) => Promise<BallotRecord>;
  deleteSandboxBallot: (ballotId: string) => Promise<void>;
  toggleSandboxTeacherWeight: (enabled: boolean) => Promise<void>;
  updateSandboxGroupWork: (groupId: string, projectTitle: string) => Promise<void>;
  updateSandboxGroups: (groups: GroupEntity[]) => Promise<void>;
  updateSandboxCriteria: (criteria: RubricCriterion[]) => Promise<void>;
  updateSandboxTemplates: (templates: CommentTemplate[]) => Promise<void>;
  loadSandboxDemoData: () => Promise<void>;
  clearSandboxData: () => Promise<void>;
}

const DEFAULT_SANDBOX: SandboxStateRecord = {
  id: 'default',
  groups: LEGACY_DEFAULT_GROUPS,
  criteria: LEGACY_DEFAULT_CRITERIA,
  settings: DEFAULT_SESSION_SETTINGS,
  ballots: [],
  templates: DEFAULT_COMMENT_TEMPLATES,
  updatedAt: new Date().toISOString(),
};

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { profile, status: authStatus } = useAuth();
  const systemReducedMotion = useSystemReducedMotion();

  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [themeState, setThemeState] = useState<ThemeMode>('system');
  const [themeDirty, setThemeDirty] = useState(false);
  const [reducedMotionState, setReducedMotionState] = useState<boolean>(false);
  const [motionDirty, setMotionDirty] = useState(false);
  const [realtimeStateRaw, setRealtimeState] = useState<RealtimeConnectionState>('DISCONNECTED');
  const realtimeState: RealtimeConnectionState =
    authStatus === 'AUTHENTICATED' ? realtimeStateRaw : 'DISCONNECTED';
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [allPendingSubmissions, setAllPendingSubmissions] = useState<PendingSubmission[]>([]);
  const [sandbox, setSandbox] = useState<SandboxStateRecord>(DEFAULT_SANDBOX);
  const [sandboxReady, setSandboxReady] = useState<boolean>(false);

  const toastTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const syncInFlightRef = useRef<boolean>(false);

  const pushToast = useCallback((type: ToastMessage['type'], message: string) => {
    const id = createIdempotencyKey('toast');
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    const timer = setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
      toastTimers.current.delete(id);
    }, 3600);
    toastTimers.current.set(id, timer);
  }, []);

  const dismissToast = useCallback((id: string) => {
    const t = toastTimers.current.get(id);
    if (t) {
      clearTimeout(t);
      toastTimers.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  useEffect(() => {
    const timersMap = toastTimers.current;
    return () => {
      for (const timer of timersMap.values()) {
        clearTimeout(timer);
      }
      timersMap.clear();
    };
  }, []);

  // Load persisted preferences, pending queue, and local sandbox state from IndexedDB
  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        const [prefs, pending, savedSandbox] = await Promise.all([
          loadPreferences(),
          listPendingSubmissions().catch(() => [] as PendingSubmission[]),
          loadSandboxState().catch(() => undefined),
        ]);
        if (!mounted) return;
        setThemeState(prefs.theme);
        setReducedMotionState(prefs.reducedMotion);
        setLastSyncedAt(prefs.lastSyncedAt);
        setAllPendingSubmissions(pending);
        if (savedSandbox) {
          setSandbox(savedSandbox);
        }
      } finally {
        if (mounted) setSandboxReady(true);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const theme: ThemeMode = !themeDirty && profile ? profile.theme_preference : themeState;
  const reducedMotionPref: boolean =
    !motionDirty && profile ? profile.reduced_motion : reducedMotionState;

  useEffect(() => {
    const applyTheme = () => {
      const prefersDark =
        typeof window !== 'undefined' &&
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;
      const shouldDark = theme === 'dark' || (theme === 'system' && prefersDark);
      document.documentElement.classList.toggle('dark', shouldDark);
    };

    applyTheme();
    if (theme !== 'system' || typeof window === 'undefined' || !window.matchMedia) {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', applyTheme);
    return () => mq.removeEventListener('change', applyTheme);
  }, [theme]);

  const effectiveReducedMotion = systemReducedMotion || reducedMotionPref;

  useEffect(() => {
    document.documentElement.classList.toggle('reduced-motion', effectiveReducedMotion);
  }, [effectiveReducedMotion]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const currentUserId = profile?.id ?? null;

  const setTheme = useCallback(
    (next: ThemeMode) => {
      setThemeDirty(true);
      setThemeState(next);
      void savePreferences({
        id: 'prefs',
        theme: next,
        reducedMotion: reducedMotionPref,
        lastSyncedAt,
      });
    },
    [lastSyncedAt, reducedMotionPref],
  );

  const setReducedMotionPref = useCallback(
    (next: boolean) => {
      setMotionDirty(true);
      setReducedMotionState(next);
      void savePreferences({
        id: 'prefs',
        theme,
        reducedMotion: next,
        lastSyncedAt,
      });
    },
    [lastSyncedAt, theme],
  );

  const markSyncedNow = useCallback(() => {
    const now = new Date().toISOString();
    setLastSyncedAt(now);
    void savePreferences({
      id: 'prefs',
      theme,
      reducedMotion: reducedMotionPref,
      lastSyncedAt: now,
    });
  }, [reducedMotionPref, theme]);

  // Scope visible/syncable pending queue strictly to the active authenticated user
  const pendingSubmissions = useMemo(
    () =>
      currentUserId
        ? allPendingSubmissions.filter((item) => isItemOwnedByUser(item, currentUserId))
        : [],
    [allPendingSubmissions, currentUserId],
  );

  const enqueueOfflineBallot = useCallback(
    async (params: {
      sessionId: string;
      targetGroupId: string;
      targetGroupName: string;
      scores: Record<string, number>;
      note: string;
      idempotencyKey?: string;
      draftKey?: string;
    }) => {
      if (!currentUserId) {
        throw new Error('AUTH_ERROR: Không xác định được tài khoản sở hữu phiếu chờ đồng bộ.');
      }
      const item = createPendingSubmission({
        ownerUserId: currentUserId,
        sessionId: params.sessionId,
        targetGroupId: params.targetGroupId,
        targetGroupName: params.targetGroupName,
        scores: params.scores,
        note: params.note,
        idempotencyKey: params.idempotencyKey,
      });
      await enqueueAndClearDraftTx(item, params.draftKey);
      const latest = await listPendingSubmissions();
      setAllPendingSubmissions(latest);
      return item;
    },
    [currentUserId],
  );

  const removePendingItem = useCallback(
    async (id: string) => {
      const target = allPendingSubmissions.find((item) => item.id === id);
      if (target && currentUserId && target.ownerUserId && target.ownerUserId !== currentUserId) {
        return;
      }
      await removePendingSubmission(id);
      setAllPendingSubmissions((prev) => prev.filter((item) => item.id !== id));
    },
    [allPendingSubmissions, currentUserId],
  );

  const syncPendingQueue = useCallback(async (force = true): Promise<{ synced: number; failed: number }> => {
    if (!isOnline || authStatus !== 'AUTHENTICATED' || !currentUserId) {
      return { synced: 0, failed: pendingSubmissions.length };
    }
    if (syncInFlightRef.current) {
      return { synced: 0, failed: 0 };
    }

    syncInFlightRef.current = true;
    try {
      const leasedResult = await withQueueSyncLease(async () => {
        const items = await listPendingSubmissions();
        // The cross-tab lease is exclusive at this point, so any persisted SYNCING
        // item belongs to a worker that stopped before it could persist its result.
        // Recover immediately; waiting a fixed age can strand queue items forever
        // when no further online/auth event occurs.
        const recoveredItems = items.map((item) =>
          recoverStaleSyncingSubmission(item, Date.now(), 0),
        );
        const recoveredWrites = recoveredItems.filter((item, index) => item !== items[index]);
        if (recoveredWrites.length > 0) {
          await Promise.all(recoveredWrites.map((item) => putPendingSubmission(item)));
          setAllPendingSubmissions(recoveredItems);
        }
        const mySyncables = recoveredItems.filter(
          (item) =>
            isSyncableQueueItem(item, currentUserId) &&
            (force || item.syncState !== 'FAILED' || isAutomaticRetryDue(item)),
        );
        let synced = 0;
        let failed = 0;

        for (const item of mySyncables) {
          const syncingItem = transitionSyncState(item, 'SYNCING');
          await putPendingSubmission(syncingItem);
          setAllPendingSubmissions((prev) =>
            prev.map((p) => (p.id === item.id ? syncingItem : p)),
          );

          try {
            await supabaseApi.submitBallotViaRpc({
              sessionId: item.sessionId,
              targetGroupId: item.targetGroupId,
              scores: item.scores,
              note: item.note,
              idempotencyKey: item.idempotencyKey,
              expectedEvaluatorId: item.ownerUserId,
            });
            await removePendingSubmission(item.id);
            synced += 1;
          } catch (err) {
            const classified = classifyError(err);
            const nextState =
              classified.code === 'CONFLICT'
                ? 'CONFLICT'
                : classified.code === 'AUTH_ERROR'
                  ? 'AUTH_REQUIRED'
                  : 'FAILED';
            await putPendingSubmission(
              transitionSyncState(syncingItem, nextState, classified.userMessage, classified.retryable),
            );
            failed += 1;
          }
        }

        const remaining = await listPendingSubmissions();
        setAllPendingSubmissions(remaining);
        if (synced > 0) markSyncedNow();
        return { synced, failed };
      });

      return leasedResult ?? { synced: 0, failed: 0 };
    } finally {
      syncInFlightRef.current = false;
    }
  }, [authStatus, currentUserId, isOnline, markSyncedNow, pendingSubmissions.length]);

  // Automatic queue recovery on reconnect / authentication / tab focus
  useEffect(() => {
    if (!isOnline || authStatus !== 'AUTHENTICATED' || !currentUserId) return;
    const hasPending = pendingSubmissions.some(
      (item) =>
        item.syncState === 'PENDING_SYNC' ||
        item.syncState === 'AUTH_REQUIRED' ||
        item.syncState === 'SYNCING' ||
        isAutomaticRetryDue(item),
    );
    if (hasPending) {
      void syncPendingQueue(false).then((res) => {
        if (res.synced > 0) {
          pushToast('success', `Đã tự động đồng bộ ${res.synced} phiếu chờ lên Supabase.`);
        }
      });
    }
  }, [authStatus, currentUserId, isOnline, pendingSubmissions, pushToast, syncPendingQueue]);

  // A queue item can become eligible while this tab is backgrounded. Re-check
  // immediately when the user returns instead of waiting for another network event.
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      void syncPendingQueue(false).then((res) => {
        if (res.synced > 0) {
          pushToast('success', `Đã khôi phục và đồng bộ ${res.synced} phiếu chờ lên Supabase.`);
        }
      });
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [pushToast, syncPendingQueue]);

  // Schedule a bounded retry for transient failures. Permanent errors, conflicts,
  // authentication failures and exhausted retries remain manual-recovery items.
  useEffect(() => {
    if (!isOnline || authStatus !== 'AUTHENTICATED' || !currentUserId) return;
    const retryTimes = pendingSubmissions
      .filter((item) => item.syncState === 'FAILED' && item.nextAttemptAt)
      .map((item) => Date.parse(item.nextAttemptAt as string))
      .filter((time) => Number.isFinite(time));
    if (retryTimes.length === 0) return;
    const nextRetryAt = Math.min(...retryTimes);
    const timer = window.setTimeout(() => {
      void syncPendingQueue(false);
    }, Math.max(0, nextRetryAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [authStatus, currentUserId, isOnline, pendingSubmissions, syncPendingQueue]);

  // Local Sandbox Mutations
  const persistSandbox = useCallback(async (next: SandboxStateRecord) => {
    const stamped = { ...next, updatedAt: new Date().toISOString() };
    setSandbox(stamped);
    await saveSandboxState(stamped);
  }, []);

  const submitSandboxBallot = useCallback(
    async (params: {
      evaluatorCode: string;
      targetGroupId: string;
      scores: Record<string, number>;
      note: string;
      workTitle?: string;
    }) => {
      const total = sandbox.criteria.reduce(
        (sum, c) => sum + (params.scores[c.id] ?? 0),
        0,
      );
      const isTeacher = params.evaluatorCode === 'GV';
      const newBallot: BallotRecord = {
        id: createIdempotencyKey('sb'),
        session_id: SANDBOX_SESSION_ID,
        evaluator_id: null,
        evaluator_name: isTeacher
          ? 'Giáo viên / BGK'
          : `Đại diện ${params.evaluatorCode.replace('G', 'Nhóm ')}`,
        evaluator_role: isTeacher ? 'TEACHER' : 'JUDGE',
        target_group_id: params.targetGroupId,
        status: 'SUBMITTED',
        total_score: total,
        note: params.note.trim(),
        idempotency_key: createIdempotencyKey('sb_idem'),
        is_legacy_unverified: false,
        legacy_evaluator_code: params.evaluatorCode,
        legacy_timestamp: new Date().toLocaleTimeString('vi-VN', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        legacy_source_id: null,
        revision: 1,
        submitted_at: new Date().toISOString(),
        scores: { ...params.scores },
      };

      const nextGroups = params.workTitle?.trim()
        ? sandbox.groups.map((g) =>
            g.id === params.targetGroupId
              ? { ...g, project_title: params.workTitle!.trim() }
              : g,
          )
        : sandbox.groups;

      await persistSandbox({
        ...sandbox,
        groups: nextGroups,
        ballots: [newBallot, ...sandbox.ballots],
      });

      return newBallot;
    },
    [persistSandbox, sandbox],
  );

  const deleteSandboxBallot = useCallback(
    async (ballotId: string) => {
      await persistSandbox({
        ...sandbox,
        ballots: sandbox.ballots.filter((b) => b.id !== ballotId),
      });
    },
    [persistSandbox, sandbox],
  );

  const toggleSandboxTeacherWeight = useCallback(
    async (enabled: boolean) => {
      await persistSandbox({
        ...sandbox,
        settings: { ...sandbox.settings, teacher_weight_enabled: enabled },
      });
    },
    [persistSandbox, sandbox],
  );

  const updateSandboxGroupWork = useCallback(
    async (groupId: string, projectTitle: string) => {
      await persistSandbox({
        ...sandbox,
        groups: sandbox.groups.map((g) =>
          g.id === groupId ? { ...g, project_title: projectTitle } : g,
        ),
      });
    },
    [persistSandbox, sandbox],
  );

  const updateSandboxGroups = useCallback(
    async (groups: GroupEntity[]) => {
      await persistSandbox({ ...sandbox, groups });
    },
    [persistSandbox, sandbox],
  );

  const updateSandboxCriteria = useCallback(
    async (criteria: RubricCriterion[]) => {
      await persistSandbox({ ...sandbox, criteria });
    },
    [persistSandbox, sandbox],
  );

  const updateSandboxTemplates = useCallback(
    async (templates: CommentTemplate[]) => {
      await persistSandbox({ ...sandbox, templates });
    },
    [persistSandbox, sandbox],
  );

  const loadSandboxDemoData = useCallback(async () => {
    const nextGroups = sandbox.groups.map((g) => ({
      ...g,
      project_title: LEGACY_DEMO_WORKS[g.code] ?? g.project_title,
    }));
    await persistSandbox({
      ...sandbox,
      groups: nextGroups,
      ballots: LEGACY_DEMO_BALLOTS,
    });
  }, [persistSandbox, sandbox]);

  const clearSandboxData = useCallback(async () => {
    await persistSandbox({
      ...sandbox,
      groups: sandbox.groups.map((g) => ({ ...g, project_title: '' })),
      ballots: [],
    });
  }, [persistSandbox, sandbox]);

  const value = useMemo<AppContextValue>(
    () => ({
      isOnline,
      theme,
      setTheme,
      reducedMotionPref,
      effectiveReducedMotion,
      setReducedMotionPref,
      realtimeState,
      setRealtimeState,
      lastSyncedAt,
      markSyncedNow,
      toasts,
      pushToast,
      dismissToast,
      pendingSubmissions,
      allStoredQueueCount: allPendingSubmissions.length,
      enqueueOfflineBallot,
      syncPendingQueue,
      removePendingItem,
      sandbox,
      sandboxReady,
      submitSandboxBallot,
      deleteSandboxBallot,
      toggleSandboxTeacherWeight,
      updateSandboxGroupWork,
      updateSandboxGroups,
      updateSandboxCriteria,
      updateSandboxTemplates,
      loadSandboxDemoData,
      clearSandboxData,
    }),
    [
      isOnline,
      theme,
      setTheme,
      reducedMotionPref,
      effectiveReducedMotion,
      setReducedMotionPref,
      realtimeState,
      lastSyncedAt,
      markSyncedNow,
      toasts,
      pushToast,
      dismissToast,
      pendingSubmissions,
      allPendingSubmissions.length,
      enqueueOfflineBallot,
      syncPendingQueue,
      removePendingItem,
      sandbox,
      sandboxReady,
      submitSandboxBallot,
      deleteSandboxBallot,
      toggleSandboxTeacherWeight,
      updateSandboxGroupWork,
      updateSandboxGroups,
      updateSandboxCriteria,
      updateSandboxTemplates,
      loadSandboxDemoData,
      clearSandboxData,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp phải được gọi bên trong AppProvider');
  return ctx;
}
