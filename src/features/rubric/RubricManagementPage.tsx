import React, { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Edit3, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import {
  ConfirmDialog,
  InlineAlert,
  PageHeader,
} from '@/components/ui/Primitives';
import {
  DEFAULT_COMMENT_TEMPLATES,
  LEGACY_DEFAULT_CRITERIA,
} from '@/constants/legacy-seed';
import { useActiveScoringData } from '@/hooks/useActiveScoringData';
import { buildDeterministicComment, getRubricMaxTotal } from '@/lib/analytics/scoring';
import { logStructuredError } from '@/lib/utils/errors';
import { createIdempotencyKey } from '@/lib/utils/retry';
import { rubricCriterionSchema } from '@/schemas/validation';
import { supabaseApi } from '@/services/supabase-api';
import { useApp } from '@/stores/app-context';
import type { CommentTemplate, RubricCriterion } from '@/types/domain';

export const RubricManagementPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { updateSandboxCriteria, updateSandboxTemplates, pushToast } = useApp();
  const {
    isCloud,
    activeSession,
    activeSessionId,
    sessions,
    setSelectedSessionId,
    criteria,
    templates,
    groups,
    maxTotal,
  } = useActiveScoringData();

  const [tab, setTab] = useState<'criteria' | 'templates'>('criteria');
  const [editingCrit, setEditingCrit] = useState<Partial<RubricCriterion> | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RubricCriterion | null>(null);
  const [editingTpl, setEditingTpl] = useState<CommentTemplate | null>(null);

  const isCloudLocked = isCloud && activeSession && activeSession.status !== 'DRAFT';

  const upsertCritMutation = useMutation({
    mutationFn: async (crit: Partial<RubricCriterion>) => {
      const parsed = rubricCriterionSchema.safeParse({
        code: crit.code ?? '',
        name: crit.name ?? '',
        description: crit.description ?? '',
        max_score: Number(crit.max_score ?? 10),
        default_score: Number(crit.default_score ?? 8),
        strength_phrase: crit.strength_phrase ?? '',
        improve_phrase: crit.improve_phrase ?? '',
        display_order: Number(crit.display_order ?? criteria.length + 1),
        is_required: crit.is_required ?? true,
      });
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message || 'Dữ liệu tiêu chí không hợp lệ');
      }

      if (isCloud) {
        return supabaseApi.upsertRubricCriterion({
          id: crit.id,
          session_id: activeSessionId,
          ...parsed.data,
        });
      }

      if (crit.id) {
        const next = criteria.map((c) => (c.id === crit.id ? { ...c, ...parsed.data } : c));
        await updateSandboxCriteria(next);
        return next;
      }

      const created: RubricCriterion = {
        id: createIdempotencyKey('tc'),
        session_id: activeSessionId,
        ...parsed.data,
      };
      await updateSandboxCriteria([...criteria, created]);
      return created;
    },
    onSuccess: () => {
      if (isCloud) {
        void queryClient.invalidateQueries({ queryKey: ['session-bundle', activeSessionId] });
      }
      setEditingCrit(null);
      pushToast('success', 'Đã lưu tiêu chí Rubric.');
    },
    onError: (err) => {
      pushToast('error', logStructuredError('Rubric.saveCriterion', err).userMessage);
    },
  });

  const deleteCritMutation = useMutation({
    mutationFn: async (crit: RubricCriterion) => {
      if (isCloud) {
        await supabaseApi.deleteRubricCriterion(crit.id);
      } else {
        await updateSandboxCriteria(criteria.filter((c) => c.id !== crit.id));
      }
    },
    onSuccess: () => {
      if (isCloud) {
        void queryClient.invalidateQueries({ queryKey: ['session-bundle', activeSessionId] });
      }
      setDeleteTarget(null);
      pushToast('success', 'Đã xóa tiêu chí Rubric.');
    },
    onError: (err) => {
      pushToast('error', logStructuredError('Rubric.deleteCriterion', err).userMessage);
    },
  });

  const saveTplMutation = useMutation({
    mutationFn: async (tpl: CommentTemplate) => {
      if (isCloud) {
        return supabaseApi.upsertCommentTemplate({
          id: tpl.session_id === activeSessionId ? tpl.id : undefined,
          session_id: activeSessionId || null,
          tier: tpl.tier,
          label: tpl.label,
          overview_template: tpl.overview_template,
          body_template: tpl.body_template,
        });
      }
      const next = templates.map((t) => (t.tier === tpl.tier ? tpl : t));
      await updateSandboxTemplates(next);
      return tpl;
    },
    onSuccess: () => {
      if (isCloud) {
        void queryClient.invalidateQueries({ queryKey: ['session-bundle', activeSessionId] });
      }
      setEditingTpl(null);
      pushToast('success', 'Đã cập nhật mẫu nhận xét chuyên môn.');
    },
    onError: (err) => {
      pushToast('error', logStructuredError('Rubric.saveTemplate', err).userMessage);
    },
  });

  const previewComment = useMemo(() => {
    if (!editingTpl || groups.length === 0 || criteria.length === 0) return '';
    const sampleGroup = groups[0];
    const critStats = criteria.map((c, idx) => ({
      criterionId: c.id,
      code: c.code,
      name: c.name,
      maxScore: c.max_score,
      avgScore: Number((c.max_score * (idx === 0 ? 0.92 : 0.72)).toFixed(1)),
      ratio: idx === 0 ? 0.92 : 0.72,
    }));
    const avg = critStats.reduce((s, c) => s + c.avgScore, 0);
    return buildDeterministicComment({
      group: sampleGroup,
      criterionStats: critStats,
      criteria,
      avgTotal: avg,
      maxTotal: getRubricMaxTotal(criteria),
      ballotCount: 2,
      templates: templates.map((t) => (t.tier === editingTpl.tier ? editingTpl : t)),
    }).autoComment;
  }, [criteria, editingTpl, groups, templates]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cấu hình Rubric & Mẫu nhận xét Deterministic"
        subtitle="Tùy chỉnh tiêu chí, thang điểm và mẫu nhận xét tự động (100% thuật toán từ Rubric, không gọi AI bên ngoài)."
        actions={
          !isCloud && (
            <button
              type="button"
              onClick={async () => {
                await updateSandboxCriteria(LEGACY_DEFAULT_CRITERIA);
                await updateSandboxTemplates(DEFAULT_COMMENT_TEMPLATES);
                pushToast('info', 'Đã khôi phục Rubric & mẫu nhận xét mặc định Lớp 12A17.');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Khôi phục mặc định 12A17
            </button>
          )
        }
      />

      {isCloud && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="w-full sm:max-w-md">
            <label htmlFor="rubric-session" className="block text-xs font-medium text-slate-500 mb-1">
              Phiên chấm đang cấu hình
            </label>
            <select
              id="rubric-session"
              value={activeSessionId}
              onChange={(e) => setSelectedSessionId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({s.status})
                </option>
              ))}
            </select>
          </div>
          <div className="text-xs font-mono text-slate-600 dark:text-slate-300">
            Tổng điểm thang Rubric: <strong>{maxTotal}</strong>
          </div>
        </div>
      )}

      {isCloudLocked && (
        <InlineAlert
          variant="warning"
          title={`Phiên đang ở trạng thái ${activeSession.status} — Tiêu chí Rubric đã khóa chỉnh sửa`}
          description="PostgreSQL trigger bảo toàn tính nhất quán điểm số: chỉ có thể sửa tiêu chí Rubric khi phiên ở trạng thái DRAFT. Bạn vẫn có thể tùy chỉnh Mẫu nhận xét."
        />
      )}

      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setTab('criteria')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
            tab === 'criteria'
              ? 'border-red-700 text-red-700 dark:text-red-400'
              : 'border-transparent text-slate-500'
          }`}
        >
          Tiêu chí Rubric ({criteria.length} · {maxTotal}đ)
        </button>
        <button
          type="button"
          onClick={() => setTab('templates')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
            tab === 'templates'
              ? 'border-red-700 text-red-700 dark:text-red-400'
              : 'border-transparent text-slate-500'
          }`}
        >
          Mẫu nhận xét chuyên môn ({templates.length})
        </button>
      </div>

      {tab === 'criteria' ? (
        <div className="space-y-4">
          {!isCloudLocked && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() =>
                  setEditingCrit({
                    code: `TC${criteria.length + 1}`,
                    name: '',
                    description: '',
                    max_score: 10,
                    default_score: 8,
                    strength_phrase: '',
                    improve_phrase: '',
                    display_order: criteria.length + 1,
                    is_required: true,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-semibold"
              >
                <Plus className="w-4 h-4" />
                Thêm tiêu chí
              </button>
            </div>
          )}

          {editingCrit && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <h2 className="text-base font-bold">
                {editingCrit.id ? `Chỉnh sửa ${editingCrit.code}` : 'Thêm tiêu chí Rubric mới'}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Mã tiêu chí</label>
                  <input
                    value={editingCrit.code ?? ''}
                    onChange={(e) => setEditingCrit({ ...editingCrit, code: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs text-slate-500 mb-1">Tên tiêu chí</label>
                  <input
                    value={editingCrit.name ?? ''}
                    onChange={(e) => setEditingCrit({ ...editingCrit, name: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Mô tả chi tiết</label>
                <textarea
                  rows={2}
                  value={editingCrit.description ?? ''}
                  onChange={(e) => setEditingCrit({ ...editingCrit, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Điểm tối đa</label>
                  <input
                    type="number"
                    step="0.5"
                    value={editingCrit.max_score ?? 10}
                    onChange={(e) =>
                      setEditingCrit({ ...editingCrit, max_score: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Điểm mặc định</label>
                  <input
                    type="number"
                    step="0.5"
                    value={editingCrit.default_score ?? 8}
                    onChange={(e) =>
                      setEditingCrit({ ...editingCrit, default_score: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Thứ tự</label>
                  <input
                    type="number"
                    value={editingCrit.display_order ?? 1}
                    onChange={(e) =>
                      setEditingCrit({ ...editingCrit, display_order: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Cụm từ điểm mạnh</label>
                  <textarea
                    rows={2}
                    value={editingCrit.strength_phrase ?? ''}
                    onChange={(e) =>
                      setEditingCrit({ ...editingCrit, strength_phrase: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Cụm từ cần cải thiện</label>
                  <textarea
                    rows={2}
                    value={editingCrit.improve_phrase ?? ''}
                    onChange={(e) =>
                      setEditingCrit({ ...editingCrit, improve_phrase: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingCrit(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={upsertCritMutation.isPending}
                  onClick={() => upsertCritMutation.mutate(editingCrit)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-semibold"
                >
                  <Save className="w-3.5 h-3.5" />
                  Lưu tiêu chí
                </button>
              </div>
            </div>
          )}

          <div className="space-y-3">
            {criteria.map((c) => (
              <div
                key={c.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300">
                      {c.code}
                    </span>
                    <span className="font-bold text-sm">{c.name}</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{c.description}</p>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <div className="text-right font-mono text-xs">
                    <p className="font-bold">Max: {c.max_score}đ</p>
                    <p className="text-slate-500">Mặc định: {c.default_score}đ</p>
                  </div>
                  {!isCloudLocked && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label={`Sửa ${c.code}`}
                        onClick={() => setEditingCrit(c)}
                        className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Xóa ${c.code}`}
                        disabled={criteria.length <= 1}
                        onClick={() => setDeleteTarget(c)}
                        className="p-2 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 text-red-700 dark:text-red-400 disabled:opacity-30"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {editingTpl && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold">
                  Chỉnh sửa mẫu nhận xét: {editingTpl.tier}
                </h2>
                <span className="text-xs text-slate-500 font-mono">
                  Biến hỗ trợ: {'{{overview}}'}, {'{{groupShortName}}'}, {'{{strengthText}}'}, {'{{improveText}}'}
                </span>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Nhãn xếp loại</label>
                <input
                  value={editingTpl.label}
                  onChange={(e) => setEditingTpl({ ...editingTpl, label: e.target.value })}
                  className="w-full sm:max-w-xs px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Mẫu nhận xét tổng quan</label>
                <textarea
                  rows={2}
                  value={editingTpl.overview_template}
                  onChange={(e) =>
                    setEditingTpl({ ...editingTpl, overview_template: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Mẫu nội dung chi tiết</label>
                <textarea
                  rows={3}
                  value={editingTpl.body_template}
                  onChange={(e) => setEditingTpl({ ...editingTpl, body_template: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              {previewComment && (
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                  <p className="font-semibold text-slate-600 dark:text-slate-300">
                    Xem trước câu nhận xét deterministic:
                  </p>
                  <p className="leading-relaxed text-slate-700 dark:text-slate-200">{previewComment}</p>
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingTpl(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={saveTplMutation.isPending}
                  onClick={() => saveTplMutation.mutate(editingTpl)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-semibold"
                >
                  <Save className="w-3.5 h-3.5" />
                  Lưu mẫu nhận xét
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3">
            {templates.map((t) => (
              <div
                key={t.tier}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                      {t.tier}
                    </span>
                    <span className="font-bold text-sm">{t.label}</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {t.body_template}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingTpl(t)}
                  className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Tùy chỉnh
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Xác nhận xóa tiêu chí"
        description={deleteTarget ? `Xóa tiêu chí "${deleteTarget.code} — ${deleteTarget.name}"?` : ''}
        destructive
        busy={deleteCritMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteCritMutation.mutate(deleteTarget);
        }}
      />
    </div>
  );
};
