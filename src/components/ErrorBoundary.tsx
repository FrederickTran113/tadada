/**
 * TỆP: src/components/ErrorBoundary.tsx
 * VAI TRÒ: Bắt lỗi runtime của cây React và hiển thị màn hình khôi phục thân thiện.
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Khai báo Props / State của ErrorBoundary
 *   - PHẦN 2: Vòng đời bắt lỗi và giao diện thông báo thân thiện
 */
import type { ReactNode } from 'react';
import { Component } from 'react';

// PHẦN 1: Khai báo Props / State của ErrorBoundary
interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

// PHẦN 2: Vòng đời bắt lỗi và giao diện thông báo thân thiện
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'Đã xảy ra lỗi không mong muốn.',
    };
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.errorMessage;
      try {
        const parsed = JSON.parse(this.state.errorMessage);
        if (parsed?.error && parsed?.operationType) {
          friendly = `Lỗi đồng bộ Storage (${parsed.operationType}): ${parsed.error}`;
        }
      } catch {
        // Giữ nguyên thông báo lỗi gốc nếu chuỗi lỗi không phải JSON chuẩn của Firestore
      }

      return (
        <div className="min-h-dvh flex items-center justify-center p-6">
          <div className="glass-panel rounded-3xl p-8 max-w-lg w-full space-y-4 text-center">
            <h1 className="text-xl font-bold font-display">FocusChange AI</h1>
            <p className="text-sm text-rose-600 dark:text-rose-400 break-words">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] px-5 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold"
            >
              Tải lại ứng dụng
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
