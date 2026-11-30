import React, { Suspense, lazy, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  DatabaseBackup,
  Plus,
  SlidersHorizontal,
  Trophy,
  Users,
} from 'lucide-react';
import { APP_CONFIG } from '@/app/app-config';
import { InlineAlert, PageHeader, SkeletonBlock, StatTile } from '@/components/ui/Primitives';
import { useAuth } from '@/features/authentication/auth-context';
import { computeWeightedGroupStats, getRubricMaxTotal, sortStatsByRank } from '@/lib/analytics/scoring';
import { useAnimatedCounter, useStaggerReveal } from '@/lib/gsap/motion';
import { supabaseApi } from '@/services/supabase-api';
import { useApp } from '@/stores/app-context';
import type { SessionStatus } from '@/types/domain';

const ScoreComparisonChart = lazy(() => import('@/components/charts/ScoreComparisonChart'));

export const DashboardPage: React.FC = () => {
  const { status: authStatus } = useAuth();
  const { sandbox, effectiveReducedMotion, pendingSubmissions } = useApp();
  const containerRef = useRef<HTMLDivElement>(null);

  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<SessionStatus | 'ALL'>('ALL');
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');

  const isCloudReady = APP_CONFIG.isSupabaseConfigured && authStatus === 'AUTHENTICATED';

  const classesQuery = useQuery({
    queryKey: ['classes'],
    queryFn: () => supabaseApi.listClasses(),
    enabled: isCloudReady,
  });

  const sessionsQuery = useQuery({
    queryKey: ['sessions', classFilter],
    queryFn: () => supabaseApi.listSessions(classFilter === 'ALL' ? undefined : classFilter),
    enabled: isCloudReady,
  });

  const activeSessionId = useMemo(() => {
    if (selectedSessionId) return selectedSessionId;
    const list = sessionsQuery.data ?? [];
    return list.find((s) => s.status === 'OPEN')?.id ?? list[0]?.id ?? '';
  }, [selectedSessionId, sessionsQuery.data]);

  const bundleQuery = useQuery({
    queryKey: ['session-bundle', activeSessionId],
    queryFn: () => supabaseApi.getSessionBundle(activeSessionId),
    enabled: isCloudReady && Boolean(activeSessionId),
  });

  const ballotsQuery = useQuery({
    queryKey: ['ballots', activeSessionId],
    queryFn: () => supabaseApi.listBallotsBySession(activeSessionId),
    enabled: isCloudReady && Boolean(activeSessionId),
  });

  const activeGroups = useMemo(
    () => (isCloudReady ? bundleQuery.data?.groups ?? [] : sandbox.groups),
    [bundleQuery.data?.groups, isCloudReady, sandbox.groups],
  );
  const activeCriteria = useMemo(
    () => (isCloudReady ? bundleQuery.data?.criteria ?? [] : sandbox.criteria),
    [bundleQuery.data?.criteria, isCloudReady, sandbox.criteria],
  );
  const activeBallots = useMemo(
    () =>
      (isCloudReady ? ballotsQuery.data ?? [] : sandbox.ballots).filter(
        (b) => b.status !== 'VOIDED' && !b.voided_at,
      ),
    [ballotsQuery.data, isCloudReady, sandbox.ballots],
  );
  const activeSettings = useMemo(
    () => (isCloudReady && bundleQuery.data ? bundleQuery.data.settings : sandbox.settings),
    [bundleQuery.data, isCloudReady, sandbox.settings],
  );

  const stats = useMemo(
    () =>
      computeWeightedGroupStats({
        groups: activeGroups,
        criteria: activeCriteria,
        ballots: activeBallots,
        settings: activeSettings,
        templates: isCloudReady ? bundleQuery.data?.templates : sandbox.templates,
      }),
    [activeBallots, activeCriteria, activeGroups, activeSettings, bundleQuery.data?.templates, isCloudReady, sandbox.templates],
  );

  const ranked = useMemo(() => sortStatsByRank(stats), [stats]);
  const leader = ranked[0];
  const maxTotal = getRubricMaxTotal(activeCriteria);

  const filteredSessions = useMemo(() => {
    const all = sessionsQuery.data ?? [];
    if (statusFilter === 'ALL') return all;
    return all.filter((s) => s.status === statusFilter);
  }, [sessionsQuery.data, statusFilter]);

  const openSessionsCount = (sessionsQuery.data ?? []).filter((s) => s.status === 'OPEN').length;
  const completedSessionsCount = (sessionsQuery.data ?? []).filter(
    (s) => s.status === 'PUBLISHED' || s.status === 'ARCHIVED',
  ).length;

  const animatedBallotCount = useAnimatedCounter(activeBallots.length, effectiveReducedMotion, 0);
  const overallAvg = useMemo(() => {
    const scored = ranked.filter((r) => r.ballotCount > 0);
    if (scored.length === 0) return 0;
    return scored.reduce((s, r) => s + r.avgTotal, 0) / scored.length;
  }, [ranked]);
  const animatedAvg = useAnimatedCounter(overallAvg, effectiveReducedMotion, 1);

  useStaggerReveal(containerRef, '.gsap-card', effectiveReducedMotion, [
    isCloudReady,
    activeSessionId,
    activeBallots.length,
  ]);

  return (
    <div ref={containerRef} className="space-y-6">
      <PageHeader
        title="Bảng điều khiển Tổng quan"
        subtitle={
          isCloudReady
            ? 'Dữ liệu đồng bộ trực tiếp từ Supabase PostgreSQL và Realtime.'
            : 'Hiển thị dữ liệu từ Thực hành Rubric Cục bộ (IndexedDB). Kết nối Supabase để dùng đa thiết bị.'
        }
        actions={
          <>
            <Link
              to="/sandbox"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <ClipboardCheck className="w-4 h-4 text-red-700 dark:text-red-400" />
              Bảng chấm 12A17
            </Link>
            {isCloudReady && (
              <Link
                to="/sessions/new"
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-semibold whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Tạo phiên mới
              </Link>
            )}
          </>
        }
      />

      {!APP_CONFIG.isSupabaseConfigured && (
        <InlineAlert
          variant="warning"
          title="Supabase Cloud chưa được cấu hình"
          description="Biến môi trường VITE_SUPABASE_URL và VITE_SUPABASE_PUBLISHABLE_KEY đang trống. Chế độ Thực hành Rubric Cục bộ (IndexedDB) đang sẵn sàng để kiểm thử nghiệp vụ Lớp 12A17."
          action={
            <Link
              to="/status"
              className="px-3 py-1.5 rounded-lg bg-amber-900 text-white text-xs font-semibold whitespace-nowrap"
            >
              Xem hướng dẫn
            </Link>
          }
        />
      )}

      {APP_CONFIG.isSupabaseConfigured && authStatus === 'UNAUTHENTICATED' && (
        <InlineAlert
          variant="info"
          title="Chưa đăng nhập tài khoản Cloud"
          description="Đăng nhập để tải danh sách lớp, phiên chấm và đồng bộ Realtime nhiều thiết bị."
          action={
            <Link
              to="/login"
              className="px-3 py-1.5 rounded-lg bg-red-700 text-white text-xs font-semibold whitespace-nowrap"
            >
              Đăng nhập ngay
            </Link>
          }
        />
      )}

      {/* Filters when Cloud is active */}
      {isCloudReady && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="dash-class" className="block text-xs font-medium text-slate-500 mb-1">
              Lọc theo lớp học
            </label>
            <select
              id="dash-class"
              value={classFilter}
              onChange={(e) => {
                setClassFilter(e.target.value);
                setSelectedSessionId('');
              }}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              <option value="ALL">Tất cả lớp</option>
              {(classesQuery.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="dash-status" className="block text-xs font-medium text-slate-500 mb-1">
              Trạng thái phiên
            </label>
            <select
              id="dash-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as SessionStatus | 'ALL')}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="DRAFT">DRAFT (Cấu hình)</option>
              <option value="OPEN">OPEN (Đang chấm)</option>
              <option value="LOCKED">LOCKED (Tạm khóa)</option>
              <option value="PUBLISHED">PUBLISHED (Công bố)</option>
              <option value="ARCHIVED">ARCHIVED (Lưu trữ)</option>
            </select>
          </div>
          <div>
            <label htmlFor="dash-session" className="block text-xs font-medium text-slate-500 mb-1">
              Phiên chấm đang xem
            </label>
            <select
              id="dash-session"
              value={activeSessionId}
              onChange={(e) => setSelectedSessionId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              {filteredSessions.length === 0 && <option value="">Chưa có phiên nào</option>}
              {filteredSessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({s.status})
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <StatTile
          label={isCloudReady ? 'Lớp / Phiên đang mở' : 'Chế độ hiện tại'}
          value={isCloudReady ? `${(classesQuery.data ?? []).length} / ${openSessionsCount}` : 'Cục bộ'}
          detail={
            isCloudReady
              ? `${completedSessionsCount} phiên đã hoàn thành`
              : 'Dữ liệu thử nghiệm trên IndexedDB'
          }
          icon={<BookOpen className="w-4 h-4" />}
        />
        <StatTile
          label="Tổng nhóm tham gia"
          value={activeGroups.length}
          detail={`${ranked.filter((r) => r.ballotCount > 0).length} nhóm đã có phiếu`}
          icon={<Users className="w-4 h-4" />}
        />
        <StatTile
          label="Tổng số phiếu chấm"
          value={animatedBallotCount}
          detail={`Điểm TB chung: ${animatedAvg}/${maxTotal}`}
          icon={<CheckCircle2 className="w-4 h-4" />}
        />
        <StatTile
          label="Nhóm dẫn đầu"
          value={leader && leader.ballotCount > 0 ? leader.group.code : '--'}
          detail={
            leader && leader.ballotCount > 0
              ? `${leader.avgTotal.toFixed(1)}/${maxTotal}đ · ${leader.group.name}`
              : 'Chưa có dữ liệu chấm'
          }
          icon={<Trophy className="w-4 h-4" />}
        />
      </div>

      {/* Main Chart & Quick Links */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
        <div className="lg:col-span-2">
          <Suspense fallback={<SkeletonBlock rows={4} />}>
            <ScoreComparisonChart stats={stats} criteria={activeCriteria} maxTotal={maxTotal} />
          </Suspense>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">Thao tác nhanh</h2>
            <SlidersHorizontal className="w-4 h-4 text-slate-400" />
          </div>

          <div className="space-y-2 text-sm">
            <Link
              to={isCloudReady && activeSessionId ? `/scoring/${activeSessionId}` : '/sandbox'}
              className="block w-full px-3.5 py-2.5 rounded-lg bg-red-700 hover:bg-red-600 text-white font-semibold text-center transition-colors"
            >
              Chấm điểm ngay
            </Link>
            <Link
              to="/results"
              className="block w-full px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium text-center transition-colors"
            >
              Xem kết quả & Nhận xét Rubric
            </Link>
            <Link
              to="/reports"
              className="block w-full px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium text-center transition-colors"
            >
              Xuất CSV / Excel đa sheet / PDF
            </Link>
            <Link
              to="/migration"
              className="block w-full px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium text-center transition-colors"
            >
              Chuyển dữ liệu LocalStorage cũ
            </Link>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <DatabaseBackup className="w-3.5 h-3.5" />
              Hàng đợi ngoại tuyến
            </span>
            <Link to="/recovery" className="font-mono font-semibold text-slate-800 dark:text-slate-200 hover:underline">
              {pendingSubmissions.length} mục
            </Link>
          </div>
        </div>
      </div>

      {/* Recent Ballots Preview */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold">Hoạt động chấm điểm gần đây</h2>
          <Link to="/history" className="text-xs font-semibold text-red-700 dark:text-red-400 hover:underline">
            Xem tất cả ({activeBallots.length})
          </Link>
        </div>

        {activeBallots.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400 py-4 text-center">
            Chưa có phiếu chấm nào trong phiên này.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3 font-medium">Người chấm</th>
                  <th className="py-2 px-3 font-medium">Nhóm được chấm</th>
                  <th className="py-2 px-3 font-medium text-right">Tổng điểm</th>
                  <th className="py-2 pl-3 font-medium text-right">Thời gian</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {activeBallots.slice(0, 6).map((b) => {
                  const grp = activeGroups.find((g) => g.id === b.target_group_id);
                  return (
                    <tr key={b.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="py-2.5 pr-3 font-medium">
                        {b.is_legacy_unverified
                          ? `${b.legacy_evaluator_code ?? 'LEGACY'} (Legacy)`
                          : b.evaluator_name || b.evaluator_role}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                        {grp ? grp.name : b.target_group_id}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-red-700 dark:text-red-400">
                        {b.total_score.toFixed(1)}
                      </td>
                      <td className="py-2.5 pl-3 text-right text-xs text-slate-500 font-mono tabular-nums">
                        {b.legacy_timestamp || new Date(b.submitted_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
