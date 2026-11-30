import React, { useState } from 'react';
import { FileDown, FileSpreadsheet, Printer, Upload } from 'lucide-react';
import { InlineAlert, PageHeader } from '@/components/ui/Primitives';
import {
  generateCsvReport,
  generateJsonBackup,
  generateXlsxReport,
  triggerFileDownload,
  validateJsonBackup,
  type JsonBackupPayload,
} from '@/features/reports/export';
import { useActiveScoringData } from '@/hooks/useActiveScoringData';
import { useApp } from '@/stores/app-context';

export const ReportsPage: React.FC = () => {
  const data = useActiveScoringData();
  const { pushToast, updateSandboxGroups, updateSandboxCriteria } = useApp();
  const [importPreview, setImportPreview] = useState<JsonBackupPayload | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const reportCtx = {
    sessionTitle: data.sessionTitle,
    className: data.className,
    teacherWeightEnabled: data.settings.teacher_weight_enabled,
    teacherWeightMultiplier: data.settings.teacher_weight_multiplier,
    criteria: data.criteria,
    stats: data.stats,
    ballots: data.ballots,
    groups: data.groups,
  };

  const handleExportCsv = () => {
    const csv = generateCsvReport(reportCtx);
    triggerFileDownload(csv, 'Ket_Qua_STEAM_Ngu_Van_12.csv', 'text/csv;charset=utf-8;');
    pushToast('success', 'Đã tải xuống báo cáo CSV (UTF-8 BOM, chống formula injection).');
  };

  const handleExportXlsx = () => {
    const bytes = generateXlsxReport(reportCtx);
    triggerFileDownload(
      new Uint8Array(bytes),
      'Bao_Cao_Da_Sheet_STEAM_Ngu_Van_12.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    pushToast('success', 'Đã xuất Excel (.xlsx) gồm 5 sheet chuẩn.');
  };

  const handleExportJson = () => {
    const json = generateJsonBackup({
      session: data.activeSession,
      groups: data.groups,
      criteria: data.criteria,
      ballots: data.ballots,
    });
    triggerFileDownload(json, 'steam_ngu_van_12_export_local.json', 'application/json;charset=utf-8;');
    pushToast('info', 'Đã tải tệp JSON về máy (chỉ là bản xuất cục bộ trên thiết bị).');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError(null);
    setImportPreview(null);
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = validateJsonBackup(text);
    if (!res.valid || !res.data) {
      setImportError(res.error ?? 'Tệp JSON không hợp lệ.');
      return;
    }
    setImportPreview(res.data);
  };

  const handleApplyJsonToSandbox = async () => {
    if (!importPreview) return;
    await updateSandboxGroups(
      importPreview.groups.map((g, idx) => ({
        id: g.id,
        class_id: 'sandbox-class-12a17',
        code: g.code,
        name: g.name,
        description: '',
        project_type: g.project_type,
        project_title: g.project_title,
        art_strength: '',
        art_improve: '',
        display_order: g.display_order || idx + 1,
      })),
    );
    await updateSandboxCriteria(
      importPreview.criteria.map((c, idx) => ({
        id: c.id,
        session_id: 'sandbox-session-12a17',
        code: c.code,
        name: c.name,
        description: '',
        max_score: c.max_score,
        default_score: Math.round(c.max_score * 0.8),
        strength_phrase: '',
        improve_phrase: '',
        display_order: idx + 1,
        is_required: true,
      })),
    );
    setImportPreview(null);
    pushToast('success', 'Đã nhập cấu hình nhóm và rubric từ tệp JSON vào Thực hành Cục bộ.');
  };

  return (
    <div className="space-y-6">
      <div className="no-print space-y-6">
        <PageHeader
          title="Báo cáo, Xuất dữ liệu & In ấn"
          subtitle="Hỗ trợ CSV (UTF-8 BOM, chống CSV formula injection), Excel 5 sheet (.xlsx), In PDF chuyên nghiệp và JSON."
        />

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={handleExportCsv}
            className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-600 text-left space-y-2 transition-colors"
          >
            <FileDown className="w-5 h-5 text-emerald-600" />
            <p className="text-sm font-bold">Xuất CSV (Excel Việt)</p>
            <p className="text-xs text-slate-500">UTF-8 BOM + bảo vệ formula injection.</p>
          </button>

          <button
            type="button"
            onClick={handleExportXlsx}
            className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-red-700 text-left space-y-2 transition-colors"
          >
            <FileSpreadsheet className="w-5 h-5 text-red-700" />
            <p className="text-sm font-bold">Xuất Excel (.xlsx)</p>
            <p className="text-xs text-slate-500">5 sheet: Summary, Leaderboard, Group Scores, Ballots, Criteria.</p>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-500 text-left space-y-2 transition-colors"
          >
            <Printer className="w-5 h-5 text-slate-700 dark:text-slate-300" />
            <p className="text-sm font-bold">In / Lưu PDF</p>
            <p className="text-xs text-slate-500">Bố cục chuẩn A4 trực tiếp từ trình duyệt.</p>
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-600 text-left space-y-2 transition-colors"
          >
            <FileDown className="w-5 h-5 text-amber-600" />
            <p className="text-sm font-bold">Xuất JSON cục bộ</p>
            <p className="text-xs text-slate-500">Tải bản sao dữ liệu về thiết bị (không phải backup máy chủ).</p>
          </button>
        </div>

        {/* JSON Import Preview */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Upload className="w-4 h-4 text-slate-500" />
            <h2 className="text-base font-bold">Nhập & Xem trước tệp JSON</h2>
          </div>
          <input
            type="file"
            accept="application/json,.json"
            onChange={(e) => void handleFileChange(e)}
            className="block text-sm text-slate-600 dark:text-slate-300 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 dark:file:bg-slate-800 file:text-slate-800 dark:file:text-slate-100"
          />
          {importError && <InlineAlert variant="error" title="Tệp JSON không hợp lệ" description={importError} />}
          {importPreview && (
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3 text-sm">
              <p className="font-semibold">
                Đã kiểm tra hợp lệ: {importPreview.groups.length} nhóm · {importPreview.criteria.length} tiêu chí · {importPreview.ballots.length} phiếu.
              </p>
              <button
                type="button"
                onClick={() => void handleApplyJsonToSandbox()}
                className="px-4 py-2 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-semibold"
              >
                Xác nhận áp dụng nhóm & rubric vào Thực hành Cục bộ
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Printable Official Summary Sheet */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 print-break-inside-avoid">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
          <p className="text-xs font-semibold text-slate-500">CHẤM ĐIỂM & NHẬN XÉT DỰ ÁN STEAM NGỮ VĂN 12 · BÁO CÁO TỔNG HỢP</p>
          <h2 className="text-lg font-bold mt-1">{data.sessionTitle}</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {data.className} · Tổng số phiếu: {data.ballots.length} · Hệ số GV:{' '}
            {data.settings.teacher_weight_enabled ? `x${data.settings.teacher_weight_multiplier}` : '1x'}
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm text-left">
            <thead>
              <tr className="border-b border-slate-300 dark:border-slate-700">
                <th className="py-2 pr-2">Hạng</th>
                <th className="py-2 px-2">Nhóm</th>
                <th className="py-2 px-2 text-right">Phiếu</th>
                {data.criteria.map((c) => (
                  <th key={c.id} className="py-2 px-2 text-right font-mono">
                    {c.code}
                  </th>
                ))}
                <th className="py-2 px-2 text-right">Tổng TB</th>
                <th className="py-2 pl-2 text-right">Xếp loại</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {data.rankedStats.map((r) => (
                <tr key={r.group.id}>
                  <td className="py-2 pr-2 font-mono font-bold">{r.rank ?? '-'}</td>
                  <td className="py-2 px-2 font-medium">{r.group.name}</td>
                  <td className="py-2 px-2 text-right font-mono">{r.ballotCount}</td>
                  {data.criteria.map((c) => (
                    <td key={c.id} className="py-2 px-2 text-right font-mono tabular-nums">
                      {r.ballotCount > 0 ? (r.avgCriteria[c.id] ?? 0).toFixed(1) : '-'}
                    </td>
                  ))}
                  <td className="py-2 px-2 text-right font-mono font-bold tabular-nums">
                    {r.ballotCount > 0 ? r.avgTotal.toFixed(1) : '-'}
                  </td>
                  <td className="py-2 pl-2 text-right">{r.ratingLabel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
