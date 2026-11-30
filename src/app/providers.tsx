import React, { type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppErrorBoundary } from '@/app/error-boundary';
import { SWUpdateBanner } from '@/components/common/SWUpdateBanner';
import { ToastContainer } from '@/components/feedback/ToastContainer';
import { AuthProvider } from '@/features/authentication/auth-context';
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

export const AppProviders: React.FC<{ children: ReactNode }> = ({ children }) => (
  <AppErrorBoundary>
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
