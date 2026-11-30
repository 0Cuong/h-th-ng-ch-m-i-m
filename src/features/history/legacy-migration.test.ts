import test from 'node:test';
import assert from 'node:assert/strict';
import { LEGACY_STORAGE_KEYS } from '../../constants/legacy-seed';
import {
  detectLegacyLocalStorageData,
  mapLegacyBallotsToDomain,
} from './legacy-migration';

test('detectLegacyLocalStorageData parses legacy keys, flags duplicates, and preserves legacy codes', () => {
  const store = new Map<string, string>([
    [
      LEGACY_STORAGE_KEYS.BALLOTS,
      JSON.stringify([
        {
          id: 'B_1',
          timestamp: '08:15',
          evaluator: 'GV',
          targetGroup: 'G2',
          scores: { tc1: 32, tc2: 28, tc3: 14, tc4: 9, tc5: 9 },
          total: 92,
          note: 'Rất tốt',
        },
        {
          id: 'B_2',
          timestamp: '08:20',
          evaluator: 'G1',
          targetGroup: 'G3',
          scores: { tc1: 28, tc2: 24, tc3: 12, tc4: 8, tc5: 8 },
          total: 80,
          note: '',
        },
        { bad: 'invalid' },
      ]),
    ],
    [
      LEGACY_STORAGE_KEYS.WORKS,
      JSON.stringify({ G2: 'Mùa len trâu (Sơn Nam)' }),
    ],
    [LEGACY_STORAGE_KEYS.WEIGHT, 'true'],
  ]);

  const result = detectLegacyLocalStorageData(new Set(['B_1']), {
    getItem: (k: string) => store.get(k) ?? null,
  });

  assert.equal(result.hasLegacyData, true);
  assert.equal(result.ballots.length, 2);
  assert.equal(result.invalidBallotCount, 1);
  assert.equal(result.ballots[0].isDuplicate, true);
  assert.equal(result.ballots[1].isDuplicate, false);
  assert.equal(result.works.G2, 'Mùa len trâu (Sơn Nam)');
  assert.equal(result.teacherWeightX2, true);

  const mapped = mapLegacyBallotsToDomain('session-1', result.ballots);
  assert.equal(mapped[0].is_legacy_unverified, true);
  assert.equal(mapped[0].evaluator_id, null);
  assert.equal(mapped[0].legacy_evaluator_code, 'GV');
  assert.equal(mapped[1].legacy_evaluator_code, 'G1');
});

test('detectLegacyLocalStorageData handles malformed JSON without throwing', () => {
  const result = detectLegacyLocalStorageData(new Set(), {
    getItem: (k: string) => (k === LEGACY_STORAGE_KEYS.BALLOTS ? '{bad' : null),
  });
  assert.equal(result.hasLegacyData, false);
  assert.equal(result.parseErrors.length, 1);
});
