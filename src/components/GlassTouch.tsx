/**
 * TỆP: src/components/GlassTouch.tsx
 * VAI TRÒ: Cung cấp nút bấm GlassButton (có hiệu ứng gợn sóng khi chạm) và khung GlassCard.
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Kiểu dữ liệu và bảng màu cho từng biến thể nút
 *   - PHẦN 2: Thành phần nút GlassButton với hiệu ứng ripple
 *   - PHẦN 3: Thành phần khung GlassCard
 */
import { useState, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from 'react';

// PHẦN 1: Kiểu dữ liệu và bảng màu cho từng biến thể nút
interface Ripple {
  id: number;
  x: number;
  y: number;
  size: number;
}

export type GlassButtonVariant =
  | 'subtle'
  | 'primary'
  | 'indigo'
  | 'cyan'
  | 'emerald'
  | 'danger';

interface GlassButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  variant?: GlassButtonVariant;
}

const VARIANT_CLASSES: Record<GlassButtonVariant, string> = {
  subtle:
    'glass-subtle text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800/75 hover:border-blue-500/30',
  primary:
    'bg-[#3B82F6] hover:bg-[#2563EB] text-white border border-blue-400/40 shadow-md shadow-blue-500/20',
  indigo:
    'bg-[#8B5CF6] hover:bg-[#7C3AED] text-white border border-violet-400/40 shadow-md shadow-violet-500/20',
  cyan:
    'bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-700 dark:text-cyan-300 border border-cyan-500/35',
  emerald:
    'bg-[#10B981] hover:bg-[#059669] text-white border border-emerald-400/40 shadow-md shadow-emerald-500/20',
  danger:
    'bg-[#EF4444] hover:bg-[#DC2626] text-white border border-rose-400/40 shadow-md shadow-rose-500/20',
};

// PHẦN 2: Thành phần nút GlassButton với hiệu ứng ripple
export function GlassButton({
  children,
  onClick,
  onMouseDown,
  type = 'button',
  variant = 'subtle',
  disabled = false,
  className = '',
  title,
  'aria-label': ariaLabel,
  ...rest
}: GlassButtonProps) {
  const [ripples, setRipples] = useState<Ripple[]>([]);

  // Tính tọa độ tâm gợn sóng tại vị trí con trỏ và tự dọn sau 520ms
  const handleMouseDown = (e: MouseEvent<HTMLButtonElement>) => {
    onMouseDown?.(e);
    if (disabled) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 1.4;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const id = Date.now() + Math.random();
    setRipples((prev) => [...prev.slice(-3), { id, x, y, size }]);
    window.setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id));
    }, 520);
  };

  return (
    <button
      {...rest}
      type={type}
      disabled={disabled}
      title={title}
      aria-label={ariaLabel}
      onMouseDown={handleMouseDown}
      onClick={onClick}
      className={`glass-interactive inline-flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT_CLASSES[variant]} ${className}`}
    >
      {ripples.map((r) => (
        <span
          key={r.id}
          className="touch-ripple-wave"
          style={{
            left: r.x,
            top: r.y,
            width: r.size,
            height: r.size,
          }}
        />
      ))}
      <span className="relative z-10 inline-flex items-center justify-center gap-2 w-full">
        {children}
      </span>
    </button>
  );
}

// PHẦN 3: Thành phần khung GlassCard
interface GlassCardProps {
  children: ReactNode;
  className?: string;
  interactive?: boolean;
  onClick?: () => void;
}

export function GlassCard({
  children,
  className = '',
  interactive = true,
  onClick,
}: GlassCardProps) {
  return (
    <div
      onClick={onClick}
      className={`glass-panel ${interactive ? 'glass-interactive' : ''} ${className}`}
    >
      {children}
    </div>
  );
}
