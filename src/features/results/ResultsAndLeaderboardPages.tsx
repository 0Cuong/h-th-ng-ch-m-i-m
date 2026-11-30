import React, { Suspense, lazy, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Crown, RefreshCw, Trophy } from 'lucide-react';
import {
  EmptyState,
  PageHeader,
  SkeletonBlock,
  StatTile,
} from '@/components/ui/Primitives';
import { useActiveScoringData } from '@/hooks/useActiveScoringData';
import { useStaggerReveal } from '@/lib/gsap/motion';
import { useApp } from '@/stores/app-context';

const ScoreComparisonChart = lazy(() => import('@/components/charts/ScoreComparisonChart'));

export const ResultsPage: React.FC = () => {
  const { pushToast, effectiveReducedMotion, toggleSandboxTeacherWeight } = useApp();
  const data = useActiveScoringData();
  const listRef = useRef<HTMLDivElement>(null);

  useStaggerReveal(listRef, '.gsap-card', effectiveReducedMotion, [
    data.activeSessionId,
    data.ballots.length,
    data.settings.teacher_weight_enabled,
  ]);

  const handleCopyComment = async (groupName: string, workTitle: string, avgTotal: number, tenScale: number, ratingLabel: string, autoComment: string) => {
    const text = `${groupName.toUpperCase()}${workTitle ? ` (${workTitle})` : ''} – Điểm TB: ${avgTotal.toFixed(1)}/${data.maxTotal} (Thang 10: ${tenScale.toFixed(2)}) – Xếp loại: ${ratingLabel}.\nNhận xét: ${autoComment}`;
    try {
      await navigator.clipboard.writeText(text);
      pushToast('success', `Đã sao chép nhận xét cho ${groupName}.`);
    } catch {
      pushToast('error', 'Trình duyệt không cho phép sao chép tự động.');
    }
  };

  return (
    <div ref={listRef} className="space-y-6">
      <PageHeader
        title="Kết quả & Nhận xét Chuyên môn"
        subtitle="Tổng hợp điểm trung bình có trọng số và sinh nhận xét deterministic theo Rubric (không phụ thuộc AI)."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {data.canUseCloud && (
              <select
                aria-label="Nguồn dữ liệu"
                value={data.source}
                onChange={(e) => data.setSource(e.target.value as 'cloud' | 'sandbox')}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
              >
                <option value="cloud">Supabase Cloud</option>
                <option value="sandbox">Thực hành Cục bộ</option>
              </select>
            )}
            {data.isCloud && data.sessions.length > 0 && (
              <select
                aria-label="Chọn phiên chấm"
                value={data.activeSessionId}
                onChange={(e) => data.setSelectedSessionId(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
              >
                {data.sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            )}
            {!data.isCloud && (
              <label className="inline-flex items-center gap-2 text-xs font-semibold border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 rounded-lg cursor-pointer">
                <input
                  type="checkbox"
                  checked={data.settings.teacher_weight_enabled}
                  onChange={(e) => void toggleSandboxTeacherWeight(e.target.checked)}
                  className="w-3.5 h-3.5 accent-red-700"
                />
                Hệ số x2 GV
              </label>
            )}
            <button
              type="button"
              onClick={data.refetch}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Làm mới
            </button>
          </div>
        }
      />

      {data.isLoading ? (
        <SkeletonBlock rows={5} />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <StatTile label="Tổng số phiếu" value={data.ballots.length} detail={data.sessionTitle} />
            <StatTile
              label="Công thức trọng số"
              value={
                data.settings.teacher_weight_enabled
                  ? `GV x${data.settings.teacher_weight_multiplier}`
                  : '1x đều'
              }
              detail="Trung bình từng tiêu chí"
            />
            <StatTile
              label="Nhóm đã chấm"
              value={`${data.rankedStats.filter((r) => r.ballotCount > 0).length}/${data.groups.length}`}
              detail="Nhóm 0 phiếu không xếp hạng"
            />
            <StatTile
              label="Dẫn đầu"
              value={
                data.rankedStats[0] && data.rankedStats[0].ballotCount > 0
                  ? `${data.rankedStats[0].avgTotal.toFixed(1)}đ`
                  : '--'
              }
              detail={
                data.rankedStats[0] && data.rankedStats[0].ballotCount > 0
                  ? data.rankedStats[0].group.name
                  : 'Chưa có dữ liệu'
              }
            />
          </div>

          <Suspense fallback={<SkeletonBlock rows={4} />}>
            <ScoreComparisonChart
              stats={data.stats}
              criteria={data.criteria}
              maxTotal={data.maxTotal}
            />
          </Suspense>

          <div className="space-y-4">
            {data.rankedStats.map((item) => (
              <div
                key={item.group.id}
                className="gsap-card bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-400">
                      <span className="font-mono text-slate-900 dark:text-slate-100">
                        {item.rank !== null ? `HẠNG ${item.rank}${item.isTied ? ' (Đồng hạng)' : ''}` : 'CHƯA XẾP HẠNG'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{item.ratingLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{item.ballotCount} lượt chấm</span>
                    </div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-slate-50 mt-1">
                      {item.group.name}
                    </h3>
                    {item.group.project_title && (
                      <p className="text-xs font-medium text-red-700 dark:text-red-400 mt-0.5">
                        Tác phẩm: {item.group.project_title}
                      </p>
                    )}
                  </div>

                  <div className="sm:text-right font-mono tabular-nums">
                    <p className="text-2xl font-bold text-red-700 dark:text-red-400">
                      {item.ballotCount > 0 ? item.avgTotal.toFixed(1) : '--'}
                      <span className="text-xs text-slate-500 font-normal">/{data.maxTotal}</span>
                    </p>
                    <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      Thang 10: {item.ballotCount > 0 ? item.tenScale.toFixed(2) : '--'}
                    </p>
                  </div>
                </div>

                {/* Per-criterion breakdown */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {item.criterionStats.map((cs) => (
                    <div
                      key={cs.criterionId}
                      className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-center font-mono tabular-nums"
                    >
                      <p className="text-[11px] font-semibold text-slate-500">{cs.code}</p>
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                        {item.ballotCount > 0 ? cs.avgScore.toFixed(1) : '-'}
                      </p>
                      <p className="text-[10px] text-slate-400">/{cs.maxScore}</p>
                    </div>
                  ))}
                </div>

                {/* Deterministic Commentary */}
                <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-amber-950 dark:text-amber-300">
                      Nhận xét chuyên môn theo Rubric
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyComment(
                          item.group.name,
                          item.group.project_title,
                          item.avgTotal,
                          item.tenScale,
                          item.ratingLabel,
                          item.autoComment,
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 text-xs font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/40"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Sao chép
                    </button>
                  </div>
                  <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                    {item.autoComment}
                  </p>
                  {item.notes.length > 0 && (
                    <div className="pt-2 border-t border-amber-200/80 dark:border-amber-900/40">
                      <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                        Ghi chú giám khảo:
                      </p>
                      <ul className="text-xs text-slate-700 dark:text-slate-300 space-y-1 list-disc list-inside">
                        {item.notes.map((n, idx) => (
                          <li key={idx}>
                            <span className="font-semibold">{n.evaluatorLabel}:</span> &ldquo;{n.note}&rdquo;
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export const LeaderboardPage: React.FC = () => {
  const data = useActiveScoringData();
  const containerRef = useRef<HTMLDivElement>(null);
  const { effectiveReducedMotion } = useApp();

  useStaggerReveal(containerRef, '.gsap-card', effectiveReducedMotion, [
    data.ballots.length,
    data.activeSessionId,
  ]);

  const scoredGroups = data.rankedStats.filter((r) => r.ballotCount > 0);
  const unscoredGroups = data.rankedStats.filter((r) => r.ballotCount === 0);

  return (
    <div ref={containerRef} className="space-y-6">
      <PageHeader
        title="Bảng xếp hạng Chung cuộc"
        subtitle="Đồng hạng được xử lý thống nhất theo chuẩn xếp hạng cạnh tranh (1, 1, 3). Nhóm chưa có phiếu không bị gán 0 điểm vào xếp hạng."
        actions={
          <Link
            to="/reports"
            className="px-3.5 py-2 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-semibold whitespace-nowrap"
          >
            Xuất bảng xếp hạng
          </Link>
        }
      />

      {data.isLoading ? (
        <SkeletonBlock rows={5} />
      ) : scoredGroups.length === 0 ? (
        <EmptyState
          icon={<Trophy className="w-5 h-5" />}
          title="Chưa có nhóm nào được chấm điểm"
          description="Khi có ít nhất một phiếu chấm hợp lệ, bảng xếp hạng sẽ tự động cập nhật theo thời gian thực."
          action={
            <Link
              to="/sandbox"
              className="px-4 py-2 rounded-lg bg-red-700 text-white text-xs font-semibold"
            >
              Mở bảng chấm điểm
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {scoredGroups.map((item) => {
            const isFirst = item.rank === 1;
            return (
              <div
                key={item.group.id}
                className={`gsap-card rounded-xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  isFirst
                    ? 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-300 dark:border-amber-700'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div
                    className={`w-12 h-12 rounded-xl flex items-center justify-center font-mono text-lg font-bold shrink-0 ${
                      isFirst
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    {isFirst ? <Crown className="w-5 h-5" /> : `#${item.rank}`}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono font-semibold">Hạng {item.rank}</span>
                      {item.isTied && <span>(Đồng hạng)</span>}
                      <span aria-hidden="true">·</span>
                      <span>{item.ratingLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.ballotCount} phiếu</span>
                    </div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                      {item.group.name}
                    </h3>
                    {item.group.project_title && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
                        {item.group.project_title}
                      </p>
                    )}
                  </div>
                </div>

                <div className="sm:text-right font-mono tabular-nums shrink-0">
                  <p className="text-2xl font-bold text-red-700 dark:text-red-400">
                    {item.avgTotal.toFixed(1)}
                    <span className="text-xs text-slate-500 font-normal">/{data.maxTotal}</span>
                  </p>
                  <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    Thang 10: {item.tenScale.toFixed(2)}
                  </p>
                </div>
              </div>
            );
          })}

          {unscoredGroups.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Nhóm chưa có dữ liệu chấm ({unscoredGroups.length})
              </p>
              <div className="flex flex-wrap gap-3 text-sm text-slate-700 dark:text-slate-300">
                {unscoredGroups.map((u) => (
                  <span key={u.group.id} className="font-medium">
                    {u.group.name}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
