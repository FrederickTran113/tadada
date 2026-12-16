/**
 * TỆP: src/components/AuthGate.tsx
 * VAI TRÒ: Cổng đăng nhập Google trước khi vào không gian làm việc Cloud Firestore.
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Khai báo Props và trạng thái nút đăng nhập / giao diện
 *   - PHẦN 2: Giao diện giới thiệu tính năng sản phẩm (cột trái)
 *   - PHẦN 3: Khung đăng nhập Google & mở chia sẻ mã QR (cột phải)
 */
import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  Camera,
  Database,
  LogIn,
  Moon,
  QrCode,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { GlassButton } from './GlassTouch';

// PHẦN 1: Khai báo Props và trạng thái nút đăng nhập / giao diện
interface AuthGateProps {
  onSignIn: () => Promise<void>;
  onOpenShare: () => void;
  loadingAuth: boolean;
  authError: string;
}

export function AuthGate({
  onSignIn,
  onOpenShare,
  loadingAuth,
  authError,
}: AuthGateProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains('dark'));
  const reduced = useReducedMotion();

  const handleClick = async () => {
    setSigningIn(true);
    try {
      await onSignIn();
    } finally {
      setSigningIn(false);
    }
  };

  const toggleThemePreview = () => {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.classList.toggle('dark', next);
  };

  return (
    <div className="min-h-dvh flex flex-col justify-center items-center px-4 py-8 sm:py-12 relative overflow-hidden">
      {/* Hiệu ứng quầng sáng nền nhẹ cho màn hình đăng nhập */}
      <div aria-hidden="true" className="fixed inset-0 -z-10 pointer-events-none">
        <div className="absolute -top-28 -left-28 w-[420px] h-[420px] rounded-full bg-blue-500/15 dark:bg-blue-500/20 blur-3xl" />
        <div className="absolute -bottom-28 -right-28 w-[440px] h-[440px] rounded-full bg-cyan-400/12 dark:bg-cyan-500/15 blur-3xl" />
      </div>

      <motion.div
        initial={reduced ? false : { opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
      >
        {/* PHẦN 2: Cột trái giới thiệu các năng lực cốt lõi của hệ thống */}
        <div className="lg:col-span-7 glass-panel rounded-3xl p-7 sm:p-9 flex flex-col justify-between gap-8">
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#3B82F6] to-[#22D3EE] flex items-center justify-center text-white shadow-lg shadow-blue-500/25">
                  <Camera className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-lg font-extrabold tracking-tight font-display">
                    FocusChange AI
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    Computer Vision · MediaPipe · Cloud Storage
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={toggleThemePreview}
                aria-label="Toggle theme"
                className="w-10 h-10 rounded-xl glass-subtle flex items-center justify-center text-slate-600 dark:text-slate-300 hover:border-blue-500/40 transition-colors cursor-pointer"
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>

            <div className="space-y-3 pt-2">
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight text-slate-900 dark:text-white">
                Phân tích mức độ tập trung & thói quen học tập thời gian thực
              </h1>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                Hệ thống đo sinh trắc mắt, khẩu hình, hướng nhìn và tư thế đầu trực tiếp trên trình duyệt — đồng bộ riêng tư về kho Cloud Firestore theo từng tài khoản và hỗ trợ cộng tác Giáo viên qua Gmail.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-2 border-t border-slate-200/70 dark:border-white/10">
            <div className="glass-subtle rounded-2xl p-4 space-y-2">
              <Activity className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
              <div className="text-xs font-bold">Chỉ số SEI & 478 điểm mặt</div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                EAR, MAR, Gaze, PERCLOS, cúi đầu &gt;3 phút và nhận diện vật gây xao nhãng YOLO.
              </p>
            </div>
            <div className="glass-subtle rounded-2xl p-4 space-y-2">
              <Database className="w-4 h-4 text-violet-600 dark:text-violet-400" />
              <div className="text-xs font-bold">Storage tách biệt & Chia sẻ</div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Khởi đầu trống (0 hồ sơ), lưu thói quen từng người và mời Giáo viên qua Gmail.
              </p>
            </div>
            <div className="glass-subtle rounded-2xl p-4 space-y-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <div className="text-xs font-bold">Xử lý cục bộ bảo mật</div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Video webcam không rời khỏi thiết bị; chỉ số liệu phân tích được mã hóa đồng bộ.
              </p>
            </div>
          </div>
        </div>

        {/* PHẦN 3: Cột phải chứa cổng đăng nhập Google và nút chia sẻ QR */}
        <div className="lg:col-span-5 glass-panel rounded-3xl p-7 sm:p-9 flex flex-col justify-between gap-6">
          <div className="space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-cyan-400">
              Cổng đăng nhập bảo mật
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              Mở không gian làm việc
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Đăng nhập bằng Google để mở kho Storage riêng hoặc truy cập các kho dữ liệu chung mà bạn được mời với vai trò Giáo viên.
            </p>
          </div>

          <div className="space-y-4">
            {authError && (
              <div className="rounded-2xl px-4 py-3 text-xs sm:text-sm bg-rose-500/12 border border-rose-500/35 text-rose-700 dark:text-rose-200 leading-relaxed">
                {authError}
              </div>
            )}

            <GlassButton
              variant="primary"
              disabled={signingIn || loadingAuth}
              onClick={handleClick}
              className="w-full min-h-[52px] px-5 py-3 rounded-2xl text-sm sm:text-base font-semibold"
            >
              <LogIn className="w-5 h-5" />
              <span>
                {signingIn || loadingAuth
                  ? 'Đang mở đăng nhập Google...'
                  : 'Đăng nhập bằng Google'}
              </span>
            </GlassButton>

            <GlassButton
              onClick={onOpenShare}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-medium"
            >
              <QrCode className="w-4 h-4" />
              <span>Lấy đường link truy cập & Mã QR</span>
            </GlassButton>
          </div>

          <div className="pt-4 border-t border-slate-200/70 dark:border-white/10 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
            <span>Firebase Auth · Cloud Firestore</span>
            <span className="font-mono">v2.5 AI HUD</span>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
