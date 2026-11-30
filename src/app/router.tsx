import React, { Suspense, lazy, type ComponentType } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { APP_CONFIG } from '@/app/app-config';
import { AppErrorBoundary } from '@/app/error-boundary';
import { AppShell } from '@/components/layout/AppShell';
import { InlineAlert, SkeletonBlock } from '@/components/ui/Primitives';
import { useAuth } from '@/features/authentication/auth-context';
import { hasSystemCapability, type AppCapability } from '@/lib/auth/capabilities';
import type { SystemRole } from '@/types/domain';

function lazyWithRetry<T extends ComponentType<Record<string, never>>>(
  importer: () => Promise<{ default: T }>,
) {
  return lazy(async () => {
    try {
      return await importer();
    } catch (err) {
      if (typeof window !== 'undefined' && typeof sessionStorage !== 'undefined') {
        const marker = 'steam_chunk_reload_once';
        if (!sessionStorage.getItem(marker)) {
          sessionStorage.setItem(marker, '1');
          window.location.reload();
        }
      }
      throw err;
    }
  });
}

const DashboardPage = lazyWithRetry(() =>
  import('@/features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const SandboxScoringPage = lazyWithRetry(() =>
  import('@/features/scoring/SandboxScoringPage').then((m) => ({ default: m.SandboxScoringPage })),
);
const CloudScoringPage = lazyWithRetry(() =>
  import('@/features/scoring/CloudScoringPage').then((m) => ({ default: m.CloudScoringPage })),
);
const ResultsPage = lazyWithRetry(() =>
  import('@/features/results/ResultsAndLeaderboardPages').then((m) => ({ default: m.ResultsPage })),
);
const LeaderboardPage = lazyWithRetry(() =>
  import('@/features/results/ResultsAndLeaderboardPages').then((m) => ({
    default: m.LeaderboardPage,
  })),
);
const BallotHistoryPage = lazyWithRetry(() =>
  import('@/features/history/HistoryAndDetailPages').then((m) => ({
    default: m.BallotHistoryPage,
  })),
);
const BallotDetailsPage = lazyWithRetry(() =>
  import('@/features/history/HistoryAndDetailPages').then((m) => ({
    default: m.BallotDetailsPage,
  })),
);
const ReportsPage = lazyWithRetry(() =>
  import('@/features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })),
);
const LegacyMigrationPage = lazyWithRetry(() =>
  import('@/features/history/LegacyMigrationPage').then((m) => ({
    default: m.LegacyMigrationPage,
  })),
);
const ClassesPage = lazyWithRetry(() =>
  import('@/features/classes/ClassesAndGroupsPages').then((m) => ({ default: m.ClassesPage })),
);
const ClassDetailsPage = lazyWithRetry(() =>
  import('@/features/classes/ClassesAndGroupsPages').then((m) => ({
    default: m.ClassDetailsPage,
  })),
);
const GroupsPage = lazyWithRetry(() =>
  import('@/features/classes/ClassesAndGroupsPages').then((m) => ({ default: m.GroupsPage })),
);
const GroupDetailsPage = lazyWithRetry(() =>
  import('@/features/classes/ClassesAndGroupsPages').then((m) => ({
    default: m.GroupDetailsPage,
  })),
);
const SessionsPage = lazyWithRetry(() =>
  import('@/features/sessions/SessionsPages').then((m) => ({ default: m.SessionsPage })),
);
const CreateSessionPage = lazyWithRetry(() =>
  import('@/features/sessions/SessionsPages').then((m) => ({ default: m.CreateSessionPage })),
);
const SessionDetailsPage = lazyWithRetry(() =>
  import('@/features/sessions/SessionsPages').then((m) => ({ default: m.SessionDetailsPage })),
);
const RubricManagementPage = lazyWithRetry(() =>
  import('@/features/rubric/RubricManagementPage').then((m) => ({
    default: m.RubricManagementPage,
  })),
);
const UsersPage = lazyWithRetry(() =>
  import('@/features/users/AdminAndSystemPages').then((m) => ({ default: m.UsersPage })),
);
const RolesPermissionsPage = lazyWithRetry(() =>
  import('@/features/users/AdminAndSystemPages').then((m) => ({
    default: m.RolesPermissionsPage,
  })),
);
const StorageAttachmentsPage = lazyWithRetry(() =>
  import('@/features/users/AdminAndSystemPages').then((m) => ({
    default: m.StorageAttachmentsPage,
  })),
);
const AuditLogsPage = lazyWithRetry(() =>
  import('@/features/users/AdminAndSystemPages').then((m) => ({ default: m.AuditLogsPage })),
);
const SettingsPage = lazyWithRetry(() =>
  import('@/features/users/AdminAndSystemPages').then((m) => ({ default: m.SettingsPage })),
);
const SystemStatusPage = lazyWithRetry(() =>
  import('@/features/users/AdminAndSystemPages').then((m) => ({ default: m.SystemStatusPage })),
);
const RecoveryQueuePage = lazyWithRetry(() =>
  import('@/features/users/AdminAndSystemPages').then((m) => ({ default: m.RecoveryQueuePage })),
);
const UnauthorizedPage = lazyWithRetry(() =>
  import('@/features/users/AdminAndSystemPages').then((m) => ({ default: m.UnauthorizedPage })),
);
const NotFoundPage = lazyWithRetry(() =>
  import('@/features/users/AdminAndSystemPages').then((m) => ({ default: m.NotFoundPage })),
);
const LoginPage = lazyWithRetry(() =>
  import('@/features/authentication/AuthPages').then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazyWithRetry(() =>
  import('@/features/authentication/AuthPages').then((m) => ({ default: m.RegisterPage })),
);
const ForgotPasswordPage = lazyWithRetry(() =>
  import('@/features/authentication/AuthPages').then((m) => ({ default: m.ForgotPasswordPage })),
);
const ProfilePage = lazyWithRetry(() =>
  import('@/features/authentication/AuthPages').then((m) => ({ default: m.ProfilePage })),
);

const RoleGuard: React.FC<{
  allowedRoles?: SystemRole[];
  capability?: AppCapability;
  children: React.ReactElement;
}> = ({ allowedRoles, capability, children }) => {
  const { status, profile, authError, hasRole, refreshProfile } = useAuth();
  if (!APP_CONFIG.isSupabaseConfigured) {
    return children;
  }
  if (status === 'INITIALIZING' || status === 'AUTHENTICATING' || status === 'PROFILE_LOADING') {
    return <SkeletonBlock rows={4} />;
  }
  if (status === 'PROFILE_ERROR') {
    return (
      <InlineAlert
        variant="error"
        title="Không thể tải hồ sơ tài khoản"
        description={authError ?? 'Không thể xác minh quyền truy cập từ cơ sở dữ liệu.'}
        action={
          <button
            type="button"
            onClick={() => void refreshProfile()}
            className="px-3 py-1.5 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-600"
          >
            Thử tải lại
          </button>
        }
      />
    );
  }
  if (status !== 'AUTHENTICATED' || !profile || !profile.is_active) {
    return <Navigate to="/login" replace />;
  }
  if (allowedRoles && !hasRole(allowedRoles)) {
    return <Navigate to="/unauthorized" replace />;
  }
  if (capability && !hasSystemCapability(profile.system_role, capability)) {
    return <Navigate to="/unauthorized" replace />;
  }
  return children;
};

export const AppRouter: React.FC = () => (
  <HashRouter>
    <AppShell>
      <AppErrorBoundary variant="page">
        <Suspense fallback={<SkeletonBlock rows={5} />}>
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/sandbox" element={<SandboxScoringPage />} />
            <Route path="/scoring" element={<CloudScoringPage />} />
            <Route path="/scoring/:sessionId" element={<CloudScoringPage />} />
            <Route path="/results" element={<ResultsPage />} />
            <Route path="/leaderboard" element={<LeaderboardPage />} />
            <Route path="/history" element={<BallotHistoryPage />} />
            <Route path="/history/:id" element={<BallotDetailsPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route
              path="/migration"
              element={
                <RoleGuard capability="IMPORT_LEGACY">
                  <LegacyMigrationPage />
                </RoleGuard>
              }
            />

            <Route path="/classes" element={<ClassesPage />} />
            <Route path="/classes/:id" element={<ClassDetailsPage />} />
            <Route path="/groups" element={<GroupsPage />} />
            <Route path="/groups/:id" element={<GroupDetailsPage />} />
            <Route path="/sessions" element={<SessionsPage />} />
            <Route
              path="/sessions/new"
              element={
                <RoleGuard allowedRoles={['SUPER_ADMIN', 'ADMIN', 'TEACHER']} capability="MANAGE_SESSIONS">
                  <CreateSessionPage />
                </RoleGuard>
              }
            />
            <Route path="/sessions/:id" element={<SessionDetailsPage />} />
            <Route
              path="/rubric"
              element={
                <RoleGuard capability="MANAGE_RUBRIC">
                  <RubricManagementPage />
                </RoleGuard>
              }
            />
            <Route path="/storage" element={<StorageAttachmentsPage />} />

            <Route
              path="/users"
              element={
                <RoleGuard allowedRoles={['SUPER_ADMIN', 'ADMIN']} capability="MANAGE_USERS">
                  <UsersPage />
                </RoleGuard>
              }
            />
            <Route path="/roles" element={<RolesPermissionsPage />} />
            <Route
              path="/audit"
              element={
                <RoleGuard allowedRoles={['SUPER_ADMIN', 'ADMIN']} capability="VIEW_AUDIT_LOGS">
                  <AuditLogsPage />
                </RoleGuard>
              }
            />
            <Route path="/recovery" element={<RecoveryQueuePage />} />
            <Route path="/status" element={<SystemStatusPage />} />
            <Route path="/settings" element={<SettingsPage />} />

            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/profile" element={<ProfilePage />} />

            <Route path="/unauthorized" element={<UnauthorizedPage />} />
            <Route path="/404" element={<NotFoundPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </AppErrorBoundary>
    </AppShell>
  </HashRouter>
);
