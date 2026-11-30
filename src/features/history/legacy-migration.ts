import { LEGACY_STORAGE_KEYS } from '@/constants/legacy-seed';
import { legacyBallotSchema, legacyWorksSchema } from '@/schemas/validation';
import type { BallotRecord } from '@/types/domain';

export interface LegacyBallotItem {
  id: string;
  timestamp: string;
  evaluator: string;
  targetGroup: string;
  scores: Record<string, number>;
  total: number;
  note: string;
  isDuplicate?: boolean;
}

export interface LegacyDetectionResult {
  hasLegacyData: boolean;
  ballots: LegacyBallotItem[];
  invalidBallotCount: number;
  works: Record<string, string>;
  teacherWeightX2: boolean;
  parseErrors: string[];
}

export function detectLegacyLocalStorageData(
  existingSourceIds: Set<string> = new Set(),
  storage: Pick<Storage, 'getItem'> | null = typeof window !== 'undefined'
    ? window.localStorage
    : null,
): LegacyDetectionResult {
  const parseErrors: string[] = [];
  const ballots: LegacyBallotItem[] = [];
  let invalidBallotCount = 0;
  let works: Record<string, string> = {};
  let teacherWeightX2 = false;

  if (!storage) {
    return {
      hasLegacyData: false,
      ballots,
      invalidBallotCount: 0,
      works,
      teacherWeightX2,
      parseErrors,
    };
  }

  const rawBallots = storage.getItem(LEGACY_STORAGE_KEYS.BALLOTS);
  if (rawBallots) {
    try {
      const parsed: unknown = JSON.parse(rawBallots);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const check = legacyBallotSchema.safeParse(item);
          if (check.success) {
            const b = check.data;
            const computedTotal = Object.values(b.scores).reduce((s, v) => s + v, 0);
            ballots.push({
              id: b.id,
              timestamp: b.timestamp || '',
              evaluator: b.evaluator,
              targetGroup: b.targetGroup,
              scores: b.scores,
              total: computedTotal,
              note: b.note || '',
              isDuplicate: existingSourceIds.has(b.id),
            });
          } else {
            invalidBallotCount += 1;
          }
        }
      } else {
        parseErrors.push('Dữ liệu phiếu chấm cũ không phải là mảng JSON.');
      }
    } catch {
      parseErrors.push('Không thể phân tích JSON từ steam_van12_12a17_ballots_v1.');
    }
  }

  const rawWorks = storage.getItem(LEGACY_STORAGE_KEYS.WORKS);
  if (rawWorks) {
    try {
      const parsed: unknown = JSON.parse(rawWorks);
      const check = legacyWorksSchema.safeParse(parsed);
      if (check.success) {
        works = check.data;
      } else {
        parseErrors.push('Dữ liệu tên tác phẩm cũ không đúng định dạng.');
      }
    } catch {
      parseErrors.push('Không thể phân tích JSON từ steam_van12_12a17_works_v1.');
    }
  }

  const rawWeight = storage.getItem(LEGACY_STORAGE_KEYS.WEIGHT);
  if (rawWeight === 'true') {
    teacherWeightX2 = true;
  }

  const hasLegacyData =
    ballots.length > 0 || Object.keys(works).length > 0 || rawWeight === 'true';

  return {
    hasLegacyData,
    ballots,
    invalidBallotCount,
    works,
    teacherWeightX2,
    parseErrors,
  };
}

/**
 * Converts legacy ballots into domain BallotRecord objects while preserving
 * original evaluator code (`GV`, `G1`..`G5`) as an unverified legacy identity.
 */
export function mapLegacyBallotsToDomain(
  sessionId: string,
  items: LegacyBallotItem[],
): BallotRecord[] {
  return items.map((item) => ({
    id: `legacy_${item.id}`,
    session_id: sessionId,
    evaluator_id: null,
    evaluator_name:
      item.evaluator === 'GV'
        ? 'Giáo viên / BGK (Legacy)'
        : `${item.evaluator} (Legacy chưa xác minh)`,
    evaluator_role: item.evaluator === 'GV' ? 'TEACHER' : 'JUDGE',
    target_group_id: item.targetGroup,
    status: 'SUBMITTED',
    total_score: item.total,
    note: item.note,
    idempotency_key: `legacy_${sessionId}_${item.id}`,
    is_legacy_unverified: true,
    legacy_evaluator_code: item.evaluator,
    legacy_timestamp: item.timestamp,
    legacy_source_id: item.id,
    revision: 1,
    submitted_at: new Date().toISOString(),
    scores: item.scores,
  }));
}

export function clearLegacyLocalStorageKeys(
  storage: Pick<Storage, 'removeItem'> | null = typeof window !== 'undefined'
    ? window.localStorage
    : null,
): void {
  if (!storage) return;
  storage.removeItem(LEGACY_STORAGE_KEYS.BALLOTS);
  storage.removeItem(LEGACY_STORAGE_KEYS.WORKS);
  storage.removeItem(LEGACY_STORAGE_KEYS.WEIGHT);
}
