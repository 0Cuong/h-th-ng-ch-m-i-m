import type { SessionMemberRole, SystemRole } from '@/types/domain';

export type AppCapability =
  | 'SCORE_CLOUD'
  | 'MANAGE_ACADEMICS'
  | 'MANAGE_RUBRIC'
  | 'MANAGE_SESSIONS'
  | 'IMPORT_LEGACY'
  | 'MANAGE_USERS'
  | 'VIEW_AUDIT_LOGS'
  | 'UPLOAD_ATTACHMENTS';

const SYSTEM_CAPABILITIES: Record<SystemRole, AppCapability[]> = {
  SUPER_ADMIN: [
    'SCORE_CLOUD',
    'MANAGE_ACADEMICS',
    'MANAGE_RUBRIC',
    'MANAGE_SESSIONS',
    'IMPORT_LEGACY',
    'MANAGE_USERS',
    'VIEW_AUDIT_LOGS',
    'UPLOAD_ATTACHMENTS',
  ],
  ADMIN: [
    'SCORE_CLOUD',
    'MANAGE_ACADEMICS',
    'MANAGE_RUBRIC',
    'MANAGE_SESSIONS',
    'IMPORT_LEGACY',
    'MANAGE_USERS',
    'VIEW_AUDIT_LOGS',
    'UPLOAD_ATTACHMENTS',
  ],
  TEACHER: [
    'SCORE_CLOUD',
    'MANAGE_ACADEMICS',
    'MANAGE_RUBRIC',
    'MANAGE_SESSIONS',
    'IMPORT_LEGACY',
    'UPLOAD_ATTACHMENTS',
  ],
  JUDGE: ['SCORE_CLOUD', 'UPLOAD_ATTACHMENTS'],
  GROUP_MEMBER: ['UPLOAD_ATTACHMENTS'],
  VIEWER: [],
};

export function hasSystemCapability(
  role: SystemRole | null | undefined,
  capability: AppCapability,
): boolean {
  if (!role) return false;
  return SYSTEM_CAPABILITIES[role].includes(capability);
}

/**
 * Mirrors PostgreSQL submit_ballot_tx() exact eligibility check:
 * Only active SUPER_ADMIN, class owner/TEACHER, or session_members with role TEACHER/JUDGE may submit ballots.
 * GROUP_MEMBER and VIEWER cannot submit official ballots.
 */
export function canSubmitCloudBallot(params: {
  systemRole: SystemRole | null | undefined;
  sessionMemberRole?: SessionMemberRole | null;
  sessionMemberActive?: boolean;
  isClassTeacherOrOwner?: boolean;
}): boolean {
  const { systemRole, sessionMemberRole, sessionMemberActive, isClassTeacherOrOwner } = params;
  if (!systemRole) return false;
  if (systemRole === 'SUPER_ADMIN' || isClassTeacherOrOwner) return true;
  if (!sessionMemberActive) return false;
  return sessionMemberRole === 'TEACHER' || sessionMemberRole === 'JUDGE';
}

export function getCapabilityMatrixRows() {
  return [
    {
      cap: 'Chấm điểm & gửi phiếu Cloud (submit_ballot_tx)',
      roles: 'SUPER_ADMIN, TEACHER (lớp/phiên), JUDGE được phân công & đang active (khi OPEN)',
    },
    {
      cap: 'Thành viên nhóm (GROUP_MEMBER) & Người xem (VIEWER)',
      roles: 'Chỉ xem kết quả được phép & tải minh chứng nhóm — KHÔNG có quyền gửi phiếu chấm',
    },
    {
      cap: 'Hệ số chấm x2 (khi bật teacher_weight_enabled)',
      roles: 'TEACHER (vai trò giáo viên trong phiên)',
    },
    {
      cap: 'Tạo lớp, nhóm, phiên, nhập dữ liệu cũ & sửa Rubric (khi DRAFT)',
      roles: 'SUPER_ADMIN, ADMIN, TEACHER (thuộc phạm vi lớp quản lý)',
    },
    {
      cap: 'Chuyển trạng thái phiên & hủy/xóa phiếu (kèm Audit Snapshot)',
      roles: 'SUPER_ADMIN, ADMIN, TEACHER quản lý lớp (bắt buộc lý do khi LOCKED/PUBLISHED)',
    },
    {
      cap: 'Quản lý tài khoản & xem Audit Logs',
      roles: 'SUPER_ADMIN (toàn hệ thống), ADMIN (trong phạm vi quản lý, không nâng quyền lên Admin/Super Admin)',
    },
    {
      cap: 'Xem kết quả công bố (PUBLISHED)',
      roles: 'Tất cả vai trò hợp lệ đang hoạt động (is_active = true)',
    },
  ];
}
