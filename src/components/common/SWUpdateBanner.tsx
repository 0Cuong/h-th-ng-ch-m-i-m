import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';

export const SWUpdateBanner: React.FC = () => {
  const [needRefresh, setNeedRefresh] = useState(false);
  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    const updateSW = registerSW({
      onNeedRefresh() {
        setNeedRefresh(true);
      },
      onRegisterError(error) {
        console.warn('[PWA] Service Worker registration skipped:', error);
      },
    });
    updateSwRef.current = updateSW;
  }, []);

  if (!needRefresh) return null;

  return (
    <div
      role="status"
      className="no-print fixed bottom-20 md:bottom-5 right-4 z-50 max-w-sm bg-slate-900 dark:bg-slate-800 text-white border border-slate-700 rounded-xl p-4 shadow-lg flex items-start gap-3"
    >
      <RefreshCw className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
      <div className="space-y-2 text-xs">
        <p className="font-semibold text-sm">Có phiên bản mới của hệ thống</p>
        <p className="text-slate-300 leading-relaxed">
          Cập nhật để đồng bộ schema mới nhất. Các bản nháp IndexedDB của bạn vẫn được giữ an toàn.
        </p>
        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => void updateSwRef.current?.(true)}
            className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold"
          >
            Cập nhật ngay
          </button>
          <button
            type="button"
            onClick={() => setNeedRefresh(false)}
            className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 font-medium"
          >
            Để sau
          </button>
        </div>
      </div>
    </div>
  );
};
