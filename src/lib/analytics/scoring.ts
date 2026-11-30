import { DEFAULT_COMMENT_TEMPLATES } from '@/constants/legacy-seed';
import type {
  BallotRecord,
  CommentTemplate,
  CommentTier,
  CriterionStat,
  GroupComputedStats,
  GroupEntity,
  RubricCriterion,
  SessionSettings,
} from '@/types/domain';

export interface ScoreValidationResult {
  valid: boolean;
  errors: string[];
  totalScore: number;
}

/**
 * Validates per-criterion scores against rubric max_score and scoring_increment.
 * Computes totalScore strictly from individual criterion scores (never trusting client total).
 */
export function validateBallotScores(
  criteria: RubricCriterion[],
  scores: Record<string, number>,
  scoringIncrement = 0.5,
): ScoreValidationResult {
  const errors: string[] = [];
  let totalScore = 0;

  if (criteria.length === 0) {
    return { valid: false, errors: ['Phiên chưa có tiêu chí Rubric.'], totalScore: 0 };
  }

  const incrementBasis = Math.round(scoringIncrement * 100);

  for (const crit of criteria) {
    const raw = scores[crit.id];
    if (raw === undefined || raw === null || Number.isNaN(raw)) {
      if (crit.is_required) {
        errors.push(`Thiếu điểm cho tiêu chí ${crit.code}.`);
      }
      continue;
    }

    if (raw < 0) {
      errors.push(`Điểm ${crit.code} không được âm.`);
      continue;
    }

    if (raw > crit.max_score) {
      errors.push(`Điểm ${crit.code} (${raw}) vượt quá mức tối đa ${crit.max_score}.`);
      continue;
    }

    if (incrementBasis > 0) {
      const scaled = Math.round(raw * 100);
      if (scaled % incrementBasis !== 0) {
        errors.push(`Điểm ${crit.code} (${raw}) phải theo bước nhảy ${scoringIncrement}.`);
        continue;
      }
    }

    totalScore += raw;
  }

  return {
    valid: errors.length === 0,
    errors,
    totalScore,
  };
}

export function canEvaluatorScoreGroup(params: {
  evaluatorGroupId: string | null | undefined;
  targetGroupId: string;
  selfScoringEnabled: boolean;
}): boolean {
  if (params.selfScoringEnabled) return true;
  if (!params.evaluatorGroupId) return true;
  return params.evaluatorGroupId !== params.targetGroupId;
}

export function getRubricMaxTotal(criteria: RubricCriterion[]): number {
  return criteria.reduce((sum, c) => sum + c.max_score, 0);
}

export function classifyPerformanceTier(avgTotal: number, maxTotal: number): CommentTier {
  if (maxTotal <= 0) return 'NO_DATA';
  const pct = (avgTotal / maxTotal) * 100;
  if (pct >= 86) return 'EXCELLENT';
  if (pct >= 71) return 'GOOD';
  if (pct >= 50) return 'PASS';
  return 'NEEDS_IMPROVEMENT';
}

function extractGroupShortName(group: GroupEntity): string {
  const colonIdx = group.name.indexOf(':');
  if (colonIdx > 0) {
    return group.name.slice(0, colonIdx).trim();
  }
  return group.name;
}

function resolveTemplate(
  templates: CommentTemplate[],
  tier: CommentTier,
): CommentTemplate {
  return (
    templates.find((t) => t.tier === tier) ??
    DEFAULT_COMMENT_TEMPLATES.find((t) => t.tier === tier) ??
    DEFAULT_COMMENT_TEMPLATES[0]
  );
}

function interpolateTemplate(
  templateStr: string,
  vars: Record<string, string>,
): string {
  return templateStr.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => vars[key] ?? '');
}

/**
 * Deterministic rubric-based commentary generator (zero AI API dependency).
 */
export function buildDeterministicComment(params: {
  group: GroupEntity;
  criterionStats: CriterionStat[];
  criteria: RubricCriterion[];
  avgTotal: number;
  maxTotal: number;
  ballotCount: number;
  templates?: CommentTemplate[];
  precision?: number;
}): { tier: CommentTier; ratingLabel: string; autoComment: string } {
  const {
    group,
    criterionStats,
    criteria,
    avgTotal,
    maxTotal,
    ballotCount,
    templates = DEFAULT_COMMENT_TEMPLATES,
    precision = 1,
  } = params;

  if (ballotCount === 0 || criterionStats.length === 0) {
    const noDataTpl = resolveTemplate(templates, 'NO_DATA');
    return {
      tier: 'NO_DATA',
      ratingLabel: 'Chưa chấm',
      autoComment: noDataTpl.body_template,
    };
  }

  const tier = classifyPerformanceTier(avgTotal, maxTotal);
  const tpl = resolveTemplate(templates, tier);

  const sortedByRatio = [...criterionStats].sort((a, b) => b.ratio - a.ratio);
  const strongest = sortedByRatio[0];
  const weakest = sortedByRatio[sortedByRatio.length - 1];

  const strongestCrit = criteria.find((c) => c.id === strongest.criterionId);
  const weakestCrit = criteria.find((c) => c.id === weakest.criterionId);

  let strengthText =
    strongestCrit?.strength_phrase || `nổi bật ở tiêu chí ${strongest.name.toLowerCase()}`;
  if (strongest.code.toUpperCase() === 'TC2' && group.art_strength) {
    strengthText += group.art_strength;
  }

  let improveText =
    weakestCrit?.improve_phrase || `tiêu chí ${weakest.name.toLowerCase()}`;
  if (weakest.code.toUpperCase() === 'TC2' && group.art_improve) {
    improveText += group.art_improve;
  }

  const groupShortName = extractGroupShortName(group);
  const avgStr = avgTotal.toFixed(precision);
  const maxStr = maxTotal.toFixed(0);

  const overview = interpolateTemplate(tpl.overview_template, {
    avgTotal: avgStr,
    maxTotal: maxStr,
    groupName: group.name,
    groupShortName,
  });

  const autoComment = interpolateTemplate(tpl.body_template, {
    overview,
    groupName: group.name,
    groupShortName,
    strengthText,
    improveText,
    strongestCode: strongest.code,
    strongestAvg: strongest.avgScore.toFixed(1),
    strongestMax: String(strongest.maxScore),
    weakestCode: weakest.code,
    weakestAvg: weakest.avgScore.toFixed(1),
    weakestMax: String(weakest.maxScore),
    avgTotal: avgStr,
    maxTotal: maxStr,
  });

  return {
    tier,
    ratingLabel: tpl.label,
    autoComment,
  };
}

export interface ComputeStatsInput {
  groups: GroupEntity[];
  criteria: RubricCriterion[];
  ballots: BallotRecord[];
  settings: Pick<
    SessionSettings,
    'teacher_weight_enabled' | 'teacher_weight_multiplier' | 'rounding_precision'
  >;
  templates?: CommentTemplate[];
}

/**
 * Unified, single-source-of-truth weighted scoring & ranking calculation.
 * Never performs intermediate rounding before summing criterion averages.
 * Handles ties identically across dashboard, charts, leaderboard, and exports.
 */
export function computeWeightedGroupStats(input: ComputeStatsInput): GroupComputedStats[] {
  const { groups, criteria, ballots, settings, templates = DEFAULT_COMMENT_TEMPLATES } = input;
  const sortedGroups = [...groups].sort((a, b) => a.display_order - b.display_order);
  const sortedCriteria = [...criteria].sort((a, b) => a.display_order - b.display_order);
  const maxTotal = getRubricMaxTotal(sortedCriteria);

  const computed: GroupComputedStats[] = sortedGroups.map((group) => {
    const groupBallots = ballots.filter(
      (b) => b.target_group_id === group.id && b.status !== 'VOIDED' && !b.voided_at,
    );
    const ballotCount = groupBallots.length;

    if (ballotCount === 0) {
      const emptyAvg: Record<string, number> = {};
      const emptyStats: CriterionStat[] = sortedCriteria.map((c) => {
        emptyAvg[c.id] = 0;
        return {
          criterionId: c.id,
          code: c.code,
          name: c.name,
          maxScore: c.max_score,
          avgScore: 0,
          ratio: 0,
        };
      });

      const { tier, ratingLabel, autoComment } = buildDeterministicComment({
        group,
        criterionStats: emptyStats,
        criteria: sortedCriteria,
        avgTotal: 0,
        maxTotal,
        ballotCount: 0,
        templates,
      });

      return {
        group,
        ballotCount: 0,
        weightedCount: 0,
        avgCriteria: emptyAvg,
        criterionStats: emptyStats,
        avgTotal: 0,
        tenScale: 0,
        rank: null,
        isTied: false,
        tier,
        ratingLabel,
        autoComment,
        notes: [],
      };
    }

    let totalWeight = 0;
    const weightedSums: Record<string, number> = {};
    for (const c of sortedCriteria) {
      weightedSums[c.id] = 0;
    }

    for (const ballot of groupBallots) {
      const isTeacher =
        ballot.evaluator_role === 'TEACHER' || ballot.legacy_evaluator_code === 'GV';
      const weight =
        settings.teacher_weight_enabled && isTeacher
          ? settings.teacher_weight_multiplier
          : 1;
      totalWeight += weight;

      for (const c of sortedCriteria) {
        const val = ballot.scores[c.id] ?? 0;
        weightedSums[c.id] += val * weight;
      }
    }

    const avgCriteria: Record<string, number> = {};
    let totalWeightedSum = 0;
    const criterionStats: CriterionStat[] = sortedCriteria.map((c) => {
      totalWeightedSum += weightedSums[c.id];
      const avg = totalWeight > 0 ? weightedSums[c.id] / totalWeight : 0;
      avgCriteria[c.id] = avg;
      return {
        criterionId: c.id,
        code: c.code,
        name: c.name,
        maxScore: c.max_score,
        avgScore: avg,
        ratio: c.max_score > 0 ? avg / c.max_score : 0,
      };
    });
    const avgTotal = totalWeight > 0 ? Number((totalWeightedSum / totalWeight).toFixed(10)) : 0;

    const tenScale = maxTotal > 0 ? (avgTotal / maxTotal) * 10 : 0;

    const { tier, ratingLabel, autoComment } = buildDeterministicComment({
      group,
      criterionStats,
      criteria: sortedCriteria,
      avgTotal,
      maxTotal,
      ballotCount,
      templates,
    });

    const notes = groupBallots
      .filter((b) => b.note && b.note.trim().length > 0)
      .map((b) => ({
        evaluatorLabel:
          b.evaluator_name ||
          (b.legacy_evaluator_code === 'GV'
            ? 'Giáo viên / BGK'
            : b.legacy_evaluator_code || 'Giám khảo'),
        note: b.note.trim(),
        isLegacy: b.is_legacy_unverified,
      }));

    return {
      group,
      ballotCount,
      weightedCount: totalWeight,
      avgCriteria,
      criterionStats,
      avgTotal,
      tenScale,
      rank: null,
      isTied: false,
      tier,
      ratingLabel,
      autoComment,
      notes,
    };
  });

  // Assign standard competition ranks (1, 1, 3) only to groups with ballotCount > 0
  const scored = computed
    .filter((item) => item.ballotCount > 0)
    .sort((a, b) => b.avgTotal - a.avgTotal);

  const TIE_EPSILON = 1e-6;
  for (let i = 0; i < scored.length; i++) {
    if (i > 0 && Math.abs(scored[i].avgTotal - scored[i - 1].avgTotal) < TIE_EPSILON) {
      scored[i].rank = scored[i - 1].rank;
      scored[i].isTied = true;
      scored[i - 1].isTied = true;
    } else {
      scored[i].rank = i + 1;
    }
  }

  return computed;
}

export function sortStatsByRank(stats: GroupComputedStats[]): GroupComputedStats[] {
  return [...stats].sort((a, b) => {
    if (a.ballotCount === 0 && b.ballotCount === 0) {
      return a.group.display_order - b.group.display_order;
    }
    if (a.ballotCount === 0) return 1;
    if (b.ballotCount === 0) return -1;
    if (Math.abs(b.avgTotal - a.avgTotal) > 1e-6) {
      return b.avgTotal - a.avgTotal;
    }
    return a.group.display_order - b.group.display_order;
  });
}

export function formatScore(value: number, precision = 1): string {
  return value.toFixed(precision);
}
