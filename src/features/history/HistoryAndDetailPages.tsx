import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Eye, FolderOpen, Search, Trash2 } from 'lucide-react';
import {
  ConfirmDialog,
  EmptyState,
  PageHeader,
  SkeletonBlock,
} from '@/components/ui/Primitives';
import { useActiveScoringData } from '@/hooks/useActiveScoringData';
import { classifyError } from '@/lib/utils/errors';
import { supabaseApi } from '@/services/supabase-api';
import { useApp } from '@/stores/app-context';

export const BallotHistoryPage: React.FC = () => {
  const data = useActiveScoringData();
  const { deleteSandboxBallot, pushToast } = useApp();
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState('ALL');
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleting, setDeleting] = useState(false);

  const cloudSessionStatus = data.isCloud ? data.activeSession?.status : undefined;
  const deleteBlockedByStatus =
    cloudSessionStatus === 'PUBLISHED' || cloudSessionStatus === 'ARCHIVED';
  const reasonRequired = cloudSessionStatus === 'LOCKED';
  const reasonInvalid = reasonRequired && deleteReason.trim().length < 5;

  const filteredBallots = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.ballots.filter((b) => {
      if (groupFilter !== 'ALL' && b.target_group_id !== groupFilter) return false;
      if (!q) return true;
      const grp = data.groups.find((g) => g.id === b.target_group_id);
      const evalText = (
        b.evaluator_name ||
        b.legacy_evaluator_code ||
        b.evaluator_role
      ).toLowerCase();
      return (
        evalText.includes(q) ||
        (grp?.name.toLowerCase().includes(q) ?? false) ||
        b.note.toLowerCase().includes(q)
      );
    });
  }, [data.ballots, data.groups, groupFilter, search]);

  const handleConfirmDelete = async () => {
    if (!deleteTargetId || deleting || reasonInvalid) return;
    setDeleting(true);
    try {
      if (data.isCloud) {
        await supabaseApi.deleteBallotViaRpc(deleteTargetId, deleteReason.trim());
        data.refetch();
      } else {
        await deleteSandboxBallot(deleteTargetId);
      }
      pushToast('success', 'Đã hủy/xóa phiếu chấm đã chọn.');
      setDeleteTargetId(null);
      setDeleteReason('');
    } catch (err) {
      pushToast('error', classifyError(err).userMessage);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Lịch sử Phiếu chấm"
        subtitle={`${data.ballots.length} phiếu đã ghi nhận · Kiểm tra chi tiết từng tiêu chí hoặc hủy phiếu nhập nhầm.`}
        actions={
          data.canUseCloud ? (
            <select
              aria-label="Nguồn dữ liệu"
              value={data.source}
              onChange={(e) => data.setSource(e.target.value as 'cloud' | 'sandbox')}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
            >
              <option value="cloud">Supabase Cloud</option>
              <option value="sandbox">Thực hành Cục bộ</option>
            </select>
          ) : undefined
        }
      />

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo người chấm, nhóm hoặc ghi chú..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
        </div>
        <select
          aria-label="Lọc theo nhóm"
          value={groupFilter}
          onChange={(e) => setGroupFilter(e.target.value)}
          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
        >
          <option value="ALL">Tất cả nhóm ({data.groups.length})</option>
          {data.groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </div>

      {data.isLoading ? (
        <SkeletonBlock rows={5} />
      ) : filteredBallots.length === 0 ? (
        <EmptyState
          icon={<FolderOpen className="w-5 h-5" />}
          title="Chưa có phiếu chấm phù hợp"
          description="Hãy chấm điểm ở mục Chấm điểm hoặc thay đổi bộ lọc tìm kiếm."
          action={
            <Link
              to={data.isCloud ? '/scoring' : '/sandbox'}
              className="px-4 py-2 rounded-lg bg-red-700 text-white text-xs font-semibold"
            >
              Chấm điểm ngay
            </Link>
          }
        />
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-semibold">Người chấm</th>
                  <th className="py-3 px-4 font-semibold">Nhóm được chấm</th>
                  <th className="py-3 px-4 font-semibold text-right">Tổng điểm</th>
                  <th className="py-3 px-4 font-semibold hidden md:table-cell">Ghi chú</th>
                  <th className="py-3 px-4 font-semibold text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredBallots.map((b) => {
                  const grp = data.groups.find((g) => g.id === b.target_group_id);
                  const evalName = b.is_legacy_unverified
                    ? `${b.legacy_evaluator_code ?? 'LEGACY'} (Legacy chưa xác minh)`
                    : b.evaluator_name || b.evaluator_role;
                  return (
                    <tr key={b.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{evalName}</p>
                        <p className="text-xs text-slate-500 font-mono">
                          {b.legacy_timestamp ||
                            new Date(b.submitted_at).toLocaleString('vi-VN', {
                              hour: '2-digit',
                              minute: '2-digit',
                              day: '2-digit',
                              month: '2-digit',
                            })}
                        </p>
                      </td>
                      <td className="py-3 px-4 font-medium">{grp ? grp.name : b.target_group_id}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-red-700 dark:text-red-400">
                        {b.total_score.toFixed(1)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 max-w-xs truncate hidden md:table-cell">
                        {b.note || '—'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Link
                            to={`/history/${b.id}`}
                            aria-label={`Xem chi tiết phiếu ${b.id}`}
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Eye className="w-4 h-4" />
                          </Link>
                          <button
                            type="button"
                            disabled={deleteBlockedByStatus}
                            title={
                              deleteBlockedByStatus
                                ? `Không thể xóa phiếu khi phiên đang ở trạng thái ${cloudSessionStatus}`
                                : 'Hủy / xóa phiếu chấm'
                            }
                            aria-label={`Xóa phiếu ${b.id}`}
                            onClick={() => {
                              setDeleteReason('');
                              setDeleteTargetId(b.id);
                            }}
                            className="p-2 rounded-lg border border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={deleteTargetId !== null}
        title="Xác nhận hủy / xóa phiếu chấm?"
        description={
          data.isCloud
            ? 'Trên Cloud, phiếu sẽ được chuyển sang trạng thái VOIDED (lưu snapshot kiểm toán) và tự động cập nhật lại bảng xếp hạng.'
            : 'Hành động này sẽ xóa phiếu chấm và cập nhật lại điểm trung bình cùng bảng xếp hạng.'
        }
        confirmLabel="Xóa phiếu"
        destructive
        busy={deleting}
        confirmDisabled={reasonInvalid}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          setDeleteTargetId(null);
          setDeleteReason('');
        }}
      >
        {data.isCloud && (
          <div className="space-y-1.5">
            <label htmlFor="void-ballot-reason" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {reasonRequired ? 'Lý do hủy phiếu (bắt buộc ≥ 5 ký tự khi phiên LOCKED) *' : 'Lý do hủy phiếu (tùy chọn)'}
            </label>
            <textarea
              id="void-ballot-reason"
              rows={2}
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              placeholder="VD: Giám khảo nhập nhầm nhóm..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
};

export const BallotDetailsPage: React.FC = () => {
  const { id: ballotId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const data = useActiveScoringData();
  const ballot = data.ballots.find((b) => b.id === ballotId);

  if (data.isLoading) return <SkeletonBlock rows={4} />;

  if (!ballot) {
    return (
      <div className="space-y-4">
        <PageHeader title="Chi tiết Phiếu chấm" />
        <EmptyState
          icon={<FolderOpen className="w-5 h-5" />}
          title="Không tìm thấy phiếu chấm"
          description="Phiếu có thể đã bị xóa hoặc thuộc phiên chấm khác."
          action={
            <button
              type="button"
              onClick={() => navigate('/history')}
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold"
            >
              Quay lại Lịch sử
            </button>
          }
        />
      </div>
    );
  }

  const grp = data.groups.find((g) => g.id === ballot.target_group_id);

  return (
    <div className="max-w-2xl space-y-5">
      <PageHeader
        title="Chi tiết Phiếu chấm"
        subtitle={`Mã phiếu: ${ballot.id} · Phiên bản sửa đổi: #${ballot.revision}`}
        actions={
          <Link
            to="/history"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Quay lại
          </Link>
        }
      />

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-2 gap-4 text-sm pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <p className="text-xs text-slate-500">Người chấm</p>
            <p className="font-semibold mt-0.5">
              {ballot.is_legacy_unverified
                ? `${ballot.legacy_evaluator_code} (Legacy chưa xác minh)`
                : ballot.evaluator_name || ballot.evaluator_role}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Nhóm được chấm</p>
            <p className="font-semibold mt-0.5">{grp ? grp.name : ballot.target_group_id}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Tổng điểm</p>
            <p className="font-mono text-xl font-bold text-red-700 dark:text-red-400 mt-0.5">
              {ballot.total_score.toFixed(1)} / {data.maxTotal}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Idempotency Key</p>
            <p className="font-mono text-xs text-slate-600 dark:text-slate-400 mt-1 break-all">
              {ballot.idempotency_key}
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <h2 className="text-sm font-bold">Điểm thành phần theo Rubric</h2>
          {data.criteria.map((c) => (
            <div
              key={c.id}
              className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800 text-sm"
            >
              <span>
                <strong className="font-mono mr-2">{c.code}</strong>
                {c.name}
              </span>
              <span className="font-mono font-bold tabular-nums">
                {(ballot.scores[c.id] ?? 0).toFixed(1)} / {c.max_score}
              </span>
            </div>
          ))}
        </div>

        <div>
          <p className="text-xs font-semibold text-slate-500 mb-1">Ghi chú</p>
          <p className="text-sm text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950/60 p-3 rounded-lg border border-slate-200 dark:border-slate-800">
            {ballot.note || 'Không có ghi chú.'}
          </p>
        </div>
      </div>
    </div>
  );
};
