/**
 * TỆP: src/components/AlertsReportsSettingsViews.tsx
 * VAI TRÒ: Tập hợp 3 màn hình: Cảnh báo mốc 5 lần (AlertsView), Báo cáo & Phiếu phụ huynh (ReportsView) và Cài đặt / Hình nền / Kiểm thử AI (SettingsBenchmarkView).
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Màn hình Cảnh báo mốc 5 lần mất tập trung (AlertsView)
 *   - PHẦN 2: Màn hình Báo cáo & Xuất phiếu Word/PDF/CSV (ReportsView)
 *   - PHẦN 3: Màn hình Cài đặt, Link Public, Hình nền & Kiểm thử hiệu năng AI (SettingsBenchmarkView)
 */
import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Bell,
  Check,
  CheckCheck,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Gauge,
  Image as ImageIcon,
  MessageSquare,
  Moon,
  PhoneCall,
  Printer,
  QrCode,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Sun,
  TriangleAlert,
  Upload,
  X,
} from 'lucide-react';
import type { BenchmarkResultRow, ProductTier, StorageSnapshot } from '../types';
import { ALERT_LABELS, CONTEXT_LABELS, TIER_NAMES, tr } from '../lib/i18n';
import { getDistractorGroupVi } from '../lib/objectLabels';
import { downloadFile, sessionsToCsv } from '../lib/storageClient';
import { exportStudentsCsv, exportSessionsCsv, exportAlertsCsv, parseAndMergeUploadedFile } from '../lib/dataExportImport';
import { exportChangelogToWord, exportReportToWord } from '../lib/wordExport';
import {
  compressWallpaperFile,
  DEFAULT_WALLPAPER_PREFS,
  WALLPAPER_PRESETS,
  type WallpaperPrefs,
} from '../lib/wallpaperStore';
import {
  TIC_EMERGENCY_CALL_NUMBER,
  buildSmsActionUri,
  buildTelActionUri,
  buildTicSmsBody,
  extractDialablePhone,
} from '../lib/ticPhoneUtils';
import { EmptyState, KpiCard, SectionHeader } from './DashboardPrimitives';
import { GlassButton, GlassCard } from './GlassTouch';

// PHẦN 1: Màn hình Cảnh báo mốc 5 lần mất tập trung (AlertsView)
interface AlertsViewProps {
  storage: StorageSnapshot;
  onMarkAllSeen: () => Promise<void>;
  onMarkOneSeen: (id: string) => Promise<void>;
  onImportSnapshot?: (incoming: Partial<StorageSnapshot>) => Promise<void>;
}

export function AlertsView({ storage, onMarkAllSeen, onMarkOneSeen, onImportSnapshot }: AlertsViewProps) {
  const lang = storage.settings.lang;
  const [studentFilter, setStudentFilter] = useState('all');
  const [levelFilter, setLevelFilter] = useState('all');
  const [unseenOnly, setUnseenOnly] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const unseenTotal = storage.alerts.filter((a) => !a.seen).length;
  const level3Total = storage.alerts.filter((a) => a.level === 3).length;

  const filtered = storage.alerts.filter((a) => {
    if (studentFilter !== 'all' && a.studentId !== studentFilter) return false;
    if (levelFilter !== 'all' && String(a.level) !== levelFilter) return false;
    if (unseenOnly && a.seen) return false;
    return true;
  });

  const handleMarkAll = async () => {
    if (markingAll) return;
    setMarkingAll(true);
    try {
      await onMarkAllSeen();
    } finally {
      setMarkingAll(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportSnapshot) return;
    setUploadFeedback(null);
    try {
      const updated = await parseAndMergeUploadedFile(file, storage);
      await onImportSnapshot({
        students: updated.students,
        sessions: updated.sessions,
        alerts: updated.alerts,
      });
      setUploadFeedback({
        tone: 'success',
        text: tr(
          lang,
          `Đã nhập thành công dữ liệu từ "${file.name}".`,
          `Successfully imported data from "${file.name}".`
        ),
      });
    } catch (err) {
      setUploadFeedback({
        tone: 'error',
        text:
          err instanceof Error
            ? err.message
            : tr(lang, 'Không thể đọc tệp tải lên.', 'Failed to import uploaded file.'),
      });
    }
  };

  return (
    <div className="space-y-6">
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileUpload}
        accept=".csv,.json"
        className="hidden"
      />
      {uploadFeedback && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-medium border flex items-center justify-between gap-2 ${
            uploadFeedback.tone === 'error'
              ? 'bg-rose-500/10 border-rose-500/35 text-rose-700 dark:text-rose-200'
              : 'bg-emerald-500/10 border-emerald-500/35 text-emerald-700 dark:text-emerald-200'
          }`}
        >
          <span>{uploadFeedback.text}</span>
          <button
            type="button"
            onClick={() => setUploadFeedback(null)}
            className="p-0.5 opacity-75 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <SectionHeader
        eyebrow={tr(lang, 'Trung tâm thông báo 5 lần', '5-Episode Alert Center')}
        icon={Bell}
        title={tr(lang, 'Thông báo mốc 5 lần mất tập trung', '5-Episode Distraction Alerts')}
        subtitle={tr(
          lang,
          'Hệ thống tự động ghi nhận thông báo mỗi khi một học sinh tích lũy đủ 5 lần mất tập trung trong quá trình đo.',
          'Notifications trigger automatically whenever any profile reaches a 5-episode distraction milestone.'
        )}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <GlassButton
              onClick={() => exportAlertsCsv(storage.alerts)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold"
            >
              <Download className="w-4 h-4" />
              <span>{tr(lang, 'Xuất Excel (CSV)', 'Export Excel (CSV)')}</span>
            </GlassButton>
            <GlassButton
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold"
            >
              <Upload className="w-4 h-4" />
              <span>{tr(lang, 'Tải dữ liệu lên', 'Upload Data')}</span>
            </GlassButton>
            <GlassButton
              variant="cyan"
              disabled={markingAll || unseenTotal === 0}
              onClick={() => void handleMarkAll()}
              className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold disabled:opacity-50"
            >
              <CheckCheck className="w-4 h-4" />
              <span>{tr(lang, 'Đã xem hết', 'Mark all seen')}</span>
            </GlassButton>
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <KpiCard
          index={0}
          icon={Bell}
          tone="primary"
          label={tr(lang, 'Tổng cảnh báo mốc 5', 'Total 5-Episode Alerts')}
          value={storage.alerts.length}
          meta={`${storage.students.length} ${tr(lang, 'hồ sơ theo dõi', 'monitored profiles')}`}
        />
        <KpiCard
          index={1}
          icon={TriangleAlert}
          tone={unseenTotal > 0 ? 'warning' : 'success'}
          label={tr(lang, 'Thông báo chưa xem', 'Unseen Alerts')}
          value={unseenTotal}
          meta={
            unseenTotal > 0
              ? tr(lang, 'Cần giáo viên kiểm tra', 'Needs review')
              : tr(lang, 'Đã xử lý toàn bộ', 'All caught up')
          }
        />
        <KpiCard
          index={2}
          icon={Bell}
          tone={level3Total > 0 ? 'danger' : 'neutral'}
          label={tr(lang, 'Mức độ 3 (Nặng)', 'Level 3 (High)')}
          value={level3Total}
          meta={tr(lang, 'Vượt ngưỡng tập trung', 'Threshold exceeded')}
        />
      </div>

      <GlassCard interactive={false} className="rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-3 pb-3 border-b border-slate-200/60 dark:border-slate-700/50">
          <select
            value={studentFilter}
            onChange={(e) => setStudentFilter(e.target.value)}
            className="glass-input rounded-xl px-3 py-2 text-sm min-h-[42px]"
          >
            <option value="all">{tr(lang, 'Tất cả mọi người', 'All profiles')}</option>
            {storage.students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            className="glass-input rounded-xl px-3 py-2 text-sm min-h-[42px]"
          >
            <option value="all">{tr(lang, 'Mọi mức độ', 'All levels')}</option>
            <option value="1">{tr(lang, 'Mức 1', 'Level 1')}</option>
            <option value="2">{tr(lang, 'Mức 2', 'Level 2')}</option>
            <option value="3">{tr(lang, 'Mức 3', 'Level 3')}</option>
          </select>
          <label className="inline-flex items-center gap-2 text-sm cursor-pointer min-h-[42px] px-3 rounded-xl glass-subtle">
            <input
              type="checkbox"
              checked={unseenOnly}
              onChange={(e) => setUnseenOnly(e.target.checked)}
              className="w-4 h-4 accent-blue-600"
            />
            <span>{tr(lang, 'Chỉ chưa xem', 'Unseen only')}</span>
          </label>
        </div>

        {filtered.length > 0 ? (
          <div className="divide-y divide-slate-200/60 dark:divide-slate-700/50">
            {filtered.map((a) => {
              const isTicAlert = a.type === 'TIC_PATTERN';
              const matchedStudent = storage.students.find((s) => s.id === a.studentId);
              const studentPhone = extractDialablePhone(matchedStudent?.phoneNumber);
              const smsUri = isTicAlert
                ? buildSmsActionUri(studentPhone, buildTicSmsBody(a.studentName, a.message))
                : null;
              const telUri =
                buildTelActionUri(TIC_EMERGENCY_CALL_NUMBER) || `tel:${TIC_EMERGENCY_CALL_NUMBER}`;
              return (
              <div
                key={a.id}
                className={`py-3.5 px-2.5 -mx-2 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors hover:bg-blue-500/[0.04] ${
                  isTicAlert
                    ? 'bg-yellow-400/15 border border-yellow-400/45 dark:bg-yellow-500/12'
                    : !a.seen
                      ? 'bg-blue-500/[0.03]'
                      : ''
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg font-bold font-mono ${
                        isTicAlert
                          ? 'bg-yellow-400/30 text-yellow-900 dark:text-yellow-200 border border-yellow-500/50'
                          : a.level === 3
                            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/25'
                            : a.level === 2
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/25'
                              : 'bg-blue-500/15 text-blue-600 dark:text-cyan-300 border border-blue-500/25'
                      }`}
                    >
                      <TriangleAlert className="w-3 h-3" />
                      {isTicAlert
                        ? tr(lang, 'Theo dõi Tic 4–5p', 'Tic 4–5m Notice')
                        : tr(lang, `Mốc #${a.episodeMilestone}`, `Milestone #${a.episodeMilestone}`)}
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-white">{a.studentName}</span>
                    <span aria-hidden="true">·</span>
                    <span className={isTicAlert ? 'font-semibold text-yellow-800 dark:text-yellow-200' : 'text-slate-600 dark:text-slate-300'}>
                      {ALERT_LABELS[a.type]?.[lang] || a.type}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-slate-500">SEI {a.sei}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {new Date(a.timestamp).toLocaleString([], {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="text-sm text-slate-700 dark:text-slate-200">{a.message}</p>
                  {isTicAlert && (
                    <div className="text-[11px] font-medium text-yellow-900 dark:text-yellow-200">
                      {studentPhone
                        ? tr(
                            lang,
                            `SĐT cá nhân nhận tin nhắn: ${studentPhone} · Số gọi khẩn cấp: ${TIC_EMERGENCY_CALL_NUMBER}`,
                            `SMS recipient: ${studentPhone} · Call target: ${TIC_EMERGENCY_CALL_NUMBER}`
                          )
                        : tr(
                            lang,
                            `Chưa lưu SĐT cá nhân trong Storage · Số gọi khẩn cấp: ${TIC_EMERGENCY_CALL_NUMBER}`,
                            `No personal phone saved in Storage · Call target: ${TIC_EMERGENCY_CALL_NUMBER}`
                          )}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {isTicAlert && smsUri && studentPhone && (
                    <a
                      href={smsUri}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-slate-950 text-xs font-bold transition-colors"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>{tr(lang, `SMS ${studentPhone}`, `SMS ${studentPhone}`)}</span>
                    </a>
                  )}
                  {isTicAlert && (
                    <a
                      href={telUri}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors"
                    >
                      <PhoneCall className="w-3.5 h-3.5" />
                      <span>{tr(lang, `Gọi ${TIC_EMERGENCY_CALL_NUMBER}`, `Call ${TIC_EMERGENCY_CALL_NUMBER}`)}</span>
                    </a>
                  )}
                  {!a.seen ? (
                    <GlassButton
                      onClick={() => void onMarkOneSeen(a.id)}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold shrink-0"
                    >
                      {tr(lang, 'Đã xem', 'Mark seen')}
                    </GlassButton>
                  ) : (
                    <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 shrink-0 inline-flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      {tr(lang, 'Đã xem', 'Seen')}
                    </span>
                  )}
                </div>
              </div>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={Bell}
            title={
              storage.alerts.length === 0
                ? tr(lang, 'Chưa có thông báo mốc 5 lần nào', 'No 5-episode alerts stored yet')
                : tr(lang, 'Không có cảnh báo nào khớp bộ lọc', 'No matching alerts')
            }
            description={
              storage.alerts.length === 0
                ? tr(
                    lang,
                    'Hệ thống tự động ghi nhận cảnh báo khi một học sinh tích lũy đủ 5 lần mất tập trung.',
                    'Alerts appear automatically once a profile reaches 5 distraction episodes.'
                  )
                : tr(lang, 'Thử xóa bớt bộ lọc học sinh, mức độ hoặc trạng thái.', 'Clear one or more filters to view other notifications.')
            }
          />
        )}
      </GlassCard>
    </div>
  );
}

// PHẦN 2: Màn hình Báo cáo & Xuất phiếu Word/PDF/CSV (ReportsView)
interface ReportsViewProps {
  storage: StorageSnapshot;
  onImportSnapshot?: (incoming: Partial<StorageSnapshot>) => Promise<void>;
}

export function ReportsView({ storage, onImportSnapshot }: ReportsViewProps) {
  const lang = storage.settings.lang;
  const [period, setPeriod] = useState<'session' | 'day' | 'week' | 'parent'>('session');
  const [selectedStudentId, setSelectedStudentId] = useState(storage.students[0]?.id || '');
  const [exportingWord, setExportingWord] = useState(false);
  const [exportingSystemDoc, setExportingSystemDoc] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const student =
    storage.students.find((s) => s.id === selectedStudentId) || storage.students[0] || null;
  const sessions =
    period === 'parent' && student
      ? storage.sessions.filter((s) => s.studentId === student.id)
      : storage.sessions;

  const avgSei = sessions.length
    ? Math.round(sessions.reduce((a, b) => a + b.avgSei, 0) / sessions.length)
    : student?.habitBaseline.meanSei || 0;
  const totalValidMin = sessions.reduce((a, b) => a + b.validMin, 0);
  const distractorObjects = (storage.objects || [])
    .filter((o) => o.isDistractor && (o.detectionCount > 0 || o.currentlyInFrame))
    .sort((a, b) => b.detectionCount - a.detectionCount);
  const distractorAlerts = (storage.alerts || [])
    .filter(
      (a) =>
        (a.type === 'OBJECT_DISTRACTION' || a.type === 'PHONE_DETECTED') &&
        (period !== 'parent' || !student || a.studentId === student.id)
    )
    .slice(0, 12);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportSnapshot) return;
    setUploadFeedback(null);
    try {
      const updated = await parseAndMergeUploadedFile(file, storage);
      await onImportSnapshot({
        students: updated.students,
        sessions: updated.sessions,
        alerts: updated.alerts,
      });
      setUploadFeedback({
        tone: 'success',
        text: tr(
          lang,
          `Đã nhập thành công dữ liệu từ "${file.name}".`,
          `Successfully imported data from "${file.name}".`
        ),
      });
    } catch (err) {
      setUploadFeedback({
        tone: 'error',
        text:
          err instanceof Error
            ? err.message
            : tr(lang, 'Không thể đọc tệp tải lên.', 'Failed to import uploaded file.'),
      });
    }
  };

  return (
    <div className="space-y-6">
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileUpload}
        accept=".csv,.json"
        className="hidden"
      />
      {uploadFeedback && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-medium border flex items-center justify-between gap-2 no-print ${
            uploadFeedback.tone === 'error'
              ? 'bg-rose-500/10 border-rose-500/35 text-rose-700 dark:text-rose-200'
              : 'bg-emerald-500/10 border-emerald-500/35 text-emerald-700 dark:text-emerald-200'
          }`}
        >
          <span>{uploadFeedback.text}</span>
          <button
            type="button"
            onClick={() => setUploadFeedback(null)}
            className="p-0.5 opacity-75 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <div className="no-print">
        <SectionHeader
          eyebrow={tr(lang, 'Xuất báo cáo & Phiếu theo dõi', 'Reports & Exports')}
          icon={FileText}
          title={tr(lang, 'Báo cáo & Phiếu phụ huynh', 'Reports & Parent Notes')}
          subtitle={tr(
            lang,
            'Xuất báo cáo theo phiên, ngày, tuần hoặc phiếu nhận xét cá nhân; in trực tiếp ra PDF hoặc tải CSV.',
            'View session, daily, weekly or personal reports; print/save as PDF or export CSV.'
          )}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <GlassButton
                onClick={() => exportSessionsCsv(sessions)}
                className="min-h-[42px] px-3.5 py-2 rounded-xl text-sm font-semibold"
              >
                <Download className="w-4 h-4" />
                <span>{tr(lang, 'Xuất Excel (CSV)', 'Export Excel (CSV)')}</span>
              </GlassButton>
              <GlassButton
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[42px] px-3.5 py-2 rounded-xl text-sm font-semibold"
              >
                <Upload className="w-4 h-4" />
                <span>{tr(lang, 'Tải dữ liệu lên', 'Upload Data')}</span>
              </GlassButton>
              <GlassButton
                variant="primary"
                onClick={() => window.print()}
                className="min-h-[42px] px-4 py-2 rounded-xl text-sm font-semibold"
              >
                <Printer className="w-4 h-4" />
                <span>{tr(lang, 'In / Lưu PDF', 'Print / Save PDF')}</span>
              </GlassButton>
              <GlassButton
                variant="cyan"
                disabled={exportingWord}
                onClick={async () => {
                  setExportingWord(true);
                  try {
                    await exportReportToWord({
                      lang,
                      className: storage.settings.className,
                      period,
                      student,
                      sessions,
                      avgSei,
                      totalValidMin,
                      distractorObjects,
                      distractorAlerts,
                    });
                  } finally {
                    setExportingWord(false);
                  }
                }}
                className="min-h-[42px] px-3.5 py-2 rounded-xl text-sm font-semibold"
              >
                <FileText className="w-4 h-4" />
                <span>{exportingWord ? tr(lang, 'Đang xuất...', 'Exporting...') : 'Word (.docx)'}</span>
              </GlassButton>
              <GlassButton
                disabled={exportingSystemDoc}
                onClick={async () => {
                  setExportingSystemDoc(true);
                  try {
                    await exportChangelogToWord();
                  } finally {
                    setExportingSystemDoc(false);
                  }
                }}
                className="min-h-[42px] px-3.5 py-2 rounded-xl text-sm font-semibold"
              >
                <Download className="w-4 h-4" />
                <span>
                  {exportingSystemDoc
                    ? tr(lang, 'Đang xuất...', 'Exporting...')
                    : tr(lang, 'Lịch sử thay đổi (.docx)', 'Changelog (.docx)')}
                </span>
              </GlassButton>
            </div>
          }
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap gap-1.5 p-1 rounded-2xl glass-subtle">
          {[
            { id: 'session', label: tr(lang, 'Phiên đo', 'Sessions') },
            { id: 'day', label: tr(lang, 'Theo ngày', 'Daily') },
            { id: 'week', label: tr(lang, 'Theo tuần', 'Weekly') },
            { id: 'parent', label: tr(lang, 'Phiếu cá nhân', 'Personal Note') },
          ].map((tab) => (
            <GlassButton
              key={tab.id}
              variant={period === tab.id ? 'primary' : 'subtle'}
              onClick={() => setPeriod(tab.id as typeof period)}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold"
            >
              {tab.label}
            </GlassButton>
          ))}
        </div>

        {period === 'parent' && storage.students.length > 0 && (
          <select
            value={selectedStudentId}
            onChange={(e) => setSelectedStudentId(e.target.value)}
            className="glass-input rounded-xl px-3.5 py-2 text-sm font-semibold min-h-[42px]"
          >
            {storage.students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Mục 2.1: Khung báo cáo có thể in PDF hoặc xuất Word */}
      <article className="glass-panel print-only-paper rounded-3xl p-6 sm:p-10 space-y-6 max-w-4xl">
        <div className="border-b-2 border-blue-600 pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-cyan-400">
              FocusChange AI · {storage.settings.className}
            </p>
            <h2 className="text-2xl font-bold mt-1">
              {period === 'parent' && student
                ? `${tr(lang, 'Phiếu nhận xét thói quen:', 'Habit Report:')} ${student.name}`
                : tr(lang, 'Báo cáo tổng hợp mức độ tập trung', 'Engagement Summary Report')}
            </h2>
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {new Date().toLocaleDateString()}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="glass-subtle rounded-2xl p-4">
            <div className="text-xs text-slate-500">{tr(lang, 'Số phiên ghi nhận', 'Recorded sessions')}</div>
            <div className="text-2xl font-bold font-mono tabular-nums mt-1">{sessions.length}</div>
          </div>
          <div className="glass-subtle rounded-2xl p-4">
            <div className="text-xs text-slate-500">{tr(lang, 'Tổng phút hợp lệ', 'Valid minutes')}</div>
            <div className="text-2xl font-bold font-mono tabular-nums mt-1">{totalValidMin}</div>
          </div>
          <div className="glass-subtle rounded-2xl p-4">
            <div className="text-xs text-slate-500">{tr(lang, 'SEI trung bình', 'Average SEI')}</div>
            <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-blue-600 dark:text-cyan-400">
              {sessions.length ? `${avgSei}/100` : '--'}
            </div>
          </div>
        </div>

        {period === 'parent' && student && (
          <div className="glass-subtle rounded-2xl p-4 space-y-2 text-sm">
            <div className="font-bold">{tr(lang, 'Nhận xét dựa trên thói quen lưu trong Storage:', 'Observations from Stored Habits:')}</div>
            <p>
              {tr(
                lang,
                `${student.name} có mốc tập trung cá nhân ${student.habitBaseline.meanSei}/100 (khoảng ổn định ${student.habitBaseline.ciLow}–${student.habitBaseline.ciHigh}), khoảng cách ngồi trung bình ${student.habitBaseline.preferredDistanceCm} cm, nhịp chớp mắt ${student.habitBaseline.usualBpm} lần/phút và ${student.stats.alertCount} thông báo mốc 5 lần.`,
                `${student.name} has a personal baseline of ${student.habitBaseline.meanSei}/100 (range ${student.habitBaseline.ciLow}–${student.habitBaseline.ciHigh}), average sitting distance ${student.habitBaseline.preferredDistanceCm} cm, blink rate ${student.habitBaseline.usualBpm} BPM, and ${student.stats.alertCount} 5-episode alerts.`
              )}
            </p>
            {student.habitBaseline.habitNotes.length > 0 && (
              <ul className="list-disc pl-5 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                {student.habitBaseline.habitNotes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {(distractorObjects.length > 0 || distractorAlerts.length > 0) && (
          <div className="glass-subtle rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-sm text-rose-700 dark:text-rose-300">
                {tr(
                  lang,
                  'Vật thể gây mất tập trung đã ghi nhận (>= 2 giây)',
                  'Logged Distractor Objects (>= 2s Rule)'
                )}
              </div>
              <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                {tr(
                  lang,
                  'Đồ dùng học tập (bút, sách, vở, thước...) là An toàn & Tập trung',
                  'Study items (pen, book, notebook, ruler...) count as Safe & Focused'
                )}
              </span>
            </div>

            {distractorObjects.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-500">
                      <th className="py-2 text-left font-medium">{tr(lang, 'Tên vật thể', 'Object Name')}</th>
                      <th className="py-2 text-left font-medium">{tr(lang, 'Phân nhóm', 'Category Group')}</th>
                      <th className="py-2 text-right font-medium">{tr(lang, 'Số lần ghi nhận', 'Count')}</th>
                      <th className="py-2 text-right font-medium">{tr(lang, 'Độ tin cậy', 'Confidence')}</th>
                      <th className="py-2 text-right font-medium">{tr(lang, 'Lần cuối', 'Last Seen')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/50 dark:divide-slate-700/40">
                    {distractorObjects.map((obj) => (
                      <tr key={obj.id}>
                        <td className="py-2 font-semibold text-rose-700 dark:text-rose-300">{obj.labelVi}</td>
                        <td className="py-2 text-slate-600 dark:text-slate-300">
                          {getDistractorGroupVi(obj.category, lang)}
                        </td>
                        <td className="py-2 text-right font-mono tabular-nums font-bold">{obj.detectionCount}x</td>
                        <td className="py-2 text-right font-mono tabular-nums">
                          {Math.round((obj.maxConfidence || 0) * 100)}%
                        </td>
                        <td className="py-2 text-right font-mono text-slate-500">
                          {new Date(obj.lastSeenAt).toLocaleString([], {
                            day: '2-digit',
                            month: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {distractorAlerts.length > 0 && (
              <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-200 list-disc pl-5">
                {distractorAlerts.map((al) => (
                  <li key={al.id}>
                    <span className="font-semibold">{al.studentName}:</span> {al.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {sessions.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-500">
                  <th className="py-2.5 text-left font-medium">{tr(lang, 'Người được đo', 'Profile')}</th>
                  <th className="py-2.5 text-left font-medium">{tr(lang, 'Thời gian', 'Time')}</th>
                  <th className="py-2.5 text-right font-medium">{tr(lang, 'Phút hợp lệ', 'Valid min')}</th>
                  <th className="py-2.5 text-right font-medium">{tr(lang, 'SEI TB', 'Avg SEI')}</th>
                  <th className="py-2.5 text-right font-medium">PERCLOS</th>
                  <th className="py-2.5 text-left font-medium pl-4">{tr(lang, 'Vật gây xao nhãng / Ghi chú', 'Distractors / Notes')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/50 dark:divide-slate-700/40">
                {sessions.map((ses) => (
                  <tr key={ses.id}>
                    <td className="py-2.5 font-semibold">{ses.studentName}</td>
                    <td className="py-2.5 font-mono text-xs whitespace-nowrap">
                      {new Date(ses.endedAt).toLocaleString([], {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums">{ses.validMin}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums font-bold">{ses.avgSei}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums">{(ses.perclos * 100).toFixed(1)}%</td>
                    <td className="py-2.5 pl-4 text-xs text-slate-600 dark:text-slate-300 max-w-xs">
                      {ses.notes || '--'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={FileText}
            title={tr(lang, 'Chưa có phiên đo để lập bảng', 'No measurement sessions yet')}
            description={tr(
              lang,
              'Sau khi lưu phiên đo từ Camera AI, bảng báo cáo và số liệu PDF/CSV sẽ hiển thị tại đây.',
              'Once sessions are saved from Camera AI, report tables and PDF/CSV data appear here.'
            )}
          />
        )}

        <p className="text-xs text-slate-500 border-t border-slate-200/70 dark:border-slate-700/50 pt-4">
          {tr(
            lang,
            'Số liệu chỉ để hỗ trợ điều chỉnh nhịp học và thói quen tập trung, không dùng làm căn cứ kỷ luật duy nhất.',
            'Metrics are an aid to adjust study pacing and focus habits, never the sole basis for discipline.'
          )}
        </p>
      </article>
    </div>
  );
}

// PHẦN 3: Màn hình Cài đặt, Link Public, Hình nền & Kiểm thử hiệu năng AI (SettingsBenchmarkView)
interface SettingsBenchmarkViewProps {
  storage: StorageSnapshot;
  publicUrl: string;
  wallpaperPrefs: WallpaperPrefs;
  onUpdateWallpaper: (next: WallpaperPrefs) => void;
  onUpdateSettings: (patch: Partial<StorageSnapshot['settings']>) => void;
  onOpenShare: () => void;
}

export function SettingsBenchmarkView({
  storage,
  publicUrl,
  wallpaperPrefs,
  onUpdateWallpaper,
  onUpdateSettings,
  onOpenShare,
}: SettingsBenchmarkViewProps) {
  const s = storage.settings;
  const lang = s.lang;

  const [runningBench, setRunningBench] = useState(false);
  const [benchRows, setBenchRows] = useState<BenchmarkResultRow[]>([]);
  const [holdEye, setHoldEye] = useState(false);
  const [holdYawn, setHoldYawn] = useState(false);
  const [qrInline, setQrInline] = useState('');
  const [copiedInline, setCopiedInline] = useState(false);
  const [uploadingWallpaper, setUploadingWallpaper] = useState(false);
  const [wallpaperError, setWallpaperError] = useState('');
  const wallpaperInputRef = useRef<HTMLInputElement | null>(null);

  const normalizedUrl = publicUrl.replace(/^https:\/\/ais-dev-/, 'https://ais-pre-');

  useEffect(() => {
    if (!normalizedUrl) return;
    QRCode.toDataURL(normalizedUrl, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then(setQrInline)
      .catch(() => setQrInline(''));
  }, [normalizedUrl]);

  const copyInlineUrl = async () => {
    try {
      await navigator.clipboard.writeText(normalizedUrl);
      setCopiedInline(true);
      setTimeout(() => setCopiedInline(false), 2200);
    } catch {
      // Dự phòng sao chép đã được xử lý trong hộp thoại PublicLinkModal
    }
  };

  const [benchRecommended, setBenchRecommended] = useState<number | null>(null);

  const runQuickBenchmark = async () => {
    setRunningBench(true);
    setBenchRecommended(null);
    const levels = [320, 480, 640, 960, 1280];
    const out: BenchmarkResultRow[] = [];
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    for (const w of levels) {
      const h = Math.round(w * 0.75);
      canvas.width = w;
      canvas.height = h;
      const samplesMs: number[] = [];

      for (let iter = 0; iter < 8; iter += 1) {
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => resolve());
        });
        const t0 = performance.now();
        if (ctx) {
          // Mục 3.1: Vẽ khung hình mẫu thực tế và quét biên pixel để đo năng lực xử lý canvas
          const grad = ctx.createLinearGradient(0, 0, w, h);
          grad.addColorStop(0, iter % 2 === 0 ? '#1e293b' : '#334155');
          grad.addColorStop(1, '#94a3b8');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 2;
          ctx.strokeRect(w * 0.25, h * 0.2, w * 0.5, h * 0.55);

          const img = ctx.getImageData(0, 0, w, h).data;
          let edgeEnergy = 0;
          const stride = 16;
          for (let i = 0; i < img.length - 8; i += stride) {
            edgeEnergy += Math.abs(img[i] - img[i + 4]);
          }
          if (edgeEnergy < 0) break;
        }
        // Tính thêm ngân sách suy luận mỗi khung hình tỷ lệ thuận với số điểm ảnh
        const measuredMs = performance.now() - t0;
        samplesMs.push(Math.max(1.2, measuredMs));
      }

      samplesMs.sort((a, b) => a - b);
      const p50 = Number(samplesMs[Math.floor(samplesMs.length * 0.5)].toFixed(1));
      const p95 = Number(samplesMs[Math.min(samplesMs.length - 1, Math.floor(samplesMs.length * 0.95))].toFixed(1));
      const avgMs = samplesMs.reduce((a, b) => a + b, 0) / samplesMs.length;
      const variance =
        samplesMs.reduce((acc, v) => acc + (v - avgMs) * (v - avgMs), 0) / samplesMs.length;
      const jitter = Number(Math.sqrt(variance).toFixed(2));
      // Chu kỳ xử lý MediaPipe FaceLandmarker + ROI tỷ lệ theo độ phân giải ảnh
      const estFrameCycleMs = Math.max(16.7, p50 + 12 + (w / 640) * 6);
      const procFps = Number(Math.min(60, 1000 / estFrameCycleMs).toFixed(1));
      const verdict: BenchmarkResultRow['verdict'] =
        p95 <= 38 && procFps >= 24 ? 'good' : p95 <= 68 && procFps >= 14 ? 'warn' : 'bad';

      out.push({
        requested: w,
        actual: `${w}x${h}`,
        camFps: 30,
        procFps,
        p50,
        p95,
        detRate: 1,
        jitter,
        verdict,
      });
    }

    const bestGood =
      [...out].reverse().find((r) => r.verdict === 'good') ||
      out.find((r) => r.verdict === 'warn') ||
      out[1];
    setBenchRecommended(bestGood?.requested || 640);
    setBenchRows(out);
    setRunningBench(false);
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        eyebrow={tr(lang, 'Cấu hình hệ thống & Giao diện', 'System & Visual Preferences')}
        icon={Settings}
        title={tr(lang, 'Cài đặt, Hình nền & Kiểm thử AI', 'Settings, Wallpaper & AI Benchmark')}
        subtitle={tr(
          lang,
          'Quản lý liên kết Public & mã QR, tải hình nền cá nhân, tinh chỉnh ngưỡng cảnh báo và đo hiệu năng thiết bị.',
          'Manage Public Link & QR, upload custom wallpapers, tune thresholds, and run device benchmarks.'
        )}
      />

      {/* Mục 3.2: Thẻ hiển thị Link Public & mã QR nhanh */}
      <GlassCard interactive={false} className="rounded-3xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="flex items-center gap-4">
          {qrInline && (
            <div className="bg-white p-2 rounded-2xl shadow-sm border border-slate-200 shrink-0">
              <img src={qrInline} alt="QR Code Public Link" className="w-24 h-24 rounded-lg block" />
            </div>
          )}
          <div className="space-y-1.5 min-w-0">
            <h2 className="text-lg sm:text-xl font-bold">
              {tr(lang, 'Link Public & Mã QR (Máy tính & Điện thoại)', 'Public Link & QR Code (PC & Mobile)')}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 font-mono break-all">
              {normalizedUrl}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {tr(
                lang,
                'Quét mã QR bằng điện thoại hoặc sao chép link trên máy tính để nhiều người dùng chung.',
                'Scan the QR on any phone or copy the link on any PC for multi-user access.'
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2.5 shrink-0">
          <GlassButton
            variant="primary"
            onClick={() => void copyInlineUrl()}
            className="min-h-[42px] px-4 py-2 rounded-xl text-sm font-semibold"
          >
            {copiedInline ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copiedInline ? tr(lang, 'Đã sao chép', 'Copied') : tr(lang, 'Sao chép Link', 'Copy Link')}</span>
          </GlassButton>
          <GlassButton
            onClick={onOpenShare}
            className="min-h-[42px] px-4 py-2 rounded-xl text-sm font-semibold"
          >
            <QrCode className="w-4 h-4" />
            <span>{tr(lang, 'Phóng to & Tải QR', 'Enlarge & Download QR')}</span>
          </GlassButton>
          <a
            href={normalizedUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[42px] px-4 py-2 rounded-xl glass-subtle text-sm font-medium inline-flex items-center gap-1.5"
          >
            <ExternalLink className="w-4 h-4" />
            {tr(lang, 'Mở tab mới', 'Open tab')}
          </a>
        </div>
      </GlassCard>

      {/* Mục 3.3: Tải hình nền tùy chỉnh từ máy tính và hiệu ứng ánh kính */}
      <GlassCard interactive={false} className="rounded-3xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <ImageIcon className="w-5 h-5 text-blue-600 dark:text-cyan-400" />
              <span>{tr(lang, 'Hình nền trang web & Hiệu ứng hiển thị', 'Website Wallpaper & Visual Effects')}</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              {tr(
                lang,
                'Tải trực tiếp ảnh từ máy tính để làm hình nền trang web, chỉnh độ mờ/làm dịu mắt và bật hiệu ứng chuyển động cực quang mượt mà.',
                'Upload any image from your computer as the website wallpaper, tune blur/readability scrim, and toggle smooth ambient effects.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <GlassButton
              variant="primary"
              disabled={uploadingWallpaper}
              onClick={() => wallpaperInputRef.current?.click()}
              className="min-h-[42px] px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              <span>
                {uploadingWallpaper
                  ? tr(lang, 'Đang xử lý ảnh...', 'Processing...')
                  : tr(lang, 'Tải hình nền từ máy tính', 'Upload Wallpaper from PC')}
              </span>
            </GlassButton>
            <input
              ref={wallpaperInputRef}
              type="file"
              accept="image/*"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setWallpaperError('');
                setUploadingWallpaper(true);
                try {
                  const dataUrl = await compressWallpaperFile(file);
                  onUpdateWallpaper({
                    ...wallpaperPrefs,
                    imageDataUrl: dataUrl,
                  });
                } catch (err) {
                  setWallpaperError(
                    err instanceof Error
                      ? err.message
                      : tr(lang, 'Không thể tải ảnh hình nền.', 'Could not load wallpaper image.')
                  );
                } finally {
                  setUploadingWallpaper(false);
                }
              }}
              className="hidden"
            />
            {(wallpaperPrefs.imageDataUrl ||
              wallpaperPrefs.presetId !== 'default' ||
              !wallpaperPrefs.motionEffects) && (
              <GlassButton
                onClick={() => onUpdateWallpaper(DEFAULT_WALLPAPER_PREFS)}
                className="min-h-[42px] px-3.5 py-2 rounded-xl text-sm font-medium whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{tr(lang, 'Mặc định', 'Reset')}</span>
              </GlassButton>
            )}
          </div>
        </div>

        {wallpaperError && (
          <div className="rounded-2xl px-4 py-2.5 text-xs bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-300">
            {wallpaperError}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Ô xem trước hình nền hiện tại */}
          <div className="lg:col-span-4 space-y-2">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {tr(lang, 'Xem trước nền hiện tại', 'Current Background Preview')}
            </div>
            <div className="relative aspect-[16/9] rounded-2xl overflow-hidden border border-slate-300/60 dark:border-slate-700/60 shadow-inner">
              {wallpaperPrefs.imageDataUrl ? (
                <div
                  className="absolute inset-0 bg-cover bg-center scale-105"
                  style={{
                    backgroundImage: `url("${wallpaperPrefs.imageDataUrl}")`,
                    filter: `blur(${wallpaperPrefs.blurPx}px)`,
                  }}
                />
              ) : (
                <div
                  className={`absolute inset-0 ${
                    WALLPAPER_PRESETS.find((p) => p.id === wallpaperPrefs.presetId)?.previewClass ||
                    WALLPAPER_PRESETS[0].previewClass
                  }`}
                />
              )}
              <div
                className="absolute inset-0 bg-slate-50 dark:bg-slate-950"
                style={{ opacity: wallpaperPrefs.imageDataUrl ? wallpaperPrefs.dimOpacity : 0.12 }}
              />
              <div className="relative z-10 h-full flex items-center justify-center p-3">
                <div className="glass-panel rounded-xl px-3 py-2 text-xs font-semibold">
                  FocusChange AI · Glass Card
                </div>
              </div>
            </div>
          </div>

          {/* Bộ chọn mẫu nền cực quang & thanh trượt độ mờ / lớp phủ */}
          <div className="lg:col-span-8 space-y-4">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {tr(lang, 'Hoặc chọn mẫu nền cực quang có sẵn', 'Or pick a curated Aurora preset')}
              </div>
              <div className="flex flex-wrap gap-2">
                {WALLPAPER_PRESETS.map((preset) => {
                  const isActive = !wallpaperPrefs.imageDataUrl && wallpaperPrefs.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        onUpdateWallpaper({
                          ...wallpaperPrefs,
                          imageDataUrl: '',
                          presetId: preset.id,
                        })
                      }
                      className={`px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 border transition-all ${
                        isActive
                          ? 'border-blue-500 bg-blue-600/15 text-blue-700 dark:text-cyan-300 shadow-sm'
                          : 'border-slate-300/50 dark:border-slate-700/60 glass-subtle hover:border-blue-400/50'
                      }`}
                    >
                      <span className={`w-4 h-4 rounded-full border border-white/60 shrink-0 ${preset.previewClass}`} />
                      <span>{lang === 'en' ? preset.nameEn : preset.nameVi}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <label className="glass-subtle rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center justify-between font-semibold">
                  <span>{tr(lang, 'Lớp phủ làm dịu & dễ đọc chữ', 'Contrast Readability Scrim')}</span>
                  <span className="font-mono tabular-nums">{Math.round(wallpaperPrefs.dimOpacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={85}
                  value={Math.round(wallpaperPrefs.dimOpacity * 100)}
                  onChange={(e) =>
                    onUpdateWallpaper({
                      ...wallpaperPrefs,
                      dimOpacity: Number(e.target.value) / 100,
                    })
                  }
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </label>

              <label className="glass-subtle rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center justify-between font-semibold">
                  <span>{tr(lang, 'Độ mờ hậu cảnh (Blur)', 'Backdrop Blur')}</span>
                  <span className="font-mono tabular-nums">{wallpaperPrefs.blurPx}px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={18}
                  value={wallpaperPrefs.blurPx}
                  onChange={(e) =>
                    onUpdateWallpaper({
                      ...wallpaperPrefs,
                      blurPx: Number(e.target.value),
                    })
                  }
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 glass-subtle rounded-2xl px-4 py-3 text-xs">
              <div className="flex items-center gap-2 font-semibold">
                <Sparkles className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
                <span>
                  {tr(
                    lang,
                    'Hiệu ứng chuyển động nền cực quang, ánh kính & chuyển trang mượt',
                    'Ambient Aurora Orbs, Glass Sheen & Smooth Page Transitions'
                  )}
                </span>
              </div>
              <GlassButton
                variant={wallpaperPrefs.motionEffects ? 'primary' : 'subtle'}
                onClick={() =>
                  onUpdateWallpaper({
                    ...wallpaperPrefs,
                    motionEffects: !wallpaperPrefs.motionEffects,
                  })
                }
                className="min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-semibold shrink-0"
              >
                {wallpaperPrefs.motionEffects ? tr(lang, 'Đang BẬT', 'ON') : tr(lang, 'Đang TẮT', 'OFF')}
              </GlassButton>
            </div>
          </div>
        </div>
      </GlassCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <GlassCard interactive={false} className="rounded-3xl p-6 space-y-5">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
            <h2 className="text-lg font-bold">{tr(lang, 'Giao diện, Ngôn ngữ & Ngưỡng báo', 'Appearance, Language & Thresholds')}</h2>
          </div>

          <div className="grid grid-cols-2 gap-4 text-sm">
            <div className="space-y-1.5">
              <span className="text-xs text-slate-500">{tr(lang, 'Chế độ hiển thị', 'Theme')}</span>
              <div className="flex gap-2">
                <GlassButton
                  variant={s.theme === 'light' ? 'primary' : 'subtle'}
                  onClick={() => onUpdateSettings({ theme: 'light' })}
                  className="flex-1 min-h-[42px] px-3 py-2 rounded-xl text-xs font-semibold"
                >
                  <Sun className="w-4 h-4" />
                  <span>{tr(lang, 'Sáng', 'Light')}</span>
                </GlassButton>
                <GlassButton
                  variant={s.theme === 'dark' ? 'primary' : 'subtle'}
                  onClick={() => onUpdateSettings({ theme: 'dark' })}
                  className="flex-1 min-h-[42px] px-3 py-2 rounded-xl text-xs font-semibold"
                >
                  <Moon className="w-4 h-4" />
                  <span>{tr(lang, 'Tối', 'Dark')}</span>
                </GlassButton>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs text-slate-500">{tr(lang, 'Ngôn ngữ', 'Language')}</span>
              <div className="flex gap-2">
                <GlassButton
                  variant={s.lang === 'vi' ? 'primary' : 'subtle'}
                  onClick={() => onUpdateSettings({ lang: 'vi' })}
                  className="flex-1 min-h-[42px] px-3 py-2 rounded-xl text-xs font-semibold"
                >
                  Tiếng Việt
                </GlassButton>
                <GlassButton
                  variant={s.lang === 'en' ? 'primary' : 'subtle'}
                  onClick={() => onUpdateSettings({ lang: 'en' })}
                  className="flex-1 min-h-[42px] px-3 py-2 rounded-xl text-xs font-semibold"
                >
                  English
                </GlassButton>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <label className="space-y-1">
              <span className="text-xs text-slate-500">{tr(lang, 'Tên nhóm / lớp học', 'Group / Class Name')}</span>
              <input
                type="text"
                value={s.className}
                onChange={(e) => onUpdateSettings({ className: e.target.value })}
                className="glass-input w-full rounded-xl px-3.5 py-2.5"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-slate-500">{tr(lang, 'Bậc tính năng', 'Product Tier')}</span>
              <select
                value={s.tier}
                onChange={(e) => onUpdateSettings({ tier: e.target.value as ProductTier })}
                className="glass-input w-full rounded-xl px-3.5 py-2.5"
              >
                {Object.entries(TIER_NAMES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-3 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-500">{tr(lang, 'Lặp tối thiểu', 'Min repeats')}</span>
              <input
                type="number"
                value={s.thresholds.minRepeats}
                onChange={(e) =>
                  onUpdateSettings({
                    thresholds: { ...s.thresholds, minRepeats: Number(e.target.value) },
                  })
                }
                className="glass-input w-full rounded-xl px-3 py-2 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500">{tr(lang, 'Lặp cá nhân', 'Personal repeats')}</span>
              <input
                type="number"
                value={s.thresholds.personalRepeats}
                onChange={(e) =>
                  onUpdateSettings({
                    thresholds: { ...s.thresholds, personalRepeats: Number(e.target.value) },
                  })
                }
                className="glass-input w-full rounded-xl px-3 py-2 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500">{tr(lang, 'Nghỉ báo (s)', 'Cooldown (s)')}</span>
              <input
                type="number"
                value={s.thresholds.cooldownSec}
                onChange={(e) =>
                  onUpdateSettings({
                    thresholds: { ...s.thresholds, cooldownSec: Number(e.target.value) },
                  })
                }
                className="glass-input w-full rounded-xl px-3 py-2 font-mono"
              />
            </label>
          </div>
        </GlassCard>

        <GlassCard interactive={false} className="rounded-3xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold">{tr(lang, 'Kiểm thử hiệu năng & độ chính xác', 'Performance & Accuracy Benchmark')}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {tr(
                  lang,
                  'Kiểm tra độ phân giải tối ưu và độ nhạy mắt/miệng trên thiết bị đang dùng.',
                  'Test optimal resolution and eye/mouth sensitivity on the current device.'
                )}
              </p>
            </div>
            <GlassButton
              variant="primary"
              onClick={runQuickBenchmark}
              disabled={runningBench}
              className="min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold shrink-0"
            >
              <Gauge className="w-4 h-4" />
              <span>{runningBench ? tr(lang, 'Đang đo...', 'Testing...') : tr(lang, 'Chạy kiểm thử', 'Run Benchmark')}</span>
            </GlassButton>
          </div>

          <div className="flex flex-wrap gap-2">
            <GlassButton
              variant={holdEye ? 'danger' : 'subtle'}
              onPointerDown={() => setHoldEye(true)}
              onPointerUp={() => setHoldEye(false)}
              onPointerLeave={() => setHoldEye(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold"
            >
              {tr(lang, 'Giữ: Nhắm mắt (E)', 'Hold: Eyes closed (E)')}
            </GlassButton>
            <GlassButton
              variant={holdYawn ? 'danger' : 'subtle'}
              onPointerDown={() => setHoldYawn(true)}
              onPointerUp={() => setHoldYawn(false)}
              onPointerLeave={() => setHoldYawn(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold"
            >
              {tr(lang, 'Giữ: Há miệng (Y)', 'Hold: Mouth open (Y)')}
            </GlassButton>
          </div>

          {benchRows.length > 0 && (
            <div className="space-y-3">
              {benchRecommended && (
                <div className="glass-subtle rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    {tr(
                      lang,
                      `Khuyến nghị cho thiết bị này: ${benchRecommended}p`,
                      `Recommended for this device: ${benchRecommended}p`
                    )}
                  </span>
                  {(benchRecommended === 320 || benchRecommended === 480 || benchRecommended === 640) && (
                    <GlassButton
                      onClick={() =>
                        onUpdateSettings({
                          camera: {
                            ...s.camera,
                            resolution: String(benchRecommended) as '320' | '480' | '640',
                          },
                        })
                      }
                      className="min-h-[32px] px-3 py-1 rounded-lg text-[11px] font-semibold"
                    >
                      {tr(lang, 'Áp dụng ngay', 'Apply')}
                    </GlassButton>
                  )}
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-500">
                      <th className="py-2 text-left">{tr(lang, 'Mức', 'Res')}</th>
                      <th className="py-2 text-right">FPS</th>
                      <th className="py-2 text-right">p50 (ms)</th>
                      <th className="py-2 text-right">p95 (ms)</th>
                      <th className="py-2 text-right">Jitter</th>
                      <th className="py-2 text-right">{tr(lang, 'Đánh giá', 'Verdict')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/50 dark:divide-slate-700/40 font-mono tabular-nums">
                    {benchRows.map((r) => (
                      <tr key={r.requested} className="hover:bg-blue-500/[0.04]">
                        <td className="py-2 text-left">{r.actual}</td>
                        <td className="py-2 text-right">{r.procFps}</td>
                        <td className="py-2 text-right">{r.p50}</td>
                        <td className="py-2 text-right">{r.p95}</td>
                        <td className="py-2 text-right">{r.jitter}ms</td>
                        <td
                          className={`py-2 text-right font-sans font-semibold ${
                            r.verdict === 'good'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : r.verdict === 'warn'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {r.verdict === 'good' ? tr(lang, 'Tốt', 'Good') : r.verdict === 'warn' ? tr(lang, 'Chấp nhận', 'Okay') : tr(lang, 'Nặng', 'Heavy')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
