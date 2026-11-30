import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArchiveRestore, CheckCircle2, Trash2 } from 'lucide-react';
import { APP_CONFIG } from '@/app/app-config';
import { ConfirmDialog, EmptyState, InlineAlert, PageHeader } from '@/components/ui/Primitives';
import { useAuth } from '@/features/authentication/auth-context';
import {
  clearLegacyLocalStorageKeys,
  detectLegacyLocalStorageData,
  mapLegacyBallotsToDomain,
} from '@/features/history/legacy-migration';
import { classifyError } from '@/lib/utils/errors';
import { supabaseApi } from '@/services/supabase-api';
import { useApp } from '@/stores/app-context';
import { loadSandboxState, saveSandboxState } from '@/lib/storage/indexeddb';

export const LegacyMigrationPage: React.FC = () => {
  const { status: authStatus } = useAuth();
  const { sandbox, pushToast } = useApp();

  const [refreshTick, setRefreshTick] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string> | null>(null);
  const [targetSessionId, setTargetSessionId] = useState<string>('');
  const [importing, setImporting] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [importSummary, setImportSummary] = useState<{
    imported: number;
    skipped: number;
    destination: string;
    errors?: Array<{ index: number; error: string }>;
  } | null>(null);

  const isCloudReady = APP_CONFIG.isSupabaseConfigured && authStatus === 'AUTHENTICATED';

  const sessionsQuery = useQuery({
    queryKey: ['sessions', 'ALL'],
    queryFn: () => supabaseApi.listSessions(),
    enabled: isCloudReady,
  });

  const existingSourceIds = useMemo(() => {
    const ids = new Set<string>();
    for (const b of sandbox.ballots) {
      if (b.legacy_source_id) ids.add(b.legacy_source_id);
    }
    return ids;
  }, [sandbox.ballots]);

  const detection = useMemo(
    () => detectLegacyLocalStorageData(existingSourceIds),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [existingSourceIds, refreshTick],
  );

  const effectiveSelected = useMemo(() => {
    if (selectedIds) return selectedIds;
    return new Set(detection.ballots.filter((b) => !b.isDuplicate).map((b) => b.id));
  }, [detection.ballots, selectedIds]);

  const toggleSelect = (id: string) => {
    const next = new Set(effectiveSelected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const handleImportToCloud = async () => {
    const sessId = targetSessionId || sessionsQuery.data?.[0]?.id;
    if (!sessId) {
      pushToast('error', 'Vui lòng chọn phiên chấm đích trên Supabase.');
      return;
    }
    const chosen = detection.ballots.filter((b) => effectiveSelected.has(b.id));
    if (chosen.length === 0) {
      pushToast('warning', 'Chưa chọn phiếu nào để nhập.');
      return;
    }

    setImporting(true);
    try {
      const res = await supabaseApi.importLegacyViaRpc({
        sessionId: sessId,
        ballots: chosen,
        works: detection.works,
        teacherWeightX2: detection.teacherWeightX2,
      });
      setImportSummary({
        imported: res.imported,
        skipped: res.skipped,
        destination: 'Supabase Cloud',
        errors: res.errors,
      });
      pushToast(
        res.errors?.length ? 'warning' : 'success',
        `Đã nhập ${res.imported} phiếu cũ lên Supabase (bỏ qua ${res.skipped} trùng lặp${res.errors?.length ? `, lỗi ${res.errors.length} dòng` : ''}).`,
      );
    } catch (err) {
      pushToast('error', classifyError(err).userMessage);
    } finally {
      setImporting(false);
    }
  };

  const handleImportToSandbox = async () => {
    const chosen = detection.ballots.filter((b) => effectiveSelected.has(b.id));
    if (chosen.length === 0) {
      pushToast('warning', 'Chưa chọn phiếu nào để nhập.');
      return;
    }
    setImporting(true);
    try {
      const mapped = mapLegacyBallotsToDomain(sandbox.settings.session_id, chosen);
      const current = (await loadSandboxState()) ?? {
        id: 'default' as const,
        groups: sandbox.groups,
        criteria: sandbox.criteria,
        settings: sandbox.settings,
        ballots: sandbox.ballots,
        templates: sandbox.templates,
        updatedAt: new Date().toISOString(),
      };
      const existingKeys = new Set(current.ballots.map((b) => b.legacy_source_id).filter(Boolean));
      const fresh = mapped.filter((m) => !m.legacy_source_id || !existingKeys.has(m.legacy_source_id));

      const updatedGroups = current.groups.map((g) => ({
        ...g,
        project_title: detection.works[g.code] || g.project_title,
      }));

      await saveSandboxState({
        ...current,
        groups: updatedGroups,
        settings: {
          ...current.settings,
          teacher_weight_enabled: detection.teacherWeightX2 || current.settings.teacher_weight_enabled,
        },
        ballots: [...fresh, ...current.ballots],
        updatedAt: new Date().toISOString(),
      });

      setImportSummary({
        imported: fresh.length,
        skipped: mapped.length - fresh.length,
        destination: 'Thực hành Cục bộ (IndexedDB)',
      });
      pushToast('success', `Đã chuyển ${fresh.length} phiếu sang IndexedDB cục bộ (giữ nguyên mã GV/G1..G5).`);
      window.location.reload();
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Công cụ Chuyển đổi Dữ liệu Cũ (Legacy Migration Wizard)"
        subtitle="Phát hiện và chuyển đổi dữ liệu từ phiên bản HTML cũ (steam_van12_12a17_ballots_v1, works_v1, weight_v1) mà không gán mạo danh cho tài khoản hiện tại."
      />

      {detection.parseErrors.length > 0 && (
        <InlineAlert
          variant="error"
          title="Phát hiện lỗi cấu trúc JSON trong LocalStorage"
          description={detection.parseErrors.join(' ')}
        />
      )}

      {importSummary && (
        <div className="space-y-2">
          <InlineAlert
            variant={importSummary.errors?.length ? 'warning' : 'success'}
            title={`Hoàn tất nhập dữ liệu vào ${importSummary.destination}`}
            description={`Thành công: ${importSummary.imported} phiếu · Bỏ qua trùng lặp: ${importSummary.skipped} phiếu${importSummary.errors?.length ? ` · Từ chối hợp lệ: ${importSummary.errors.length} phiếu` : ''}. Dữ liệu LocalStorage gốc vẫn được giữ lại cho đến khi bạn xác nhận xóa.`}
            action={
              <button
                type="button"
                onClick={() => setConfirmClearOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-700 text-white text-xs font-semibold"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Xóa LocalStorage cũ
              </button>
            }
          />
          {importSummary.errors && importSummary.errors.length > 0 && (
            <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl p-4 text-xs text-red-900 dark:text-red-200 space-y-1">
              <p className="font-bold">Các phiếu không hợp lệ bị máy chủ từ chối:</p>
              <ul className="list-disc list-inside space-y-0.5 font-mono">
                {importSummary.errors.map((e, i) => (
                  <li key={i}>
                    Dòng #{e.index + 1}: {e.error}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {!detection.hasLegacyData ? (
        <EmptyState
          icon={<ArchiveRestore className="w-5 h-5" />}
          title="Không phát hiện dữ liệu LocalStorage cũ trên trình duyệt này"
          description="Hệ thống đã kiểm tra các khóa steam_van12_12a17_ballots_v1, steam_van12_12a17_works_v1 và steam_van12_12a17_weight_v1."
          action={
            <button
              type="button"
              onClick={() => setRefreshTick((t) => t + 1)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
            >
              Quét lại LocalStorage
            </button>
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
            <div>
              <p className="text-xs text-slate-500">Phiếu hợp lệ</p>
              <p className="font-mono text-xl font-bold mt-0.5">{detection.ballots.length}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Tác phẩm nhóm</p>
              <p className="font-mono text-xl font-bold mt-0.5">{Object.keys(detection.works).length}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Hệ số GV x2</p>
              <p className="font-mono text-xl font-bold mt-0.5">{detection.teacherWeightX2 ? 'Bật' : 'Tắt'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Phiếu lỗi cấu trúc</p>
              <p className="font-mono text-xl font-bold mt-0.5">{detection.invalidBallotCount}</p>
            </div>
          </div>

          {/* Preview & Selection Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-bold">Xem trước & Chọn phiếu cần nhập</h2>
              <span className="text-xs text-slate-500">
                Đã chọn {effectiveSelected.size}/{detection.ballots.length} phiếu
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm text-left">
                <thead className="bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-4">Chọn</th>
                    <th className="py-2.5 px-4">Mã cũ</th>
                    <th className="py-2.5 px-4">Người chấm (Legacy)</th>
                    <th className="py-2.5 px-4">Nhóm</th>
                    <th className="py-2.5 px-4 text-right">Tổng điểm</th>
                    <th className="py-2.5 px-4">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detection.ballots.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2.5 px-4">
                        <input
                          type="checkbox"
                          checked={effectiveSelected.has(b.id)}
                          onChange={() => toggleSelect(b.id)}
                          className="w-4 h-4 accent-red-700"
                        />
                      </td>
                      <td className="py-2.5 px-4 font-mono">{b.id}</td>
                      <td className="py-2.5 px-4">{b.evaluator} (Chưa xác minh)</td>
                      <td className="py-2.5 px-4">{b.targetGroup}</td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold">{b.total.toFixed(1)}</td>
                      <td className="py-2.5 px-4 text-xs">
                        {b.isDuplicate ? 'Đã tồn tại (Trùng)' : 'Sẵn sàng nhập'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            {isCloudReady ? (
              <div className="flex flex-wrap items-center gap-3 flex-1">
                <select
                  aria-label="Chọn phiên đích trên Supabase"
                  value={targetSessionId || (sessionsQuery.data?.[0]?.id ?? '')}
                  onChange={(e) => setTargetSessionId(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {(sessionsQuery.data ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => void handleImportToCloud()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-semibold disabled:opacity-60"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Nhập vào Supabase Cloud
                </button>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Chưa kết nối Supabase Cloud — bạn có thể chuyển sang IndexedDB cục bộ trước.
              </p>
            )}

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={importing}
                onClick={() => void handleImportToSandbox()}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Nhập vào Thực hành Cục bộ
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearOpen(true)}
                className="px-3 py-2 rounded-lg border border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-400 text-xs font-semibold"
              >
                Xóa dữ liệu cũ
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmClearOpen}
        title="Xóa dữ liệu LocalStorage phiên bản cũ?"
        description="Chỉ xóa sau khi bạn đã kiểm tra dữ liệu đã được nhập thành công. Hành động này không thể hoàn tác."
        confirmLabel="Xóa khóa LocalStorage cũ"
        destructive
        onConfirm={() => {
          clearLegacyLocalStorageKeys();
          setConfirmClearOpen(false);
          setRefreshTick((t) => t + 1);
          pushToast('info', 'Đã xóa dữ liệu LocalStorage cũ.');
        }}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
};
