import React, { useEffect, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppErrorBoundary } from '@/app/error-boundary';
import { SWUpdateBanner } from '@/components/common/SWUpdateBanner';
import { ToastContainer } from '@/components/feedback/ToastContainer';
import { AuthProvider } from '@/features/authentication/auth-context';
import { logStructuredError } from '@/lib/utils/errors';
import { AppProvider } from '@/stores/app-context';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 25_000,
      retry: 1,
      refetchOnWindowFocus: true,
    },
  },
});

const GlobalRuntimeErrorBridge: React.FC = () => {
  useEffect(() => {
    const onWindowError = (event: ErrorEvent) => {
      if (event.error) {
        logStructuredError('window.error', event.error);
      }
    };
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      logStructuredError('window.unhandledrejection', event.reason);
    };
    const onPreloadError = (event: Event) => {
      event.preventDefault();
      logStructuredError('vite.preloadError', new Error('Phiên bản mới vừa được triển khai, đang tải lại chunk.'));
      window.location.reload();
    };

    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    window.addEventListener('vite:preloadError', onPreloadError);
    return () => {
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
      window.removeEventListener('vite:preloadError', onPreloadError);
    };
  }, []);

  return null;
};

export const AppProviders: React.FC<{ children: ReactNode }> = ({ children }) => (
  <AppErrorBoundary variant="app">
    <GlobalRuntimeErrorBridge />
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <AppProvider>
          {children}
          <ToastContainer />
          <SWUpdateBanner />
        </AppProvider>
      </AuthProvider>
    </QueryClientProvider>
  </AppErrorBoundary>
);
