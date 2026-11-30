import React, { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import {
  ArrowLeft,
  BookOpen,
  Edit3,
  Plus,
  RotateCcw,
  Trash2,
  UserPlus,
  Users,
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
import { LEGACY_DEFAULT_GROUPS } from '@/constants/legacy-seed';
import { useAuth } from '@/features/authentication/auth-context';
import { logStructuredError } from '@/lib/utils/errors';
import { createIdempotencyKey } from '@/lib/utils/retry';
import { classSchema, groupSchema } from '@/schemas/validation';
import { ROLE_LABELS, supabaseApi } from '@/services/supabase-api';
import { useApp } from '@/stores/app-context';
import type { ClassMemberRole, GroupEntity } from '@/types/domain';

type ClassFormValues = z.infer<typeof classSchema>;
type GroupFormValues = z.infer<typeof groupSchema>;

export const ClassesPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { status: authStatus, profile, hasRole } = useAuth();
  const { pushToast, sandbox } = useApp();
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  const isCloud = APP_CONFIG.isSupabaseConfigured && authStatus === 'AUTHENTICATED';
  const canCreate = isCloud && hasRole(['SUPER_ADMIN', 'ADMIN', 'TEACHER']);

  const classesQuery = useQuery({
    queryKey: ['classes'],
    queryFn: () => supabaseApi.listClasses(),
    enabled: isCloud,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ClassFormValues>({
    resolver: zodResolver(classSchema),
    defaultValues: {
      name: '',
      description: '',
      school_year: '2025-2026',
    },
  });

  const createMutation = useMutation({
    mutationFn: async (values: ClassFormValues) => {
      if (!profile) throw new Error('Chưa xác thực người dùng');
      return supabaseApi.createClass({
        ...values,
        owner_id: profile.id,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['classes'] });
      pushToast('success', 'Đã tạo lớp học mới trên Supabase.');
      reset();
      setShowCreate(false);
    },
    onError: (err) => {
      pushToast('error', logStructuredError('ClassesPage.create', err).userMessage);
    },
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (classesQuery.data ?? []).filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.school_year.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q),
    );
  }, [classesQuery.data, search]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Quản lý Lớp học"
        subtitle="Danh sách lớp học, niên khóa và thành viên quản lý trên Supabase Cloud."
        actions={
          canCreate && (
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-semibold"
            >
              <Plus className="w-4 h-4" />
              {showCreate ? 'Đóng biểu mẫu' : 'Tạo lớp học'}
            </button>
          )
        }
      />

      {!isCloud && (
        <InlineAlert
          variant="info"
          title="Đang sử dụng Lớp thực hành cục bộ (Lớp 12A17)"
          description={
            APP_CONFIG.isSupabaseConfigured
              ? 'Đăng nhập tài khoản Giáo viên / Quản trị viên để tạo và đồng bộ lớp học trên Cloud.'
              : 'Supabase chưa cấu hình. Lớp 12A17 cục bộ được lưu trong IndexedDB để bạn kiểm thử đầy đủ quy trình nhóm & chấm điểm.'
          }
          action={
            <Link
              to="/groups"
              className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-red-700 text-white text-xs font-semibold whitespace-nowrap"
            >
              Quản lý nhóm 12A17
            </Link>
          }
        />
      )}

      {showCreate && canCreate && (
        <form
          onSubmit={handleSubmit((v) => createMutation.mutateAsync(v))}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
        >
          <h2 className="text-base font-bold">Thêm lớp học mới</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="cls-name" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Tên lớp học *
              </label>
              <input
                id="cls-name"
                {...register('name')}
                placeholder="VD: Lớp 12A17 — THPT Lương Văn Can"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              {errors.name && <p className="text-xs text-red-600 mt-1">{errors.name.message}</p>}
            </div>
            <div>
              <label htmlFor="cls-year" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Niên khóa *
              </label>
              <input
                id="cls-year"
                {...register('school_year')}
                placeholder="2025-2026"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              {errors.school_year && (
                <p className="text-xs text-red-600 mt-1">{errors.school_year.message}</p>
              )}
            </div>
          </div>
          <div>
            <label htmlFor="cls-desc" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Mô tả chuyên đề
            </label>
            <textarea
              id="cls-desc"
              rows={2}
              {...register('description')}
              placeholder="Mô tả ngắn về lớp hoặc dự án học tập..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting || createMutation.isPending}
              className="px-4 py-2 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-semibold disabled:opacity-60"
            >
              {createMutation.isPending ? 'Đang lưu...' : 'Lưu lớp học'}
            </button>
          </div>
        </form>
      )}

      {isCloud ? (
        <div className="space-y-4">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo tên lớp, niên khóa..."
            aria-label="Tìm kiếm lớp học"
            className="w-full sm:max-w-sm px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          />

          {classesQuery.isLoading ? (
            <SkeletonBlock rows={3} />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<BookOpen className="w-5 h-5" />}
              title="Chưa có lớp học nào"
              description="Tạo lớp học đầu tiên hoặc kiểm tra quyền thành viên lớp của bạn."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filtered.map((cls) => (
                <div
                  key={cls.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono font-semibold text-slate-500">
                        Niên khóa {cls.school_year}
                      </span>
                    </div>
                    <h3 className="text-base font-bold mt-1">{cls.name}</h3>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                      {cls.description || 'Chưa có mô tả.'}
                    </p>
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <Link
                      to={`/classes/${cls.id}`}
                      className="font-semibold text-red-700 dark:text-red-400 hover:underline"
                    >
                      Chi tiết & Thành viên →
                    </Link>
                    <Link
                      to={`/groups?classId=${cls.id}`}
                      className="text-slate-600 dark:text-slate-300 hover:underline"
                    >
                      Nhóm dự án
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-mono text-slate-500">Niên khóa 2025-2026 · IndexedDB Local</p>
              <h2 className="text-base font-bold mt-0.5">Lớp 12A17 — THPT Lương Văn Can</h2>
            </div>
            <Link
              to="/groups"
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Xem {sandbox.groups.length} nhóm
            </Link>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Dự án STEAM Ngữ Văn 12 — Chuyển thể tác phẩm văn học Thành phố Hồ Chí Minh ({sandbox.groups.length} nhóm thực hành).
          </p>
        </div>
      )}
    </div>
  );
};

export const ClassDetailsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { status: authStatus, hasRole } = useAuth();
  const { pushToast } = useApp();

  const isCloud = APP_CONFIG.isSupabaseConfigured && authStatus === 'AUTHENTICATED' && Boolean(id);
  const canManage = hasRole(['SUPER_ADMIN', 'ADMIN', 'TEACHER']);

  const [selectedUserId, setSelectedUserId] = useState('');
  const [memberEmailQuery, setMemberEmailQuery] = useState('');
  const [lookingUpEmail, setLookingUpEmail] = useState(false);
  const [selectedRole, setSelectedRole] = useState<ClassMemberRole>('STUDENT');
  const [removeTarget, setRemoveTarget] = useState<string | null>(null);

  const classesQuery = useQuery({
    queryKey: ['classes'],
    queryFn: () => supabaseApi.listClasses(),
    enabled: isCloud,
  });

  const membersQuery = useQuery({
    queryKey: ['class-members', id],
    queryFn: () => supabaseApi.listClassMembers(id!),
    enabled: isCloud,
  });

  const groupsQuery = useQuery({
    queryKey: ['groups', id],
    queryFn: () => supabaseApi.listGroupsByClass(id!),
    enabled: isCloud,
  });

  const profilesQuery = useQuery({
    queryKey: ['profiles-all'],
    queryFn: () => supabaseApi.listAllProfiles(),
    enabled: isCloud && canManage,
  });

  const currentClass = (classesQuery.data ?? []).find((c) => c.id === id);

  const updateClassMutation = useMutation({
    mutationFn: (values: ClassFormValues) => supabaseApi.updateClass(id!, values),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['classes'] });
      pushToast('success', 'Đã cập nhật thông tin lớp học.');
    },
    onError: (err) => {
      pushToast('error', logStructuredError('ClassDetails.update', err).userMessage);
    },
  });

  const addMemberMutation = useMutation({
    mutationFn: () => supabaseApi.upsertClassMember(id!, selectedUserId, selectedRole),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['class-members', id] });
      setSelectedUserId('');
      pushToast('success', 'Đã cập nhật thành viên lớp.');
    },
    onError: (err) => {
      pushToast('error', logStructuredError('ClassDetails.addMember', err).userMessage);
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: (userId: string) => supabaseApi.removeClassMember(id!, userId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['class-members', id] });
      setRemoveTarget(null);
      pushToast('success', 'Đã xóa thành viên khỏi lớp.');
    },
    onError: (err) => {
      pushToast('error', logStructuredError('ClassDetails.removeMember', err).userMessage);
    },
  });

  const { register, handleSubmit } = useForm<ClassFormValues>({
    resolver: zodResolver(classSchema),
    values: currentClass
      ? {
          name: currentClass.name,
          description: currentClass.description,
          school_year: currentClass.school_year,
        }
      : { name: '', description: '', school_year: '2025-2026' },
  });

  if (!isCloud) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Chi tiết Lớp học"
          actions={
            <Link to="/classes" className="text-xs font-semibold hover:underline inline-flex items-center gap-1">
              <ArrowLeft className="w-4 h-4" /> Quay lại
            </Link>
          }
        />
        <InlineAlert
          variant="warning"
          title="Cần kết nối Supabase & đăng nhập"
          description="Trang chi tiết lớp Cloud yêu cầu cấu hình Supabase và đăng nhập."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={currentClass?.name || 'Chi tiết Lớp học'}
        subtitle={`Mã lớp: ${id}`}
        actions={
          <Link
            to="/classes"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Danh sách lớp
          </Link>
        }
      />

      {canManage && currentClass && (
        <form
          onSubmit={handleSubmit((v) => updateClassMutation.mutateAsync(v))}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
        >
          <h2 className="text-base font-bold">Thông tin lớp học</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="edit-cls-name" className="block text-xs font-medium text-slate-500 mb-1">
                Tên lớp
              </label>
              <input
                id="edit-cls-name"
                {...register('name')}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label htmlFor="edit-cls-year" className="block text-xs font-medium text-slate-500 mb-1">
                Niên khóa
              </label>
              <input
                id="edit-cls-year"
                {...register('school_year')}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          </div>
          <div>
            <label htmlFor="edit-cls-desc" className="block text-xs font-medium text-slate-500 mb-1">
              Mô tả
            </label>
            <textarea
              id="edit-cls-desc"
              rows={2}
              {...register('description')}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={updateClassMutation.isPending}
              className="px-4 py-2 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-semibold"
            >
              Lưu thay đổi
            </button>
          </div>
        </form>
      )}

      {/* Groups summary */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold">Nhóm thuộc lớp ({groupsQuery.data?.length ?? 0})</h2>
          <Link
            to={`/groups?classId=${id}`}
            className="text-xs font-semibold text-red-700 dark:text-red-400 hover:underline"
          >
            Quản lý nhóm →
          </Link>
        </div>
        <div className="flex flex-wrap gap-2">
          {(groupsQuery.data ?? []).map((g) => (
            <Link
              key={g.id}
              to={`/groups/${g.id}?classId=${id}`}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <span className="font-mono font-bold mr-1.5">{g.code}</span>
              {g.name}
            </Link>
          ))}
        </div>
      </div>

      {/* Class Members */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <h2 className="text-base font-bold">Thành viên lớp ({membersQuery.data?.length ?? 0})</h2>

        {canManage && (
          <div className="space-y-2.5 pt-1">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="email"
                value={memberEmailQuery}
                onChange={(e) => setMemberEmailQuery(e.target.value)}
                placeholder="Tìm nhanh thành viên theo email chính xác..."
                className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <button
                type="button"
                disabled={!memberEmailQuery.trim() || lookingUpEmail}
                onClick={async () => {
                  setLookingUpEmail(true);
                  try {
                    const found = await supabaseApi.findActiveProfileByEmail(id!, memberEmailQuery.trim());
                    if (!found) {
                      pushToast('warning', 'Không tìm thấy tài khoản đang hoạt động với email này.');
                    } else {
                      setSelectedUserId(found.id);
                      pushToast('success', `Đã chọn ${found.full_name}.`);
                    }
                  } catch (err) {
                    pushToast('error', logStructuredError('ClassDetails.lookupEmail', err).userMessage);
                  } finally {
                    setLookingUpEmail(false);
                  }
                }}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                {lookingUpEmail ? 'Đang tìm...' : 'Tìm theo Email'}
              </button>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <select
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                aria-label="Chọn tài khoản thêm vào lớp"
                className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="">-- Chọn người dùng --</option>
                {(profilesQuery.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name} ({p.email} · {ROLE_LABELS[p.system_role]})
                  </option>
                ))}
              </select>
              <select
                value={selectedRole}
                onChange={(e) => setSelectedRole(e.target.value as ClassMemberRole)}
                aria-label="Vai trò trong lớp"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="TEACHER">TEACHER (Giáo viên)</option>
                <option value="ASSISTANT">ASSISTANT (Trợ giảng)</option>
                <option value="STUDENT">STUDENT (Học sinh)</option>
              </select>
              <button
                type="button"
                disabled={!selectedUserId || addMemberMutation.isPending}
                onClick={() => addMemberMutation.mutate()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-red-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Thêm / Cập nhật
              </button>
            </div>
          </div>
        )}

        {membersQuery.isLoading ? (
          <SkeletonBlock rows={3} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <th className="py-2 pr-3 font-medium">Họ tên</th>
                  <th className="py-2 px-3 font-medium">Email</th>
                  <th className="py-2 px-3 font-medium">Vai trò lớp</th>
                  {canManage && <th className="py-2 pl-3 font-medium text-right">Thao tác</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(membersQuery.data ?? []).map((m) => (
                  <tr key={m.user_id}>
                    <td className="py-2.5 pr-3 font-medium">{m.profile?.full_name || m.user_id}</td>
                    <td className="py-2.5 px-3 text-slate-500">{m.profile?.email || '--'}</td>
                    <td className="py-2.5 px-3 font-mono text-xs">{m.member_role}</td>
                    {canManage && (
                      <td className="py-2.5 pl-3 text-right">
                        <button
                          type="button"
                          onClick={() => setRemoveTarget(m.user_id)}
                          className="text-xs text-red-700 dark:text-red-400 hover:underline"
                        >
                          Gỡ khỏi lớp
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title="Xác nhận gỡ thành viên"
        description="Người dùng này sẽ không còn thuộc danh sách thành viên của lớp học."
        destructive
        busy={removeMemberMutation.isPending}
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => {
          if (removeTarget) removeMemberMutation.mutate(removeTarget);
        }}
      />
    </div>
  );
};

export const GroupsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const { status: authStatus, hasRole } = useAuth();
  const { sandbox, updateSandboxGroups, pushToast } = useApp();

  const isCloud = APP_CONFIG.isSupabaseConfigured && authStatus === 'AUTHENTICATED';
  const canEditCloud = isCloud && hasRole(['SUPER_ADMIN', 'ADMIN', 'TEACHER']);

  const queryClassId = searchParams.get('classId') ?? '';
  const [selectedClassId, setSelectedClassId] = useState('');
  const [editingGroup, setEditingGroup] = useState<GroupEntity | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<GroupEntity | null>(null);

  const classesQuery = useQuery({
    queryKey: ['classes'],
    queryFn: ({ signal }) => supabaseApi.listClasses(signal),
    enabled: isCloud,
  });

  const activeClassId = useMemo(
    () => selectedClassId || queryClassId || classesQuery.data?.[0]?.id || '',
    [classesQuery.data, queryClassId, selectedClassId],
  );

  const cloudGroupsQuery = useQuery({
    queryKey: ['groups', activeClassId],
    queryFn: () => supabaseApi.listGroupsByClass(activeClassId),
    enabled: isCloud && Boolean(activeClassId),
  });

  const groups = isCloud ? cloudGroupsQuery.data ?? [] : sandbox.groups;

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<GroupFormValues>({
    resolver: zodResolver(groupSchema),
    defaultValues: {
      code: '',
      name: '',
      project_type: '',
      project_title: '',
      description: '',
      art_strength: '',
      art_improve: '',
      display_order: groups.length + 1,
    },
  });

  const openCreateForm = () => {
    setEditingGroup(null);
    reset({
      code: `G${groups.length + 1}`,
      name: `Nhóm ${groups.length + 1}: `,
      project_type: '',
      project_title: '',
      description: '',
      art_strength: '',
      art_improve: '',
      display_order: groups.length + 1,
    });
    setShowForm(true);
  };

  const openEditForm = (g: GroupEntity) => {
    setEditingGroup(g);
    reset({
      code: g.code,
      name: g.name,
      project_type: g.project_type,
      project_title: g.project_title,
      description: g.description,
      art_strength: g.art_strength,
      art_improve: g.art_improve,
      display_order: g.display_order,
    });
    setShowForm(true);
  };

  const saveGroup = async (values: GroupFormValues) => {
    if (isCloud) {
      if (!activeClassId) return;
      try {
        if (editingGroup) {
          await supabaseApi.updateGroup(editingGroup.id, values);
          pushToast('success', 'Đã cập nhật nhóm trên Supabase.');
        } else {
          await supabaseApi.createGroup({
            class_id: activeClassId,
            ...values,
          });
          pushToast('success', 'Đã thêm nhóm mới.');
        }
        void queryClient.invalidateQueries({ queryKey: ['groups', activeClassId] });
        setShowForm(false);
        setEditingGroup(null);
      } catch (err) {
        pushToast('error', logStructuredError('GroupsPage.save', err).userMessage);
      }
      return;
    }

    if (editingGroup) {
      const next = sandbox.groups.map((g) =>
        g.id === editingGroup.id ? { ...g, ...values } : g,
      );
      await updateSandboxGroups(next);
      pushToast('success', `Đã cập nhật ${values.name} trong Sandbox cục bộ.`);
    } else {
      const nextId = createIdempotencyKey('G');
      const created: GroupEntity = {
        id: nextId,
        class_id: sandbox.groups[0]?.class_id ?? 'sandbox-class-12a17',
        ...values,
      };
      await updateSandboxGroups([...sandbox.groups, created]);
      pushToast('success', `Đã thêm ${values.name} vào Sandbox cục bộ.`);
    }
    setShowForm(false);
    setEditingGroup(null);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    if (isCloud) {
      try {
        await supabaseApi.deleteGroup(deleteTarget.id);
        void queryClient.invalidateQueries({ queryKey: ['groups', activeClassId] });
        pushToast('success', 'Đã xóa nhóm.');
      } catch (err) {
        pushToast('error', logStructuredError('GroupsPage.delete', err).userMessage);
      }
    } else {
      await updateSandboxGroups(sandbox.groups.filter((g) => g.id !== deleteTarget.id));
      pushToast('success', 'Đã xóa nhóm khỏi Sandbox.');
    }
    setDeleteTarget(null);
  };

  const canModify = isCloud ? canEditCloud : true;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Quản lý Nhóm dự án"
        subtitle={
          isCloud
            ? 'Tạo, chỉnh sửa động số lượng nhóm theo từng lớp học (không giới hạn cố định 5 nhóm).'
            : 'Chỉnh sửa danh sách nhóm, tên tác phẩm và cụm từ nhận xét nghệ thuật trong Sandbox cục bộ.'
        }
        actions={
          <div className="flex items-center gap-2">
            {!isCloud && (
              <button
                type="button"
                onClick={async () => {
                  await updateSandboxGroups(LEGACY_DEFAULT_GROUPS);
                  pushToast('info', 'Đã khôi phục 5 nhóm mặc định Lớp 12A17.');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Khôi phục 5 nhóm 12A17
              </button>
            )}
            {canModify && (
              <button
                type="button"
                onClick={openCreateForm}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-semibold"
              >
                <Plus className="w-4 h-4" />
                Thêm nhóm
              </button>
            )}
          </div>
        }
      />

      {isCloud && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <label htmlFor="grp-class-select" className="block text-xs font-medium text-slate-500 mb-1">
            Chọn lớp học
          </label>
          <select
            id="grp-class-select"
            value={activeClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="w-full sm:max-w-md px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          >
            {(classesQuery.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.school_year})
              </option>
            ))}
          </select>
        </div>
      )}

      {showForm && canModify && (
        <form
          onSubmit={handleSubmit(saveGroup)}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
        >
          <h2 className="text-base font-bold">
            {editingGroup ? `Chỉnh sửa ${editingGroup.name}` : 'Thêm nhóm mới'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Mã nhóm *</label>
              <input
                {...register('code')}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
              />
              {errors.code && <p className="text-xs text-red-600 mt-1">{errors.code.message}</p>}
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-500 mb-1">Tên nhóm *</label>
              <input
                {...register('name')}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              {errors.name && <p className="text-xs text-red-600 mt-1">{errors.name.message}</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Loại hình nghệ thuật</label>
              <input
                {...register('project_type')}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Tác phẩm chuyển thể</label>
              <input
                {...register('project_title')}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Thứ tự hiển thị</label>
              <input
                type="number"
                {...register('display_order', { valueAsNumber: true })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Cụm từ điểm mạnh nghệ thuật (TC2)
              </label>
              <textarea
                rows={2}
                {...register('art_strength')}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Cụm từ cần cải thiện nghệ thuật (TC2)
              </label>
              <textarea
                rows={2}
                {...register('art_improve')}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-semibold"
            >
              Lưu nhóm
            </button>
          </div>
        </form>
      )}

      {groups.length === 0 ? (
        <EmptyState
          icon={<Users className="w-5 h-5" />}
          title="Chưa có nhóm nào"
          description="Nhấn Thêm nhóm để tạo nhóm tham gia chấm điểm."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {groups.map((g) => (
            <div
              key={g.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                    {g.code}
                  </span>
                  <span className="text-xs text-slate-500">Thứ tự #{g.display_order}</span>
                </div>
                <h3 className="text-base font-bold">{g.name}</h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Tác phẩm: <span className="font-medium">{g.project_title || '(Chưa nhập)'}</span>
                </p>
                {g.project_type && (
                  <p className="text-xs text-slate-500">Loại hình: {g.project_type}</p>
                )}
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                <Link
                  to={isCloud ? `/groups/${g.id}?classId=${g.class_id}` : `/groups/${g.id}`}
                  className="font-semibold text-red-700 dark:text-red-400 hover:underline"
                >
                  Chi tiết nhóm
                </Link>
                {canModify && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditForm(g)}
                      className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Sửa
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(g)}
                      className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 hover:underline"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Xóa
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Xác nhận xóa nhóm"
        description={
          deleteTarget
            ? `Bạn muốn xóa "${deleteTarget.name}"? Trên Supabase, nhóm đã có phiếu chấm sẽ bị khóa xóa để bảo toàn dữ liệu.`
            : ''
        }
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
};

export const GroupDetailsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const queryClassId = searchParams.get('classId') ?? '';
  const { sandbox } = useApp();
  const { status: authStatus } = useAuth();
  const isCloud = APP_CONFIG.isSupabaseConfigured && authStatus === 'AUTHENTICATED';

  const classesQuery = useQuery({
    queryKey: ['classes'],
    queryFn: ({ signal }) => supabaseApi.listClasses(signal),
    enabled: isCloud && !queryClassId,
  });

  const targetClassIds = useMemo(() => {
    if (queryClassId) return [queryClassId];
    return (classesQuery.data ?? []).map((c) => c.id);
  }, [classesQuery.data, queryClassId]);

  const groupQueries = useQueries({
    queries: targetClassIds.map((cid) => ({
      queryKey: ['groups', cid],
      queryFn: ({ signal }: { signal: AbortSignal }) => supabaseApi.listGroupsByClass(cid, signal),
      enabled: isCloud && Boolean(cid),
    })),
  });

  const isLoadingCloud =
    isCloud && (classesQuery.isLoading || groupQueries.some((q) => q.isLoading));

  const group = useMemo(() => {
    if (!isCloud) return sandbox.groups.find((g) => g.id === id);
    for (const q of groupQueries) {
      const match = (q.data ?? []).find((g) => g.id === id);
      if (match) return match;
    }
    return undefined;
  }, [groupQueries, id, isCloud, sandbox.groups]);

  if (isLoadingCloud) {
    return <SkeletonBlock rows={4} />;
  }

  if (!group) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Chi tiết Nhóm"
          actions={
            <Link to="/groups" className="text-xs font-semibold hover:underline">
              ← Danh sách nhóm
            </Link>
          }
        />
        <EmptyState
          icon={<Users className="w-5 h-5" />}
          title="Không tìm thấy nhóm"
          description="Nhóm không tồn tại trong phiên hoặc lớp hiện tại."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${group.code} — ${group.name}`}
        subtitle={group.project_type || 'Nhóm dự án STEAM'}
        actions={
          <Link
            to="/groups"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Quay lại
          </Link>
        }
      />

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-sm">
        <div>
          <p className="text-xs text-slate-500">Tác phẩm chuyển thể</p>
          <p className="font-semibold mt-0.5">{group.project_title || '(Chưa cập nhật tên tác phẩm)'}</p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Mô tả</p>
          <p className="mt-0.5 leading-relaxed">{group.description || 'Chưa có mô tả.'}</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <p className="text-xs text-slate-500">Mẫu điểm mạnh chuyên môn (TC2)</p>
            <p className="mt-1 text-slate-700 dark:text-slate-300">{group.art_strength || '--'}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Mẫu gợi ý cải thiện (TC2)</p>
            <p className="mt-1 text-slate-700 dark:text-slate-300">{group.art_improve || '--'}</p>
          </div>
        </div>
      </div>
    </div>
  );
};
