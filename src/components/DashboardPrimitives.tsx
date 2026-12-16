/**
 * TỆP: src/components/DashboardPrimitives.tsx
 * VAI TRÒ: Bộ thành phần UI dùng chung cho toàn bộ bảng điều khiển (KPI, tiêu đề mục, trạng thái đồng bộ, thông báo, modal và skeleton).
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Bảng tông màu & thẻ chỉ số KpiCard
 *   - PHẦN 2: Tiêu đề SectionHeader & khung trống EmptyState
 *   - PHẦN 3: Huy hiệu đồng bộ OnlineSyncBadge & thanh thông báo StatusToastBanner
 *   - PHẦN 4: Vỏ hộp thoại ModalShell & khung chờ tải SkeletonView
 */
import type { ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  WifiOff,
  X,
  type LucideIcon,
} from 'lucide-react';
import { GlassCard } from './GlassTouch';

// PHẦN 1: Bảng tông màu & thẻ chỉ số KpiCard
export type KpiTone = 'primary' | 'cyan' | 'purple' | 'success' | 'warning' | 'danger' | 'neutral';

const TONE_ACCENTS: Record<KpiTone, { iconBg: string; iconText: string; valueText: string }> = {
  primary: {
    iconBg: 'bg-blue-500/12 border border-blue-500/20',
    iconText: 'text-blue-600 dark:text-blue-400',
    valueText: 'text-slate-900 dark:text-white',
  },
  cyan: {
    iconBg: 'bg-cyan-500/12 border border-cyan-500/20',
    iconText: 'text-cyan-600 dark:text-cyan-400',
    valueText: 'text-cyan-700 dark:text-cyan-300',
  },
  purple: {
    iconBg: 'bg-violet-500/12 border border-violet-500/20',
    iconText: 'text-violet-600 dark:text-violet-400',
    valueText: 'text-slate-900 dark:text-white',
  },
  success: {
    iconBg: 'bg-emerald-500/12 border border-emerald-500/20',
    iconText: 'text-emerald-600 dark:text-emerald-400',
    valueText: 'text-emerald-600 dark:text-emerald-400',
  },
  warning: {
    iconBg: 'bg-amber-500/12 border border-amber-500/20',
    iconText: 'text-amber-600 dark:text-amber-400',
    valueText: 'text-amber-600 dark:text-amber-400',
  },
  danger: {
    iconBg: 'bg-rose-500/12 border border-rose-500/20',
    iconText: 'text-rose-600 dark:text-rose-400',
    valueText: 'text-rose-600 dark:text-rose-400',
  },
  neutral: {
    iconBg: 'bg-slate-500/10 border border-slate-500/15',
    iconText: 'text-slate-600 dark:text-slate-300',
    valueText: 'text-slate-900 dark:text-white',
  },
};

export function KpiCard({
  label,
  value,
  meta,
  icon: Icon,
  tone = 'primary',
  index = 0,
  onClick,
}: {
  label: string;
  value: string | number;
  meta: string;
  icon: LucideIcon;
  tone?: KpiTone;
  index?: number;
  onClick?: () => void;
}) {
  const reduced = useReducedMotion();
  const styles = TONE_ACCENTS[tone];

  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, delay: Math.min(0.24, index * 0.04) }}
      whileHover={reduced || !onClick ? undefined : { y: -2 }}
      className="h-full"
    >
      <GlassCard
        interactive={Boolean(onClick)}
        onClick={onClick}
        className={`rounded-2xl p-4 sm:p-5 h-full flex flex-col justify-between gap-3 ${
          onClick ? 'cursor-pointer' : ''
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 leading-snug">
            {label}
          </span>
          <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${styles.iconBg}`}>
            <Icon className={`w-4 h-4 ${styles.iconText}`} />
          </div>
        </div>
        <div>
          <div className={`text-2xl sm:text-3xl font-bold font-mono tabular-nums tracking-tight ${styles.valueText}`}>
            {value}
          </div>
          <p className="mt-1 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
            {meta}
          </p>
        </div>
      </GlassCard>
    </motion.div>
  );
}

// PHẦN 2: Tiêu đề SectionHeader & khung trống EmptyState
export function SectionHeader({
  eyebrow,
  title,
  subtitle,
  icon: Icon,
  actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  actions?: ReactNode;
}) {
  return (
    <GlassCard interactive={false} className="rounded-2xl sm:rounded-3xl p-5 sm:p-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          {eyebrow && (
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-blue-600 dark:text-cyan-400">
              {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
              <span className="truncate">{eyebrow}</span>
            </div>
          )}
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            {!eyebrow && Icon && <Icon className="w-5 h-5 text-blue-600 dark:text-cyan-400 shrink-0" />}
            <span className="truncate">{title}</span>
          </h1>
          {subtitle && (
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-3xl leading-relaxed">
              {subtitle}
            </p>
          )}
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>
        )}
      </div>
    </GlassCard>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="py-10 px-4 text-center flex flex-col items-center justify-center space-y-3">
      <div className="w-11 h-11 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-600 dark:text-cyan-400">
        <Icon className="w-5 h-5" />
      </div>
      <div className="space-y-1 max-w-md">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{description}</p>
      </div>
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}

// PHẦN 3: Huy hiệu đồng bộ OnlineSyncBadge & thanh thông báo StatusToastBanner
export function OnlineSyncBadge({
  online,
  snapshotsSynced,
  syncing,
  onSync,
  lang,
}: {
  online: boolean;
  snapshotsSynced: boolean;
  syncing: boolean;
  onSync: () => void;
  lang: 'vi' | 'en';
}) {
  const statusLabel = !online
    ? lang === 'en'
      ? 'Offline Cache'
      : 'Đang mất mạng'
    : syncing || !snapshotsSynced
      ? lang === 'en'
        ? 'Syncing...'
        : 'Đang đồng bộ'
      : lang === 'en'
        ? 'Cloud OK'
        : 'Cloud OK';

  return (
    <button
      type="button"
      onClick={onSync}
      disabled={syncing || !online}
      title={
        !online
          ? lang === 'en'
            ? 'Working offline with local IndexedDB cache; changes will sync once back online.'
            : 'Đang lưu tạm vào bộ nhớ cục bộ; tự đồng bộ khi có mạng.'
          : lang === 'en'
            ? 'Sync Cloud Storage'
            : 'Đồng bộ Cloud Storage'
      }
      aria-label={statusLabel}
      className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl glass-subtle text-xs font-medium transition-colors cursor-pointer ${
        !online
          ? 'text-amber-700 dark:text-amber-300 border-amber-400/50'
          : 'text-slate-600 dark:text-slate-300 hover:border-blue-500/35'
      }`}
    >
      {!online ? (
        <WifiOff className="w-3.5 h-3.5 text-amber-500 shrink-0" />
      ) : (
        <RefreshCw
          className={`w-3.5 h-3.5 shrink-0 ${
            syncing || !snapshotsSynced ? 'text-blue-500 animate-spin' : 'text-emerald-500'
          }`}
        />
      )}
      <span className="hidden xl:inline tabular-nums">{statusLabel}</span>
    </button>
  );
}

export interface UiToastNotice {
  id: number;
  tone: 'success' | 'error' | 'info';
  message: string;
}

export function StatusToastBanner({
  notice,
  onDismiss,
}: {
  notice: UiToastNotice | null;
  onDismiss: () => void;
}) {
  const reduced = useReducedMotion();

  return (
    <AnimatePresence>
      {notice && (
        <motion.div
          key={notice.id}
          initial={reduced ? false : { opacity: 0, y: 18, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduced ? undefined : { opacity: 0, y: 14, scale: 0.97 }}
          transition={{ duration: 0.18 }}
          className={`fixed bottom-20 lg:bottom-5 right-4 left-4 sm:left-auto sm:max-w-sm z-50 glass-panel rounded-2xl px-4 py-3 shadow-xl no-print border ${
            notice.tone === 'error'
              ? 'border-rose-400/70 bg-rose-50/95 dark:bg-rose-950/90'
              : notice.tone === 'success'
                ? 'border-emerald-400/70 bg-emerald-50/95 dark:bg-emerald-950/90'
                : 'border-blue-400/60'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {notice.tone === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            )}
            <p className="flex-1 text-xs font-medium text-slate-900 dark:text-slate-100 leading-snug">
              {notice.message}
            </p>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Close notification"
              className="p-0.5 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// PHẦN 4: Vỏ hộp thoại ModalShell & khung chờ tải SkeletonView
export function ModalShell({
  open,
  onClose,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  maxWidth?: string;
}) {
  const reduced = useReducedMotion();

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={reduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reduced ? undefined : { opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm no-print"
          onClick={onClose}
        >
          <motion.div
            initial={reduced ? false : { opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? undefined : { opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className={`glass-panel w-full ${maxWidth} rounded-3xl p-6 space-y-5`}
            onClick={(e) => e.stopPropagation()}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function SkeletonView({ label }: { label?: string }) {
  return (
    <div className="space-y-5 animate-pulse">
      <div className="glass-panel rounded-3xl p-6 space-y-3">
        <div className="h-3 w-32 rounded-md bg-slate-300/60 dark:bg-slate-700/60" />
        <div className="h-7 w-64 rounded-lg bg-slate-300/70 dark:bg-slate-700/70" />
        <div className="h-4 w-96 max-w-full rounded-md bg-slate-200/70 dark:bg-slate-800/70" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="glass-panel rounded-2xl p-5 space-y-3">
            <div className="h-3 w-24 rounded bg-slate-300/60 dark:bg-slate-700/60" />
            <div className="h-8 w-16 rounded-lg bg-slate-300/70 dark:bg-slate-700/70" />
            <div className="h-3 w-32 rounded bg-slate-200/60 dark:bg-slate-800/60" />
          </div>
        ))}
      </div>
      {label && (
        <div className="text-center text-xs font-medium text-slate-500 dark:text-slate-400">
          {label}
        </div>
      )}
    </div>
  );
}

