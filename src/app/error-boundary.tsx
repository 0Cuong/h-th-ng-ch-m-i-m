import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';
import { logStructuredError } from '@/lib/utils/errors';

interface Props {
  children: ReactNode;
  variant?: 'app' | 'page';
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class AppErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error.message || 'Lỗi hiển thị giao diện.',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    logStructuredError('AppErrorBoundary', error);
    if (info.componentStack) {
      console.error('[ComponentStack]', info.componentStack.slice(0, 500));
    }
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    if (this.props.variant !== 'page') {
      window.location.hash = '#/';
      window.location.reload();
    }
  };

  public render(): ReactNode {
    if (this.state.hasError) {
      const isPage = this.props.variant === 'page';
      return (
        <div
          className={
            isPage
              ? 'py-8 flex items-center justify-center'
              : 'min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6'
          }
        >
          <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-3 text-red-700 dark:text-red-400">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h1 className="text-lg font-bold">
                {isPage ? 'Trang này gặp sự cố hiển thị' : 'Đã xảy ra sự cố ứng dụng'}
              </h1>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Hệ thống đã chặn lỗi để tránh màn hình trắng. Các bản nháp và hàng đợi trong IndexedDB vẫn được giữ nguyên.
            </p>
            <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-800 font-mono text-xs text-slate-700 dark:text-slate-300 break-words">
              {this.state.errorMessage}
            </div>
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={this.handleReset}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-red-700 hover:bg-red-600 text-white text-sm font-semibold transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                {isPage ? 'Thử lại trang' : 'Tải lại ứng dụng'}
              </button>
              <a
                href="#/"
                onClick={() => this.setState({ hasError: false, errorMessage: '' })}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Home className="w-4 h-4" />
                Trang chủ
              </a>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
