import React, { Suspense, lazy } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { APP_CONFIG } from '@/app/app-config';
import { AppShell } from '@/components/layout/AppShell';
import { SkeletonBlock } from '@/components/ui/Primitives';
import { useAuth } from '@/features/authentication/auth-context';
import type { SystemRole } from '@/types/domain';

const DashboardPage = lazy(() =>
  import('@/features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const SandboxScoringPage = lazy(() =>
  import('@/features/scoring/SandboxScoringPage').then((m) => ({ default: m.SandboxScoringPage })),
);
const CloudScoringPage = lazy(() =>
  import('@/features/scoring/CloudScoringPage').then((m) => ({ default: m.CloudScoringPage })),
);
const ResultsPage = lazy(() =>
  import('@/features/results/ResultsAndLeaderboardPages').then((m) => ({ default: m.ResultsPage })),
);
const LeaderboardPage = lazy(() =>
  import('@/features/results/ResultsAndLeaderboardPages').then((m) => ({
    default: m.LeaderboardPage,
  })),
);
const BallotHistoryPage = lazy(() =>
  import('@/features/history/HistoryAndDetailPages').then((m) => ({
    default: m.BallotHistoryPage,
  })),
);
const BallotDetailsPage = lazy(() =>
  import('@/features/history/HistoryAndDetailPages').then((m) => ({
    default: m.BallotDetailsPage,
  })),
);
const ReportsPage = lazy(() =>
  import('@/features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })),
);
const LegacyMigrationPage = lazy(() =>
  import('@/features/history/LegacyMigrationPage').then((m) => ({
    default: m.LegacyMigrationPage,
  })),
);
const ClassesPage = lazy(() =>
  import('@/features/classes/ClassesAndGroupsPages').then((m) => ({ default: m.ClassesPage })),
);
const ClassDetailsPage = lazy(() =>
  import('@/features/classes/ClassesAndGroupsPages').then((m) => ({
    default: m.ClassDetailsPage,
  })),
);
const GroupsPage = lazy(() =>
  import('@/features/classes/ClassesAndGroupsPages').then((m) => ({ default: m.GroupsPage })),
);
const GroupDetailsPage = lazy(() =>
  import('@/features/classes/ClassesAndGroupsPages').then((m) => ({
    default: m.GroupDetailsPage,
  })),
);
const SessionsPage = lazy(() =>
  import('@/features/sessions/SessionsPages').then((m) => ({ default: m.SessionsPage })),
);
const CreateSessionPage = lazy(() =>
  import('@/features/sessions/SessionsPages').then((m) => ({ default: m.CreateSessionPage })),
);
const SessionDetailsPage = lazy(() =>
  import('@/features/sessions/SessionsPages').then((m) => ({ default: m.SessionDetailsPage })),
);
const RubricManagementPage = lazy(() =>
  import('@/features/rubric/RubricManagementPage').then((m) => ({
    default: m.RubricManagementPage,
  })),
);
const UsersPage = lazy(() =>
  import('@/features/users/AdminAndSystemPages').then((m) => ({ default: m.UsersPage })),
);
const RolesPermissionsPage = lazy(() =>
  import('@/features/users/AdminAndSystemPages').then((m) => ({
    default: m.RolesPermissionsPage,
  })),
);
const StorageAttachmentsPage = lazy(() =>
  import('@/features/users/AdminAndSystemPages').then((m) => ({
    default: m.StorageAttachmentsPage,
  })),
);
const AuditLogsPage = lazy(() =>
  import('@/features/users/AdminAndSystemPages').then((m) => ({ default: m.AuditLogsPage })),
);
const SettingsPage = lazy(() =>
  import('@/features/users/AdminAndSystemPages').then((m) => ({ default: m.SettingsPage })),
);
const SystemStatusPage = lazy(() =>
  import('@/features/users/AdminAndSystemPages').then((m) => ({ default: m.SystemStatusPage })),
);
const RecoveryQueuePage = lazy(() =>
  import('@/features/users/AdminAndSystemPages').then((m) => ({ default: m.RecoveryQueuePage })),
);
const UnauthorizedPage = lazy(() =>
  import('@/features/users/AdminAndSystemPages').then((m) => ({ default: m.UnauthorizedPage })),
);
const NotFoundPage = lazy(() =>
  import('@/features/users/AdminAndSystemPages').then((m) => ({ default: m.NotFoundPage })),
);
const LoginPage = lazy(() =>
  import('@/features/authentication/AuthPages').then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazy(() =>
  import('@/features/authentication/AuthPages').then((m) => ({ default: m.RegisterPage })),
);
const ForgotPasswordPage = lazy(() =>
  import('@/features/authentication/AuthPages').then((m) => ({ default: m.ForgotPasswordPage })),
);
const ProfilePage = lazy(() =>
  import('@/features/authentication/AuthPages').then((m) => ({ default: m.ProfilePage })),
);

const RoleGuard: React.FC<{
  allowedRoles: SystemRole[];
  children: React.ReactElement;
}> = ({ allowedRoles, children }) => {
  const { status, hasRole } = useAuth();
  if (!APP_CONFIG.isSupabaseConfigured) {
    return children;
  }
  if (status === 'LOADING') {
    return <SkeletonBlock rows={4} />;
  }
  if (status !== 'AUTHENTICATED') {
    return <Navigate to="/login" replace />;
  }
  if (!hasRole(allowedRoles)) {
    return <Navigate to="/unauthorized" replace />;
  }
  return children;
};

export const AppRouter: React.FC = () => (
  <HashRouter>
    <AppShell>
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
          <Route path="/migration" element={<LegacyMigrationPage />} />

          <Route path="/classes" element={<ClassesPage />} />
          <Route path="/classes/:id" element={<ClassDetailsPage />} />
          <Route path="/groups" element={<GroupsPage />} />
          <Route path="/groups/:id" element={<GroupDetailsPage />} />
          <Route path="/sessions" element={<SessionsPage />} />
          <Route
            path="/sessions/new"
            element={
              <RoleGuard allowedRoles={['SUPER_ADMIN', 'ADMIN', 'TEACHER']}>
                <CreateSessionPage />
              </RoleGuard>
            }
          />
          <Route path="/sessions/:id" element={<SessionDetailsPage />} />
          <Route path="/rubric" element={<RubricManagementPage />} />
          <Route path="/storage" element={<StorageAttachmentsPage />} />

          <Route
            path="/users"
            element={
              <RoleGuard allowedRoles={['SUPER_ADMIN', 'ADMIN']}>
                <UsersPage />
              </RoleGuard>
            }
          />
          <Route path="/roles" element={<RolesPermissionsPage />} />
          <Route
            path="/audit"
            element={
              <RoleGuard allowedRoles={['SUPER_ADMIN', 'ADMIN']}>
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
    </AppShell>
  </HashRouter>
);
