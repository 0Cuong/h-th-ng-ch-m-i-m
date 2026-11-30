import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import {
  ArrowLeft,
  CheckCircle2,
  Plus,
  SlidersHorizontal,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { z } from 'zod';
import { APP_CONFIG } from '@/app/app-config';
import {
  ConfirmDialog,
  EmptyState,
  InlineAlert,
  PageHeader,
  SkeletonBlock,
} from '@/components/ui/Primitives';
import { LEGACY_DEFAULT_CRITERIA } from '@/constants/legacy-seed';
import { useAuth } from '@/features/authentication/auth-context';
import { logStructuredError } from '@/lib/utils/errors';
import { sessionSchema } from '@/schemas/validation';
import { ROLE_LABELS, supabaseApi } from '@/services/supabase-api';
import type { SessionMemberRole, SessionStatus } from '@/types/domain';
import { useApp } from '@/stores/app-context';

type SessionFormValues = z.infer<typeof sessionSchema>;

const STATUS_TRANSITIONS: Record<SessionStatus, SessionStatus[]> = {
  DRAFT: ['OPEN', 'ARCHIVED'],
  OPEN: ['LOCKED', 'PUBLISHED', 'ARCHIVED'],
  LOCKED: ['OPEN', 'PUBLISHED', 'ARCHIVED'],
  PUBLISHED: ['LOCKED', 'ARCHIVED'],
  ARCHIVED: [],
};

const STATUS_LABELS: Record<SessionStatus, string> = {
  DRAFT: 'DRAFT — Đang cấu hình Rubric',
  OPEN: 'OPEN — Đang mở chấm điểm',
  LOCKED: 'LOCKED — Đã khóa phiếu',
  PUBLISHED: 'PUBLISHED — Đã công bố kết quả',
  ARCHIVED: 'ARCHIVED — Đã lưu trữ',
};

export const SessionsPage: React.FC = () => {
  const { status: authStatus, hasRole } = useAuth();
  const { sandbox } = useApp();
  const [statusFilter, setStatusFilter] = useState<SessionStatus | 'ALL'>('ALL');

  const isCloud = APP_CONFIG.isSupabaseConfigured && authStatus === 'AUTHENTICATED';
  const canCreate = isCloud && hasRole(['SUPER_ADMIN', 'ADMIN', 'TEACHER']);

  const sessionsQuery = useQuery({
    queryKey: ['sessions', 'ALL'],
    queryFn: () => supabaseApi.listSessions(),
    enabled: isCloud,
  });

  const filtered = useMemo(() => {
    const list = sessionsQuery.data ?? [];
    if (statusFilter === 'ALL') return list;
    return list.filter((s) => s.status === statusFilter);
  }, [sessionsQuery.data, statusFilter]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Phiên chấm điểm"
        subtitle="Quản lý vòng đời phiên chấm (DRAFT → OPEN → LOCKED → PUBLISHED → ARCHIVED) và thiết lập trọng số."
        actions={
          canCreate && (
            <Link
              to="/sessions/new"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-semibold"
            >
              <Plus className="w-4 h-4" />
              Tạo phiên mới
            </Link>
          )
        }
      />

      {!isCloud ? (
        <div className="space-y-4">
          <InlineAlert
            variant="info"
            title="Phiên thực hành cục bộ (IndexedDB)"
            description="Kết nối Supabase và đăng nhập để tạo nhiều phiên chấm điểm Cloud theo từng lớp học."
          />
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <span className="text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                LOCAL SANDBOX · OPEN
              </span>
              <h2 className="text-base font-bold mt-1">
                Dự án STEAM Ngữ Văn 12 — Lớp 12A17
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                {sandbox.groups.length} nhóm · {sandbox.criteria.length} tiêu chí ·{' '}
                {sandbox.ballots.length} phiếu đã lưu cục bộ
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Link
                to="/sandbox"
                className="px-3.5 py-2 rounded-lg bg-red-700 text-white text-xs font-semibold"
              >
                Mở bảng chấm
              </Link>
              <Link
                to="/rubric"
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
              >
                Cấu hình Rubric
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {(['ALL', 'DRAFT', 'OPEN', 'LOCKED', 'PUBLISHED', 'ARCHIVED'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  statusFilter === st
                    ? 'bg-slate-900 dark:bg-red-700 text-white border-slate-900 dark:border-red-700'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {st === 'ALL' ? 'Tất cả' : st}
              </button>
            ))}
          </div>

          {sessionsQuery.isLoading ? (
            <SkeletonBlock rows={3} />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<SlidersHorizontal className="w-5 h-5" />}
              title="Không có phiên chấm nào"
              description="Tạo phiên chấm mới để cấu hình Rubric, thành viên chấm và mở nhận phiếu."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filtered.map((s) => (
                <div
                  key={s.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <span className="text-xs font-mono font-bold text-red-700 dark:text-red-400">
                      {STATUS_LABELS[s.status]}
                    </span>
                    <h3 className="text-base font-bold mt-1">{s.title}</h3>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                      {s.description || 'Chưa có mô tả.'}
                    </p>
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <Link
                      to={`/sessions/${s.id}`}
                      className="font-semibold text-red-700 dark:text-red-400 hover:underline"
                    >
                      Quản lý phiên & Trạng thái →
                    </Link>
                    <Link
                      to={`/scoring/${s.id}`}
                      className="text-slate-600 dark:text-slate-300 hover:underline"
                    >
                      Vào chấm điểm
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const CreateSessionPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { profile, status: authStatus } = useAuth();
  const { pushToast } = useApp();

  const isCloud = APP_CONFIG.isSupabaseConfigured && authStatus === 'AUTHENTICATED';

  const classesQuery = useQuery({
    queryKey: ['classes'],
    queryFn: () => supabaseApi.listClasses(),
    enabled: isCloud,
  });

  const [criteriaDraft, setCriteriaDraft] = useState(
    LEGACY_DEFAULT_CRITERIA.map((c) => ({
      code: c.code,
      name: c.name,
      description: c.description,
      max_score: c.max_score,
      default_score: c.default_score,
      strength_phrase: c.strength_phrase,
      improve_phrase: c.improve_phrase,
      display_order: c.display_order,
      is_required: c.is_required,
    })),
  );

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SessionFormValues>({
    resolver: zodResolver(sessionSchema),
    defaultValues: {
      class_id: '',
      title: '',
      description: '',
      teacher_weight_enabled: false,
      teacher_weight_multiplier: 2,
      self_scoring_enabled: false,
      allow_ballot_editing: false,
      show_live_results: true,
      allow_public_results: false,
      scoring_increment: 0.5,
    },
  });

  const totalMax = criteriaDraft.reduce((s, c) => s + Number(c.max_score || 0), 0);

  const onSubmit = async (values: SessionFormValues) => {
    if (!profile) return;
    if (criteriaDraft.length === 0) {
      pushToast('warning', 'Cần ít nhất 1 tiêu chí Rubric.');
      return;
    }
    try {
      const created = await supabaseApi.createSessionWizard({
        class_id: values.class_id,
        title: values.title,
        description: values.description,
        created_by: profile.id,
        settings: {
          teacher_weight_enabled: values.teacher_weight_enabled,
          teacher_weight_multiplier: values.teacher_weight_multiplier,
          self_scoring_enabled: values.self_scoring_enabled,
          allow_ballot_editing: values.allow_ballot_editing,
          show_live_results: values.show_live_results,
          allow_public_results: values.allow_public_results,
          scoring_increment: values.scoring_increment,
          rounding_precision: 2,
        },
        criteria: criteriaDraft.map((c, idx) => ({
          ...c,
          display_order: idx + 1,
        })),
      });
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
      pushToast('success', 'Đã khởi tạo phiên chấm mới ở trạng thái DRAFT.');
      navigate(`/sessions/${created.id}`);
    } catch (err) {
      pushToast('error', logStructuredError('CreateSessionPage.submit', err).userMessage);
    }
  };

  if (!isCloud) {
    return (
      <div className="space-y-4">
        <PageHeader title="Tạo phiên chấm mới" />
        <InlineAlert
          variant="warning"
          title="Yêu cầu Supabase Cloud"
          description="Vui lòng cấu hình Supabase và đăng nhập bằng tài khoản Giáo viên / Admin để tạo phiên chấm trên Cloud."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Khởi tạo Phiên chấm điểm mới"
        subtitle="Thiết lập thông tin phiên, quy tắc trọng số và bộ tiêu chí Rubric ban đầu."
        actions={
          <Link
            to="/sessions"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Danh sách phiên
          </Link>
        }
      />

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        {/* Step 1 */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <h2 className="text-base font-bold">1. Thông tin cơ bản</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Lớp học *</label>
              <select
                {...register('class_id')}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="">-- Chọn lớp --</option>
                {(classesQuery.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.school_year})
                  </option>
                ))}
              </select>
              {errors.class_id && (
                <p className="text-xs text-red-600 mt-1">{errors.class_id.message}</p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Tên phiên chấm *</label>
              <input
                {...register('title')}
                placeholder="VD: Báo cáo Dự án STEAM Ngữ Văn 12 — Học kỳ I"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              {errors.title && <p className="text-xs text-red-600 mt-1">{errors.title.message}</p>}
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Mô tả</label>
            <textarea
              rows={2}
              {...register('description')}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
        </section>

        {/* Step 2 */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <h2 className="text-base font-bold">2. Quy tắc chấm điểm & Trọng số</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <label className="flex items-center gap-2.5">
              <input type="checkbox" {...register('teacher_weight_enabled')} className="rounded" />
              <span>Bật hệ số Giáo viên (x2 mặc định)</span>
            </label>
            <label className="flex items-center gap-2.5">
              <input type="checkbox" {...register('self_scoring_enabled')} className="rounded" />
              <span>Cho phép nhóm tự chấm chính mình</span>
            </label>
            <label className="flex items-center gap-2.5">
              <input type="checkbox" {...register('allow_ballot_editing')} className="rounded" />
              <span>Cho phép sửa phiếu sau khi gửi</span>
            </label>
            <label className="flex items-center gap-2.5">
              <input type="checkbox" {...register('show_live_results')} className="rounded" />
              <span>Hiển thị bảng kết quả trực tiếp (Realtime)</span>
            </label>
            <label className="flex items-center gap-2.5">
              <input type="checkbox" {...register('allow_public_results')} className="rounded" />
              <span>Công khai kết quả khi đạt trạng thái PUBLISHED</span>
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Hệ số Giáo viên
              </label>
              <input
                type="number"
                step="0.5"
                {...register('teacher_weight_multiplier', { valueAsNumber: true })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Bước nhảy điểm
              </label>
              <input
                type="number"
                step="0.1"
                {...register('scoring_increment', { valueAsNumber: true })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
              />
            </div>
          </div>
        </section>

        {/* Step 3 */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold">3. Bộ tiêu chí Rubric</h2>
              <p className="text-xs text-slate-500">
                Tổng điểm tối đa hiện tại: <strong className="font-mono">{totalMax}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setCriteriaDraft((prev) => [
                  ...prev,
                  {
                    code: `TC${prev.length + 1}`,
                    name: `Tiêu chí ${prev.length + 1}`,
                    description: '',
                    max_score: 10,
                    default_score: 8,
                    strength_phrase: '',
                    improve_phrase: '',
                    display_order: prev.length + 1,
                    is_required: true,
                  },
                ])
              }
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" /> Thêm tiêu chí
            </button>
          </div>

          <div className="space-y-3">
            {criteriaDraft.map((c, idx) => (
              <div
                key={idx}
                className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
              >
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-slate-500 mb-1">Mã</label>
                  <input
                    value={c.code}
                    onChange={(e) =>
                      setCriteriaDraft((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, code: e.target.value } : item)),
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label className="block text-[11px] text-slate-500 mb-1">Tên tiêu chí</label>
                  <input
                    value={c.name}
                    onChange={(e) =>
                      setCriteriaDraft((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)),
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-slate-500 mb-1">Điểm max</label>
                  <input
                    type="number"
                    value={c.max_score}
                    onChange={(e) =>
                      setCriteriaDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, max_score: Number(e.target.value) } : item,
                        ),
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-slate-500 mb-1">Mặc định</label>
                  <input
                    type="number"
                    value={c.default_score}
                    onChange={(e) =>
                      setCriteriaDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, default_score: Number(e.target.value) } : item,
                        ),
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
                  />
                </div>
                <div className="sm:col-span-1 flex justify-end">
                  <button
                    type="button"
                    aria-label="Xóa tiêu chí"
                    disabled={criteriaDraft.length <= 1}
                    onClick={() => setCriteriaDraft((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-2 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded disabled:opacity-30"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        <div className="flex justify-end gap-3">
          <Link
            to="/sessions"
            className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium"
          >
            Hủy
          </Link>
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-red-700 hover:bg-red-600 text-white text-sm font-semibold disabled:opacity-60"
          >
            <CheckCircle2 className="w-4 h-4" />
            {isSubmitting ? 'Đang khởi tạo...' : 'Tạo phiên chấm (DRAFT)'}
          </button>
        </div>
      </form>
    </div>
  );
};

export const SessionDetailsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { status: authStatus, hasRole } = useAuth();
  const { pushToast } = useApp();

  const isCloud = APP_CONFIG.isSupabaseConfigured && authStatus === 'AUTHENTICATED' && Boolean(id);
  const canManage = hasRole(['SUPER_ADMIN', 'ADMIN', 'TEACHER']);

  const [pendingStatus, setPendingStatus] = useState<SessionStatus | null>(null);
  const [transitionReason, setTransitionReason] = useState('');
  const [pendingSettingsPatch, setPendingSettingsPatch] = useState<Record<string, boolean | number> | null>(null);
  const [settingsReason, setSettingsReason] = useState('');

  const [memberUserId, setMemberUserId] = useState('');
  const [memberEmailQuery, setMemberEmailQuery] = useState('');
  const [lookingUpEmail, setLookingUpEmail] = useState(false);
  const [foundProfileLabel, setFoundProfileLabel] = useState<string | null>(null);
  const [memberRole, setMemberRole] = useState<SessionMemberRole>('JUDGE');
  const [memberGroupId, setMemberGroupId] = useState('');

  const bundleQuery = useQuery({
    queryKey: ['session-bundle', id],
    queryFn: ({ signal }) => supabaseApi.getSessionBundle(id!, signal),
    enabled: isCloud,
  });

  const profilesQuery = useQuery({
    queryKey: ['profiles-all'],
    queryFn: ({ signal }) => supabaseApi.listAllProfiles(signal),
    enabled: isCloud && canManage,
  });

  const transitionMutation = useMutation({
    mutationFn: ({ nextStatus, reason }: { nextStatus: SessionStatus; reason: string }) =>
      supabaseApi.transitionSessionStatus(id!, nextStatus, reason),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['session-bundle', id] });
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
      setPendingStatus(null);
      setTransitionReason('');
      pushToast('success', `Phiên đã chuyển sang trạng thái ${updated.status}.`);
    },
    onError: (err) => {
      pushToast('error', logStructuredError('SessionDetails.transition', err).userMessage);
    },
  });

  const settingsMutation = useMutation({
    mutationFn: ({ patch, reason }: { patch: Record<string, boolean | number>; reason?: string }) =>
      supabaseApi.updateSessionSettings(id!, patch, reason ?? ''),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['session-bundle', id] });
      setPendingSettingsPatch(null);
      setSettingsReason('');
      pushToast('success', 'Đã cập nhật cấu hình phiên.');
    },
    onError: (err) => {
      pushToast('error', logStructuredError('SessionDetails.settings', err).userMessage);
    },
  });

  const memberMutation = useMutation({
    mutationFn: () =>
      supabaseApi.upsertSessionMember(id!, memberUserId, memberRole, memberGroupId || null, true),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['session-bundle', id] });
      setMemberUserId('');
      setMemberGroupId('');
      setFoundProfileLabel(null);
      pushToast('success', 'Đã phân công giám khảo / thành viên phiên.');
    },
    onError: (err) => {
      pushToast('error', logStructuredError('SessionDetails.member', err).userMessage);
    },
  });

  const handleLookupByEmail = async () => {
    const trimmed = memberEmailQuery.trim().toLowerCase();
    if (!trimmed) return;
    setLookingUpEmail(true);
    setFoundProfileLabel(null);
    const classId = bundleQuery.data?.session.class_id;
    if (!classId) {
      pushToast('error', 'Không xác định được lớp của phiên chấm để tra cứu thành viên.');
      return;
    }
    try {
      const found = await supabaseApi.findActiveProfileByEmail(classId, trimmed);
      if (!found) {
        pushToast('warning', `Không tìm thấy tài khoản đang hoạt động với email ${trimmed}.`);
      } else {
        setMemberUserId(found.id);
        setFoundProfileLabel(`${found.full_name} (${found.email} · ${ROLE_LABELS[found.system_role]})`);
        pushToast('success', `Đã chọn ${found.full_name}.`);
      }
    } catch (err) {
      pushToast('error', logStructuredError('SessionDetails.lookupEmail', err).userMessage);
    } finally {
      setLookingUpEmail(false);
    }
  };

  if (!isCloud) {
    return (
      <div className="space-y-4">
        <PageHeader title="Chi tiết Phiên chấm" />
        <InlineAlert
          variant="warning"
          title="Cần kết nối Supabase"
          description="Chi tiết phiên Cloud chỉ khả dụng khi đã cấu hình Supabase và đăng nhập."
        />
      </div>
    );
  }

  if (bundleQuery.isLoading) return <SkeletonBlock rows={5} />;

  const bundle = bundleQuery.data;
  if (!bundle) {
    return (
      <EmptyState
        icon={<SlidersHorizontal className="w-5 h-5" />}
        title="Không tìm thấy phiên"
        description="Phiên không tồn tại hoặc bạn không có quyền truy cập."
      />
    );
  }

  const sessionStatus = bundle.session.status;
  const transitions = STATUS_TRANSITIONS[sessionStatus] ?? [];
  const scoringRulesEditable = sessionStatus === 'DRAFT' || sessionStatus === 'LOCKED';
  const displayFlagsEditable = sessionStatus !== 'ARCHIVED';
  const requiresTransitionReason =
    (sessionStatus === 'LOCKED' && pendingStatus === 'OPEN') ||
    (sessionStatus === 'PUBLISHED' && pendingStatus === 'LOCKED');
  const transitionReasonInvalid = requiresTransitionReason && transitionReason.trim().length < 5;
  const settingsReasonInvalid = sessionStatus === 'LOCKED' && settingsReason.trim().length < 5;

  const handleSettingToggle = (key: 'teacher_weight_enabled' | 'self_scoring_enabled' | 'allow_ballot_editing' | 'show_live_results' | 'allow_public_results', nextVal: boolean) => {
    const isScoringRule =
      key === 'teacher_weight_enabled' || key === 'self_scoring_enabled' || key === 'allow_ballot_editing';
    if (isScoringRule && sessionStatus === 'LOCKED') {
      setSettingsReason('');
      setPendingSettingsPatch({ [key]: nextVal });
      return;
    }
    settingsMutation.mutate({ patch: { [key]: nextVal } });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={bundle.session.title}
        subtitle={`Trạng thái: ${STATUS_LABELS[sessionStatus]}${bundle.settings.config_version ? ` · Cấu hình v${bundle.settings.config_version}` : ''}`}
        actions={
          <div className="flex items-center gap-2">
            <Link
              to="/sessions"
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              ← Danh sách
            </Link>
            <Link
              to={`/scoring/${bundle.session.id}`}
              className="px-3.5 py-1.5 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-semibold"
            >
              Mở trang chấm điểm
            </Link>
          </div>
        }
      />

      {/* Lifecycle Transitions */}
      {canManage && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h2 className="text-base font-bold">Chuyển trạng thái phiên</h2>
          <p className="text-xs text-slate-500">
            Rubric chỉ được sửa khi ở DRAFT. Phiếu chấm chỉ được gửi khi ở OPEN. Mở lại từ LOCKED → OPEN hoặc PUBLISHED → LOCKED yêu cầu ghi rõ lý do kiểm toán.
          </p>
          <div className="flex flex-wrap gap-2">
            {transitions.length === 0 ? (
              <span className="text-xs text-slate-500">Phiên đã lưu trữ (không thể chuyển tiếp).</span>
            ) : (
              transitions.map((next) => (
                <button
                  key={next}
                  type="button"
                  onClick={() => {
                    setTransitionReason('');
                    setPendingStatus(next);
                  }}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Chuyển sang {next}
                </button>
              ))
            )}
          </div>
        </section>
      )}

      {/* Session Settings */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-bold">Thiết lập trọng số & Quyền chấm</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Quy tắc chấm điểm (hệ số GV, tự chấm, sửa phiếu) bị khóa trong khi đang mở OPEN và sau PUBLISHED.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          {(
            [
              ['teacher_weight_enabled', `Hệ số Giáo viên x${bundle.settings.teacher_weight_multiplier}`, true],
              ['self_scoring_enabled', 'Cho phép tự chấm nhóm mình', true],
              ['allow_ballot_editing', 'Cho phép chỉnh sửa phiếu sau gửi', true],
              ['show_live_results', 'Hiển thị kết quả trực tiếp', false],
              ['allow_public_results', 'Công khai kết quả khi PUBLISHED', false],
            ] as const
          ).map(([key, label, isScoringRule]) => {
            const disabled =
              !canManage ||
              settingsMutation.isPending ||
              (isScoringRule ? !scoringRulesEditable : !displayFlagsEditable);
            return (
              <label
                key={key}
                className={`flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 ${
                  disabled ? 'opacity-60 cursor-not-allowed bg-slate-50 dark:bg-slate-950/40' : ''
                }`}
              >
                <span>{label}</span>
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={bundle.settings[key]}
                  onChange={(e) => handleSettingToggle(key, e.target.checked)}
                />
              </label>
            );
          })}
        </div>
      </section>

      {/* Session Members (anti-self-scoring mapping) */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-bold">Phân công Giám khảo & Nhóm đại diện</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Gán `group_id` cho thành viên đại diện nhóm để PostgreSQL RPC tự động khóa tự chấm nhóm mình.
          </p>
        </div>

        {canManage && (
          <div className="space-y-2.5">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="email"
                value={memberEmailQuery}
                onChange={(e) => setMemberEmailQuery(e.target.value)}
                placeholder="Tra cứu nhanh bằng email chính xác (VD: giamkhao@truong.edu.vn)"
                className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <button
                type="button"
                disabled={!memberEmailQuery.trim() || lookingUpEmail}
                onClick={() => void handleLookupByEmail()}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                {lookingUpEmail ? 'Đang tìm...' : 'Tìm theo Email'}
              </button>
            </div>
            {foundProfileLabel && (
              <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                Đã chọn từ email: {foundProfileLabel}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <select
                value={memberUserId}
                onChange={(e) => setMemberUserId(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="">-- Chọn tài khoản --</option>
                {(profilesQuery.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name} ({ROLE_LABELS[p.system_role]})
                  </option>
                ))}
              </select>
              <select
                value={memberRole}
                onChange={(e) => setMemberRole(e.target.value as SessionMemberRole)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="TEACHER">TEACHER (Hệ số x2)</option>
                <option value="JUDGE">JUDGE (Giám khảo)</option>
                <option value="GROUP_MEMBER">GROUP_MEMBER (Chỉ xem nhóm)</option>
                <option value="VIEWER">VIEWER (Người xem)</option>
              </select>
              <select
                value={memberGroupId}
                onChange={(e) => setMemberGroupId(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="">Không gắn nhóm (BGK độc lập)</option>
                {bundle.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.code} — {g.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!memberUserId || memberMutation.isPending}
                onClick={() => memberMutation.mutate()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-red-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Gán vào phiên
              </button>
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="py-2 pr-3 font-medium">Thành viên</th>
                <th className="py-2 px-3 font-medium">Vai trò phiên</th>
                <th className="py-2 pl-3 font-medium">Nhóm đại diện</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {bundle.members.map((m) => {
                const grp = bundle.groups.find((g) => g.id === m.group_id);
                return (
                  <tr key={m.user_id}>
                    <td className="py-2.5 pr-3 font-medium">{m.profile?.full_name || m.user_id}</td>
                    <td className="py-2.5 px-3 font-mono text-xs">{m.role}</td>
                    <td className="py-2.5 pl-3 text-slate-600 dark:text-slate-300">
                      {grp ? `${grp.code} — ${grp.name}` : 'BGK độc lập'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(pendingStatus)}
        title="Xác nhận chuyển trạng thái phiên"
        description={
          pendingStatus
            ? `Chuyển trạng thái phiên "${bundle.session.title}" từ ${sessionStatus} sang ${pendingStatus}?`
            : ''
        }
        busy={transitionMutation.isPending}
        confirmDisabled={transitionReasonInvalid}
        onCancel={() => {
          setPendingStatus(null);
          setTransitionReason('');
        }}
        onConfirm={() => {
          if (pendingStatus) {
            transitionMutation.mutate({ nextStatus: pendingStatus, reason: transitionReason.trim() });
          }
        }}
      >
        <div className="space-y-1.5">
          <label htmlFor="session-transition-reason" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            {requiresTransitionReason
              ? 'Lý do chuyển trạng thái (bắt buộc ≥ 5 ký tự) *'
              : 'Ghi chú kiểm toán (tùy chọn)'}
          </label>
          <textarea
            id="session-transition-reason"
            rows={2}
            value={transitionReason}
            onChange={(e) => setTransitionReason(e.target.value)}
            placeholder="VD: Mở lại để bổ sung phiếu chấm còn thiếu..."
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
          />
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(pendingSettingsPatch)}
        title="Cập nhật quy tắc chấm khi phiên đang LOCKED"
        description="Thay đổi trọng số hoặc quyền tự chấm khi phiên đã khóa yêu cầu ghi lại lý do vào nhật ký kiểm toán."
        busy={settingsMutation.isPending}
        confirmDisabled={settingsReasonInvalid}
        onCancel={() => {
          setPendingSettingsPatch(null);
          setSettingsReason('');
        }}
        onConfirm={() => {
          if (pendingSettingsPatch) {
            settingsMutation.mutate({
              patch: pendingSettingsPatch,
              reason: settingsReason.trim(),
            });
          }
        }}
      >
        <div className="space-y-1.5">
          <label htmlFor="session-settings-reason" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Lý do thay đổi cấu hình (bắt buộc ≥ 5 ký tự) *
          </label>
          <textarea
            id="session-settings-reason"
            rows={2}
            value={settingsReason}
            onChange={(e) => setSettingsReason(e.target.value)}
            placeholder="VD: Điều chỉnh hệ số giáo viên theo biên bản hội đồng..."
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
          />
        </div>
      </ConfirmDialog>
    </div>
  );
};
