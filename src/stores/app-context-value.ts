import { createContext } from 'react';
import type {
  BallotRecord,
  CommentTemplate,
  GroupEntity,
  PendingSubmission,
  RealtimeConnectionState,
  RubricCriterion,
  ThemeMode,
} from '@/types/domain';
import type { SandboxStateRecord } from '@/lib/storage/indexeddb';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  message: string;
}

export interface AppContextValue {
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

export const AppContext = createContext<AppContextValue | null>(null);
