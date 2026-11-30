import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  BallotRecord,
  CommentTemplate,
  GroupEntity,
  OfflineDraft,
  PendingSubmission,
  RubricCriterion,
  SessionSettings,
  ThemeMode,
} from '@/types/domain';

export interface SandboxStateRecord {
  id: 'default';
  groups: GroupEntity[];
  criteria: RubricCriterion[];
  settings: SessionSettings;
  ballots: BallotRecord[];
  templates: CommentTemplate[];
  updatedAt: string;
}

export interface UserPreferencesRecord {
  id: 'prefs';
  theme: ThemeMode;
  reducedMotion: boolean;
  lastSyncedAt: string | null;
}

interface ScoringDBSchema extends DBSchema {
  drafts: {
    key: string;
    value: OfflineDraft;
  };
  pending_submissions: {
    key: string;
    value: PendingSubmission;
  };
  sandbox_state: {
    key: string;
    value: SandboxStateRecord;
  };
  preferences: {
    key: string;
    value: UserPreferencesRecord;
  };
}

const DB_NAME = '0cuong_scoring_db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<ScoringDBSchema>> | null = null;

export function getLocalDB(): Promise<IDBPDatabase<ScoringDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<ScoringDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('drafts')) {
          db.createObjectStore('drafts', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('pending_submissions')) {
          db.createObjectStore('pending_submissions', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('sandbox_state')) {
          db.createObjectStore('sandbox_state', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('preferences')) {
          db.createObjectStore('preferences', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

export async function saveDraft(draft: OfflineDraft): Promise<void> {
  const db = await getLocalDB();
  await db.put('drafts', draft);
}

export async function loadDraft(key: string): Promise<OfflineDraft | undefined> {
  const db = await getLocalDB();
  return db.get('drafts', key);
}

export async function deleteDraft(key: string): Promise<void> {
  const db = await getLocalDB();
  await db.delete('drafts', key);
}

export async function listPendingSubmissions(): Promise<PendingSubmission[]> {
  const db = await getLocalDB();
  return db.getAll('pending_submissions');
}

export async function putPendingSubmission(item: PendingSubmission): Promise<void> {
  const db = await getLocalDB();
  await db.put('pending_submissions', item);
}

export async function removePendingSubmission(id: string): Promise<void> {
  const db = await getLocalDB();
  await db.delete('pending_submissions', id);
}

export async function loadSandboxState(): Promise<SandboxStateRecord | undefined> {
  const db = await getLocalDB();
  return db.get('sandbox_state', 'default');
}

export async function saveSandboxState(state: SandboxStateRecord): Promise<void> {
  const db = await getLocalDB();
  await db.put('sandbox_state', state);
}

export async function loadPreferences(): Promise<UserPreferencesRecord> {
  try {
    const db = await getLocalDB();
    const prefs = await db.get('preferences', 'prefs');
    if (prefs) return prefs;
  } catch {
    // Fallback cleanly if IndexedDB is blocked in private mode
  }
  return { id: 'prefs', theme: 'system', reducedMotion: false, lastSyncedAt: null };
}

export async function savePreferences(prefs: UserPreferencesRecord): Promise<void> {
  try {
    const db = await getLocalDB();
    await db.put('preferences', prefs);
  } catch {
    // Ignore storage quota / private mode error cleanly
  }
}
