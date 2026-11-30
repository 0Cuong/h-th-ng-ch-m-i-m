import React, { useEffect, useRef, type ReactNode } from 'react';
import gsap from 'gsap';
import { AlertTriangle, CheckCircle2, Info, X, ShieldAlert, WifiOff } from 'lucide-react';
import { useApp } from '@/stores/app-context';

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}> = ({ title, subtitle, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
    <div className="min-w-0">
      <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
        {title}
      </h1>
      {subtitle && (
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-3xl">
          {subtitle}
        </p>
      )}
    </div>
    {actions && <div className="flex items-center gap-2 shrink-0 flex-wrap">{actions}</div>}
  </div>
);

export const StatTile: React.FC<{
  label: string;
  value: string | number;
  detail?: string;
  icon?: ReactNode;
}> = ({ label, value, detail, icon }) => (
  <div className="gsap-card bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
    <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
      <span className="truncate">{label}</span>
      {icon && <span className="text-slate-400 dark:text-slate-500 shrink-0">{icon}</span>}
    </div>
    <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
      {value}
    </p>
    {detail && (
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">{detail}</p>
    )}
  </div>
);

export const EmptyState: React.FC<{
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center">
    <div className="mx-auto w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mb-3">
      {icon}
    </div>
    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
      {description}
    </p>
    {action && <div className="mt-4 flex justify-center">{action}</div>}
  </div>
);

export const SkeletonBlock: React.FC<{ rows?: number }> = ({ rows = 3 }) => (
  <div className="space-y-3 animate-pulse" aria-busy="true" aria-label="Đang tải dữ liệu">
    {Array.from({ length: rows }).map((_, i) => (
      <div
        key={i}
        className="h-14 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800"
      />
    ))}
  </div>
);

export const InlineAlert: React.FC<{
  variant: 'info' | 'warning' | 'error' | 'success';
  title: string;
  description?: string;
  action?: ReactNode;
}> = ({ variant, title, description, action }) => {
  const styles = {
    info: 'bg-slate-100 dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200',
    warning:
      'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-200',
    error:
      'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800 text-red-950 dark:text-red-200',
    success:
      'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-950 dark:text-emerald-200',
  }[variant];

  const Icon =
    variant === 'error'
      ? ShieldAlert
      : variant === 'warning'
        ? AlertTriangle
        : variant === 'success'
          ? CheckCircle2
          : Info;

  return (
    <div className={`border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${styles}`}>
      <div className="flex items-start gap-3">
        <Icon className="w-5 h-5 shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-semibold">{title}</p>
          {description && <p className="text-xs opacity-90 mt-0.5 leading-relaxed">{description}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
};

export const OfflineNoticeBanner: React.FC = () => {
  const { isOnline, pendingSubmissions } = useApp();
  if (isOnline && pendingSubmissions.length === 0) return null;

  return (
    <div className="no-print mb-4 border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-100 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
      <div className="flex items-center gap-2.5">
        <WifiOff className="w-4 h-4 shrink-0 text-amber-700 dark:text-amber-400" />
        <span>
          {!isOnline
            ? 'Đang ngoại tuyến (OFFLINE). Bản nháp và phiếu chờ sẽ được giữ trong IndexedDB cục bộ.'
            : `Có ${pendingSubmissions.length} phiếu đang chờ đồng bộ lên Supabase.`}
        </span>
      </div>
      <a
        href="#/recovery"
        className="font-semibold underline underline-offset-2 whitespace-nowrap shrink-0"
      >
        Quản lý hàng đợi
      </a>
    </div>
  );
};

export const ConfirmDialog: React.FC<{
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  confirmDisabled?: boolean;
  children?: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({
  open,
  title,
  description,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy',
  destructive = false,
  busy = false,
  confirmDisabled = false,
  children,
  onConfirm,
  onCancel,
}) => {
  const { effectiveReducedMotion } = useApp();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || effectiveReducedMotion || !panelRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        panelRef.current,
        { opacity: 0, scale: 0.96, y: 8 },
        { opacity: 1, scale: 1, y: 0, duration: 0.18, ease: 'power2.out' },
      );
    });
    return () => ctx.revert();
  }, [open, effectiveReducedMotion]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
    >
      <div
        ref={panelRef}
        className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xl space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <h2
            id="confirm-dialog-title"
            className="text-base font-bold text-slate-900 dark:text-slate-100"
          >
            {title}
          </h2>
          <button
            type="button"
            aria-label="Đóng hộp thoại"
            onClick={onCancel}
            className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          {description}
        </p>
        {children}
        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy || confirmDisabled}
            onClick={onConfirm}
            className={`px-4 py-2 rounded-lg text-sm font-semibold text-white whitespace-nowrap disabled:opacity-60 ${
              destructive
                ? 'bg-red-700 hover:bg-red-600'
                : 'bg-slate-900 dark:bg-red-700 hover:bg-slate-800 dark:hover:bg-red-600'
            }`}
          >
            {busy ? 'Đang xử lý...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
