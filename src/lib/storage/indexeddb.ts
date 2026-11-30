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

interface QueueSyncLeaseRecord {
  id: 'queue';
  token: string;
  expiresAt: number;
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
  sync_leases: {
    key: 'queue';
    value: QueueSyncLeaseRecord;
  };
}

const DB_NAME = '0cuong_scoring_db';
const DB_VERSION = 2;

let dbPromise: Promise<IDBPDatabase<ScoringDBSchema>> | null = null;
let dbInstance: IDBPDatabase<ScoringDBSchema> | null = null;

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
        if (!db.objectStoreNames.contains('sync_leases')) {
          db.createObjectStore('sync_leases', { keyPath: 'id' });
        }
      },
      blocked() {
        console.warn('[IndexedDB] Upgrade bị chặn bởi tab khác đang mở.');
      },
      blocking() {
        // A newer app version is waiting for this connection. Release it so
        // the schema upgrade can finish instead of leaving every other tab blocked.
        dbInstance?.close();
        dbInstance = null;
        dbPromise = null;
      },
      terminated() {
        dbInstance = null;
        dbPromise = null;
      },
    })
      .then((db) => {
        dbInstance = db;
        return db;
      })
      .catch((err) => {
        dbPromise = null;
        dbInstance = null;
        throw err;
      });
  }
  return dbPromise;
}

export async function probeIndexedDB(): Promise<{ available: boolean; message: string }> {
  try {
    if (typeof indexedDB === 'undefined') {
      return { available: false, message: 'Trình duyệt không hỗ trợ IndexedDB' };
    }
    const db = await getLocalDB();
    await db.count('pending_submissions');
    return { available: true, message: 'IndexedDB sẵn sàng' };
  } catch (err) {
    return {
      available: false,
      message: err instanceof Error ? err.message : 'Không thể mở IndexedDB (Private mode / Quota)',
    };
  }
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

/**
 * Atomically saves a pending offline submission AND removes the local form draft
 * inside one IndexedDB readwrite transaction so neither can diverge on crash.
 */
export async function enqueueAndClearDraftTx(
  item: PendingSubmission,
  draftKey?: string,
): Promise<void> {
  const db = await getLocalDB();
  const tx = db.transaction(['pending_submissions', 'drafts'], 'readwrite');
  await tx.objectStore('pending_submissions').put(item);
  if (draftKey) {
    await tx.objectStore('drafts').delete(draftKey);
  }
  await tx.done;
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

/**
 * Cross-tab exclusive queue lease. Web Locks is preferred; IndexedDB readwrite
 * transactions provide an atomic compare-and-set fallback. Never run an unlocked
 * queue worker when browser storage is unavailable.
 */
export async function withQueueSyncLease<T>(fn: () => Promise<T>): Promise<T | null> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.locks &&
    typeof navigator.locks.request === 'function'
  ) {
    return navigator.locks.request(
      'steam_van12_queue_sync',
      { ifAvailable: true },
      async (lock) => {
        if (!lock) return null;
        return fn();
      },
    );
  }

  const LEASE_DURATION_MS = 5 * 60 * 1000;
  const LEASE_RENEW_INTERVAL_MS = 60 * 1000;
  const token =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2)}`;

  const writeLease = async (expiresAt: number, onlyIfOwned: boolean): Promise<boolean> => {
    const db = await getLocalDB();
    const tx = db.transaction('sync_leases', 'readwrite');
    const existing = await tx.store.get('queue');
    if (onlyIfOwned && existing?.token !== token) {
      await tx.done;
      return false;
    }
    if (!onlyIfOwned && existing && existing.expiresAt > Date.now()) {
      await tx.done;
      return false;
    }
    await tx.store.put({ id: 'queue', token, expiresAt });
    await tx.done;
    return true;
  };

  try {
    const acquired = await writeLease(Date.now() + LEASE_DURATION_MS, false);
    if (!acquired) return null;

    let renewalInFlight = false;
    const renewalTimer = setInterval(() => {
      if (renewalInFlight) return;
      renewalInFlight = true;
      void writeLease(Date.now() + LEASE_DURATION_MS, true)
        .catch((err) => {
          console.warn('[OfflineQueue] Không thể gia hạn khóa đồng bộ IndexedDB.', err);
        })
        .finally(() => {
          renewalInFlight = false;
        });
    }, LEASE_RENEW_INTERVAL_MS);

    try {
      return await fn();
    } finally {
      clearInterval(renewalTimer);
      try {
        const db = await getLocalDB();
        const tx = db.transaction('sync_leases', 'readwrite');
        const existing = await tx.store.get('queue');
        if (existing?.token === token) {
          await tx.store.delete('queue');
        }
        await tx.done;
      } catch (err) {
        console.warn('[OfflineQueue] Không thể giải phóng khóa đồng bộ IndexedDB.', err);
      }
    }
  } catch (err) {
    console.error('[OfflineQueue] Không thể thiết lập khóa đồng bộ an toàn; đồng bộ đã bị chặn.', err);
    return null;
  }
}
