/**
 * TỆP: src/components/OverviewView.tsx
 * VAI TRÒ: Màn hình Tổng quan hiển thị KPI chính, biểu đồ xu hướng SEI và lối tắt thao tác nhanh.
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Khai báo Props & tính toán số liệu tổng hợp tức thì
 *   - PHẦN 2: Phần đầu trang & thẻ thêm nhanh hồ sơ khi Storage còn trống
 *   - PHẦN 3: Dải 4 thẻ KPI chính
 *   - PHẦN 4: Biểu đồ xu hướng SEI & cột trạng thái Camera / Đồng bộ Cloud
 *   - PHẦN 5: Danh sách cảnh báo mốc 5-lần và nhật ký hoạt động gần đây
 */
import { useState } from 'react';
import {
  Activity,
  Bell,
  Camera,
  Cloud,
  Database,
  Phone,
  Play,
  Plus,
  Share2,
  UserPlus,
  Users,
} from 'lucide-react';
import type { StorageSnapshot } from '../types';
import { tr } from '../lib/i18n';
import {
  isValidPhoneNumberInput,
  PHONE_NUMBER_MAX_LENGTH,
  sanitizePhoneNumber,
} from '../lib/storageClient';
import { GlassButton, GlassCard } from './GlassTouch';
import { EmptyState, KpiCard, SectionHeader } from './DashboardPrimitives';

// PHẦN 1: Khai báo Props & tính toán số liệu tổng hợp tức thì
interface OverviewViewProps {
  storage: StorageSnapshot;
  cameraRunning: boolean;
  liveSei: number | null;
  userDisplayName: string;
  onNavigate: (
    tab: 'overview' | 'camera' | 'storage' | 'students' | 'analysis' | 'alerts' | 'reports' | 'settings'
  ) => void;
  onOpenShare: () => void;
  onAddStudent: (name: string, phoneNumber?: string) => Promise<void>;
}

export function OverviewView({
  storage,
  cameraRunning,
  liveSei,
  userDisplayName,
  onNavigate,
  onOpenShare,
  onAddStudent,
}: OverviewViewProps) {
  const lang = storage.settings.lang;
  const [quickName, setQuickName] = useState('');
  const [quickPhone, setQuickPhone] = useState('');
  const [quickError, setQuickError] = useState('');
  const [saving, setSaving] = useState(false);

  const avgSei = storage.students.length
    ? Math.round(
        storage.students.reduce((acc, s) => acc + (s.stats.avgSei || 0), 0) /
          Math.max(1, storage.students.filter((s) => s.stats.sessions > 0).length || 1)
      )
    : 0;
  const unseenAlerts = storage.alerts.filter((a) => !a.seen).length;
  const consentedCount = storage.students.filter((s) => s.consent.granted).length;
  const baselineReadyCount = storage.students.filter((s) => s.habitBaseline.ready).length;
  const totalBytes = new Blob([JSON.stringify(storage)]).size;
  const totalKb = (totalBytes / 1024).toFixed(1);

  const trendSessions = storage.sessions
    .slice()
    .sort((a, b) => new Date(a.endedAt).getTime() - new Date(b.endedAt).getTime())
    .slice(-14);

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickName.trim() || saving) return;
    if (!isValidPhoneNumberInput(quickPhone)) {
      setQuickError(
        tr(
          lang,
          'Số điện thoại chỉ gồm chữ số, khoảng trắng, dấu +, (), -, . (tối đa 24 ký tự).',
          'Phone number may contain digits, spaces, +, (), -, . (max 24 chars).'
        )
      );
      return;
    }
    setQuickError('');
    setSaving(true);
    try {
      await onAddStudent(quickName.trim(), sanitizePhoneNumber(quickPhone));
      setQuickName('');
      setQuickPhone('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* PHẦN 2: Tiêu đề bảng điều khiển & lối tắt thao tác nhanh */}
      <SectionHeader
        eyebrow={`${userDisplayName} · ${storage.settings.className}`}
        title={tr(lang, 'Trung tâm Phân tích Tập trung FocusChange AI', 'FocusChange AI Analytics Overview')}
        subtitle={tr(
          lang,
          'Kho dữ liệu khởi đầu trống hoàn toàn (0 người). Thêm tên người cần theo dõi, bật camera để học thói quen 1-1 và đồng bộ toàn bộ lên Cloud Storage.',
          'Starts completely empty (0 profiles). Add profiles, turn on camera for 1-to-1 habit tracking, and sync automatically to Cloud Storage.'
        )}
        actions={
          <>
            <GlassButton
              variant="primary"
              onClick={() => onNavigate('camera')}
              className="min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap"
            >
              <Play className="w-4 h-4" />
              <span>{cameraRunning ? tr(lang, 'Quay lại Camera đang đo', 'Open Live Camera') : tr(lang, 'Bật camera', 'Start Camera')}</span>
            </GlassButton>
            <GlassButton
              onClick={() => onNavigate('storage')}
              className="min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap"
            >
              <Database className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
              <span>Storage</span>
            </GlassButton>
            <GlassButton
              onClick={onOpenShare}
              className="min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap"
            >
              <Share2 className="w-4 h-4" />
              <span>{tr(lang, 'Link & QR', 'Link & QR')}</span>
            </GlassButton>
          </>
        }
      />

      {/* Mục 2.1: Thẻ thêm nhanh hồ sơ đầu tiên khi kho lưu trữ còn trống */}
      {storage.students.length === 0 && (
        <GlassCard interactive={false} className="rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-500/12 border border-blue-500/20 text-blue-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold">
                {tr(lang, 'Thêm người đầu tiên vào Storage của bạn', 'Add the first person to your Storage')}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-0.5">
                {tr(
                  lang,
                  'Nhập tên để tạo hồ sơ lưu trữ độc lập về thói quen tập trung, vector nhận diện khuôn mặt và thông báo 5 lần mất tập trung.',
                  'Enter a name to initialize an isolated profile for personal habit baselines, face signatures, and 5-episode alerts.'
                )}
              </p>
            </div>
          </div>

          <form onSubmit={handleQuickAdd} className="space-y-2">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={quickName}
                onChange={(e) => setQuickName(e.target.value)}
                placeholder={tr(lang, 'Ví dụ: Nguyễn Minh Anh hoặc Học viên A...', 'e.g. Alex Morgan or Student A...')}
                maxLength={64}
                className="glass-input flex-1 rounded-xl px-4 py-2.5 text-sm min-h-[44px]"
              />
              <div className="relative sm:w-64">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  value={quickPhone}
                  onChange={(e) => {
                    setQuickPhone(e.target.value);
                    if (quickError) setQuickError('');
                  }}
                  placeholder={tr(lang, 'Số điện thoại (tùy chọn)', 'Phone number (optional)')}
                  maxLength={PHONE_NUMBER_MAX_LENGTH}
                  className="glass-input w-full rounded-xl pl-10 pr-3.5 py-2.5 text-sm min-h-[44px] font-mono"
                />
              </div>
              <GlassButton
                type="submit"
                variant="primary"
                disabled={saving || !quickName.trim()}
                className="min-h-[44px] px-5 py-2 rounded-xl text-sm font-semibold whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>{saving ? tr(lang, 'Đang lưu...', 'Saving...') : tr(lang, 'Thêm vào Storage', 'Add to Storage')}</span>
              </GlassButton>
            </div>
            {quickError && (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{quickError}</p>
            )}
          </form>
        </GlassCard>
      )}

      {/* PHẦN 3: Dải 4 thẻ KPI tổng quan */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          index={0}
          icon={Users}
          tone="primary"
          label={tr(lang, 'Hồ sơ trong Storage', 'Stored Profiles')}
          value={storage.students.length}
          meta={`${consentedCount} ${tr(lang, 'đã đồng ý', 'consented')} · ${baselineReadyCount} ${tr(lang, 'đủ mốc', 'ready')}`}
          onClick={() => onNavigate('students')}
        />
        <KpiCard
          index={1}
          icon={Activity}
          tone={cameraRunning ? 'cyan' : 'purple'}
          label={tr(lang, 'Chỉ số tập trung SEI', 'Engagement SEI')}
          value={liveSei !== null ? liveSei : avgSei > 0 ? avgSei : '--'}
          meta={
            cameraRunning
              ? tr(lang, 'Đang đo trực tiếp từ Camera AI', 'Live streaming from Camera AI')
              : tr(lang, 'Trung bình toàn bộ các phiên', 'Average across saved sessions')
          }
          onClick={() => onNavigate('analysis')}
        />
        <KpiCard
          index={2}
          icon={Bell}
          tone={unseenAlerts > 0 ? 'danger' : 'warning'}
          label={tr(lang, 'Cảnh báo mốc 5-lần', '5-Episode Alerts')}
          value={storage.alerts.length}
          meta={`${unseenAlerts} ${tr(lang, 'chưa xem trong trung tâm', 'unseen notifications')}`}
          onClick={() => onNavigate('alerts')}
        />
        <KpiCard
          index={3}
          icon={Database}
          tone="success"
          label={tr(lang, 'Phiên đo Cloud', 'Cloud Sessions')}
          value={storage.sessions.length}
          meta={`${totalKb} KB · ${(storage.objects || []).length} ${tr(lang, 'vật thể YOLO', 'YOLO objects')}`}
          onClick={() => onNavigate('storage')}
        />
      </div>

      {/* PHẦN 4: Biểu đồ xu hướng SEI & cột trạng thái Camera / Đồng bộ Cloud */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Mục 4.1: Đồ thị xu hướng chỉ số tập trung SEI qua các phiên */}
        <GlassCard interactive={false} className="lg:col-span-8 rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/70 dark:border-white/10">
            <div>
              <h2 className="text-base sm:text-lg font-bold">
                {tr(lang, 'Xu hướng Tập trung SEI theo phiên đo', 'Engagement Trend Over Recent Sessions')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {tr(lang, 'Dữ liệu tổng hợp trực tiếp từ các phiên đã lưu trên Firestore', 'Computed directly from persisted Cloud Firestore sessions')}
              </p>
            </div>
            <GlassButton
              onClick={() => onNavigate('analysis')}
              className="min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold"
            >
              {tr(lang, 'Mở Trợ lý ảo thông minh', 'Smart Assistant')}
            </GlassButton>
          </div>

          {trendSessions.length > 0 ? (
            <div className="glass-subtle rounded-2xl p-4 space-y-3">
              <svg viewBox="0 0 560 190" className="w-full h-48 overflow-visible">
                <defs>
                  <linearGradient id="overviewSeiGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.34" />
                    <stop offset="100%" stopColor="#22D3EE" stopOpacity="0.02" />
                  </linearGradient>
                </defs>

                {[25, 50, 75, 100].map((v) => {
                  const y = 160 - (v / 100) * 140;
                  return (
                    <g key={v}>
                      <line x1="28" y1={y} x2="544" y2={y} stroke="currentColor" strokeOpacity="0.12" strokeDasharray="4 4" />
                      <text x="0" y={y + 4} fontSize="10" fill="currentColor" opacity="0.5" className="font-mono">
                        {v}
                      </text>
                    </g>
                  );
                })}

                {trendSessions.length >= 2 && (
                  <polygon
                    fill="url(#overviewSeiGrad)"
                    points={[
                      '36,160',
                      ...trendSessions.map((s, idx) => {
                        const x = 36 + (idx / Math.max(1, trendSessions.length - 1)) * 500;
                        const y = 160 - (Math.max(0, Math.min(100, s.avgSei)) / 100) * 140;
                        return `${x.toFixed(1)},${y.toFixed(1)}`;
                      }),
                      '536,160',
                    ].join(' ')}
                  />
                )}

                {trendSessions.length >= 2 && (
                  <polyline
                    fill="none"
                    stroke="#3B82F6"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={trendSessions
                      .map((s, idx) => {
                        const x = 36 + (idx / Math.max(1, trendSessions.length - 1)) * 500;
                        const y = 160 - (Math.max(0, Math.min(100, s.avgSei)) / 100) * 140;
                        return `${x.toFixed(1)},${y.toFixed(1)}`;
                      })
                      .join(' ')}
                  />
                )}

                {trendSessions.map((s, idx) => {
                  const x =
                    trendSessions.length === 1
                      ? 286
                      : 36 + (idx / Math.max(1, trendSessions.length - 1)) * 500;
                  const y = 160 - (Math.max(0, Math.min(100, s.avgSei)) / 100) * 140;
                  const color = s.avgSei >= 75 ? '#10B981' : s.avgSei >= 58 ? '#F59E0B' : '#EF4444';
                  return (
                    <g key={s.id}>
                      <circle cx={x} cy={y} r="5" fill={color} stroke="#ffffff" strokeWidth="1.5" />
                      {(trendSessions.length <= 8 || idx === 0 || idx === trendSessions.length - 1 || idx % Math.ceil(trendSessions.length / 5) === 0) && (
                        <>
                          <text x={x} y={y - 10} textAnchor="middle" fontSize="10" fill="currentColor" className="font-mono font-bold">
                            {s.avgSei}
                          </text>
                          <text x={x} y="180" textAnchor="middle" fontSize="9" fill="currentColor" opacity="0.65">
                            {new Date(s.endedAt).toLocaleDateString(lang === 'en' ? 'en-US' : 'vi-VN', {
                              day: '2-digit',
                              month: '2-digit',
                            })}
                          </text>
                        </>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          ) : (
            <EmptyState
              icon={Activity}
              title={tr(lang, 'Chưa có phiên đo nào trong Storage', 'No sessions recorded yet')}
              description={tr(
                lang,
                'Mở Camera AI hoặc chế độ Mô phỏng, chạy đo và bấm "Lưu mốc ngay" hoặc "Dừng & Lưu" để hiển thị đồ thị tập trung thực tế.',
                'Open Camera AI or Simulation, measure focus, and click Save Snapshot or Stop & Save to chart real engagement trends.'
              )}
              action={
                <GlassButton
                  variant="primary"
                  onClick={() => onNavigate('camera')}
                  className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold"
                >
                  <Camera className="w-4 h-4" />
                  <span>{tr(lang, 'Bắt đầu đo ngay', 'Start Measuring')}</span>
                </GlassButton>
              }
            />
          )}
        </GlassCard>

        {/* Mục 4.2: Cột trạng thái Camera AI và đồng bộ Cloud Storage */}
        <div className="lg:col-span-4 space-y-5">
          <GlassCard interactive={false} className="rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-sm sm:text-base">
                <Camera className="w-4 h-4 text-cyan-500" />
                <span>{tr(lang, 'Trạng thái Camera', 'Camera Status')}</span>
              </div>
              <span
                className={`text-xs font-mono font-bold inline-flex items-center gap-1.5 ${
                  cameraRunning ? 'text-emerald-500' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {cameraRunning && <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />}
                {cameraRunning ? 'LIVE' : tr(lang, 'CHỜ', 'STANDBY')}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="glass-subtle rounded-xl p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{tr(lang, 'Bộ xử lý', 'Engine')}</div>
                <div className="mt-1 font-mono font-bold">{storage.settings.camera.delegate} · MediaPipe</div>
              </div>
              <div className="glass-subtle rounded-xl p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{tr(lang, 'Độ phân giải', 'Resolution')}</div>
                <div className="mt-1 font-mono font-bold">
                  {storage.settings.camera.resolution === 'auto' ? 'Auto 640p' : `${storage.settings.camera.resolution}p`}
                </div>
              </div>
              <div className="glass-subtle rounded-xl p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{tr(lang, 'Tối đa khuôn mặt', 'Max Faces')}</div>
                <div className="mt-1 font-mono font-bold">{storage.settings.camera.maxFaces} (1-1 Lock)</div>
              </div>
              <div className="glass-subtle rounded-xl p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">SEI Live</div>
                <div className="mt-1 font-mono font-bold">{liveSei !== null ? `${liveSei}/100` : '--'}</div>
              </div>
            </div>

            <GlassButton
              variant={cameraRunning ? 'cyan' : 'primary'}
              onClick={() => onNavigate('camera')}
              className="w-full min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{cameraRunning ? tr(lang, 'Xem màn hình Camera', 'View Live Feed') : tr(lang, 'Bật camera', 'Start Camera')}</span>
            </GlassButton>
          </GlassCard>

          <GlassCard interactive={false} className="rounded-3xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-sm sm:text-base">
                <Cloud className="w-4 h-4 text-emerald-500" />
                <span>{tr(lang, 'Đồng bộ Cloud Storage', 'Storage Sync')}</span>
              </div>
              <span className="text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                Firestore Live
              </span>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5">
              <div className="flex justify-between">
                <span>{tr(lang, 'Dung lượng snapshot', 'Snapshot footprint')}</span>
                <span className="font-mono font-semibold">{totalKb} KB</span>
              </div>
              <div className="flex justify-between">
                <span>{tr(lang, 'Báo cáo Bot tự động', 'Auto Bot reports')}</span>
                <span className="font-mono font-semibold">{storage.analyses.length}</span>
              </div>
              <div className="flex justify-between">
                <span>{tr(lang, 'Cập nhật gần nhất', 'Last updated')}</span>
                <span className="font-mono text-[11px]">
                  {new Date(storage.updatedAt).toLocaleTimeString(lang === 'en' ? 'en-US' : 'vi-VN', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            </div>
          </GlassCard>
        </div>
      </div>

      {/* PHẦN 5: Cảnh báo mất tập trung và nhật ký hoạt động gần đây */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GlassCard interactive={false} className="rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base sm:text-lg font-bold">
              {tr(lang, 'Cảnh báo mất tập trung gần đây', 'Recent Distraction Alerts')}
            </h2>
            <GlassButton
              onClick={() => onNavigate('alerts')}
              className="min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-medium"
            >
              {tr(lang, 'Tất cả', 'View all')}
            </GlassButton>
          </div>
          {storage.alerts.length > 0 ? (
            <div className="divide-y divide-slate-200/70 dark:divide-white/10">
              {storage.alerts.slice(0, 5).map((a) => (
                <div key={a.id} className="py-3 flex items-start justify-between gap-3 text-xs sm:text-sm">
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-semibold text-slate-900 dark:text-white truncate">
                      {a.studentName} · #{a.episodeMilestone}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{a.message}</p>
                  </div>
                  <div className="text-right shrink-0 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    <div>SEI {a.sei}</div>
                    <div>
                      {new Date(a.timestamp).toLocaleTimeString(lang === 'en' ? 'en-US' : 'vi-VN', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 py-4">
              {tr(lang, 'Chưa có thông báo mốc 5 lần nào.', 'No 5-episode alerts logged yet.')}
            </p>
          )}
        </GlassCard>

        <GlassCard interactive={false} className="rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base sm:text-lg font-bold">
              {tr(lang, 'Nhật ký hoạt động Storage', 'Recent Activity')}
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {storage.activity.length} {tr(lang, 'mục', 'logs')}
            </span>
          </div>
          {storage.activity.length > 0 ? (
            <div className="divide-y divide-slate-200/70 dark:divide-white/10">
              {storage.activity.slice(0, 5).map((item) => (
                <div key={item.id} className="py-3 flex items-center justify-between gap-4 text-xs sm:text-sm">
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-900 dark:text-white">{item.actor}</span>
                    <span className="text-slate-500 dark:text-slate-400"> — {item.action}</span>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">{item.detail}</p>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
                    {new Date(item.timestamp).toLocaleTimeString(lang === 'en' ? 'en-US' : 'vi-VN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 py-4">
              {tr(lang, 'Chưa có hoạt động nào. Thêm hồ sơ hoặc mở Camera để bắt đầu.', 'No activity yet. Add a profile or launch Camera to begin.')}
            </p>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
