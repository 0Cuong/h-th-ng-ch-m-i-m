import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useApp } from '@/stores/app-context';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="no-print fixed top-4 right-4 z-50 flex flex-col gap-2 w-full max-w-sm pointer-events-none px-4 sm:px-0"
    >
      {toasts.map((toast) => {
        const Icon =
          toast.type === 'success'
            ? CheckCircle2
            : toast.type === 'error' || toast.type === 'warning'
              ? AlertCircle
              : Info;
        const borderClass =
          toast.type === 'success'
            ? 'border-emerald-600/40'
            : toast.type === 'error'
              ? 'border-red-600/50'
              : toast.type === 'warning'
                ? 'border-amber-500/50'
                : 'border-slate-700';
        const iconColor =
          toast.type === 'success'
            ? 'text-emerald-400'
            : toast.type === 'error'
              ? 'text-red-400'
              : toast.type === 'warning'
                ? 'text-amber-400'
                : 'text-sky-400';

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto bg-slate-900 dark:bg-slate-800 text-slate-50 border ${borderClass} rounded-xl px-4 py-3 shadow-lg flex items-start gap-3 text-sm`}
          >
            <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
            <span className="flex-1 leading-snug">{toast.message}</span>
            <button
              type="button"
              aria-label="Đóng thông báo"
              onClick={() => dismissToast(toast.id)}
              className="text-slate-400 hover:text-white p-0.5"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
