import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  CloudOff,
  Lock,
  Minus,
  Plus,
  Radio,
  RotateCcw,
} from 'lucide-react';
import { APP_CONFIG } from '@/app/app-config';
import { ConfirmDialog, InlineAlert, PageHeader, SkeletonBlock } from '@/components/ui/Primitives';
import { useAuth } from '@/features/authentication/auth-context';
import {
  canEvaluatorScoreGroup,
  getRubricMaxTotal,
  validateBallotScores,
} from '@/lib/analytics/scoring';
import { deleteDraft, loadDraft, saveDraft } from '@/lib/storage/indexeddb';
import { computeBallotPayloadHash } from '@/lib/storage/offline-queue';
import { subscribeToSessionRealtime } from '@/lib/supabase/realtime';
import { classifyError } from '@/lib/utils/errors';
import { createIdempotencyKey } from '@/lib/utils/retry';
import { supabaseApi } from '@/services/supabase-api';
import { useApp } from '@/stores/app-context';

export const CloudScoringPage: React.FC = () => {
  const { sessionId: paramSessionId } = useParams<{ sessionId?: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { status: authStatus, profile, refreshProfile } = useAuth();
  const {
    isOnline,
    realtimeState,
    setRealtimeState,
    enqueueOfflineBallot,
    markSyncedNow,
    pushToast,
  } = useApp();

  const isCloudReady =
    APP_CONFIG.isSupabaseConfigured && authStatus === 'AUTHENTICATED' && Boolean(profile?.is_active);

  const sessionsQuery = useQuery({
    queryKey: ['sessions', 'ALL'],
    queryFn: ({ signal }) => supabaseApi.listSessions(undefined, signal),
    enabled: isCloudReady,
  });

  const activeSessionId = useMemo(() => {
    if (paramSessionId) return paramSessionId;
    const list = sessionsQuery.data ?? [];
    return list.find((s) => s.status === 'OPEN')?.id ?? list[0]?.id ?? '';
  }, [paramSessionId, sessionsQuery.data]);

  const bundleQuery = useQuery({
    queryKey: ['session-bundle', activeSessionId],
    queryFn: ({ signal }) => supabaseApi.getSessionBundle(activeSessionId, signal),
    enabled: isCloudReady && Boolean(activeSessionId),
  });

  const canSubmitQuery = useQuery({
    queryKey: ['can-submit-session-ballot', activeSessionId, profile?.id],
    queryFn: () => supabaseApi.canSubmitSessionBallot(activeSessionId),
    enabled: isCloudReady && Boolean(activeSessionId) && Boolean(profile?.id),
    staleTime: 15_000,
  });

  const ballotsQuery = useQuery({
    queryKey: ['ballots', activeSessionId],
    queryFn: ({ signal }) => supabaseApi.listBallotsBySession(activeSessionId, { signal }),
    enabled: isCloudReady && Boolean(activeSessionId),
  });

  const activeClassId = bundleQuery.data?.session.class_id;

  // Realtime subscription with automatic cleanup & class-scoped group updates
  useEffect(() => {
    if (!isCloudReady || !activeSessionId) {
      setRealtimeState('DISCONNECTED');
      return;
    }
    const unsub = subscribeToSessionRealtime({
      sessionId: activeSessionId,
      classId: activeClassId,
      onStatusChange: setRealtimeState,
      onChange: () => {
        void queryClient.invalidateQueries({ queryKey: ['ballots', activeSessionId] });
        void queryClient.invalidateQueries({ queryKey: ['session-bundle', activeSessionId] });
        void queryClient.invalidateQueries({
          queryKey: ['can-submit-session-ballot', activeSessionId, profile?.id],
        });
      },
    });
    return unsub;
  }, [activeClassId, activeSessionId, isCloudReady, profile?.id, queryClient, setRealtimeState]);

  const [targetGroupId, setTargetGroupId] = useState<string>('');
  const [scores, setScores] = useState<Record<string, number>>({});
  const [note, setNote] = useState<string>('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const draftSaveSequenceRef = useRef(0);

  const bundle = bundleQuery.data;
  const myMember = useMemo(
    () => bundle?.members.find((m) => m.user_id === profile?.id),
    [bundle?.members, profile?.id],
  );

  // PostgreSQL is the authority for scoring eligibility; do not infer it from
  // the subset of session members returned to the current browser.
  const canSubmit = Boolean(profile?.is_active && canSubmitQuery.data === true);

  const effectiveTargetGroupId = useMemo(() => {
    if (!bundle || bundle.groups.length === 0) return '';
    const currentIsValid =
      Boolean(targetGroupId) &&
      bundle.groups.some((g) => g.id === targetGroupId) &&
      canEvaluatorScoreGroup({
        evaluatorGroupId: myMember?.group_id,
        targetGroupId,
        selfScoringEnabled: bundle.settings.self_scoring_enabled,
      });
    if (currentIsValid) return targetGroupId;
    const valid = bundle.groups.find((g) =>
      canEvaluatorScoreGroup({
        evaluatorGroupId: myMember?.group_id,
        targetGroupId: g.id,
        selfScoringEnabled: bundle.settings.self_scoring_enabled,
      }),
    );
    return valid?.id ?? '';
  }, [bundle, myMember?.group_id, targetGroupId]);

  const draftKey = `cloud:${activeSessionId}:${profile?.id ?? 'anon'}:${effectiveTargetGroupId}`;

  // Restore draft or existing ballot scores if editing is allowed
  useEffect(() => {
    if (!bundle || !effectiveTargetGroupId) return;
    let active = true;

    void loadDraft(draftKey)
      .then((saved) => {
        if (!active) return;
        if (saved) {
          setScores(saved.scores);
          setNote(saved.note);
          return;
        }
        const existing = (ballotsQuery.data ?? []).find(
          (b) =>
            b.evaluator_id === profile?.id &&
            b.target_group_id === effectiveTargetGroupId &&
            b.status !== 'VOIDED' &&
            !b.voided_at,
        );
        if (existing) {
          setScores(existing.scores);
          setNote(existing.note);
        } else {
          const defaults: Record<string, number> = {};
          for (const c of bundle.criteria) defaults[c.id] = c.default_score;
          setScores(defaults);
          setNote('');
        }
      })
      .catch((err) => {
        if (active) setServerError(`Không thể khôi phục bản nháp cục bộ: ${classifyError(err).userMessage}`);
      });

    return () => {
      active = false;
    };
  }, [ballotsQuery.data, bundle, draftKey, effectiveTargetGroupId, profile?.id]);

  // Auto-save payload and preserve a stable idempotency key while the payload is unchanged.
  // This lets a reload after an ambiguous network result safely replay the same request.
  useEffect(() => {
    if (!bundle || !effectiveTargetGroupId || Object.keys(scores).length === 0) return;
    const sequence = ++draftSaveSequenceRef.current;
    const timer = setTimeout(() => {
      void (async () => {
        const payloadHash = computeBallotPayloadHash({
          sessionId: activeSessionId,
          targetGroupId: effectiveTargetGroupId,
          scores,
          note,
        });
        const previous = await loadDraft(draftKey).catch(() => undefined);
        if (sequence !== draftSaveSequenceRef.current) return;
        await saveDraft({
          key: draftKey,
          sessionId: activeSessionId,
          targetGroupId: effectiveTargetGroupId,
          scores,
          note,
          idempotencyKey:
            previous?.payloadHash === payloadHash ? previous.idempotencyKey : undefined,
          payloadHash,
          updatedAt: new Date().toISOString(),
        });
      })().catch((err) => {
        if (sequence === draftSaveSequenceRef.current) {
          setServerError(`Không thể lưu bản nháp vào thiết bị: ${classifyError(err).userMessage}`);
        }
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [activeSessionId, bundle, draftKey, effectiveTargetGroupId, note, scores]);

  if (!APP_CONFIG.isSupabaseConfigured) {
    return (
      <div className="space-y-4">
        <PageHeader title="Chấm điểm Cloud (Supabase)" />
        <InlineAlert
          variant="warning"
          title="Chưa cấu hình Supabase"
          description="Cấu hình VITE_SUPABASE_URL và VITE_SUPABASE_PUBLISHABLE_KEY để kích hoạt chấm điểm Cloud đa thiết bị."
          action={
            <Link to="/sandbox" className="px-3 py-1.5 rounded-lg bg-red-700 text-white text-xs font-semibold">
              Dùng Chấm thử Cục bộ
            </Link>
          }
        />
      </div>
    );
  }

  if (authStatus === 'INITIALIZING' || authStatus === 'AUTHENTICATING' || authStatus === 'PROFILE_LOADING') {
    return (
      <div className="space-y-4">
        <PageHeader title="Chấm điểm Cloud (Supabase)" />
        <SkeletonBlock rows={4} />
      </div>
    );
  }

  if (authStatus === 'PROFILE_ERROR') {
    return (
      <div className="space-y-4">
        <PageHeader title="Chấm điểm Cloud (Supabase)" />
        <InlineAlert
          variant="error"
          title="Lỗi tải hồ sơ người dùng"
          description="Không thể xác minh vai trò và quyền chấm điểm từ máy chủ."
          action={
            <button
              type="button"
              onClick={() => void refreshProfile()}
              className="px-3 py-1.5 rounded-lg bg-red-700 text-white text-xs font-semibold"
            >
              Thử lại
            </button>
          }
        />
      </div>
    );
  }

  if (authStatus !== 'AUTHENTICATED' || !profile?.is_active) {
    return (
      <div className="space-y-4">
        <PageHeader title="Chấm điểm Cloud (Supabase)" />
        <InlineAlert
          variant="info"
          title="Yêu cầu đăng nhập"
          description="Vui lòng đăng nhập bằng tài khoản giám khảo hoặc giáo viên đang hoạt động."
          action={
            <Link to="/login" className="px-3 py-1.5 rounded-lg bg-red-700 text-white text-xs font-semibold">
              Đăng nhập
            </Link>
          }
        />
      </div>
    );
  }

  if (sessionsQuery.isLoading || bundleQuery.isLoading) {
    return (
      <div className="space-y-4">
        <PageHeader title="Chấm điểm Cloud" />
        <SkeletonBlock rows={5} />
      </div>
    );
  }

  if (!bundle) {
    return (
      <div className="space-y-4">
        <PageHeader title="Chấm điểm Cloud" />
        <InlineAlert
          variant="info"
          title="Chưa có phiên chấm nào khả dụng"
          description="Quản trị viên hoặc giáo viên cần tạo phiên chấm và mở trạng thái OPEN."
          action={
            <Link to="/sessions" className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold">
              Quản lý Phiên chấm
            </Link>
          }
        />
      </div>
    );
  }

  const increment = bundle.settings.scoring_increment || 0.5;
  const maxTotal = getRubricMaxTotal(bundle.criteria);
  const validation = validateBallotScores(bundle.criteria, scores, increment);
  const currentGroup = bundle.groups.find((g) => g.id === effectiveTargetGroupId);
  const sessionIsOpen = bundle.session.status === 'OPEN';

  const handleSubmitCloud = async () => {
    if (submitting || !currentGroup || !effectiveTargetGroupId || !canSubmit) return;
    setServerError(null);
    setSubmitting(true);
    // Invalidate any debounced autosave already in flight before persisting this submit key.
    draftSaveSequenceRef.current += 1;

    const payloadHash = computeBallotPayloadHash({
      sessionId: bundle.session.id,
      targetGroupId: effectiveTargetGroupId,
      scores,
      note,
    });
    let idempotencyKey: string;
    try {
      const previous = await loadDraft(draftKey);
      idempotencyKey =
        previous?.payloadHash === payloadHash && previous.idempotencyKey
          ? previous.idempotencyKey
          : createIdempotencyKey('ballot');

      // Persist the key before the network request. A page reload after a server
      // commit but before its response can then replay exactly the same request.
      await saveDraft({
        key: draftKey,
        sessionId: bundle.session.id,
        targetGroupId: effectiveTargetGroupId,
        scores,
        note,
        idempotencyKey,
        payloadHash,
        updatedAt: new Date().toISOString(),
      });
    } catch (storageErr) {
      pushToast(
        'error',
        `Không thể lưu an toàn khóa gửi phiếu trên thiết bị: ${classifyError(storageErr).userMessage}. Chưa gửi dữ liệu lên máy chủ.`,
      );
      setSubmitting(false);
      setConfirmOpen(false);
      return;
    }

    if (!isOnline) {
      try {
        await enqueueOfflineBallot({
          sessionId: bundle.session.id,
          targetGroupId: effectiveTargetGroupId,
          targetGroupName: currentGroup.name,
          scores,
          note,
          idempotencyKey,
          draftKey,
        });
        pushToast(
          'warning',
          'Đang mất mạng — Phiếu đã được lưu vào hàng đợi PENDING SYNC để đồng bộ khi có kết nối.',
        );
      } catch (queueErr) {
        pushToast('error', classifyError(queueErr).userMessage);
      } finally {
        setSubmitting(false);
        setConfirmOpen(false);
      }
      return;
    }

    try {
      await supabaseApi.submitBallotViaRpc({
        sessionId: bundle.session.id,
        targetGroupId: effectiveTargetGroupId,
        scores,
        note,
        idempotencyKey,
        expectedEvaluatorId: profile.id,
      });
      markSyncedNow();
      await queryClient.invalidateQueries({ queryKey: ['ballots', bundle.session.id] });
      setConfirmOpen(false);
      try {
        await deleteDraft(draftKey);
        pushToast('success', `Đã đồng bộ phiếu chấm lên Supabase cho ${currentGroup.name}.`);
      } catch {
        // The server already committed this idempotency key. A local cleanup
        // failure must not be reported as a failed submission or enqueue a new key.
        pushToast(
          'warning',
          `Phiếu của ${currentGroup.name} đã được máy chủ xác nhận, nhưng bản nháp cục bộ chưa xóa được. Hãy kiểm tra lịch sử trước khi thao tác lại.`,
        );
      }
    } catch (err) {
      const classified = classifyError(err);
      setServerError(classified.userMessage);
      if (classified.code === 'NETWORK_ERROR' || classified.code === 'TIMEOUT_ERROR') {
        try {
          await enqueueOfflineBallot({
            sessionId: bundle.session.id,
            targetGroupId: effectiveTargetGroupId,
            targetGroupName: currentGroup.name,
            scores,
            note,
            idempotencyKey,
            draftKey,
          });
          setServerError(null);
          pushToast('warning', 'Lỗi kết nối / hết thời gian chờ — Phiếu đã vào hàng đợi đồng bộ lại với cùng khóa idempotency.');
        } catch (queueErr) {
          const queueError = classifyError(queueErr);
          setServerError(queueError.userMessage);
          pushToast('error', `Không lưu được phiếu chờ trên thiết bị: ${queueError.userMessage}`);
        }
      } else {
        pushToast('error', classified.userMessage);
      }
      setConfirmOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={`Chấm điểm: ${bundle.session.title}`}
        subtitle={`Trạng thái phiên: ${bundle.session.status} · Realtime: ${realtimeState}`}
        actions={
          <div className="flex items-center gap-2">
            <select
              aria-label="Chọn phiên chấm"
              value={activeSessionId}
              onChange={(e) => navigate(`/scoring/${e.target.value}`)}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
            >
              {(sessionsQuery.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({s.status})
                </option>
              ))}
            </select>
            <span className="inline-flex items-center gap-1.5 text-xs font-mono px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
              {realtimeState === 'CONNECTED' ? (
                <Radio className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <CloudOff className="w-3.5 h-3.5 text-amber-600" />
              )}
              {realtimeState}
            </span>
          </div>
        }
      />

      {!canSubmit && (
        <InlineAlert
          variant="info"
          title="Chế độ chỉ xem (Không có quyền gửi phiếu Cloud)"
          description="Theo chính sách bảo mật PostgreSQL, chỉ Giáo viên (TEACHER) hoặc Giám khảo (JUDGE) được phân công và đang kích hoạt mới có thể nộp phiếu chấm chính thức."
        />
      )}

      {!sessionIsOpen && (
        <InlineAlert
          variant="warning"
          title={`Phiên hiện đang ở trạng thái ${bundle.session.status}`}
          description="Chỉ khi phiên ở trạng thái OPEN mới được phép gửi phiếu chấm mới lên máy chủ."
        />
      )}

      {!effectiveTargetGroupId && (
        <InlineAlert
          variant="warning"
          title="Không có nhóm hợp lệ để chấm"
          description="Lớp hiện chưa có nhóm nào hoặc tất cả nhóm đều bị khóa tự chấm đối với tài khoản của bạn."
        />
      )}

      {serverError && (
        <InlineAlert variant="error" title="Máy chủ từ chối phiếu" description={serverError} />
      )}

      {/* Group Picker */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <h2 className="text-sm font-bold">Chọn nhóm được chấm</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {bundle.groups.map((grp) => {
            const allowed = canEvaluatorScoreGroup({
              evaluatorGroupId: myMember?.group_id,
              targetGroupId: grp.id,
              selfScoringEnabled: bundle.settings.self_scoring_enabled,
            });
            const alreadySubmitted = (ballotsQuery.data ?? []).some(
              (b) =>
                b.evaluator_id === profile.id &&
                b.target_group_id === grp.id &&
                b.status !== 'VOIDED' &&
                !b.voided_at,
            );
            return (
              <button
                key={grp.id}
                type="button"
                disabled={!allowed}
                onClick={() => setTargetGroupId(grp.id)}
                className={`p-3 rounded-xl border text-left flex items-center justify-between gap-2 ${
                  !allowed
                    ? 'opacity-60 cursor-not-allowed bg-slate-100 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800'
                    : effectiveTargetGroupId === grp.id
                      ? 'border-red-700 bg-red-50/70 dark:bg-red-950/30'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold truncate">{grp.name}</p>
                  <p className="text-xs text-slate-500 truncate">{grp.project_title || grp.project_type}</p>
                </div>
                <span className="text-xs font-mono shrink-0">
                  {!allowed ? <Lock className="w-3.5 h-3.5" /> : alreadySubmitted ? 'Đã chấm' : 'Chưa chấm'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Rubric Criteria */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-bold">Tiêu chí Rubric (Tổng {maxTotal} điểm)</h2>
          <button
            type="button"
            disabled={!canSubmit || !effectiveTargetGroupId}
            onClick={() => {
              const next: Record<string, number> = {};
              for (const c of bundle.criteria) next[c.id] = c.default_score;
              setScores(next);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-red-700 disabled:opacity-40"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Mặc định
          </button>
        </div>

        <div className="space-y-4">
          {bundle.criteria.map((c) => {
            const val = scores[c.id] ?? 0;
            return (
              <div
                key={c.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold">
                      <span className="font-mono text-red-700 dark:text-red-400 mr-1.5">{c.code}</span>
                      {c.name}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">{c.description}</p>
                  </div>
                  <span className="font-mono text-lg font-bold tabular-nums shrink-0">
                    {val.toFixed(1)}/{c.max_score}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    aria-label={`Giảm ${c.code}`}
                    disabled={!canSubmit || !effectiveTargetGroupId}
                    onClick={() =>
                      setScores((prev) => ({
                        ...prev,
                        [c.id]: Math.max(0, Number(((prev[c.id] ?? 0) - increment).toFixed(2))),
                      }))
                    }
                    className="w-11 h-11 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center disabled:opacity-40"
                  >
                    <Minus className="w-4 h-4" />
                  </button>

                  <input
                    type="range"
                    min={0}
                    max={c.max_score}
                    step={increment}
                    value={val}
                    disabled={!canSubmit || !effectiveTargetGroupId}
                    onChange={(e) =>
                      setScores((prev) => ({ ...prev, [c.id]: parseFloat(e.target.value) }))
                    }
                    className="rubric-slider flex-1"
                  />

                  <button
                    type="button"
                    aria-label={`Tăng ${c.code}`}
                    disabled={!canSubmit || !effectiveTargetGroupId}
                    onClick={() =>
                      setScores((prev) => ({
                        ...prev,
                        [c.id]: Math.min(c.max_score, Number(((prev[c.id] ?? 0) + increment).toFixed(2))),
                      }))
                    }
                    className="w-11 h-11 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center disabled:opacity-40"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <textarea
          rows={2}
          value={note}
          disabled={!canSubmit || !effectiveTargetGroupId}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Ghi chú góp ý cho nhóm..."
          className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm disabled:opacity-60"
        />

        <div className="bg-slate-900 dark:bg-slate-800 text-white rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="font-mono tabular-nums">
            <span className="text-xs text-slate-300 block">Tổng điểm (sẽ được server xác thực lại)</span>
            <span className="text-2xl font-bold text-amber-400">
              {validation.totalScore.toFixed(1)}
            </span>{' '}
            <span className="text-sm text-slate-300">/ {maxTotal}</span>
          </div>

          <button
            type="button"
            disabled={!canSubmit || !effectiveTargetGroupId || !sessionIsOpen || !validation.valid || submitting}
            onClick={() => setConfirmOpen(true)}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-sm font-bold whitespace-nowrap"
          >
            <CheckCircle2 className="w-4 h-4" />
            Gửi phiếu lên Supabase
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Xác nhận gửi phiếu lên Supabase?"
        description={`Phiếu chấm cho ${currentGroup?.name ?? ''} (${validation.totalScore.toFixed(1)}/${maxTotal}đ) sẽ được ghi nhận vào cơ sở dữ liệu.`}
        confirmLabel="Xác nhận gửi"
        busy={submitting}
        onConfirm={() => void handleSubmitCloud()}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
};
