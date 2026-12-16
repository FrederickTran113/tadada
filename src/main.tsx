// ============================================================================
// ĐIỂM KHỞI CHẠY ỨNG DỤNG (MAIN ENTRY)
// Nhiệm vụ: Nạp giao diện gốc của FocusChange AI, bọc ErrorBoundary chống sập
// trang và gắn cây React vào phần tử DOM #root.
// ============================================================================

// ----------------------------------------------------------------------------
// PHẦN 1: NẠP THƯ VIỆN GIAO DIỆN & TỆP CSS TOÀN CỤC
// ----------------------------------------------------------------------------
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

// ----------------------------------------------------------------------------
// PHẦN 2: KHỞI TẠO & RENDER ỨNG DỤNG VÀO DOM
// ----------------------------------------------------------------------------
// Bọc toàn bộ ứng dụng trong ErrorBoundary để bắt lỗi bất ngờ và hiển thị giao diện khôi phục an toàn
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
