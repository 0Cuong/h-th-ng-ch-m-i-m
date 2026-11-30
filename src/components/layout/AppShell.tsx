import React, { useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Activity,
  ArchiveRestore,
  BarChart3,
  BookOpen,
  ClipboardCheck,
  DatabaseBackup,
  FileSpreadsheet,
  FolderOpen,
  History,
  LayoutDashboard,
  ListChecks,
  LogIn,
  LogOut,
  Menu,
  Monitor,
  Moon,
  RefreshCw,
  Settings,
  Shield,
  SlidersHorizontal,
  Sun,
  Trophy,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { APP_CONFIG } from '@/app/app-config';
import { PWAInstallButton } from '@/components/common/PWAInstallButton';
import { OfflineNoticeBanner } from '@/components/ui/Primitives';
import { useAuth } from '@/features/authentication/auth-context';
import { hasSystemCapability } from '@/lib/auth/capabilities';
import { ROLE_LABELS } from '@/services/supabase-api';
import { useApp } from '@/stores/app-context';
import type { ThemeMode } from '@/types/domain';

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  section: 'main' | 'manage' | 'system';
}

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Tổng quan',
  '/sandbox': 'Chấm thử cục bộ',
  '/scoring': 'Chấm điểm trực tuyến',
  '/results': 'Kết quả & Nhận xét',
  '/leaderboard': 'Bảng xếp hạng',
  '/history': 'Lịch sử phiếu chấm',
  '/reports': 'Báo cáo & Xuất dữ liệu',
  '/classes': 'Quản lý Lớp học',
  '/groups': 'Quản lý Nhóm',
  '/sessions': 'Phiên chấm điểm',
  '/rubric': 'Cấu hình Rubric & Mẫu nhận xét',
  '/storage': 'Tài liệu & Minh chứng',
  '/users': 'Quản lý Tài khoản',
  '/roles': 'Phân quyền Hệ thống',
  '/audit': 'Nhật ký Kiểm toán',
  '/migration': 'Chuyển dữ liệu LocalStorage cũ',
  '/recovery': 'Hàng đợi Ngoại tuyến & Phục hồi',
  '/status': 'Trạng thái Hệ thống',
  '/settings': 'Cài đặt Ứng dụng',
  '/profile': 'Hồ sơ Cá nhân',
  '/login': 'Đăng nhập',
  '/register': 'Đăng ký Tài khoản',
  '/forgot-password': 'Khôi phục Mật khẩu',
};

export const AppShell: React.FC<{ children: ReactNode }> = ({ children }) => {
  const location = useLocation();
  const { profile, status: authStatus, signOut, refreshProfile } = useAuth();
  const { theme, setTheme, realtimeState, isOnline, pendingSubmissions } = useApp();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isCloudUnconfigured = !APP_CONFIG.isSupabaseConfigured;
  const isAuthenticated = APP_CONFIG.isSupabaseConfigured && authStatus === 'AUTHENTICATED' && Boolean(profile?.is_active);
  const role = profile?.system_role;
  const canScoreCloud = isAuthenticated && hasSystemCapability(role, 'SCORE_CLOUD');
  const scoringRoute = canScoreCloud ? '/scoring' : '/sandbox';

  const navItems = useMemo<NavItem[]>(() => {
    const items: NavItem[] = [
      { to: '/', label: 'Tổng quan', icon: <LayoutDashboard className="w-4 h-4" />, section: 'main' },
      { to: '/sandbox', label: 'Chấm thử cục bộ', icon: <ClipboardCheck className="w-4 h-4" />, section: 'main' },
    ];

    if (isCloudUnconfigured || canScoreCloud) {
      items.push({
        to: '/scoring',
        label: 'Chấm điểm Cloud',
        icon: <ListChecks className="w-4 h-4" />,
        section: 'main',
      });
    }

    items.push(
      { to: '/results', label: 'Kết quả & Nhận xét', icon: <BarChart3 className="w-4 h-4" />, section: 'main' },
      { to: '/leaderboard', label: 'Bảng xếp hạng', icon: <Trophy className="w-4 h-4" />, section: 'main' },
      { to: '/history', label: 'Lịch sử phiếu', icon: <History className="w-4 h-4" />, section: 'main' },
      { to: '/reports', label: 'Báo cáo & Export', icon: <FileSpreadsheet className="w-4 h-4" />, section: 'main' },
      { to: '/classes', label: 'Lớp học', icon: <BookOpen className="w-4 h-4" />, section: 'manage' },
      { to: '/groups', label: 'Nhóm dự án', icon: <Users className="w-4 h-4" />, section: 'manage' },
      { to: '/sessions', label: 'Phiên chấm', icon: <SlidersHorizontal className="w-4 h-4" />, section: 'manage' },
    );

    if (isCloudUnconfigured || (isAuthenticated && hasSystemCapability(role, 'MANAGE_RUBRIC'))) {
      items.push({
        to: '/rubric',
        label: 'Rubric & Nhận xét',
        icon: <ListChecks className="w-4 h-4" />,
        section: 'manage',
      });
    }

    items.push({
      to: '/storage',
      label: 'Tài liệu dự án',
      icon: <FolderOpen className="w-4 h-4" />,
      section: 'manage',
    });

    if (isCloudUnconfigured || (isAuthenticated && hasSystemCapability(role, 'MANAGE_USERS'))) {
      items.push({
        to: '/users',
        label: 'Người dùng',
        icon: <UserCheck className="w-4 h-4" />,
        section: 'manage',
      });
    }

    items.push({
      to: '/roles',
      label: 'Phân quyền',
      icon: <Shield className="w-4 h-4" />,
      section: 'manage',
    });

    if (isCloudUnconfigured || (isAuthenticated && hasSystemCapability(role, 'IMPORT_LEGACY'))) {
      items.push({
        to: '/migration',
        label: 'Nhập dữ liệu cũ',
        icon: <ArchiveRestore className="w-4 h-4" />,
        section: 'system',
      });
    }

    if (isCloudUnconfigured || (isAuthenticated && hasSystemCapability(role, 'VIEW_AUDIT_LOGS'))) {
      items.push({
        to: '/audit',
        label: 'Audit Logs',
        icon: <History className="w-4 h-4" />,
        section: 'system',
      });
    }

    items.push(
      {
        to: '/recovery',
        label: `Hàng đợi (${pendingSubmissions.length})`,
        icon: <DatabaseBackup className="w-4 h-4" />,
        section: 'system',
      },
      { to: '/status', label: 'Trạng thái hệ thống', icon: <Activity className="w-4 h-4" />, section: 'system' },
      { to: '/settings', label: 'Cài đặt', icon: <Settings className="w-4 h-4" />, section: 'system' },
    );

    return items;
  }, [canScoreCloud, isAuthenticated, isCloudUnconfigured, pendingSubmissions.length, role]);

  const currentTitle =
    ROUTE_TITLES[location.pathname] ||
    (location.pathname.startsWith('/classes/')
      ? 'Chi tiết Lớp học'
      : location.pathname.startsWith('/groups/')
        ? 'Chi tiết Nhóm'
        : location.pathname.startsWith('/sessions/')
          ? 'Chi tiết Phiên chấm'
          : location.pathname.startsWith('/history/')
            ? 'Chi tiết Phiếu chấm'
            : 'CHẤM ĐIỂM & NHẬN XÉT DỰ ÁN STEAM NGỮ VĂN 12');

  const cycleTheme = () => {
    const order: ThemeMode[] = ['light', 'dark', 'system'];
    const idx = order.indexOf(theme);
    setTheme(order[(idx + 1) % order.length]);
  };

  const renderSection = (section: NavItem['section'], heading: string) => {
    const filtered = navItems.filter((i) => i.section === section);
    return (
      <div className="space-y-1">
        <p className="px-3 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          {heading}
        </p>
        {filtered.map((item) => {
          const active =
            item.to === '/'
              ? location.pathname === '/'
              : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);
          return (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => setMobileMenuOpen(false)}
              className={`flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-[13px] font-medium whitespace-nowrap transition-colors ${
                active
                  ? 'bg-red-700 text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
              }`}
            >
              {item.icon}
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </div>
    );
  };

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:flex-col w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 h-screen">
        <div className="min-h-14 px-4 py-2.5 flex items-center border-b border-slate-200 dark:border-slate-800">
          <Link to="/" className="font-extrabold text-xs leading-snug tracking-tight text-slate-900 dark:text-white">
            CHẤM ĐIỂM & NHẬN XÉT DỰ ÁN STEAM NGỮ VĂN 12
          </Link>
        </div>

        <nav aria-label="Điều hướng chính" className="flex-1 overflow-y-auto p-2.5 space-y-3.5">
          {renderSection('main', 'Đánh giá & Kết quả')}
          {renderSection('manage', 'Quản trị học vụ')}
          {renderSection('system', 'Hệ thống & Dữ liệu')}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 px-1">
            <span>Supabase</span>
            <span className="font-mono font-semibold">
              {!APP_CONFIG.isSupabaseConfigured
                ? 'Chưa cấu hình'
                : realtimeState === 'CONNECTED'
                  ? 'Realtime ON'
                  : realtimeState}
            </span>
          </div>
          {authStatus === 'AUTHENTICATED' && profile ? (
            <div className="flex items-center justify-between gap-2 pt-1">
              <Link
                to="/profile"
                className="min-w-0 flex-1 px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {profile.full_name}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {ROLE_LABELS[profile.system_role]}
                </p>
              </Link>
              <button
                type="button"
                aria-label="Đăng xuất"
                onClick={() => void signOut()}
                className="p-2 rounded-lg text-slate-500 hover:text-red-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : authStatus === 'PROFILE_ERROR' ? (
            <button
              type="button"
              onClick={() => void refreshProfile()}
              className="flex items-center justify-center gap-2 w-full py-2 px-3 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 font-semibold"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Tải lại hồ sơ
            </button>
          ) : authStatus === 'INITIALIZING' || authStatus === 'AUTHENTICATING' || authStatus === 'PROFILE_LOADING' ? (
            <div className="py-2 px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 text-center font-medium">
              Đang xác thực...
            </div>
          ) : (
            <Link
              to="/login"
              className="flex items-center justify-center gap-2 w-full py-2 px-3 rounded-lg bg-slate-900 dark:bg-red-700 text-white font-semibold hover:bg-slate-800 dark:hover:bg-red-600 transition-colors"
            >
              <LogIn className="w-4 h-4" />
              Đăng nhập Cloud
            </Link>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="no-print h-14 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Mở menu điều hướng"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <Link
                to="/"
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white whitespace-nowrap hidden sm:inline"
              >
                STEAM Ngữ Văn 12
              </Link>
              <span className="text-slate-400 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {currentTitle}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 px-2">
              {isOnline ? 'Trực tuyến' : 'Ngoại tuyến'}
            </span>

            <PWAInstallButton />

            <button
              type="button"
              aria-label={`Đổi giao diện (hiện tại: ${theme})`}
              onClick={cycleTheme}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {theme === 'dark' ? (
                <Moon className="w-3.5 h-3.5" />
              ) : theme === 'light' ? (
                <Sun className="w-3.5 h-3.5" />
              ) : (
                <Monitor className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline capitalize">{theme}</span>
            </button>

            <Link
              to={scoringRoute}
              className="px-3 py-1.5 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-semibold whitespace-nowrap transition-colors"
            >
              Mở bảng chấm
            </Link>
          </div>
        </header>

        <main className="flex-1 px-4 lg:px-8 py-6 pb-24 lg:pb-10 max-w-7xl w-full mx-auto">
          <OfflineNoticeBanner />
          {children}
        </main>
      </div>

      {/* Mobile Drawer Menu */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative w-72 max-w-[85vw] bg-white dark:bg-slate-900 h-full overflow-y-auto p-4 space-y-5 z-10 border-r border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              <span className="font-extrabold text-xs leading-snug">CHẤM ĐIỂM & NHẬN XÉT DỰ ÁN STEAM NGỮ VĂN 12</span>
              <button
                type="button"
                aria-label="Đóng menu"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderSection('main', 'Đánh giá & Kết quả')}
            {renderSection('manage', 'Quản trị học vụ')}
            {renderSection('system', 'Hệ thống & Dữ liệu')}
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Điều hướng di động"
        className="no-print lg:hidden fixed bottom-0 left-0 right-0 z-30 h-14 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 grid grid-cols-4"
      >
        {[
          { to: '/', label: 'Tổng quan', icon: <LayoutDashboard className="w-4 h-4" /> },
          { to: scoringRoute, label: 'Chấm điểm', icon: <ClipboardCheck className="w-4 h-4" /> },
          { to: '/results', label: 'Kết quả', icon: <BarChart3 className="w-4 h-4" /> },
          { to: '/history', label: 'Lịch sử', icon: <History className="w-4 h-4" /> },
        ].map((item) => {
          const active =
            item.to === '/'
              ? location.pathname === '/'
              : location.pathname.startsWith(item.to);
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                active
                  ? 'text-red-700 dark:text-red-400 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
};
