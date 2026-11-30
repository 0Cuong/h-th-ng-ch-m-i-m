import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SESSION_SETTINGS,
  LEGACY_DEFAULT_CRITERIA,
  LEGACY_DEFAULT_GROUPS,
  LEGACY_DEMO_BALLOTS,
} from '../../constants/legacy-seed';
import {
  canEvaluatorScoreGroup,
  computeWeightedGroupStats,
  sortStatsByRank,
  validateBallotScores,
} from './scoring';
import type { BallotRecord } from '../../types/domain';

test('validateBallotScores enforces 0..max, 0.5 increment, and computes total strictly from criteria', () => {
  const valid = validateBallotScores(
    LEGACY_DEFAULT_CRITERIA,
    { tc1: 30, tc2: 25.5, tc3: 13, tc4: 8.5, tc5: 9 },
    0.5,
  );
  assert.equal(valid.valid, true);
  assert.equal(valid.totalScore, 86);

  const negative = validateBallotScores(
    LEGACY_DEFAULT_CRITERIA,
    { tc1: -1, tc2: 20, tc3: 10, tc4: 8, tc5: 8 },
    0.5,
  );
  assert.equal(negative.valid, false);

  const overflow = validateBallotScores(
    LEGACY_DEFAULT_CRITERIA,
    { tc1: 36, tc2: 20, tc3: 10, tc4: 8, tc5: 8 },
    0.5,
  );
  assert.equal(overflow.valid, false);

  const badStep = validateBallotScores(
    LEGACY_DEFAULT_CRITERIA,
    { tc1: 30.25, tc2: 20, tc3: 10, tc4: 8, tc5: 8 },
    0.5,
  );
  assert.equal(badStep.valid, false);
});

test('canEvaluatorScoreGroup blocks self-scoring unless enabled', () => {
  assert.equal(
    canEvaluatorScoreGroup({
      evaluatorGroupId: 'G1',
      targetGroupId: 'G1',
      selfScoringEnabled: false,
    }),
    false,
  );
  assert.equal(
    canEvaluatorScoreGroup({
      evaluatorGroupId: 'G1',
      targetGroupId: 'G2',
      selfScoringEnabled: false,
    }),
    true,
  );
  assert.equal(
    canEvaluatorScoreGroup({
      evaluatorGroupId: 'G1',
      targetGroupId: 'G1',
      selfScoringEnabled: true,
    }),
    true,
  );
});

test('computeWeightedGroupStats applies teacherWeight = 2 accurately without intermediate rounding', () => {
  const teacherBallot: BallotRecord = {
    id: 'B1',
    session_id: 's1',
    evaluator_id: 'u-gv',
    evaluator_role: 'TEACHER',
    target_group_id: 'G1',
    status: 'SUBMITTED',
    total_score: 90,
    note: 'Tốt',
    idempotency_key: 'k1',
    is_legacy_unverified: false,
    legacy_evaluator_code: null,
    legacy_timestamp: null,
    legacy_source_id: null,
    revision: 1,
    submitted_at: '2026-11-30T08:00:00Z',
    scores: { tc1: 32, tc2: 28, tc3: 12, tc4: 9, tc5: 9 },
  };
  const judgeBallot: BallotRecord = {
    ...teacherBallot,
    id: 'B2',
    evaluator_id: 'u-j1',
    evaluator_role: 'JUDGE',
    total_score: 75,
    idempotency_key: 'k2',
    scores: { tc1: 26, tc2: 22, tc3: 11, tc4: 8, tc5: 8 },
  };

  const unweighted = computeWeightedGroupStats({
    groups: LEGACY_DEFAULT_GROUPS,
    criteria: LEGACY_DEFAULT_CRITERIA,
    ballots: [teacherBallot, judgeBallot],
    settings: { ...DEFAULT_SESSION_SETTINGS, teacher_weight_enabled: false },
  });
  const g1Unweighted = unweighted.find((s) => s.group.id === 'G1')!;
  assert.equal(g1Unweighted.avgTotal, 82.5);

  const weighted = computeWeightedGroupStats({
    groups: LEGACY_DEFAULT_GROUPS,
    criteria: LEGACY_DEFAULT_CRITERIA,
    ballots: [teacherBallot, judgeBallot],
    settings: {
      ...DEFAULT_SESSION_SETTINGS,
      teacher_weight_enabled: true,
      teacher_weight_multiplier: 2,
    },
  });
  const g1Weighted = weighted.find((s) => s.group.id === 'G1')!;
  // (90 * 2 + 75 * 1) / 3 = 255 / 3 = 85
  assert.equal(g1Weighted.avgTotal, 85);
});

test('ranking handles ties with standard competition ranking (1, 1, 3) and excludes 0-ballot groups', () => {
  const b1: BallotRecord = {
    ...LEGACY_DEMO_BALLOTS[0],
    id: 't1',
    target_group_id: 'G1',
    scores: { tc1: 30, tc2: 25, tc3: 15, tc4: 10, tc5: 10 }, // 90
  };
  const b2: BallotRecord = {
    ...LEGACY_DEMO_BALLOTS[0],
    id: 't2',
    target_group_id: 'G2',
    scores: { tc1: 30, tc2: 25, tc3: 15, tc4: 10, tc5: 10 }, // 90
  };
  const b3: BallotRecord = {
    ...LEGACY_DEMO_BALLOTS[0],
    id: 't3',
    target_group_id: 'G3',
    scores: { tc1: 28, tc2: 24, tc3: 12, tc4: 8, tc5: 8 }, // 80
  };

  const stats = sortStatsByRank(
    computeWeightedGroupStats({
      groups: LEGACY_DEFAULT_GROUPS,
      criteria: LEGACY_DEFAULT_CRITERIA,
      ballots: [b1, b2, b3],
      settings: DEFAULT_SESSION_SETTINGS,
    }),
  );

  assert.equal(stats[0].rank, 1);
  assert.equal(stats[0].isTied, true);
  assert.equal(stats[1].rank, 1);
  assert.equal(stats[1].isTied, true);
  assert.equal(stats[2].rank, 3);
  assert.equal(stats[3].rank, null);
  assert.equal(stats[3].tier, 'NO_DATA');
  assert.equal(stats[3].ratingLabel, 'Chưa chấm');
});

test('deterministic commentary highlights strongest and weakest criteria with group art strengths', () => {
  const stats = computeWeightedGroupStats({
    groups: LEGACY_DEFAULT_GROUPS,
    criteria: LEGACY_DEFAULT_CRITERIA,
    ballots: LEGACY_DEMO_BALLOTS,
    settings: DEFAULT_SESSION_SETTINGS,
  });

  const g2 = stats.find((s) => s.group.id === 'G2')!;
  assert.equal(g2.tier, 'EXCELLENT');
  assert.ok(g2.autoComment.includes('Nhóm 2'));
  assert.ok(g2.autoComment.includes('90.5/100'));
});

test('computeWeightedGroupStats excludes VOIDED and voided_at ballots', () => {
  const activeBallot: BallotRecord = {
    ...LEGACY_DEMO_BALLOTS[0],
    id: 'active-1',
    target_group_id: 'G1',
    status: 'SUBMITTED',
    voided_at: null,
    scores: { tc1: 28, tc2: 24, tc3: 12, tc4: 8, tc5: 8 }, // 80
  };
  const voidedByStatus: BallotRecord = {
    ...activeBallot,
    id: 'voided-1',
    status: 'VOIDED',
    scores: { tc1: 35, tc2: 30, tc3: 15, tc4: 10, tc5: 10 }, // 100
  };
  const voidedByTimestamp: BallotRecord = {
    ...activeBallot,
    id: 'voided-2',
    status: 'SUBMITTED',
    voided_at: '2026-11-30T10:00:00Z',
    scores: { tc1: 0, tc2: 0, tc3: 0, tc4: 0, tc5: 0 },
  };

  const stats = computeWeightedGroupStats({
    groups: LEGACY_DEFAULT_GROUPS,
    criteria: LEGACY_DEFAULT_CRITERIA,
    ballots: [activeBallot, voidedByStatus, voidedByTimestamp],
    settings: DEFAULT_SESSION_SETTINGS,
  });

  const g1 = stats.find((s) => s.group.id === 'G1')!;
  assert.equal(g1.ballotCount, 1);
  assert.equal(g1.avgTotal, 80);
});
