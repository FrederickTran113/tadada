/**
 * TỆP: src/components/students/StudentsView.tsx
 * VAI TRÒ: Màn hình quản lý danh sách hồ sơ học sinh, trạng thái đồng ý sinh trắc học, nhập/xuất CSV và xem Habit Baseline.
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Khai báo Props, state tìm kiếm / lọc và dữ liệu chi tiết hồ sơ đang chọn
 *   - PHẦN 2: Các hàm xử lý thêm/sửa, bật tắt quyền đồng ý sinh trắc & nhập file CSV
 *   - PHẦN 3: Bảng danh sách hồ sơ & bảng xem chi tiết Habit Baseline
 *   - PHẦN 4: Hộp thoại thêm mới / chỉnh sửa thông tin hồ sơ
 */
import { useRef, useState } from 'react';
import {
  Download,
  Edit3,
  Eye,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import type { Gender, StorageSnapshot, StudentProfile } from '../../types';
import { tr } from '../../lib/i18n';
import { parseCsvRows } from '../../lib/csvUtils';
import {
  createNewStudent,
  downloadFile,
  isValidPhoneNumberInput,
  PHONE_NUMBER_MAX_LENGTH,
  sanitizePhoneNumber,
  studentsToCsv,
} from '../../lib/storageClient';
import { GlassButton, GlassCard } from '../GlassTouch';
import { EmptyState, ModalShell, SectionHeader } from '../DashboardPrimitives';

// PHẦN 1: Khai báo Props, state tìm kiếm / lọc và dữ liệu chi tiết hồ sơ đang chọn
export interface StudentsViewProps {
  storage: StorageSnapshot;
  canDelete?: boolean;
  onAddStudentObj: (s: StudentProfile) => Promise<void>;
  onUpdateStudent: (s: StudentProfile) => Promise<void>;
  onDeleteStudent: (id: string) => Promise<void>;
  onImportStudentsCsv: (rows: StudentProfile[]) => Promise<void>;
}

export function StudentsView({
  storage,
  canDelete = true,
  onAddStudentObj,
  onUpdateStudent,
  onDeleteStudent,
  onImportStudentsCsv,
}: StudentsViewProps) {
  const lang = storage.settings.lang;
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'ready' | 'learning' | 'consented'>('all');
  const [inspectId, setInspectId] = useState<string | null>(null);
  const [editing, setEditing] = useState<StudentProfile | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [formError, setFormError] = useState('');
  const [csvFeedback, setCsvFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = storage.students.filter((s) => {
    const q = search.toLowerCase();
    const matchText =
      s.name.toLowerCase().includes(q) ||
      s.id.toLowerCase().includes(q) ||
      s.className.toLowerCase().includes(q) ||
      (s.phoneNumber || '').toLowerCase().includes(q);
    if (!matchText) return false;
    if (statusFilter === 'ready') return s.habitBaseline.ready;
    if (statusFilter === 'learning') return !s.habitBaseline.ready;
    if (statusFilter === 'consented') return s.consent.granted;
    return true;
  });

  const inspectedStudent =
    (inspectId ? storage.students.find((s) => s.id === inspectId) : null) || null;
  const inspectedSessions = inspectedStudent
    ? storage.sessions
        .filter((ses) => ses.studentId === inspectedStudent.id)
        .slice()
        .sort((a, b) => new Date(b.endedAt).getTime() - new Date(a.endedAt).getTime())
    : [];

  // PHẦN 2: Các hàm xử lý thêm/sửa, bật tắt quyền đồng ý sinh trắc & nhập file CSV
  const openNew = () => {
    setIsNew(true);
    setFormError('');
    setEditing(createNewStudent('', { className: storage.settings.className }));
  };

  const openEdit = (s: StudentProfile) => {
    setIsNew(false);
    setFormError('');
    setEditing({ ...s, consent: { ...s.consent } });
  };

  const handleSave = async () => {
    if (!editing) return;
    if (!editing.id.trim() || !editing.name.trim()) {
      setFormError(
        tr(lang, 'Cần nhập đầy đủ mã và họ tên.', 'Both ID and full name are required.')
      );
      return;
    }
    const rawPhone = editing.phoneNumber || '';
    if (!isValidPhoneNumberInput(rawPhone)) {
      setFormError(
        tr(
          lang,
          'Số điện thoại chỉ gồm chữ số, khoảng trắng, dấu +, (), -, . (tối đa 24 ký tự).',
          'Phone number may contain digits, spaces, +, (), -, . (max 24 chars).'
        )
      );
      return;
    }
    const normalizedStudent: StudentProfile = {
      ...editing,
      phoneNumber: sanitizePhoneNumber(rawPhone),
    };
    if (isNew) {
      await onAddStudentObj(normalizedStudent);
    } else {
      await onUpdateStudent(normalizedStudent);
    }
    setEditing(null);
  };

  const toggleConsent = async (s: StudentProfile) => {
    const nextGranted = !s.consent.granted;
    await onUpdateStudent({
      ...s,
      faceSignatures: nextGranted ? s.faceSignatures : [],
      consent: {
        granted: nextGranted,
        note: nextGranted
          ? tr(lang, 'Đã xác nhận đồng ý lưu nhận diện mặt', 'Face recognition consent granted')
          : tr(lang, 'Đã rút đồng ý — xóa vector mặt', 'Consent withdrawn — face vectors deleted'),
        updatedAt: new Date().toISOString(),
      },
    });
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCsvFeedback(null);
    try {
      const text = await file.text();
      const rows = parseCsvRows(text);
      const parsed: StudentProfile[] = [];
      for (const cols of rows.slice(1)) {
        if (cols[0] && cols[1]) {
          parsed.push(
            createNewStudent(cols[1], {
              id: cols[0],
              phoneNumber: cols[12] || '',
              birthYear: Number(cols[2]) || 2014,
              gender: cols[3] === 'Nam' || cols[3] === 'Nữ' ? cols[3] : 'Khác',
              className: storage.settings.className,
            })
          );
        }
      }
      if (parsed.length > 0) {
        await onImportStudentsCsv(parsed);
        setCsvFeedback({
          tone: 'success',
          text: tr(
            lang,
            `Đã nhập ${parsed.length} hồ sơ từ "${file.name}".`,
            `Imported ${parsed.length} profile(s) from "${file.name}".`
          ),
        });
      } else {
        setCsvFeedback({
          tone: 'error',
          text: tr(lang, 'Không tìm thấy dòng dữ liệu hợp lệ trong file CSV.', 'No valid student rows found in CSV.'),
        });
      }
    } catch (err) {
      setCsvFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : tr(lang, 'Không thể đọc file CSV.', 'Failed to read CSV file.'),
      });
    }
  };

  return (
    <div className="space-y-6">
      {csvFeedback && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-medium border flex items-center justify-between gap-2 ${
            csvFeedback.tone === 'error'
              ? 'bg-rose-500/10 border-rose-500/35 text-rose-700 dark:text-rose-200'
              : 'bg-emerald-500/10 border-emerald-500/35 text-emerald-700 dark:text-emerald-200'
          }`}
        >
          <span>{csvFeedback.text}</span>
          <button
            type="button"
            onClick={() => setCsvFeedback(null)}
            className="p-0.5 opacity-75 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <SectionHeader
        eyebrow={`${storage.students.length} ${tr(lang, 'hồ sơ', 'profiles')} · ${storage.settings.className}`}
        icon={User}
        title={tr(lang, 'Quản lý Hồ sơ & Thói quen cá nhân', 'Student Roster & Habit Profiles')}
        subtitle={tr(
          lang,
          'Khởi đầu trống (0 người). Tự thêm tên từng người, quản lý CSV, bấm vào từng hồ sơ để xem Habit Baseline và lịch sử phiên đo.',
          'Starts empty (0 people). Add profiles manually, manage CSV, and inspect Habit Baselines and session histories.'
        )}
        actions={
          <>
            <GlassButton
              variant="primary"
              onClick={openNew}
              className="min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold"
            >
              <Plus className="w-4 h-4" />
              <span>{tr(lang, 'Thêm người mới', 'Add Person')}</span>
            </GlassButton>
            <GlassButton
              onClick={() => csvInputRef.current?.click()}
              className="min-h-[42px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium"
            >
              <Upload className="w-4 h-4" />
              <span>{tr(lang, 'Nhập CSV', 'Import CSV')}</span>
            </GlassButton>
            <input ref={csvInputRef} type="file" accept=".csv,text/csv" onChange={handleCsvUpload} className="hidden" />
            <GlassButton
              onClick={() => downloadFile('danh_sach_storage.csv', studentsToCsv(storage.students), 'text/csv;charset=utf-8')}
              className="min-h-[42px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium"
            >
              <Download className="w-4 h-4" />
              <span>{tr(lang, 'Xuất CSV', 'Export CSV')}</span>
            </GlassButton>
          </>
        }
      />

      {/* PHẦN 3: Bảng danh sách hồ sơ & khung xem chi tiết Habit Baseline */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <GlassCard interactive={false} className={`${inspectedStudent ? 'xl:col-span-7' : 'xl:col-span-12'} rounded-3xl p-5 sm:p-6 space-y-4`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={tr(lang, 'Tìm theo tên, mã, SĐT hoặc nhóm...', 'Search by name, ID, phone, or group...')}
                className="glass-input w-full rounded-xl pl-9 pr-3 py-2 text-sm min-h-[42px]"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: tr(lang, 'Tất cả', 'All') },
                  { id: 'ready', label: tr(lang, 'Đủ mốc', 'Ready') },
                  { id: 'learning', label: tr(lang, 'Đang học', 'Learning') },
                  { id: 'consented', label: tr(lang, 'Đã đồng ý', 'Consented') },
                ] as const
              ).map((f) => (
                <GlassButton
                  key={f.id}
                  variant={statusFilter === f.id ? 'primary' : 'subtle'}
                  onClick={() => setStatusFilter(f.id)}
                  className="min-h-[36px] px-3 py-1 rounded-xl text-xs font-semibold"
                >
                  {f.label}
                </GlassButton>
              ))}
            </div>
          </div>

          {filtered.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200/70 dark:border-white/10 text-slate-500 dark:text-slate-400">
                    <th className="py-3 text-left font-medium">{tr(lang, 'Mã', 'ID')}</th>
                    <th className="py-3 text-left font-medium">{tr(lang, 'Họ và tên', 'Full Name')}</th>
                    <th className="py-3 text-left font-medium">{tr(lang, 'Đồng ý mặt', 'Consent')}</th>
                    <th className="py-3 text-right font-medium">{tr(lang, 'Phiên', 'Sessions')}</th>
                    <th className="py-3 text-right font-medium">{tr(lang, 'Mất TT (vòng 5)', 'Distr. (5x)')}</th>
                    <th className="py-3 text-right font-medium">{tr(lang, 'SEI TB', 'Avg SEI')}</th>
                    <th className="py-3 text-right font-medium">{tr(lang, 'Thao tác', 'Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 dark:divide-white/8">
                  {filtered.map((s) => {
                    const selected = inspectedStudent?.id === s.id;
                    return (
                      <tr
                        key={s.id}
                        className={`transition-colors ${
                          selected
                            ? 'bg-blue-500/10'
                            : 'hover:bg-slate-200/40 dark:hover:bg-white/5'
                        }`}
                      >
                        <td className="py-3 pr-3 font-mono font-semibold text-xs">{s.id}</td>
                        <td className="py-3 pr-3">
                          <button
                            type="button"
                            onClick={() => setInspectId(selected ? null : s.id)}
                            className="font-semibold text-left hover:text-blue-600 dark:hover:text-cyan-400 cursor-pointer"
                          >
                            {s.name}
                          </button>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>
                              {s.className} · {s.habitBaseline.ready ? tr(lang, 'Đủ mốc', 'Ready') : tr(lang, 'Đang học', 'Learning')}
                            </span>
                            {s.phoneNumber && (
                              <span className="inline-flex items-center gap-1 font-mono text-blue-600 dark:text-cyan-400">
                                <Phone className="w-3 h-3" />
                                {s.phoneNumber}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3">
                          <button
                            type="button"
                            onClick={() => void toggleConsent(s)}
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold min-h-[36px] cursor-pointer ${
                              s.consent.granted ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {s.consent.granted ? <ShieldCheck className="w-4 h-4" /> : <ShieldOff className="w-4 h-4" />}
                            {s.consent.granted ? tr(lang, 'Đã đồng ý', 'Consented') : tr(lang, 'Chưa đồng ý', 'No consent')}
                          </button>
                        </td>
                        <td className="py-3 text-right font-mono tabular-nums">{s.stats.sessions}</td>
                        <td className="py-3 text-right font-mono tabular-nums">
                          {s.stats.totalDistractions} ({s.stats.distractionStreak}/5 · {s.stats.alertCount} TB)
                        </td>
                        <td className="py-3 text-right font-mono tabular-nums font-bold">{s.stats.avgSei || '--'}</td>
                        <td className="py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setInspectId(selected ? null : s.id)}
                            aria-label="Inspect profile"
                            className="p-2 hover:text-cyan-500 cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(s)}
                            aria-label="Edit student"
                            className="p-2 hover:text-blue-600 cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          {canDelete &&
                            (confirmDeleteId === s.id ? (
                              <button
                                type="button"
                                onClick={async () => {
                                  await onDeleteStudent(s.id);
                                  if (inspectId === s.id) setInspectId(null);
                                  setConfirmDeleteId(null);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold ml-1 cursor-pointer"
                              >
                                {tr(lang, 'Xóa hẳn', 'Confirm')}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(s.id)}
                                aria-label="Delete student"
                                className="p-2 hover:text-rose-500 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            ))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={User}
              title={
                storage.students.length === 0
                  ? tr(lang, 'Danh sách đang trống (0 người)', 'Roster is empty (0 people)')
                  : tr(lang, 'Không có kết quả phù hợp', 'No matching profiles found')
              }
              description={
                storage.students.length === 0
                  ? tr(
                      lang,
                      'Bấm "Thêm người mới" để tạo hồ sơ đầu tiên trong kho lưu trữ.',
                      'Click "Add Person" to add the first profile to your vault.'
                    )
                  : tr(lang, 'Thử thay đổi từ khóa tìm kiếm hoặc bộ lọc trạng thái.', 'Try clearing your search or changing the status filter.')
              }
              action={
                storage.students.length === 0 ? (
                  <GlassButton
                    variant="primary"
                    onClick={openNew}
                    className="min-h-[42px] px-5 py-2 rounded-xl text-sm font-semibold"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{tr(lang, 'Thêm người mới', 'Add Person')}</span>
                  </GlassButton>
                ) : undefined
              }
            />
          )}
        </GlassCard>

        {inspectedStudent && (
          <GlassCard interactive={false} className="xl:col-span-5 rounded-3xl p-5 sm:p-6 space-y-5">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200/70 dark:border-white/10">
              <div>
                <div className="text-xs font-mono text-blue-600 dark:text-cyan-400">
                  {inspectedStudent.id} · {inspectedStudent.className} · {inspectedStudent.gender} ({inspectedStudent.birthYear})
                </div>
                <h2 className="text-lg sm:text-xl font-bold mt-0.5">{inspectedStudent.name}</h2>
                <div className="mt-1 flex items-center gap-1.5 text-xs font-mono text-slate-600 dark:text-slate-300">
                  <Phone className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-400 shrink-0" />
                  <span>
                    {inspectedStudent.phoneNumber
                      ? inspectedStudent.phoneNumber
                      : tr(lang, 'Chưa nhập số điện thoại', 'No phone number entered')}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setInspectId(null)}
                  aria-label="Close profile panel"
                  className="p-1.5 rounded-xl glass-subtle text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <div className="glass-subtle rounded-xl p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">SEI TB</div>
                <div className="mt-1 text-lg font-bold font-mono text-blue-600 dark:text-cyan-400">
                  {inspectedStudent.stats.avgSei || inspectedStudent.habitBaseline.meanSei}
                </div>
              </div>
              <div className="glass-subtle rounded-xl p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{tr(lang, 'Phút hợp lệ', 'Valid Min')}</div>
                <div className="mt-1 text-lg font-bold font-mono">{inspectedStudent.stats.validMinutes}</div>
              </div>
              <div className="glass-subtle rounded-xl p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{tr(lang, 'Vector mặt', 'Face Vecs')}</div>
                <div className="mt-1 text-lg font-bold font-mono">{inspectedStudent.faceSignatures.length}/14</div>
              </div>
            </div>

            <div className="glass-subtle rounded-2xl p-4 space-y-2.5">
              <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                {tr(lang, 'Ngưỡng Habit Baseline cá nhân', 'Personal Habit Baseline')}
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                <div>EAR: {inspectedStudent.habitBaseline.usualEar}</div>
                <div>MAR: {inspectedStudent.habitBaseline.usualMar}</div>
                <div>BPM: {inspectedStudent.habitBaseline.usualBpm}/ph</div>
                <div>PERCLOS: {(inspectedStudent.habitBaseline.thrPerclos * 100).toFixed(0)}%</div>
                <div>Yaw/Pitch: {inspectedStudent.habitBaseline.thrLookYaw}°/{inspectedStudent.habitBaseline.thrLookPitch}°</div>
                <div>CI Band: {inspectedStudent.habitBaseline.ciLow}–{inspectedStudent.habitBaseline.ciHigh}</div>
              </div>
              {inspectedStudent.habitBaseline.autoDescription && (
                <p className="text-xs text-slate-600 dark:text-slate-300 pt-2 border-t border-slate-200/70 dark:border-white/10 leading-relaxed">
                  {inspectedStudent.habitBaseline.autoDescription}
                </p>
              )}
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs font-bold">
                <span>{tr(lang, 'Lịch sử phiên đo gần đây', 'Session History')}</span>
                <span className="font-mono text-slate-500">{inspectedSessions.length}</span>
              </div>
              {inspectedSessions.length > 0 ? (
                <div className="divide-y divide-slate-200/70 dark:divide-white/10 max-h-56 overflow-y-auto text-xs">
                  {inspectedSessions.slice(0, 8).map((ses) => (
                    <div key={ses.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold font-mono">
                          SEI {ses.avgSei} · EAR {ses.avgEar} · MAR {ses.avgMar}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {new Date(ses.endedAt).toLocaleString(lang === 'en' ? 'en-US' : 'vi-VN')}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <div>{ses.durationMin}m</div>
                        <div className="text-[11px] text-amber-500">{ses.distractionsInSession}x</div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {tr(lang, 'Chưa có phiên đo nào cho hồ sơ này.', 'No sessions recorded for this profile yet.')}
                </p>
              )}
            </div>
          </GlassCard>
        )}
      </div>

      {/* PHẦN 4: Hộp thoại thêm mới / chỉnh sửa thông tin hồ sơ */}
      <ModalShell open={Boolean(editing)} onClose={() => setEditing(null)} maxWidth="max-w-md">
        {editing && (
          <>
            <h2 className="text-lg font-bold">
              {isNew ? tr(lang, 'Thêm người mới', 'Add New Person') : tr(lang, 'Chỉnh sửa hồ sơ', 'Edit Profile')}
            </h2>
            {formError && <p className="text-xs text-rose-500 font-medium">{formError}</p>}
            <div className="space-y-3 text-sm">
              <label className="block space-y-1">
                <span className="text-xs text-slate-500 dark:text-slate-400">{tr(lang, 'Mã định danh', 'Profile ID')}</span>
                <input
                  type="text"
                  value={editing.id}
                  disabled={!isNew}
                  onChange={(e) => setEditing({ ...editing, id: e.target.value.toUpperCase() })}
                  className="glass-input w-full rounded-xl px-3.5 py-2.5 font-mono"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-500 dark:text-slate-400">{tr(lang, 'Họ và tên', 'Full Name')}</span>
                <input
                  type="text"
                  autoFocus
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className="glass-input w-full rounded-xl px-3.5 py-2.5"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-400" />
                  <span>{tr(lang, 'Số điện thoại (nhập tay, lưu Storage)', 'Phone Number (manual, saved in Storage)')}</span>
                </span>
                <input
                  type="tel"
                  value={editing.phoneNumber || ''}
                  maxLength={PHONE_NUMBER_MAX_LENGTH}
                  placeholder={tr(lang, 'Ví dụ: 0901 234 567', 'e.g. +84 901 234 567')}
                  onChange={(e) => {
                    setEditing({ ...editing, phoneNumber: e.target.value });
                    if (formError) setFormError('');
                  }}
                  className="glass-input w-full rounded-xl px-3.5 py-2.5 font-mono"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs text-slate-500 dark:text-slate-400">{tr(lang, 'Năm sinh', 'Birth Year')}</span>
                  <input
                    type="number"
                    value={editing.birthYear}
                    onChange={(e) => setEditing({ ...editing, birthYear: Number(e.target.value) })}
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 font-mono"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs text-slate-500 dark:text-slate-400">{tr(lang, 'Giới tính', 'Gender')}</span>
                  <select
                    value={editing.gender}
                    onChange={(e) => setEditing({ ...editing, gender: e.target.value as Gender })}
                    className="glass-input w-full rounded-xl px-3.5 py-2.5"
                  >
                    <option value="Nam">Nam</option>
                    <option value="Nữ">Nữ</option>
                    <option value="Khác">Khác</option>
                  </select>
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <GlassButton
                onClick={() => setEditing(null)}
                className="min-h-[42px] px-4 py-2 rounded-xl text-sm font-medium"
              >
                {tr(lang, 'Hủy', 'Cancel')}
              </GlassButton>
              <GlassButton
                variant="primary"
                onClick={() => void handleSave()}
                className="min-h-[42px] px-5 py-2 rounded-xl text-sm font-semibold"
              >
                {tr(lang, 'Lưu vào Storage', 'Save to Storage')}
              </GlassButton>
            </div>
          </>
        )}
      </ModalShell>
    </div>
  );
}
