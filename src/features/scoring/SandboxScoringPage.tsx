import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import gsap from 'gsap';
import {
  CheckCircle2,
  Database,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  Trash2,
  Wand2,
} from 'lucide-react';
import { ConfirmDialog, InlineAlert, PageHeader } from '@/components/ui/Primitives';
import {
  canEvaluatorScoreGroup,
  getRubricMaxTotal,
  validateBallotScores,
} from '@/lib/analytics/scoring';
import { deleteDraft, loadDraft, saveDraft } from '@/lib/storage/indexeddb';
import { useApp } from '@/stores/app-context';

const EVALUATOR_OPTIONS = [
  { code: 'GV', label: 'Giáo viên / BGK' },
  { code: 'G1', label: 'Đại diện Nhóm 1' },
  { code: 'G2', label: 'Đại diện Nhóm 2' },
  { code: 'G3', label: 'Đại diện Nhóm 3' },
  { code: 'G4', label: 'Đại diện Nhóm 4' },
  { code: 'G5', label: 'Đại diện Nhóm 5' },
];

export const SandboxScoringPage: React.FC = () => {
  const {
    sandbox,
    sandboxReady,
    effectiveReducedMotion,
    pushToast,
    submitSandboxBallot,
    toggleSandboxTeacherWeight,
    updateSandboxGroupWork,
    loadSandboxDemoData,
    clearSandboxData,
  } = useApp();

  const [evaluatorCode, setEvaluatorCode] = useState<string>('GV');
  const [targetGroupId, setTargetGroupId] = useState<string>(sandbox.groups[0]?.id ?? 'G1');
  const [scores, setScores] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    for (const c of sandbox.criteria) init[c.id] = c.default_score;
    return init;
  });
  const [note, setNote] = useState<string>('');
  const [workTitle, setWorkTitle] = useState<string>('');
  const [draftState, setDraftState] = useState<'IDLE' | 'SAVED'>('IDLE');
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'demo' | 'clear' | null>(null);

  const totalScoreRef = useRef<HTMLSpanElement>(null);

  const effectiveTargetGroupId = useMemo(() => {
    const validCurrent =
      sandbox.groups.some((g) => g.id === targetGroupId) &&
      canEvaluatorScoreGroup({
        evaluatorGroupId: evaluatorCode === 'GV' ? null : evaluatorCode,
        targetGroupId,
        selfScoringEnabled: sandbox.settings.self_scoring_enabled,
      });
    if (validCurrent) return targetGroupId;
    const nextValid = sandbox.groups.find((g) =>
      canEvaluatorScoreGroup({
        evaluatorGroupId: evaluatorCode === 'GV' ? null : evaluatorCode,
        targetGroupId: g.id,
        selfScoringEnabled: sandbox.settings.self_scoring_enabled,
      }),
    );
    return nextValid?.id ?? sandbox.groups[0]?.id ?? '';
  }, [evaluatorCode, sandbox.groups, sandbox.settings.self_scoring_enabled, targetGroupId]);

  const draftKey = `sandbox:${evaluatorCode}:${effectiveTargetGroupId}`;
  const currentGroup =
    sandbox.groups.find((g) => g.id === effectiveTargetGroupId) ?? sandbox.groups[0];
  const maxTotal = getRubricMaxTotal(sandbox.criteria);
  const increment = sandbox.settings.scoring_increment || 0.5;

  // Restore group workTitle and IndexedDB draft asynchronously
  useEffect(() => {
    if (!sandboxReady || !effectiveTargetGroupId) return;
    let active = true;
    const grp = sandbox.groups.find((g) => g.id === effectiveTargetGroupId);
    const grpTitle = grp?.project_title ?? '';

    void loadDraft(draftKey).then((saved) => {
      if (!active) return;
      setWorkTitle(saved?.workTitle ?? grpTitle);
      if (saved) {
        setScores(saved.scores);
        setNote(saved.note);
        setDraftState('SAVED');
      } else {
        const defaults: Record<string, number> = {};
        for (const c of sandbox.criteria) defaults[c.id] = c.default_score;
        setScores(defaults);
        setNote('');
        setDraftState('IDLE');
      }
    });
    return () => {
      active = false;
    };
  }, [draftKey, effectiveTargetGroupId, sandbox.criteria, sandbox.groups, sandboxReady]);

  // Auto-save draft to IndexedDB (explicitly labeled LOCAL DRAFT, never claimed synced)
  useEffect(() => {
    if (!sandboxReady || !effectiveTargetGroupId) return;
    const timer = setTimeout(() => {
      void saveDraft({
        key: draftKey,
        sessionId: 'sandbox-session-12a17',
        targetGroupId: effectiveTargetGroupId,
        scores,
        note,
        workTitle,
        updatedAt: new Date().toISOString(),
      }).then(() => setDraftState('SAVED'));
    }, 350);
    return () => clearTimeout(timer);
  }, [draftKey, effectiveTargetGroupId, note, sandboxReady, scores, workTitle]);

  const validation = useMemo(
    () => validateBallotScores(sandbox.criteria, scores, increment),
    [increment, sandbox.criteria, scores],
  );

  // Subtle GSAP feedback when total changes
  useEffect(() => {
    if (effectiveReducedMotion || !totalScoreRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        totalScoreRef.current,
        { scale: 1.06 },
        { scale: 1, duration: 0.16, ease: 'power2.out' },
      );
    });
    return () => ctx.revert();
  }, [effectiveReducedMotion, validation.totalScore]);

  const handleAdjust = (criterionId: string, maxScore: number, delta: number) => {
    setScores((prev) => {
      const current = prev[criterionId] ?? 0;
      const clamped = Math.max(0, Math.min(maxScore, current + delta));
      const snapped = Math.round(clamped / increment) * increment;
      return { ...prev, [criterionId]: Number(snapped.toFixed(2)) };
    });
  };

  const handleSlider = (criterionId: string, val: string) => {
    const num = parseFloat(val);
    if (Number.isNaN(num)) return;
    setScores((prev) => ({ ...prev, [criterionId]: num }));
  };

  const handleResetDefaults = () => {
    const next: Record<string, number> = {};
    for (const c of sandbox.criteria) next[c.id] = c.default_score;
    setScores(next);
    pushToast('info', 'Đã đặt lại điểm các tiêu chí về mức mặc định (80%).');
  };

  const handleConfirmSubmit = async () => {
    if (submitting) return;
    if (!validation.valid) {
      pushToast('error', validation.errors[0] ?? 'Điểm không hợp lệ.');
      setConfirmSubmitOpen(false);
      return;
    }
    if (
      !canEvaluatorScoreGroup({
        evaluatorGroupId: evaluatorCode === 'GV' ? null : evaluatorCode,
        targetGroupId: effectiveTargetGroupId,
        selfScoringEnabled: sandbox.settings.self_scoring_enabled,
      })
    ) {
      pushToast('error', 'Không thể tự chấm điểm cho nhóm của chính mình.');
      setConfirmSubmitOpen(false);
      return;
    }

    setSubmitting(true);
    try {
      await submitSandboxBallot({
        evaluatorCode,
        targetGroupId: effectiveTargetGroupId,
        scores,
        note,
        workTitle,
      });
      await deleteDraft(draftKey);
      setNote('');
      setDraftState('IDLE');
      setConfirmSubmitOpen(false);
      pushToast(
        'success',
        `Đã lưu phiếu chấm cục bộ cho ${currentGroup?.name ?? effectiveTargetGroupId} (${validation.totalScore.toFixed(1)}đ).`,
      );

      // Move to next eligible group
      const idx = sandbox.groups.findIndex((g) => g.id === effectiveTargetGroupId);
      for (let i = 1; i <= sandbox.groups.length; i++) {
        const candidate = sandbox.groups[(idx + i) % sandbox.groups.length];
        if (
          canEvaluatorScoreGroup({
            evaluatorGroupId: evaluatorCode === 'GV' ? null : evaluatorCode,
            targetGroupId: candidate.id,
            selfScoringEnabled: sandbox.settings.self_scoring_enabled,
          })
        ) {
          setTargetGroupId(candidate.id);
          break;
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const tenScale = maxTotal > 0 ? (validation.totalScore / maxTotal) * 10 : 0;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Chấm điểm Rubric 100 điểm — Lớp 12A17"
        subtitle="Bảo toàn đầy đủ nghiệp vụ STEAM Ngữ Văn 12 (5 nhóm, 5 tiêu chí, bước 0.5, chống tự chấm, hệ số x2 GV). Dữ liệu lưu trong IndexedDB cục bộ."
        actions={
          <>
            <button
              type="button"
              onClick={() => setConfirmAction('demo')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Wand2 className="w-3.5 h-3.5 text-amber-600" />
              Nạp dữ liệu mẫu
            </button>
            <button
              type="button"
              onClick={() => setConfirmAction('clear')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-400 text-xs font-semibold hover:bg-red-100 dark:hover:bg-red-950/50 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Xóa dữ liệu cục bộ
            </button>
          </>
        }
      />

      <InlineAlert
        variant="info"
        title="Chế độ Thực hành Cục bộ (IndexedDB)"
        description="Bản nháp và phiếu tại trang này được lưu trong IndexedDB của trình duyệt, không giả lập đồng bộ Cloud. Để chấm nhiều thiết bị qua Supabase, hãy vào mục Chấm điểm Cloud."
        action={
          <Link
            to="/scoring"
            className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold whitespace-nowrap"
          >
            Mở Chấm điểm Cloud
          </Link>
        }
      />

      {/* Step 1: Evaluator Role & Teacher Weight */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm sm:text-base font-bold">1. Chọn vai trò người đánh giá</h2>
          <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 px-3 py-1.5 rounded-lg text-amber-950 dark:text-amber-200">
            <input
              type="checkbox"
              checked={sandbox.settings.teacher_weight_enabled}
              onChange={(e) => {
                void toggleSandboxTeacherWeight(e.target.checked);
                pushToast(
                  'info',
                  e.target.checked
                    ? 'Đã bật hệ số x2 cho phiếu Giáo viên'
                    : 'Đã chuyển về tính trung bình đều 1x',
                );
              }}
              className="w-4 h-4 accent-red-700 rounded"
            />
            Hệ số x2 điểm Giáo viên
          </label>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {EVALUATOR_OPTIONS.map((ev) => {
            const active = evaluatorCode === ev.code;
            return (
              <button
                key={ev.code}
                type="button"
                onClick={() => setEvaluatorCode(ev.code)}
                className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'border-red-700 bg-red-700 text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {ev.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 2: Target Group Selection */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm sm:text-base font-bold">2. Chọn nhóm được chấm điểm</h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Tự động khóa tự chấm nhóm mình
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {sandbox.groups.map((grp) => {
            const allowed = canEvaluatorScoreGroup({
              evaluatorGroupId: evaluatorCode === 'GV' ? null : evaluatorCode,
              targetGroupId: grp.id,
              selfScoringEnabled: sandbox.settings.self_scoring_enabled,
            });
            const selected = effectiveTargetGroupId === grp.id;
            const ballotCount = sandbox.ballots.filter(
              (b) => b.target_group_id === grp.id,
            ).length;

            return (
              <button
                key={grp.id}
                type="button"
                disabled={!allowed}
                onClick={() => setTargetGroupId(grp.id)}
                className={`p-3 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 ${
                  !allowed
                    ? 'border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800/40 text-slate-400 cursor-not-allowed opacity-60'
                    : selected
                      ? 'border-red-700 bg-red-50/70 dark:bg-red-950/30 text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold truncate">{grp.name}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {grp.project_type}
                  </p>
                </div>
                <span className="text-xs font-mono shrink-0 flex items-center gap-1">
                  {!allowed ? (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      Khóa
                    </>
                  ) : (
                    `${ballotCount} phiếu`
                  )}
                </span>
              </button>
            );
          })}
        </div>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
          <label htmlFor="sandbox-work-title" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
            Tên tác phẩm văn học TP.HCM chuyển thể ({currentGroup?.code})
          </label>
          <input
            id="sandbox-work-title"
            type="text"
            value={workTitle}
            onChange={(e) => {
              setWorkTitle(e.target.value);
              void updateSandboxGroupWork(effectiveTargetGroupId, e.target.value);
            }}
            placeholder="Ví dụ: Mùa len trâu (Sơn Nam)..."
            className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
        </div>
      </div>

      {/* Step 3: Rubric Criteria Sliders */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-sm sm:text-base font-bold">
              3. Chấm điểm theo Rubric (Thang {maxTotal})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
              <Database className="w-3.5 h-3.5" />
              {draftState === 'SAVED'
                ? 'LOCAL DRAFT — Đã tự lưu nháp vào IndexedDB (chưa gửi phiếu)'
                : 'Chưa có thay đổi nháp'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Đặt lại mức Tốt
          </button>
        </div>

        <div className="space-y-4">
          {sandbox.criteria.map((c) => {
            const val = scores[c.id] ?? 0;
            return (
              <div
                key={c.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      <span className="font-mono text-red-700 dark:text-red-400 mr-1.5">{c.code}</span>
                      {c.name}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{c.description}</p>
                  </div>
                  <div className="text-right shrink-0 font-mono tabular-nums">
                    <span className="text-xl font-bold text-red-700 dark:text-red-400">
                      {val.toFixed(1)}
                    </span>
                    <span className="text-xs text-slate-500"> / {c.max_score}</span>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    aria-label={`Giảm điểm ${c.code}`}
                    onClick={() => handleAdjust(c.id, c.max_score, -increment)}
                    className="w-11 h-11 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0"
                  >
                    <Minus className="w-4 h-4" />
                  </button>

                  <input
                    type="range"
                    aria-label={`Thanh trượt điểm ${c.code}`}
                    min={0}
                    max={c.max_score}
                    step={increment}
                    value={val}
                    onChange={(e) => handleSlider(c.id, e.target.value)}
                    className="rubric-slider flex-1"
                  />

                  <button
                    type="button"
                    aria-label={`Tăng điểm ${c.code}`}
                    onClick={() => handleAdjust(c.id, c.max_score, increment)}
                    className="w-11 h-11 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div>
          <label htmlFor="sandbox-note" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
            Ghi chú / Góp ý chuyên môn (tùy chọn)
          </label>
          <textarea
            id="sandbox-note"
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Nhập nhận xét chi tiết cho nhóm..."
            className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
        </div>

        {/* Summary & Submit Action */}
        <div className="bg-slate-900 dark:bg-slate-800 text-white rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs text-slate-300">
              Tổng điểm phiếu hiện tại · <span className="font-semibold text-amber-300">{currentGroup?.name}</span>
            </p>
            <div className="flex items-baseline gap-3 mt-1 font-mono tabular-nums">
              <span ref={totalScoreRef} className="text-3xl font-bold text-amber-400">
                {validation.totalScore.toFixed(1)}
              </span>
              <span className="text-sm text-slate-300">/ {maxTotal} điểm</span>
              <span className="text-sm font-semibold text-emerald-400">
                Quy đổi: {tenScale.toFixed(2)} / 10
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={!validation.valid || submitting}
            onClick={() => setConfirmSubmitOpen(true)}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-sm font-bold whitespace-nowrap transition-colors"
          >
            <CheckCircle2 className="w-4 h-4" />
            Xác nhận lưu phiếu
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmSubmitOpen}
        title="Xác nhận lưu phiếu chấm?"
        description={`Bạn chuẩn bị lưu phiếu cho ${currentGroup?.name} với tổng điểm ${validation.totalScore.toFixed(1)}/${maxTotal}. Phiếu sẽ được lưu vào IndexedDB cục bộ.`}
        confirmLabel="Lưu phiếu ngay"
        busy={submitting}
        onConfirm={() => void handleConfirmSubmit()}
        onCancel={() => setConfirmSubmitOpen(false)}
      />

      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction === 'demo'
            ? 'Nạp 07 phiếu mẫu Lớp 12A17?'
            : 'Xóa toàn bộ dữ liệu thực hành cục bộ?'
        }
        description={
          confirmAction === 'demo'
            ? 'Hệ thống sẽ nạp 05 tác phẩm TP.HCM và 07 phiếu chấm mẫu vào không gian thực hành cục bộ.'
            : 'Tất cả phiếu chấm trong không gian thực hành cục bộ (IndexedDB) sẽ bị xóa sạch.'
        }
        confirmLabel={confirmAction === 'demo' ? 'Nạp dữ liệu mẫu' : 'Xóa tất cả'}
        destructive={confirmAction === 'clear'}
        onConfirm={() => {
          if (confirmAction === 'demo') {
            void loadSandboxDemoData().then(() =>
              pushToast('success', 'Đã nạp dữ liệu mẫu Lớp 12A17.'),
            );
          } else if (confirmAction === 'clear') {
            void clearSandboxData().then(() =>
              pushToast('info', 'Đã xóa dữ liệu thực hành cục bộ.'),
            );
          }
          setConfirmAction(null);
        }}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
};
