import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  DatabaseBackup,
  Download,
  FileWarning,
  FolderOpen,
  History,
  RefreshCw,
  Shield,
  ShieldAlert,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react';
import { APP_CONFIG } from '@/app/app-config';
import {
  ConfirmDialog,
  EmptyState,
  InlineAlert,
  PageHeader,
  SkeletonBlock,
} from '@/components/ui/Primitives';
import { useAuth } from '@/features/authentication/auth-context';
import { getCapabilityMatrixRows } from '@/lib/auth/capabilities';
import { probeIndexedDB } from '@/lib/storage/indexeddb';
import { logStructuredError } from '@/lib/utils/errors';
import { ROLE_LABELS, supabaseApi } from '@/services/supabase-api';
import { useApp } from '@/stores/app-context';
import type { AttachmentRecord, Profile, SyncState, SystemRole, ThemeMode } from '@/types/domain';

const ALL_ROLES: SystemRole[] = [
  'SUPER_ADMIN',
  'ADMIN',
  'TEACHER',
  'JUDGE',
  'GROUP_MEMBER',
  'VIEWER',
];

export const UsersPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { status: authStatus, profile: myProfile, hasRole } = useAuth();
  const { pushToast } = useApp();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<SystemRole | 'ALL'>('ALL');
  const [pendingToggle, setPendingToggle] = useState<Profile | null>(null);

  const isCloud = APP_CONFIG.isSupabaseConfigured && authStatus === 'AUTHENTICATED';
  const canManage = isCloud && hasRole(['SUPER_ADMIN', 'ADMIN']);

  const profilesQuery = useQuery({
    queryKey: ['profiles-all'],
    queryFn: () => supabaseApi.listAllProfiles(),
    enabled: canManage,
  });

  const updateMutation = useMutation({
    mutationFn: ({ userId, patch }: { userId: string; patch: Partial<Profile> }) =>
      supabaseApi.adminUpdateProfile(userId, patch),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['profiles-all'] });
      setPendingToggle(null);
      pushToast('success', 'Đã cập nhật hồ sơ người dùng.');
    },
    onError: (err) => {
      pushToast('error', logStructuredError('UsersPage.update', err).userMessage);
    },
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (profilesQuery.data ?? []).filter((p) => {
      if (roleFilter !== 'ALL' && p.system_role !== roleFilter) return false;
      if (!q) return true;
      return (
        p.full_name.toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        p.system_role.toLowerCase().includes(q)
      );
    });
  }, [profilesQuery.data, roleFilter, search]);

  if (!isCloud) {
    return (
      <div className="space-y-4">
        <PageHeader title="Quản lý Tài khoản" />
        <InlineAlert
          variant="warning"
          title="Chức năng Cloud chưa cấu hình"
          description="Quản lý người dùng và phân quyền chỉ khả dụng khi đã cấu hình Supabase và đăng nhập bằng quyền ADMIN / SUPER_ADMIN."
        />
      </div>
    );
  }

  if (!canManage) {
    return (
      <div className="space-y-4">
        <PageHeader title="Quản lý Tài khoản" />
        <InlineAlert
          variant="error"
          title="Không đủ quyền truy cập"
          description="Chỉ SUPER_ADMIN hoặc ADMIN mới có quyền thay đổi vai trò hệ thống và trạng thái kích hoạt tài khoản."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Quản lý Người dùng & Phân quyền"
        subtitle="Người dùng mới tự đăng ký mặc định mang vai trò VIEWER. Super Admin quản lý toàn hệ thống; Admin chỉ quản lý tài khoản thuộc các lớp mình được phân công phụ trách."
      />

      <div className="flex flex-col sm:flex-row gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Tìm theo tên hoặc email..."
          className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
        />
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as SystemRole | 'ALL')}
          className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
        >
          <option value="ALL">Tất cả vai trò</option>
          {ALL_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
      </div>

      {profilesQuery.isLoading ? (
        <SkeletonBlock rows={4} />
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="py-3 px-4 font-medium">Họ tên</th>
                <th className="py-3 px-3 font-medium">Email</th>
                <th className="py-3 px-3 font-medium">Vai trò hệ thống</th>
                <th className="py-3 px-3 font-medium">Trạng thái</th>
                <th className="py-3 px-4 font-medium text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((u) => {
                const isSelf = u.id === myProfile?.id;
                return (
                  <tr key={u.id}>
                    <td className="py-3 px-4 font-medium">{u.full_name}</td>
                    <td className="py-3 px-3 text-slate-500">{u.email}</td>
                    <td className="py-3 px-3">
                      <select
                        disabled={isSelf || updateMutation.isPending}
                        value={u.system_role}
                        onChange={(e) =>
                          updateMutation.mutate({
                            userId: u.id,
                            patch: { system_role: e.target.value as SystemRole },
                          })
                        }
                        className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                      >
                        {ALL_ROLES.map((r) => (
                          <option
                            key={r}
                            value={r}
                            disabled={r === 'SUPER_ADMIN' && myProfile?.system_role !== 'SUPER_ADMIN'}
                          >
                            {ROLE_LABELS[r]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-3 text-xs font-mono">
                      {u.is_active ? 'Đang hoạt động' : 'Đã vô hiệu hóa'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {!isSelf && (
                        <button
                          type="button"
                          onClick={() => setPendingToggle(u)}
                          className={`text-xs font-semibold hover:underline ${
                            u.is_active
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {u.is_active ? 'Vô hiệu hóa' : 'Kích hoạt lại'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingToggle)}
        title={pendingToggle?.is_active ? 'Vô hiệu hóa tài khoản' : 'Kích hoạt tài khoản'}
        description={
          pendingToggle
            ? `Xác nhận ${pendingToggle.is_active ? 'khóa' : 'mở khóa'} tài khoản ${pendingToggle.email}?`
            : ''
        }
        destructive={Boolean(pendingToggle?.is_active)}
        busy={updateMutation.isPending}
        onCancel={() => setPendingToggle(null)}
        onConfirm={() => {
          if (pendingToggle) {
            updateMutation.mutate({
              userId: pendingToggle.id,
              patch: { is_active: !pendingToggle.is_active },
            });
          }
        }}
      />
    </div>
  );
};

export const RolesPermissionsPage: React.FC = () => {
  const matrix = getCapabilityMatrixRows();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ma trận Phân quyền RBAC"
        subtitle="Phân quyền thực thi ở tầng PostgreSQL Row Level Security (RLS) và Trigger — giao diện chỉ phản ánh lại quyền thực tế."
        actions={
          <Link
            to="/users"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-red-700 text-white text-xs font-semibold"
          >
            <UserCheck className="w-4 h-4" />
            Quản lý tài khoản
          </Link>
        }
      />

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <table className="w-full text-sm text-left">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              <th className="py-3 px-4 font-medium">Nghiệp vụ hệ thống</th>
              <th className="py-3 px-4 font-medium">Vai trò được phép</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {matrix.map((row) => (
              <tr key={row.cap}>
                <td className="py-3 px-4 font-medium">{row.cap}</td>
                <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                  {row.roles}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const StorageAttachmentsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { status: authStatus, profile } = useAuth();
  const { pushToast } = useApp();
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<AttachmentRecord | null>(null);

  const isCloud = APP_CONFIG.isSupabaseConfigured && authStatus === 'AUTHENTICATED';

  const classesQuery = useQuery({
    queryKey: ['classes'],
    queryFn: () => supabaseApi.listClasses(),
    enabled: isCloud,
  });

  const activeClassId = selectedClassId || classesQuery.data?.[0]?.id || '';

  const groupsQuery = useQuery({
    queryKey: ['groups', activeClassId],
    queryFn: () => supabaseApi.listGroupsByClass(activeClassId),
    enabled: isCloud && Boolean(activeClassId),
  });

  const attachmentsQuery = useQuery({
    queryKey: ['attachments', activeClassId],
    queryFn: () => supabaseApi.listAttachments(activeClassId || undefined),
    enabled: isCloud,
  });

  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
      if (!profile || !activeClassId) {
        throw new Error('Vui lòng chọn lớp học trước khi tải lên.');
      }
      return supabaseApi.uploadAttachment({
        file,
        classId: activeClassId,
        groupId: selectedGroupId || null,
        uploaderId: profile.id,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['attachments', activeClassId] });
      pushToast('success', 'Đã tải tệp minh chứng lên Supabase Storage (private bucket).');
    },
    onError: (err) => {
      pushToast('error', logStructuredError('Storage.upload', err).userMessage);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (att: AttachmentRecord) => supabaseApi.deleteAttachment(att),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['attachments', activeClassId] });
      setDeleteTarget(null);
      pushToast('success', 'Đã xóa tệp đính kèm.');
    },
    onError: (err) => {
      pushToast('error', logStructuredError('Storage.delete', err).userMessage);
    },
  });

  const handleDownload = async (att: AttachmentRecord) => {
    try {
      const signedUrl = await supabaseApi.getSignedAttachmentUrl(att.storage_path);
      const a = document.createElement('a');
      a.href = signedUrl;
      a.download = att.file_name;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      pushToast('error', logStructuredError('Storage.signedUrl', err).userMessage);
    }
  };

  if (!isCloud) {
    return (
      <div className="space-y-4">
        <PageHeader title="Tài liệu & Minh chứng Dự án" />
        <InlineAlert
          variant="warning"
          title="Supabase Storage chưa cấu hình"
          description="Lưu trữ tệp minh chứng (bucket private `project-assets`, giới hạn 10MB) yêu cầu kết nối Supabase và đăng nhập."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tài liệu & Minh chứng (Supabase Storage)"
        subtitle="Bucket private project-assets · Kiểm tra MIME & giới hạn ≤ 10MB · Truy cập qua Signed URL ngắn hạn."
      />

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Lớp học</label>
          <select
            value={activeClassId}
            onChange={(e) => {
              setSelectedClassId(e.target.value);
              setSelectedGroupId('');
            }}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          >
            {(classesQuery.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Nhóm (tùy chọn)</label>
          <select
            value={selectedGroupId}
            onChange={(e) => setSelectedGroupId(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          >
            <option value="">Tài liệu chung của lớp</option>
            {(groupsQuery.data ?? []).map((g) => (
              <option key={g.id} value={g.id}>
                {g.code} — {g.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="inline-flex items-center justify-center gap-2 w-full px-4 py-2 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-semibold cursor-pointer">
            <Upload className="w-4 h-4" />
            {uploadMutation.isPending ? 'Đang tải lên...' : 'Tải lên (≤ 10MB)'}
            <input
              type="file"
              className="sr-only"
              accept=".jpg,.jpeg,.png,.webp,.pdf,.docx,.pptx,.txt"
              disabled={!activeClassId || uploadMutation.isPending}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) uploadMutation.mutate(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>

      {attachmentsQuery.isLoading ? (
        <SkeletonBlock rows={3} />
      ) : (attachmentsQuery.data ?? []).length === 0 ? (
        <EmptyState
          icon={<FolderOpen className="w-5 h-5" />}
          title="Chưa có tệp minh chứng nào"
          description="Tải lên hình ảnh sản phẩm, PDF báo cáo, DOCX hoặc PPTX (tối đa 10MB)."
        />
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="py-3 px-4 font-medium">Tên tệp</th>
                <th className="py-3 px-3 font-medium">Loại MIME</th>
                <th className="py-3 px-3 font-medium text-right">Kích thước</th>
                <th className="py-3 px-4 font-medium text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(attachmentsQuery.data ?? []).map((att) => (
                <tr key={att.id}>
                  <td className="py-3 px-4 font-medium">{att.file_name}</td>
                  <td className="py-3 px-3 font-mono text-xs text-slate-500">{att.mime_type}</td>
                  <td className="py-3 px-3 text-right font-mono text-xs">
                    {(att.file_size / 1024).toFixed(1)} KB
                  </td>
                  <td className="py-3 px-4 text-right space-x-3">
                    <button
                      type="button"
                      onClick={() => void handleDownload(att)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:underline"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Tải về
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(att)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 dark:text-red-400 hover:underline"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Xóa
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Xóa tệp đính kèm"
        description={deleteTarget ? `Xóa tệp "${deleteTarget.file_name}" khỏi Storage?` : ''}
        destructive
        busy={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget);
        }}
      />
    </div>
  );
};

export const AuditLogsPage: React.FC = () => {
  const { status: authStatus, hasRole } = useAuth();
  const [actionFilter, setActionFilter] = useState('');

  const isCloud = APP_CONFIG.isSupabaseConfigured && authStatus === 'AUTHENTICATED';
  const canView = isCloud && hasRole(['SUPER_ADMIN', 'ADMIN']);

  const logsQuery = useQuery({
    queryKey: ['audit-logs'],
    queryFn: () => supabaseApi.listAuditLogs(150),
    enabled: canView,
  });

  const filtered = useMemo(() => {
    const q = actionFilter.trim().toLowerCase();
    return (logsQuery.data ?? []).filter(
      (l) =>
        !q ||
        l.action.toLowerCase().includes(q) ||
        l.entity_type.toLowerCase().includes(q) ||
        (l.actor_email ?? '').toLowerCase().includes(q),
    );
  }, [actionFilter, logsQuery.data]);

  if (!canView) {
    return (
      <div className="space-y-4">
        <PageHeader title="Nhật ký Kiểm toán (Audit Logs)" />
        <InlineAlert
          variant="warning"
          title="Yêu cầu quyền ADMIN / SUPER_ADMIN trên Supabase"
          description="Audit logs được ghi tự động và bảo vệ bởi RLS bất biến (chỉ đọc bởi quản trị viên)."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nhật ký Kiểm toán (Audit Logs)"
        subtitle="Ghi nhận mọi thay đổi vai trò, gửi/xóa phiếu, chuyển trạng thái phiên và nhập dữ liệu cũ."
      />

      <input
        type="search"
        value={actionFilter}
        onChange={(e) => setActionFilter(e.target.value)}
        placeholder="Lọc theo hành động, bảng hoặc email..."
        className="w-full sm:max-w-md px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
      />

      {logsQuery.isLoading ? (
        <SkeletonBlock rows={4} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<History className="w-5 h-5" />}
          title="Chưa có nhật ký"
          description="Chưa có sự kiện nào khớp bộ lọc."
        />
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-3 px-4 font-medium">Thời gian</th>
                <th className="py-3 px-3 font-medium">Người thực hiện</th>
                <th className="py-3 px-3 font-medium">Hành động</th>
                <th className="py-3 px-3 font-medium">Đối tượng</th>
                <th className="py-3 px-4 font-medium">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((log) => (
                <tr key={log.id}>
                  <td className="py-2.5 px-4 font-mono whitespace-nowrap">
                    {new Date(log.created_at).toLocaleString('vi-VN')}
                  </td>
                  <td className="py-2.5 px-3">{log.actor_email || log.actor_id || 'System'}</td>
                  <td className="py-2.5 px-3 font-mono font-semibold">{log.action}</td>
                  <td className="py-2.5 px-3 font-mono">
                    {log.entity_type}:{log.entity_id.slice(0, 8)}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-500 max-w-xs truncate">
                    {JSON.stringify(log.metadata)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export const SettingsPage: React.FC = () => {
  const { theme, setTheme, reducedMotionPref, setReducedMotionPref, effectiveReducedMotion, pushToast } =
    useApp();
  const { profile, status: authStatus, refreshProfile } = useAuth();
  const [savingCloud, setSavingCloud] = useState(false);

  const syncPrefsToCloud = async (nextTheme: ThemeMode, nextMotion: boolean) => {
    if (authStatus !== 'AUTHENTICATED' || !profile) return;
    setSavingCloud(true);
    try {
      await supabaseApi.updateMyProfile(profile.id, {
        full_name: profile.full_name,
        theme_preference: nextTheme,
        reduced_motion: nextMotion,
      });
      await refreshProfile();
      pushToast('success', 'Đã đồng bộ tùy chọn giao diện lên hồ sơ Cloud.');
    } catch (err) {
      pushToast('error', logStructuredError('Settings.sync', err).userMessage);
    } finally {
      setSavingCloud(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cài đặt Giao diện & Trải nghiệm"
        subtitle="Tùy chọn chủ đề sáng/tối và chế độ giảm chuyển động GSAP."
      />

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5 max-w-2xl">
        <div>
          <p className="text-sm font-semibold mb-2">Chế độ màu (Theme)</p>
          <div className="grid grid-cols-3 gap-2">
            {(['light', 'dark', 'system'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                disabled={savingCloud}
                onClick={() => {
                  setTheme(mode);
                  void syncPrefsToCloud(mode, reducedMotionPref);
                }}
                className={`px-3 py-2.5 rounded-lg border text-xs font-semibold capitalize transition-colors ${
                  theme === mode
                    ? 'bg-red-700 text-white border-red-700'
                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {mode === 'light' ? 'Sáng (Light)' : mode === 'dark' ? 'Tối (Dark)' : 'Theo hệ thống'}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center justify-between gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
          <div>
            <p className="text-sm font-semibold">Giảm chuyển động (Reduced Motion)</p>
            <p className="text-xs text-slate-500 mt-0.5">
              Tắt hoạt ảnh GSAP và hiệu ứng chuyển tiếp dài. Trạng thái hiệu lực:{' '}
              <strong>{effectiveReducedMotion ? 'Đang bật' : 'Bình thường'}</strong>.
            </p>
          </div>
          <input
            type="checkbox"
            checked={reducedMotionPref}
            disabled={savingCloud}
            onChange={(e) => {
              const next = e.target.checked;
              setReducedMotionPref(next);
              void syncPrefsToCloud(theme, next);
            }}
          />
        </label>
      </div>
    </div>
  );
};

async function collectLocalDiagnostics(): Promise<{
  idb: { available: boolean; message: string };
  swState: string;
}> {
  const idb = await probeIndexedDB();
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return { idb, swState: 'Không hỗ trợ' };
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) {
      return { idb, swState: 'Hỗ trợ (Chưa đăng ký SW)' };
    }
    if (reg.waiting) {
      return { idb, swState: 'Có bản cập nhật chờ tải lại' };
    }
    if (reg.active) {
      return { idb, swState: 'Đang hoạt động (Active)' };
    }
    return { idb, swState: 'Đã đăng ký' };
  } catch {
    return { idb, swState: 'Không thể đọc trạng thái SW' };
  }
}

export const SystemStatusPage: React.FC = () => {
  const { isOnline, realtimeState, pendingSubmissions, allStoredQueueCount, lastSyncedAt } = useApp();
  const { status: authStatus, profile } = useAuth();
  const [health, setHealth] = useState<{ ok: boolean; latencyMs: number; message: string } | null>(
    null,
  );
  const [storageHealth, setStorageHealth] = useState<{ ok: boolean; message: string } | null>(null);
  const [idbStatus, setIdbStatus] = useState<{ available: boolean; message: string } | null>(null);
  const [swState, setSwState] = useState<string>('Đang kiểm tra...');
  const [checking, setChecking] = useState(false);

  const queueCounts = useMemo(() => {
    const counts: Record<SyncState, number> = {
      LOCAL_DRAFT: 0,
      PENDING_SYNC: 0,
      SYNCING: 0,
      SYNCED: 0,
      FAILED: 0,
      CONFLICT: 0,
      AUTH_REQUIRED: 0,
    };
    for (const item of pendingSubmissions) {
      counts[item.syncState] = (counts[item.syncState] ?? 0) + 1;
    }
    return counts;
  }, [pendingSubmissions]);

  const refreshLocalDiagnostics = async () => {
    const res = await collectLocalDiagnostics();
    setIdbStatus(res.idb);
    setSwState(res.swState);
  };

  useEffect(() => {
    let active = true;
    void collectLocalDiagnostics().then((res) => {
      if (!active) return;
      setIdbStatus(res.idb);
      setSwState(res.swState);
    });
    return () => {
      active = false;
    };
  }, []);

  const runHealthCheck = async () => {
    setChecking(true);
    try {
      const [dbRes, stRes] = await Promise.all([
        supabaseApi.checkHealth(),
        supabaseApi.checkStorageHealth(),
      ]);
      setHealth(dbRes);
      setStorageHealth(stRes);
      await refreshLocalDiagnostics();
    } catch (err) {
      const failure = logStructuredError('SystemStatusPage.runHealthCheck', err);
      setHealth({ ok: false, latencyMs: 0, message: failure.userMessage });
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trạng thái Hệ thống & Chẩn đoán"
        subtitle="Kiểm tra trung thực cấu hình Supabase, độ trễ PostgreSQL, Realtime, Storage, Service Worker và hàng đợi IndexedDB."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={checking}
              onClick={() => void refreshLocalDiagnostics()}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Kiểm tra bộ nhớ cục bộ
            </button>
            {APP_CONFIG.isSupabaseConfigured && (
              <button
                type="button"
                disabled={checking}
                onClick={() => void runHealthCheck()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-red-700 text-white text-xs font-semibold"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
                Kiểm tra kết nối Cloud
              </button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2.5 text-sm">
          <div className="flex items-center gap-2 font-bold">
            <Activity className="w-4 h-4 text-red-700 dark:text-red-400" />
            Cấu hình & Kết nối Supabase
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Phiên bản ứng dụng: <strong className="font-mono">v1.0.0</strong>
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Trạng thái Env:{' '}
            <strong className="font-mono">
              {APP_CONFIG.isSupabaseConfigured ? 'ĐÃ CẤU HÌNH' : 'CHƯA CẤU HÌNH'}
            </strong>
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Auth Status: <strong className="font-mono">{authStatus}</strong>
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Hồ sơ hiện tại:{' '}
            <strong className="font-mono">
              {profile ? `${profile.system_role} (${profile.is_active ? 'active' : 'disabled'})` : 'Chưa tải'}
            </strong>
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Realtime Channel: <strong className="font-mono">{realtimeState}</strong>
          </p>
          {health && (
            <p className="text-xs font-mono pt-1">
              PostgreSQL Ping: {health.ok ? 'OK' : 'FAIL'} ({health.latencyMs}ms) — {health.message}
            </p>
          )}
          {storageHealth && (
            <p className="text-xs font-mono">
              Storage Bucket: {storageHealth.ok ? 'OK' : 'FAIL'} — {storageHealth.message}
            </p>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2.5 text-sm">
          <div className="flex items-center gap-2 font-bold">
            <DatabaseBackup className="w-4 h-4 text-slate-600 dark:text-slate-300" />
            Trình duyệt, PWA & Hàng đợi
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Mạng: <strong className="font-mono">{isOnline ? 'ONLINE' : 'OFFLINE'}</strong>
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            IndexedDB:{' '}
            <strong className="font-mono">
              {idbStatus ? (idbStatus.available ? `OK (${idbStatus.message})` : `LỖI (${idbStatus.message})`) : 'Đang kiểm tra...'}
            </strong>
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Service Worker: <strong className="font-mono">{swState}</strong>
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Phiếu chờ của bạn / Tổng IDB:{' '}
            <strong className="font-mono">
              {pendingSubmissions.length} / {allStoredQueueCount}
            </strong>
          </p>
          <p className="text-xs font-mono text-slate-500">
            PENDING_SYNC={queueCounts.PENDING_SYNC} · SYNCING={queueCounts.SYNCING} · FAILED={queueCounts.FAILED} · CONFLICT={queueCounts.CONFLICT} · AUTH_REQUIRED={queueCounts.AUTH_REQUIRED}
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Đồng bộ lần cuối:{' '}
            <strong className="font-mono">
              {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString('vi-VN') : 'Chưa có'}
            </strong>
          </p>
        </div>
      </div>

      {!APP_CONFIG.isSupabaseConfigured && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-sm">
          <h2 className="font-bold">Hướng dẫn kích hoạt Supabase Cloud</h2>
          <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <li>Tạo dự án miễn phí tại Supabase và chạy lần lượt các file trong thư mục <code className="font-mono">supabase/migrations/</code>.</li>
            <li>Chạy <code className="font-mono">supabase/bootstrap_super_admin.sql</code> để gán quyền SUPER_ADMIN đầu tiên và (tùy chọn) chạy <code className="font-mono">supabase/seed.sql</code>.</li>
            <li>Tạo file <code className="font-mono">.env</code> (hoặc Secrets trên GitHub / Cloudflare Pages) với 2 biến sau:</li>
          </ol>
          <pre className="p-3 rounded-lg bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto">
{`VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY`}
          </pre>
        </div>
      )}
    </div>
  );
};

const SYNC_BADGE_CLASS: Record<SyncState, string> = {
  LOCAL_DRAFT: 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200',
  PENDING_SYNC: 'bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200',
  SYNCING: 'bg-sky-100 dark:bg-sky-950 text-sky-900 dark:text-sky-200',
  SYNCED: 'bg-emerald-100 dark:bg-emerald-950 text-emerald-900 dark:text-emerald-200',
  FAILED: 'bg-red-100 dark:bg-red-950 text-red-900 dark:text-red-200',
  CONFLICT: 'bg-orange-100 dark:bg-orange-950 text-orange-900 dark:text-orange-200',
  AUTH_REQUIRED: 'bg-purple-100 dark:bg-purple-950 text-purple-900 dark:text-purple-200',
};

export const RecoveryQueuePage: React.FC = () => {
  const { pendingSubmissions, allStoredQueueCount, syncPendingQueue, removePendingItem, isOnline, pushToast } =
    useApp();
  const { status: authStatus } = useAuth();
  const [syncing, setSyncing] = useState(false);
  const [discardId, setDiscardId] = useState<string | null>(null);

  const hasAuthRequired = pendingSubmissions.some((i) => i.syncState === 'AUTH_REQUIRED');
  const hasConflict = pendingSubmissions.some((i) => i.syncState === 'CONFLICT');

  const handleSyncAll = async () => {
    setSyncing(true);
    const res = await syncPendingQueue();
    setSyncing(false);
    pushToast(
      res.failed === 0 ? 'success' : 'warning',
      `Đồng bộ hoàn tất: ${res.synced} thành công, ${res.failed} chưa gửi được.`,
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Hàng đợi Ngoại tuyến & Phục hồi"
        subtitle="Quản lý phiếu chấm lưu cục bộ trong IndexedDB (gắn chặt với tài khoản người gửi và mã hash kiểm tra toàn vẹn)."
        actions={
          pendingSubmissions.length > 0 && (
            <button
              type="button"
              disabled={!isOnline || authStatus !== 'AUTHENTICATED' || syncing}
              onClick={() => void handleSyncAll()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-semibold disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Đang đồng bộ...' : 'Đồng bộ tất cả ngay'}
            </button>
          )
        }
      />

      {hasAuthRequired && (
        <InlineAlert
          variant="warning"
          title="Có phiếu cần xác thực lại"
          description="Phiên đăng nhập đã hết hạn trong lúc đồng bộ. Vui lòng đăng nhập lại để tiếp tục gửi."
          action={
            <Link to="/login" className="px-3 py-1.5 rounded-lg bg-red-700 text-white text-xs font-semibold">
              Đăng nhập lại
            </Link>
          }
        />
      )}

      {hasConflict && (
        <InlineAlert
          variant="error"
          title="Phát hiện xung đột dữ liệu (CONFLICT)"
          description="Phiếu cùng khóa idempotency đã tồn tại trên máy chủ với nội dung khác. Hãy kiểm tra lại lịch sử phiếu trước khi xóa mục xung đột."
        />
      )}

      {pendingSubmissions.length === 0 ? (
        <EmptyState
          icon={<DatabaseBackup className="w-5 h-5" />}
          title="Hàng đợi của bạn trống"
          description={
            allStoredQueueCount > 0
              ? `Hiện có ${allStoredQueueCount} mục thuộc tài khoản khác trên thiết bị này (được cô lập không tự gửi dưới danh nghĩa tài khoản hiện tại).`
              : 'Tất cả phiếu chấm Cloud của bạn đã được đồng bộ hoặc chưa có phiếu nào bị gián đoạn.'
          }
        />
      ) : (
        <div className="space-y-3">
          {pendingSubmissions.map((item) => (
            <div
              key={item.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className={`font-mono text-xs font-bold px-2 py-0.5 rounded ${SYNC_BADGE_CLASS[item.syncState]}`}>
                    {item.syncState}
                  </span>
                  <span className="font-semibold text-sm">{item.targetGroupName}</span>
                </div>
                <p className="text-xs text-slate-500 font-mono break-all">
                  Key: {item.idempotencyKey} · Hash: {item.payloadHash} · Thử lại: {item.attempts}
                </p>
                {item.lastError && <p className="text-xs text-red-600">{item.lastError}</p>}
              </div>
              <button
                type="button"
                onClick={() => setDiscardId(item.id)}
                className="text-xs font-semibold text-red-700 dark:text-red-400 hover:underline self-start sm:self-center shrink-0"
              >
                Xóa khỏi hàng đợi
              </button>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(discardId)}
        title="Xóa phiếu khỏi hàng đợi"
        description="Phiếu này chưa được ghi lên Supabase. Bạn chắc chắn muốn hủy bỏ?"
        destructive
        onCancel={() => setDiscardId(null)}
        onConfirm={() => {
          if (discardId) {
            void removePendingItem(discardId);
            setDiscardId(null);
            pushToast('info', 'Đã xóa mục khỏi hàng đợi.');
          }
        }}
      />
    </div>
  );
};

export const UnauthorizedPage: React.FC = () => (
  <div className="max-w-lg mx-auto py-12 text-center space-y-4">
    <div className="mx-auto w-12 h-12 rounded-xl bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-400 flex items-center justify-center">
      <ShieldAlert className="w-6 h-6" />
    </div>
    <h1 className="text-xl font-bold">Không có quyền truy cập</h1>
    <p className="text-sm text-slate-600 dark:text-slate-400">
      Tài khoản của bạn không có vai trò phù hợp để mở trang này.
    </p>
    <Link
      to="/"
      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-red-700 text-white text-sm font-semibold"
    >
      <Shield className="w-4 h-4" />
      Về trang Tổng quan
    </Link>
  </div>
);

export const NotFoundPage: React.FC = () => (
  <div className="max-w-lg mx-auto py-12 text-center space-y-4">
    <div className="mx-auto w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center">
      <FileWarning className="w-6 h-6" />
    </div>
    <h1 className="text-xl font-bold">404 — Không tìm thấy trang</h1>
    <p className="text-sm text-slate-600 dark:text-slate-400">
      Đường dẫn bạn yêu cầu không tồn tại trong hệ thống CHẤM ĐIỂM & NHẬN XÉT DỰ ÁN STEAM NGỮ VĂN 12.
    </p>
    <Link
      to="/"
      className="inline-block px-4 py-2 rounded-lg bg-red-700 text-white text-sm font-semibold"
    >
      Quay về Tổng quan
    </Link>
  </div>
);
