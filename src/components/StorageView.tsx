/**
 * TỆP: src/components/StorageView.tsx
 * VAI TRÒ: Màn hình Kho lưu trữ Cloud Storage — quản lý hồ sơ, phân quyền Giáo viên qua Gmail, bảng viết tay thói quen và kho vật thể YOLO.
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Hằng số bảng màu bút, thẻ nghiên cứu & khai báo Props
 *   - PHẦN 2: State, bảng vẽ viết tay SVG, xuất/nhập JSON & xử lý lời mời Giáo viên
 *   - PHẦN 3: Thẻ KPI dung lượng & Trung tâm mời Giáo viên qua Gmail
 *   - PHẦN 4: Danh sách hồ sơ bên trái & chi tiết thói quen / ghi chú viết tay / cảnh báo bên phải
 *   - PHẦN 5: Bảng kho dữ liệu vật thể YOLO lưu trên Cloud Firestore
 */
import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  BookOpen,
  Box,
  Check,
  Database,
  Download,
  Edit3,
  Eraser,
  HardDrive,
  Mail,
  PenTool,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  HabitBaseline,
  HandwrittenNote,
  StorageRole,
  StorageSnapshot,
  StudentProfile,
  TeacherInvite,
} from '../types';
import { ALERT_LABELS, tr } from '../lib/i18n';
import {
  getObjectRole,
  getPrimaryGroupLabelVi,
  getPrimaryObjectCategoryGroup,
} from '../lib/objectLabels';
import {
  downloadFile,
  isValidPhoneNumberInput,
  PHONE_NUMBER_MAX_LENGTH,
  sanitizePhoneNumber,
  sessionsToCsv,
} from '../lib/storageClient';
import { EmptyState, KpiCard, SectionHeader } from './DashboardPrimitives';
import { GlassButton, GlassCard } from './GlassTouch';

// PHẦN 1: Hằng số bảng màu bút, thẻ nghiên cứu & khai báo Props
const PEN_COLORS = [
  { label: 'Blue', value: '#3B82F6' },
  { label: 'Cyan', value: '#06B6D4' },
  { label: 'Rose', value: '#EF4444' },
  { label: 'Emerald', value: '#10B981' },
];

const RESEARCH_TAGS_VI = [
  'Tự nghiên cứu',
  'Tư thế ngồi',
  'Ánh nhìn & màn hình',
  'Nhịp chớp mắt / mỏi mắt',
  'Mất tập trung cuối buổi',
];

const RESEARCH_TAGS_EN = [
  'Self-research',
  'Posture',
  'Gaze & screen',
  'Blink / eye strain',
  'Late-session fatigue',
];

interface StorageViewProps {
  storage: StorageSnapshot;
  selectedStudentId: string;
  currentRole: StorageRole;
  activeStorageUid: string;
  ownUid: string;
  ownEmail: string;
  activeSharedInvite: TeacherInvite | null;
  sentInvites: TeacherInvite[];
  receivedInvites: TeacherInvite[];
  onSwitchStorage: (ownerUid: string) => void;
  onInviteTeacher: (gmail: string) => Promise<void>;
  onRevokeInvite: (invite: TeacherInvite) => Promise<void>;
  onAcceptInvite: (invite: TeacherInvite) => Promise<void>;
  onDeclineOrLeaveInvite: (invite: TeacherInvite) => Promise<void>;
  onSelectStudent: (id: string) => void;
  onUpdateStudent: (student: StudentProfile) => Promise<void>;
  onAddStudent: (name: string, phoneNumber?: string) => Promise<StudentProfile>;
  onResetPersonHabits: (studentId: string) => Promise<void>;
  onDeleteObject: (objectId: string) => Promise<void>;
  onImportSnapshot: (incoming: Partial<StorageSnapshot>) => Promise<void>;
  onForceSync: () => Promise<void>;
  onRefreshBotEval?: (studentId: string) => Promise<void>;
  syncing: boolean;
}

export function StorageView({
  storage,
  selectedStudentId,
  currentRole,
  activeStorageUid,
  ownUid,
  ownEmail,
  activeSharedInvite,
  sentInvites,
  receivedInvites,
  onSwitchStorage,
  onInviteTeacher,
  onRevokeInvite,
  onAcceptInvite,
  onDeclineOrLeaveInvite,
  onSelectStudent,
  onUpdateStudent,
  onAddStudent,
  onResetPersonHabits,
  onDeleteObject,
  onImportSnapshot,
  onForceSync,
  onRefreshBotEval,
  syncing,
}: StorageViewProps) {
  const lang = storage.settings.lang;
  const [search, setSearch] = useState('');
  const [objectSearch, setObjectSearch] = useState('');
  const [objectFilter, setObjectFilter] = useState<
    'all' | 'study_tool' | 'decor' | 'distractor' | 'in_frame'
  >('all');
  const [editingHabit, setEditingHabit] = useState(false);
  const [newNote, setNewNote] = useState('');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [draftHabit, setDraftHabit] = useState<HabitBaseline | null>(null);
  const [feedback, setFeedback] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newPersonName, setNewPersonName] = useState('');
  const [newPersonPhone, setNewPersonPhone] = useState('');
  const [newPersonError, setNewPersonError] = useState('');
  const [phoneDraft, setPhoneDraft] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [savingPhone, setSavingPhone] = useState(false);
  const [confirmResetId, setConfirmResetId] = useState<string | null>(null);
  const [inviteGmail, setInviteGmail] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // PHẦN 2: State, bảng vẽ viết tay SVG (hệ tọa độ 420 x 160), xuất/nhập JSON & lời mời Giáo viên
  const padSvgRef = useRef<SVGSVGElement | null>(null);
  const [padPaths, setPadPaths] = useState<string[]>([]);
  const [activeStroke, setActiveStroke] = useState<string>('');
  const [penColor, setPenColor] = useState<string>(PEN_COLORS[0].value);
  const [handTitle, setHandTitle] = useState<string>('');
  const drawingPointerIdRef = useRef<number | null>(null);
  const lastPadPtRef = useRef<{ x: number; y: number } | null>(null);

  const filteredStudents = storage.students.filter((s) => {
    const q = search.toLowerCase();
    return (
      s.name.toLowerCase().includes(q) ||
      s.id.toLowerCase().includes(q) ||
      (s.phoneNumber || '').toLowerCase().includes(q)
    );
  });

  const activeStudent =
    storage.students.find((s) => s.id === selectedStudentId) || storage.students[0] || null;

  useEffect(() => {
    setPhoneDraft(activeStudent?.phoneNumber || '');
    setPhoneError('');
  }, [activeStudent?.id, activeStudent?.phoneNumber]);
  const personSessions = activeStudent
    ? storage.sessions.filter((ses) => ses.studentId === activeStudent.id)
    : [];
  const personAlerts = activeStudent
    ? storage.alerts.filter((a) => a.studentId === activeStudent.id)
    : [];

  const totalBytes = new Blob([JSON.stringify(storage)]).size;
  const totalKb = (totalBytes / 1024).toFixed(1);
  const quotaPct = Math.min(100, Math.round((totalBytes / (512 * 1024)) * 100));

  const notify = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(''), 3200);
  };

  const handleCreatePerson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPersonName.trim()) return;
    if (!isValidPhoneNumberInput(newPersonPhone)) {
      setNewPersonError(
        tr(
          lang,
          'Số điện thoại chỉ gồm chữ số, khoảng trắng, dấu +, (), -, . (tối đa 24 ký tự).',
          'Phone number may contain digits, spaces, +, (), -, . (max 24 chars).'
        )
      );
      return;
    }
    setNewPersonError('');
    const cleanPhone = sanitizePhoneNumber(newPersonPhone);
    const created = await onAddStudent(newPersonName.trim(), cleanPhone);
    onSelectStudent(created.id);
    setNewPersonName('');
    setNewPersonPhone('');
    setShowAddForm(false);
    notify(tr(lang, `Đã tạo hồ sơ Storage cho ${created.name}.`, `Created Storage vault for ${created.name}.`));
  };

  const handleSavePhone = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeStudent || savingPhone) return;
    if (!isValidPhoneNumberInput(phoneDraft)) {
      setPhoneError(
        tr(
          lang,
          'Số điện thoại chỉ gồm chữ số, khoảng trắng, dấu +, (), -, . (tối đa 24 ký tự).',
          'Phone number may contain digits, spaces, +, (), -, . (max 24 chars).'
        )
      );
      return;
    }
    const cleanPhone = sanitizePhoneNumber(phoneDraft);
    setPhoneError('');
    setSavingPhone(true);
    try {
      await onUpdateStudent({
        ...activeStudent,
        phoneNumber: cleanPhone,
      });
      setPhoneDraft(cleanPhone);
      notify(
        cleanPhone
          ? tr(
              lang,
              `Đã lưu số điện thoại "${cleanPhone}" cho ${activeStudent.name} vào Storage.`,
              `Saved phone number "${cleanPhone}" for ${activeStudent.name} to Storage.`
            )
          : tr(
              lang,
              `Đã xóa số điện thoại của ${activeStudent.name} trên Storage.`,
              `Cleared phone number for ${activeStudent.name} in Storage.`
            )
      );
    } finally {
      setSavingPhone(false);
    }
  };

  const beginEdit = () => {
    if (!activeStudent) return;
    setDraftHabit({ ...activeStudent.habitBaseline });
    setEditingHabit(true);
  };

  const saveEdit = async () => {
    if (!activeStudent || !draftHabit) return;
    await onUpdateStudent({
      ...activeStudent,
      habitBaseline: {
        ...draftHabit,
        updatedAt: new Date().toISOString(),
      },
    });
    setEditingHabit(false);
    setDraftHabit(null);
    notify(
      tr(
        lang,
        `Đã lưu thói quen của ${activeStudent.name} vào Storage.`,
        `Saved ${activeStudent.name}'s habits to Storage.`
      )
    );
  };

  const addHabitNote = async () => {
    if (!activeStudent || !newNote.trim()) return;
    const prefix = selectedTag ? `[${selectedTag}] ` : '';
    const formatted = `${prefix}${newNote.trim()}`.slice(0, 220);
    await onUpdateStudent({
      ...activeStudent,
      habitBaseline: {
        ...activeStudent.habitBaseline,
        habitNotes: [formatted, ...activeStudent.habitBaseline.habitNotes].slice(0, 30),
        updatedAt: new Date().toISOString(),
      },
    });
    setNewNote('');
    notify(tr(lang, 'Đã thêm ghi chú nghiên cứu thói quen.', 'Research habit note added.'));
  };

  const removeHabitNote = async (idx: number) => {
    if (!activeStudent) return;
    const nextNotes = activeStudent.habitBaseline.habitNotes.filter((_, i) => i !== idx);
    await onUpdateStudent({
      ...activeStudent,
      habitBaseline: {
        ...activeStudent.habitBaseline,
        habitNotes: nextNotes,
        updatedAt: new Date().toISOString(),
      },
    });
  };

  const toPadCoords = (clientX: number, clientY: number) => {
    const svg = padSvgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.max(0, Math.min(420, Math.round(((clientX - rect.left) / rect.width) * 420)));
    const y = Math.max(0, Math.min(160, Math.round(((clientY - rect.top) / rect.height) * 160)));
    return { x, y };
  };

  const handlePadPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (padPaths.length >= 48) return;
    const pt = toPadCoords(e.clientX, e.clientY);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingPointerIdRef.current = e.pointerId;
    lastPadPtRef.current = pt;
    setActiveStroke(`M${pt.x} ${pt.y} L${pt.x} ${pt.y}`);
  };

  const handlePadPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (drawingPointerIdRef.current !== e.pointerId) return;
    const pt = toPadCoords(e.clientX, e.clientY);
    if (!pt) return;
    const prev = lastPadPtRef.current;
    if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) < 2) return;
    lastPadPtRef.current = pt;
    setActiveStroke((cur) => {
      if (!cur || cur.length > 1420) return cur;
      return `${cur} L${pt.x} ${pt.y}`;
    });
  };

  const finishPadStroke = (e: React.PointerEvent<SVGSVGElement>) => {
    if (drawingPointerIdRef.current !== e.pointerId) return;
    drawingPointerIdRef.current = null;
    lastPadPtRef.current = null;
    setActiveStroke((cur) => {
      if (cur) {
        setPadPaths((prev) => [...prev.slice(-49), cur]);
      }
      return '';
    });
  };

  const saveHandwrittenNote = async () => {
    if (!activeStudent) return;
    const pathsToSave = activeStroke ? [...padPaths, activeStroke].slice(0, 50) : padPaths.slice(0, 50);
    if (pathsToSave.length === 0) return;

    const noteObj: HandwrittenNote = {
      id: `HW_${Date.now()}`.slice(0, 48),
      title:
        handTitle.trim().slice(0, 64) ||
        tr(lang, `Ghi tay ${new Date().toLocaleDateString('vi-VN')}`, `Handwritten ${new Date().toLocaleDateString()}`),
      color: penColor,
      paths: pathsToSave,
      width: 420,
      height: 160,
      createdAt: new Date().toISOString(),
    };

    const existing = activeStudent.habitBaseline.handwrittenNotes || [];
    await onUpdateStudent({
      ...activeStudent,
      habitBaseline: {
        ...activeStudent.habitBaseline,
        handwrittenNotes: [noteObj, ...existing].slice(0, 12),
        updatedAt: new Date().toISOString(),
      },
    });
    setPadPaths([]);
    setActiveStroke('');
    setHandTitle('');
    notify(tr(lang, 'Đã lưu bản viết tay thói quen vào Storage.', 'Saved handwritten habit note to Storage.'));
  };

  const removeHandwrittenNote = async (noteId: string) => {
    if (!activeStudent) return;
    const next = (activeStudent.habitBaseline.handwrittenNotes || []).filter((n) => n.id !== noteId);
    await onUpdateStudent({
      ...activeStudent,
      habitBaseline: {
        ...activeStudent.habitBaseline,
        handwrittenNotes: next,
        updatedAt: new Date().toISOString(),
      },
    });
  };

  const exportPersonBundle = () => {
    if (!activeStudent) return;
    const payload = {
      kind: 'focuschange-person-storage',
      exportedAt: new Date().toISOString(),
      student: activeStudent,
      sessions: personSessions,
      alerts: personAlerts,
    };
    downloadFile(
      `storage_${activeStudent.id}_${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(payload, null, 2),
      'application/json'
    );
    notify(
      tr(lang, `Đã xuất dữ liệu Storage của ${activeStudent.name}.`, `Exported ${activeStudent.name}'s Storage data.`)
    );
  };

  const exportAllBundle = () => {
    downloadFile(
      `focuschange_storage_all_${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(storage, null, 2),
      'application/json'
    );
    notify(tr(lang, 'Đã tải toàn bộ kho Storage (.json).', 'Downloaded full Storage bundle (.json).'));
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (parsed.student) {
        await onImportSnapshot({
          students: [parsed.student],
          sessions: parsed.sessions || [],
          alerts: parsed.alerts || [],
        });
      } else if (Array.isArray(parsed.students)) {
        await onImportSnapshot(parsed);
      } else {
        throw new Error('Invalid JSON structure');
      }
      notify(tr(lang, 'Đã nhập và gộp dữ liệu vào Storage thành công.', 'Imported and merged into Storage.'));
    } catch {
      notify(tr(lang, 'Tệp JSON không hợp lệ.', 'Invalid JSON file.'));
    }
  };

  const pendingReceivedInvites = receivedInvites.filter((inv) => inv.status === 'pending');
  const activeReceivedInvites = receivedInvites.filter((inv) => inv.status === 'active');

  const handleSubmitInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError('');
    const normalized = inviteGmail.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalized)) {
      setInviteError(tr(lang, 'Vui lòng nhập địa chỉ Gmail hợp lệ (vd: giaovien@gmail.com).', 'Please enter a valid Gmail address.'));
      return;
    }
    if (normalized === ownEmail.trim().toLowerCase()) {
      setInviteError(tr(lang, 'Không thể mời chính Gmail của bạn.', 'You cannot invite your own Gmail.'));
      return;
    }
    setInviteBusy(true);
    try {
      await onInviteTeacher(normalized);
      setInviteGmail('');
      notify(
        tr(
          lang,
          `Đã gửi lời mời vai trò Giáo viên tới ${normalized}. Khi họ đăng nhập bằng Gmail này sẽ thấy kho chung.`,
          `Invited ${normalized} as Teacher. They can join once signed in with this Gmail.`
        )
      );
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : tr(lang, 'Không thể gửi lời mời.', 'Could not send invite.'));
    } finally {
      setInviteBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        eyebrow={
          currentRole === 'teacher' && activeSharedInvite
            ? tr(
                lang,
                `Kho Storage chung · Giáo viên (${activeSharedInvite.ownerDisplayName})`,
                `Shared Storage · Teacher (${activeSharedInvite.ownerDisplayName})`
              )
            : tr(lang, 'Kho Storage Cloud · Chủ kho', 'Cloud Storage Vault · Owner')
        }
        icon={Database}
        title={tr(lang, 'Storage — Dữ liệu thói quen, phiên đo & phân quyền', 'Storage — Habits, Sessions & Access Control')}
        subtitle={tr(
          lang,
          'Mỗi hồ sơ lưu độc lập trên Cloud Firestore: mốc sinh trắc học cá nhân, chu kỳ 5 lần mất tập trung, nhật ký cảnh báo, ghi chú viết tay và toàn bộ vật thể YOLO.',
          'Each profile is isolated in Cloud Firestore: personal baselines, 5-episode streak, alerts, handwritten notes, and YOLO objects.'
        )}
        actions={
          <>
            <GlassButton
              variant="primary"
              onClick={() => setShowAddForm((v) => !v)}
              className="min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold"
            >
              <UserPlus className="w-4 h-4" />
              <span>{tr(lang, 'Thêm người mới', 'Add Person')}</span>
            </GlassButton>
            <GlassButton
              onClick={onForceSync}
              disabled={syncing}
              className="min-h-[42px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? tr(lang, 'Đang đồng bộ...', 'Syncing...') : tr(lang, 'Làm mới Cloud', 'Sync Cloud')}</span>
            </GlassButton>
            <GlassButton
              onClick={exportAllBundle}
              className="min-h-[42px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium"
            >
              <Download className="w-4 h-4" />
              <span>{tr(lang, 'Sao lưu .json', 'Backup .json')}</span>
            </GlassButton>
            <GlassButton
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[42px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium"
            >
              <Upload className="w-4 h-4" />
              <span>{tr(lang, 'Khôi phục', 'Restore')}</span>
            </GlassButton>
            <input ref={fileInputRef} type="file" accept=".json,application/json" onChange={handleImportFile} className="hidden" />
          </>
        }
      />

      {showAddForm && (
        <GlassCard interactive={false} className="rounded-2xl p-4 sm:p-5 border border-blue-500/30 space-y-2">
          <form onSubmit={handleCreatePerson} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              autoFocus
              value={newPersonName}
              onChange={(e) => setNewPersonName(e.target.value)}
              placeholder={tr(lang, 'Nhập họ tên người mới...', 'Enter full name...')}
              maxLength={64}
              className="glass-input flex-1 rounded-xl px-4 py-2.5 text-sm min-h-[44px]"
            />
            <div className="relative sm:w-64">
              <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="tel"
                value={newPersonPhone}
                onChange={(e) => {
                  setNewPersonPhone(e.target.value);
                  if (newPersonError) setNewPersonError('');
                }}
                placeholder={tr(lang, 'Số điện thoại (tùy chọn)', 'Phone number (optional)')}
                maxLength={PHONE_NUMBER_MAX_LENGTH}
                className="glass-input w-full rounded-xl pl-10 pr-3.5 py-2.5 text-sm min-h-[44px] font-mono"
              />
            </div>
            <div className="flex gap-2">
              <GlassButton
                type="submit"
                variant="primary"
                disabled={!newPersonName.trim()}
                className="min-h-[44px] px-5 py-2 rounded-xl text-sm font-semibold"
              >
                <Plus className="w-4 h-4" />
                <span>{tr(lang, 'Tạo Storage', 'Create')}</span>
              </GlassButton>
              <GlassButton
                onClick={() => {
                  setShowAddForm(false);
                  setNewPersonError('');
                }}
                className="min-h-[44px] px-3.5 py-2 rounded-xl text-sm"
              >
                <X className="w-4 h-4" />
              </GlassButton>
            </div>
          </form>
          {newPersonError && (
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{newPersonError}</p>
          )}
        </GlassCard>
      )}

      {feedback && (
        <div className="glass-panel rounded-2xl px-4 py-3 text-sm font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-2 border border-emerald-500/30">
          <Check className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* PHẦN 3: Dải KPI dung lượng Storage & trung tâm chia sẻ quyền Giáo viên */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <KpiCard
          index={0}
          icon={Users}
          tone="primary"
          label={tr(lang, 'Hồ sơ trong Storage', 'Stored Profiles')}
          value={storage.students.length}
          meta={`${storage.students.filter((s) => s.habitBaseline.ready).length} ${tr(lang, 'đủ mốc baseline', 'baseline ready')}`}
        />
        <KpiCard
          index={1}
          icon={Activity}
          tone="cyan"
          label={tr(lang, 'Tổng phiên đã lưu', 'Stored Sessions')}
          value={storage.sessions.length}
          meta={`${storage.alerts.length} ${tr(lang, 'cảnh báo 5 lần', '5-episode alerts')}`}
        />
        <KpiCard
          index={2}
          icon={HardDrive}
          tone="purple"
          label={tr(lang, 'Dung lượng Snapshot', 'Snapshot Footprint')}
          value={`${totalKb} KB`}
          meta={`${quotaPct}% · ${(storage.objects || []).length} ${tr(lang, 'vật thể YOLO', 'YOLO classes')}`}
        />
        <KpiCard
          index={3}
          icon={ShieldCheck}
          tone={currentRole === 'teacher' ? 'success' : 'primary'}
          label={tr(lang, 'Đồng bộ & Phân quyền', 'Sync & Access Role')}
          value={syncing ? tr(lang, 'Đang đồng bộ', 'Syncing') : currentRole === 'teacher' ? tr(lang, 'Giáo viên', 'Teacher') : tr(lang, 'Chủ kho', 'Owner')}
          meta={currentRole === 'teacher' && activeSharedInvite ? activeSharedInvite.ownerEmail : ownEmail || 'Cloud Firestore'}
        />
      </div>

      {/* Mục 3.1: Trung tâm mời Giáo viên qua Gmail & chuyển kho dữ liệu */}
      <GlassCard interactive={false} className="rounded-3xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3.5 border-b border-slate-200/60 dark:border-slate-700/50">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-cyan-400">
              <Users className="w-4 h-4" />
              <span>{tr(lang, 'Mời Giáo viên truy cập kho dữ liệu chung qua Gmail', 'Invite Teachers to Shared Storage via Gmail')}</span>
            </div>
            <h2 className="text-lg font-bold">
              {tr(lang, 'Phân quyền Giáo viên & Chuyển đổi kho dữ liệu', 'Teacher Access & Storage Switcher')}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <GlassButton
              variant={activeStorageUid === ownUid ? 'primary' : 'subtle'}
              onClick={() => onSwitchStorage(ownUid)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap"
            >
              <Database className="w-3.5 h-3.5" />
              <span>{tr(lang, 'Kho riêng của tôi', 'My Own Storage')}</span>
            </GlassButton>

            {activeReceivedInvites.map((inv) => {
              const isSelected = activeStorageUid === inv.ownerUid;
              return (
                <GlassButton
                  key={inv.id}
                  variant={isSelected ? 'emerald' : 'subtle'}
                  onClick={() => onSwitchStorage(inv.ownerUid)}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>
                    {inv.ownerDisplayName} ({tr(lang, 'Giáo viên', 'Teacher')})
                  </span>
                </GlassButton>
              );
            })}
          </div>
        </div>

        {/* Danh sách lời mời đang chờ xác nhận gửi tới Gmail hiện tại */}
        {pendingReceivedInvites.length > 0 && (
          <div className="space-y-2.5">
            <div className="text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
              {tr(lang, 'Lời mời tham gia kho chung đang chờ bạn xác nhận', 'Pending Shared Storage Invitations')}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {pendingReceivedInvites.map((inv) => (
                <div key={inv.id} className="glass-subtle rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-amber-400/40">
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-sm font-bold truncate">
                      {inv.ownerDisplayName} · {inv.className}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {inv.ownerEmail} · {tr(lang, 'Vai trò được cấp: Giáo viên', 'Role: Teacher')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <GlassButton
                      variant="emerald"
                      onClick={async () => {
                        await onAcceptInvite(inv);
                        onSwitchStorage(inv.ownerUid);
                        notify(tr(lang, `Đã tham gia kho chung của ${inv.ownerDisplayName} với vai trò Giáo viên.`, `Joined ${inv.ownerDisplayName}'s Storage as Teacher.`));
                      }}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Chấp nhận', 'Accept')}</span>
                    </GlassButton>
                    <GlassButton
                      onClick={() => void onDeclineOrLeaveInvite(inv)}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Từ chối', 'Decline')}</span>
                    </GlassButton>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Thông báo chế độ Giáo viên khi đang xem kho chung của chủ sở hữu khác */}
        {currentRole === 'teacher' && activeSharedInvite ? (
          <div className="glass-subtle rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-emerald-400/40">
            <div className="space-y-1 text-xs sm:text-sm">
              <div className="font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                <UserCheck className="w-4 h-4 shrink-0" />
                <span>
                  {tr(
                    lang,
                    `Bạn đang truy cập kho dữ liệu chung của ${activeSharedInvite.ownerDisplayName} (${activeSharedInvite.ownerEmail}) với vai trò Giáo viên.`,
                    `Viewing ${activeSharedInvite.ownerDisplayName}'s (${activeSharedInvite.ownerEmail}) shared Storage as Teacher.`
                  )}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {tr(
                  lang,
                  'Với vai trò Giáo viên, bạn có thể xem toàn bộ hồ sơ học sinh, đo Camera AI, ghi nhận thói quen, lưu phiên đo, xem đồ thị & cảnh báo đồng bộ chung. Quản lý lời mời và xóa dữ liệu gốc thuộc quyền Chủ kho.',
                  'As Teacher, you can view all profiles, run AI Camera sessions, update habit notes, save sessions, and inspect charts/alerts. Invites and root deletes remain Owner-only.'
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <GlassButton
                variant="primary"
                onClick={() => onSwitchStorage(ownUid)}
                className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap"
              >
                {tr(lang, 'Về kho của tôi', 'Back to Mine')}
              </GlassButton>
              <GlassButton
                onClick={async () => {
                  await onDeclineOrLeaveInvite(activeSharedInvite);
                  onSwitchStorage(ownUid);
                }}
                className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 whitespace-nowrap"
              >
                {tr(lang, 'Rời kho chung', 'Leave Shared')}
              </GlassButton>
            </div>
          </div>
        ) : (
          /* Biểu mẫu gửi lời mời Gmail & danh sách lời mời đã gửi (chỉ Chủ kho thấy) */
          <div className="space-y-4">
            <form onSubmit={handleSubmitInvite} className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  value={inviteGmail}
                  onChange={(e) => {
                    setInviteGmail(e.target.value);
                    if (inviteError) setInviteError('');
                  }}
                  placeholder={tr(lang, 'Nhập Gmail đồng nghiệp để mời làm Giáo viên (vd: giaovien@gmail.com)...', 'Enter colleague Gmail to invite as Teacher...')}
                  maxLength={160}
                  className="glass-input w-full rounded-xl pl-10 pr-4 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <GlassButton
                type="submit"
                variant="primary"
                disabled={inviteBusy || !inviteGmail.trim()}
                className="min-h-[44px] px-5 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap"
              >
                <UserPlus className="w-4 h-4" />
                <span>{inviteBusy ? tr(lang, 'Đang gửi...', 'Sending...') : tr(lang, 'Mời làm Giáo viên', 'Invite Teacher')}</span>
              </GlassButton>
            </form>

            {inviteError && (
              <div className="text-xs font-medium text-rose-600 dark:text-rose-400">{inviteError}</div>
            )}

            {sentInvites.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200/70 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 text-[11px] uppercase tracking-wider">
                      <th className="py-2.5 text-left font-semibold">{tr(lang, 'Gmail được mời', 'Invited Gmail')}</th>
                      <th className="py-2.5 text-left font-semibold">{tr(lang, 'Vai trò', 'Role')}</th>
                      <th className="py-2.5 text-left font-semibold">{tr(lang, 'Trạng thái', 'Status')}</th>
                      <th className="py-2.5 text-right font-semibold">{tr(lang, 'Thu hồi', 'Revoke')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/50 dark:divide-slate-700/40">
                    {sentInvites.map((inv) => (
                      <tr key={inv.id} className="hover:bg-blue-500/[0.04] transition-colors">
                        <td className="py-2.5 pr-3 font-medium">
                          <div>{inv.invitedEmail}</div>
                          {inv.teacherDisplayName && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">{inv.teacherDisplayName}</div>
                          )}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-blue-500/12 text-blue-700 dark:text-cyan-300 border border-blue-500/20 text-xs font-semibold">
                            {tr(lang, 'Giáo viên', 'Teacher')}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3">
                          {inv.status === 'active' ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                              <UserCheck className="w-3.5 h-3.5" />
                              {tr(lang, 'Đã tham gia kho chung', 'Active Teacher')}
                            </span>
                          ) : (
                            <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                              {tr(lang, 'Đang chờ Gmail này đăng nhập & chấp nhận', 'Pending Gmail sign-in & acceptance')}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              await onRevokeInvite(inv);
                              notify(tr(lang, `Đã thu hồi quyền của ${inv.invitedEmail}.`, `Revoked access for ${inv.invitedEmail}.`));
                            }}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-500/15 dark:text-rose-400 transition-colors"
                          >
                            {tr(lang, 'Xóa quyền', 'Revoke')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {tr(
                  lang,
                  'Chưa có giáo viên nào được mời. Nhập Gmail đồng nghiệp ở trên — khi họ đăng nhập bằng tài khoản Google đó, họ sẽ nhận lời mời và truy cập được vào kho dữ liệu chung này với vai trò Giáo viên.',
                  'No teachers invited yet. Enter a colleague Gmail above — once they sign in with Google, they can accept and collaborate in this shared Storage.'
                )}
              </p>
            )}
          </div>
        )}
      </GlassCard>

      {/* PHẦN 4: Bố cục 2 cột — Danh sách hồ sơ (trái) và Kho chi tiết cá nhân (phải) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Cột trái: Danh sách người dùng trong Storage */}
        <GlassCard interactive={false} className="lg:col-span-4 rounded-3xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold">{tr(lang, 'Danh sách trong Storage', 'Stored People')}</h2>
            <span className="text-xs font-mono tabular-nums px-2 py-0.5 rounded-lg glass-subtle text-slate-500 dark:text-slate-400">
              {storage.students.length}
            </span>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tr(lang, 'Tìm theo tên, mã hoặc SĐT...', 'Search by name, ID, or phone...')}
              className="glass-input w-full rounded-xl pl-9 pr-3 py-2.5 text-sm min-h-[44px]"
            />
          </div>

          {filteredStudents.length > 0 ? (
            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {filteredStudents.map((st) => {
                const selected = activeStudent?.id === st.id;
                return (
                  <GlassButton
                    key={st.id}
                    variant={selected ? 'primary' : 'subtle'}
                    onClick={() => {
                      onSelectStudent(st.id);
                      setEditingHabit(false);
                      setConfirmResetId(null);
                    }}
                    className="w-full text-left p-3.5 rounded-2xl min-h-[64px]"
                  >
                    <div className="flex items-center justify-between gap-3 w-full">
                      <div className="min-w-0 text-left">
                        <div className="font-semibold text-sm truncate">{st.name}</div>
                        <div className={`text-xs mt-0.5 truncate ${selected ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'}`}>
                          {st.stats.sessions} {tr(lang, 'phiên', 'sessions')} · {st.stats.alertCount} {tr(lang, 'cảnh báo', 'alerts')} · {st.stats.distractionStreak}/5
                        </div>
                        {st.phoneNumber && (
                          <div className={`text-[11px] mt-0.5 font-mono truncate inline-flex items-center gap-1 ${selected ? 'text-cyan-100' : 'text-blue-600 dark:text-cyan-400'}`}>
                            <Phone className="w-3 h-3 shrink-0" />
                            <span>{st.phoneNumber}</span>
                          </div>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono tabular-nums text-sm font-bold">
                          {st.stats.avgSei || st.habitBaseline.meanSei}
                        </div>
                        <div className={`text-[10px] font-semibold ${selected ? 'text-cyan-200' : st.habitBaseline.ready ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                          {st.habitBaseline.ready ? tr(lang, 'Đủ mốc', 'Ready') : tr(lang, 'Đang học', 'Learning')}
                        </div>
                      </div>
                    </div>
                  </GlassButton>
                );
              })}
            </div>
          ) : (
            <EmptyState
              icon={Users}
              title={storage.students.length === 0 ? tr(lang, 'Chưa có hồ sơ trong Storage', 'No profiles stored yet') : tr(lang, 'Không tìm thấy tên khớp', 'No matching profile')}
              description={storage.students.length === 0 ? tr(lang, 'Tạo hồ sơ đầu tiên để lưu thói quen sinh trắc học và phiên đo.', 'Create the first profile to track baselines and sessions.') : tr(lang, 'Thử từ khóa tìm kiếm khác.', 'Try another search query.')}
              action={
                storage.students.length === 0 ? (
                  <GlassButton
                    variant="primary"
                    onClick={() => setShowAddForm(true)}
                    className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>{tr(lang, 'Thêm người đầu tiên', 'Add First Person')}</span>
                  </GlassButton>
                ) : undefined
              }
            />
          )}
        </GlassCard>

        {/* Cột phải: Thói quen, ghi chú, cảnh báo & lịch sử phiên đo của người đang chọn */}
        <div className="lg:col-span-8 space-y-5">
          {activeStudent ? (
            <>
              <GlassCard interactive={false} className="rounded-3xl p-5 sm:p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200/60 dark:border-slate-700/50">
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                      {activeStudent.id} · {activeStudent.className} ·{' '}
                      {activeStudent.habitBaseline.ready
                        ? tr(lang, 'Mốc thói quen đã sẵn sàng', 'Habit baseline ready')
                        : tr(
                            lang,
                            `Cần thêm ${Math.max(0, 5 - activeStudent.stats.sessions)} phiên`,
                            `Needs ${Math.max(0, 5 - activeStudent.stats.sessions)} more sessions`
                          )}
                    </div>
                    <h2 className="text-xl sm:text-2xl font-bold mt-1">{activeStudent.name}</h2>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {!editingHabit ? (
                      <GlassButton
                        onClick={beginEdit}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>{tr(lang, 'Chỉnh ngưỡng', 'Edit')}</span>
                      </GlassButton>
                    ) : (
                      <GlassButton
                        variant="emerald"
                        onClick={saveEdit}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{tr(lang, 'Lưu ngưỡng', 'Save')}</span>
                      </GlassButton>
                    )}
                    <GlassButton
                      onClick={exportPersonBundle}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Xuất riêng', 'Export')}</span>
                    </GlassButton>
                    {confirmResetId === activeStudent.id ? (
                      <GlassButton
                        variant="danger"
                        onClick={async () => {
                          await onResetPersonHabits(activeStudent.id);
                          setConfirmResetId(null);
                          notify(tr(lang, 'Đã đặt lại dữ liệu thói quen cá nhân.', 'Personal habit data reset.'));
                        }}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold"
                      >
                        <span>{tr(lang, 'Xác nhận đặt lại', 'Confirm Reset')}</span>
                      </GlassButton>
                    ) : (
                      <GlassButton
                        onClick={() => setConfirmResetId(activeStudent.id)}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl text-rose-600 dark:text-rose-400 text-xs font-semibold"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{tr(lang, 'Đặt lại thói quen', 'Reset habits')}</span>
                      </GlassButton>
                    )}
                  </div>
                </div>

                {/* Nhập bằng tay & lưu số điện thoại cá nhân trực tiếp vào Storage */}
                <form
                  onSubmit={handleSavePhone}
                  className="glass-subtle rounded-2xl p-3.5 sm:p-4 space-y-2 border border-slate-200/70 dark:border-white/10"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                    <label
                      htmlFor={`storage-phone-${activeStudent.id}`}
                      className="text-xs font-bold flex items-center gap-1.5 text-slate-700 dark:text-slate-200 shrink-0"
                    >
                      <Phone className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0" />
                      <span>{tr(lang, 'Số điện thoại cá nhân (Storage):', 'Personal Phone (Storage):')}</span>
                    </label>
                    <div className="flex flex-1 items-center gap-2">
                      <input
                        id={`storage-phone-${activeStudent.id}`}
                        type="tel"
                        value={phoneDraft}
                        onChange={(e) => {
                          setPhoneDraft(e.target.value);
                          if (phoneError) setPhoneError('');
                        }}
                        placeholder={tr(
                          lang,
                          'Nhập bằng tay số điện thoại (vd: 0901 234 567)...',
                          'Enter phone number manually (e.g. +84 901 234 567)...'
                        )}
                        maxLength={PHONE_NUMBER_MAX_LENGTH}
                        className="glass-input flex-1 rounded-xl px-3.5 py-2 text-sm font-mono min-h-[40px]"
                      />
                      <GlassButton
                        type="submit"
                        variant={sanitizePhoneNumber(phoneDraft) !== (activeStudent.phoneNumber || '') ? 'primary' : 'subtle'}
                        disabled={savingPhone || sanitizePhoneNumber(phoneDraft) === (activeStudent.phoneNumber || '')}
                        className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap disabled:opacity-55"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{savingPhone ? tr(lang, 'Đang lưu...', 'Saving...') : tr(lang, 'Lưu SĐT', 'Save Phone')}</span>
                      </GlassButton>
                    </div>
                  </div>
                  {phoneError && (
                    <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{phoneError}</p>
                  )}
                </form>

                {/* Mục 4.1: Mô tả đánh giá thói quen do Bot chạy ngầm tự động ghi */}
                <div className="glass-subtle rounded-2xl p-4 space-y-2.5 border border-blue-500/20 dark:border-cyan-400/20">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold flex items-center gap-1.5 text-blue-700 dark:text-cyan-300">
                      <Sparkles className="w-4 h-4 shrink-0" />
                      <span>
                        {tr(
                          lang,
                          'Mô tả đánh giá tự động trong Storage (Chatbox chạy ngầm)',
                          'Auto-Evaluated Storage Description (Background Bot)'
                        )}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {activeStudent.habitBaseline.autoEvaluatedAt && (
                        <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {new Date(activeStudent.habitBaseline.autoEvaluatedAt).toLocaleString(
                            lang === 'en' ? 'en-US' : 'vi-VN',
                            { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }
                          )}
                        </span>
                      )}
                      {onRefreshBotEval && (
                        <GlassButton
                          onClick={async () => {
                            await onRefreshBotEval(activeStudent.id);
                            notify(
                              tr(
                                lang,
                                `Đã cập nhật mô tả đánh giá cho ${activeStudent.name}.`,
                                `Updated auto description for ${activeStudent.name}.`
                              )
                            );
                          }}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>{tr(lang, 'Cập nhật ngay', 'Refresh')}</span>
                        </GlassButton>
                      )}
                    </div>
                  </div>
                  <p className="text-xs sm:text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                    {activeStudent.habitBaseline.autoDescription ||
                      tr(
                        lang,
                        'Bot chạy ngầm sẽ tự động phân tích phiên đo và ghi mô tả thói quen của người này vào Storage ngay khi có dữ liệu mới.',
                        'The background bot will automatically evaluate sessions and write this person’s habit description into Storage.'
                      )}
                  </p>
                  {(activeStudent.habitBaseline.customTags || []).length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {(activeStudent.habitBaseline.customTags || []).map((tag) => (
                        <span
                          key={tag}
                          className="px-2.5 py-0.5 rounded-lg text-[11px] font-semibold bg-blue-500/12 dark:bg-cyan-400/12 text-blue-700 dark:text-cyan-200 border border-blue-500/20"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Mục 4.2: Bộ đếm chu kỳ 5 lần mất tập trung */}
                <div className="glass-subtle rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-xs font-bold flex items-center gap-1.5">
                      <Bell className="w-4 h-4 text-amber-500" />
                      <span>
                        {tr(lang, 'Chu kỳ thông báo mất tập trung (mỗi 5 lần = 1 thông báo)', '5-Episode Distraction Counter')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {tr(
                        lang,
                        `Hiện tại: ${activeStudent.stats.distractionStreak}/5 lần trong vòng hiện tại · Tổng cộng ${activeStudent.stats.totalDistractions} lần (${activeStudent.stats.alertCount} lần đã thông báo).`,
                        `Current cycle: ${activeStudent.stats.distractionStreak}/5 · Total ${activeStudent.stats.totalDistractions} episodes (${activeStudent.stats.alertCount} notifications logged).`
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {[1, 2, 3, 4, 5].map((step) => (
                      <span
                        key={step}
                        className={`w-7 h-7 rounded-xl font-mono text-xs font-bold flex items-center justify-center transition-colors ${
                          step <= activeStudent.stats.distractionStreak
                            ? 'bg-amber-500 text-white shadow-sm'
                            : 'glass-input text-slate-400'
                        }`}
                      >
                        {step}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Mục 4.3: Lưới thông số thói quen sinh trắc học cá nhân (chế độ xem / chỉnh sửa) */}
                {!editingHabit ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      {
                        label: tr(lang, 'SEI thường thấy', 'Usual SEI'),
                        value: `${activeStudent.habitBaseline.meanSei} (${activeStudent.habitBaseline.ciLow}–${activeStudent.habitBaseline.ciHigh})`,
                      },
                      {
                        label: tr(lang, 'Độ mở mắt EAR', 'Usual EAR'),
                        value: activeStudent.habitBaseline.usualEar.toFixed(3),
                      },
                      {
                        label: tr(lang, 'Nhịp chớp mắt', 'Blink Rate'),
                        value: `${activeStudent.habitBaseline.usualBpm} BPM`,
                      },
                      {
                        label: tr(lang, 'Khoảng cách ngồi', 'Sitting Distance'),
                        value: `${activeStudent.habitBaseline.preferredDistanceCm} cm`,
                      },
                      {
                        label: tr(lang, 'Ngưỡng quay đầu', 'Yaw Tolerance'),
                        value: `±${activeStudent.habitBaseline.thrLookYaw}°`,
                      },
                      {
                        label: tr(lang, 'Ngưỡng cúi đầu', 'Pitch Tolerance'),
                        value: `±${activeStudent.habitBaseline.thrLookPitch}°`,
                      },
                      {
                        label: tr(lang, 'Ngưỡng PERCLOS', 'PERCLOS Limit'),
                        value: `${(activeStudent.habitBaseline.thrPerclos * 100).toFixed(0)}%`,
                      },
                      {
                        label: tr(lang, 'Mẫu nhận diện mặt', 'Face Signatures'),
                        value: `${activeStudent.faceSignatures.length} ${tr(lang, 'mẫu', 'samples')}`,
                      },
                    ].map((item) => (
                      <div key={item.label} className="glass-subtle rounded-2xl p-3.5">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{item.label}</div>
                        <div className="mt-1 text-base font-bold font-mono tabular-nums">{item.value}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  draftHabit && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                      <label className="space-y-1">
                        <span>{tr(lang, 'SEI trung bình quen', 'Mean SEI')}</span>
                        <input
                          type="number"
                          value={draftHabit.meanSei}
                          onChange={(e) => setDraftHabit({ ...draftHabit, meanSei: Number(e.target.value) })}
                          className="glass-input w-full rounded-xl px-3 py-2 font-mono"
                        />
                      </label>
                      <label className="space-y-1">
                        <span>{tr(lang, 'EAR thường thấy', 'Usual EAR')}</span>
                        <input
                          type="number"
                          step="0.01"
                          value={draftHabit.usualEar}
                          onChange={(e) => setDraftHabit({ ...draftHabit, usualEar: Number(e.target.value) })}
                          className="glass-input w-full rounded-xl px-3 py-2 font-mono"
                        />
                      </label>
                      <label className="space-y-1">
                        <span>{tr(lang, 'Ngưỡng quay đầu (°)', 'Yaw limit (°)')}</span>
                        <input
                          type="number"
                          value={draftHabit.thrLookYaw}
                          onChange={(e) => setDraftHabit({ ...draftHabit, thrLookYaw: Number(e.target.value) })}
                          className="glass-input w-full rounded-xl px-3 py-2 font-mono"
                        />
                      </label>
                      <label className="space-y-1">
                        <span>{tr(lang, 'Ngưỡng cúi đầu (°)', 'Pitch limit (°)')}</span>
                        <input
                          type="number"
                          value={draftHabit.thrLookPitch}
                          onChange={(e) => setDraftHabit({ ...draftHabit, thrLookPitch: Number(e.target.value) })}
                          className="glass-input w-full rounded-xl px-3 py-2 font-mono"
                        />
                      </label>
                      <label className="space-y-1">
                        <span>{tr(lang, 'Khoảng cách quen (cm)', 'Distance (cm)')}</span>
                        <input
                          type="number"
                          value={draftHabit.preferredDistanceCm}
                          onChange={(e) =>
                            setDraftHabit({ ...draftHabit, preferredDistanceCm: Number(e.target.value) })
                          }
                          className="glass-input w-full rounded-xl px-3 py-2 font-mono"
                        />
                      </label>
                      <label className="flex items-center gap-2 pt-5">
                        <input
                          type="checkbox"
                          checked={draftHabit.ready}
                          onChange={(e) => setDraftHabit({ ...draftHabit, ready: e.target.checked })}
                          className="w-4 h-4 accent-blue-600"
                        />
                        <span>{tr(lang, 'Đánh dấu đủ mốc cá nhân', 'Mark baseline ready')}</span>
                      </label>
                    </div>
                  )
                )}

                {/* Mục 4.4: Ghi chú tự nghiên cứu & bảng vẽ viết tay */}
                <div className="pt-3 border-t border-slate-200/60 dark:border-slate-700/50 space-y-5">
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold flex items-center gap-2">
                        <BookOpen className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
                        <span>
                          {tr(
                            lang,
                            'Ghi chú tự nghiên cứu thói quen riêng',
                            'Personal Habit Self-Research Notes'
                          )}
                        </span>
                      </h3>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {tr(lang, 'Chọn nhãn rồi ghi nhận xét nghiên cứu', 'Tag & record observations')}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {(lang === 'en' ? RESEARCH_TAGS_EN : RESEARCH_TAGS_VI).map((tag) => {
                        const active = selectedTag === tag;
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => setSelectedTag(active ? '' : tag)}
                            className={`min-h-[34px] px-3 py-1 rounded-xl text-xs font-semibold transition-all ${
                              active
                                ? 'bg-blue-600 text-white shadow-sm'
                                : 'glass-subtle text-slate-700 dark:text-slate-200 hover:bg-blue-500/10'
                            }`}
                          >
                            {tag}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <textarea
                        rows={2}
                        value={newNote}
                        onChange={(e) => setNewNote(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            void addHabitNote();
                          }
                        }}
                        placeholder={tr(
                          lang,
                          'Ghi chú tự nghiên cứu: ví dụ hay cúi sát vở khi làm toán, chớp mắt nhanh khi ánh sáng yếu, tập trung tốt 15 phút đầu...',
                          'Self-research observation: e.g., leans close during math, blinks faster under dim light, peaks in first 15 min...'
                        )}
                        className="glass-input flex-1 rounded-xl px-3.5 py-2.5 text-sm min-h-[56px] resize-y"
                      />
                      <GlassButton
                        variant="primary"
                        onClick={() => void addHabitNote()}
                        disabled={!newNote.trim()}
                        className="min-h-[44px] sm:self-end px-4 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap disabled:opacity-50"
                      >
                        <Plus className="w-4 h-4" />
                        <span>{tr(lang, 'Lưu ghi chú', 'Save Note')}</span>
                      </GlassButton>
                    </div>

                    {activeStudent.habitBaseline.habitNotes.length > 0 ? (
                      <div className="divide-y divide-slate-200/60 dark:divide-slate-700/50 glass-subtle rounded-2xl px-4">
                        {activeStudent.habitBaseline.habitNotes.map((note, idx) => (
                          <div key={`${note}-${idx}`} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                            <span className="leading-relaxed">{note}</span>
                            <button
                              type="button"
                              onClick={() => void removeHabitNote(idx)}
                              aria-label="Delete note"
                              className="text-slate-400 hover:text-rose-500 p-2 shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {tr(lang, 'Chưa có ghi chú tự nghiên cứu nào.', 'No typed research habit notes yet.')}
                      </p>
                    )}
                  </div>

                  {/* Bảng vẽ ghi chú viết tay bằng chuột / cảm ứng / bút */}
                  <div className="pt-3 border-t border-slate-200/60 dark:border-slate-700/50 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold flex items-center gap-2">
                        <PenTool className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
                        <span>
                          {tr(lang, 'Viết tay ghi chú thói quen (Chuột / Cảm ứng / Bút)', 'Handwritten Habit Notes (Mouse / Touch / Stylus)')}
                        </span>
                      </h3>
                      <div className="flex items-center gap-1.5">
                        {PEN_COLORS.map((c) => (
                          <button
                            key={c.value}
                            type="button"
                            aria-label={c.label}
                            onClick={() => setPenColor(c.value)}
                            className={`w-7 h-7 rounded-full border-2 transition-transform ${
                              penColor === c.value ? 'scale-110 border-slate-900 dark:border-white shadow' : 'border-white/70 opacity-75'
                            }`}
                            style={{ backgroundColor: c.value }}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="glass-subtle rounded-2xl p-3 space-y-3">
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={handTitle}
                          onChange={(e) => setHandTitle(e.target.value)}
                          maxLength={64}
                          placeholder={tr(
                            lang,
                            'Tiêu đề bản viết tay (ví dụ: Sơ đồ tư thế, Ghi chú buổi tối...)',
                            'Handwritten note title (optional)...'
                          )}
                          className="glass-input flex-1 rounded-xl px-3.5 py-2 text-xs sm:text-sm min-h-[42px]"
                        />
                        <div className="flex flex-wrap gap-2">
                          <GlassButton
                            onClick={() => setPadPaths((prev) => prev.slice(0, -1))}
                            disabled={padPaths.length === 0}
                            className="min-h-[42px] px-3 py-1.5 rounded-xl text-xs font-semibold disabled:opacity-45"
                          >
                            <Undo2 className="w-3.5 h-3.5" />
                            <span>{tr(lang, 'Hoàn tác', 'Undo')}</span>
                          </GlassButton>
                          <GlassButton
                            onClick={() => {
                              setPadPaths([]);
                              setActiveStroke('');
                            }}
                            disabled={padPaths.length === 0 && !activeStroke}
                            className="min-h-[42px] px-3 py-1.5 rounded-xl text-xs font-semibold disabled:opacity-45"
                          >
                            <Eraser className="w-3.5 h-3.5" />
                            <span>{tr(lang, 'Xóa bảng', 'Clear')}</span>
                          </GlassButton>
                          <GlassButton
                            variant="primary"
                            onClick={() => void saveHandwrittenNote()}
                            disabled={padPaths.length === 0 && !activeStroke}
                            className="min-h-[42px] px-4 py-1.5 rounded-xl text-xs font-semibold disabled:opacity-45"
                          >
                            <Save className="w-3.5 h-3.5" />
                            <span>{tr(lang, 'Lưu viết tay', 'Save Handwriting')}</span>
                          </GlassButton>
                        </div>
                      </div>

                      <div className="relative rounded-xl overflow-hidden bg-white/95 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-700/80">
                        <svg
                          ref={padSvgRef}
                          viewBox="0 0 420 160"
                          onPointerDown={handlePadPointerDown}
                          onPointerMove={handlePadPointerMove}
                          onPointerUp={finishPadStroke}
                          onPointerCancel={finishPadStroke}
                          className="w-full h-44 sm:h-48 touch-none cursor-crosshair select-none block"
                        >
                          {[40, 80, 120].map((lineY) => (
                            <line
                              key={lineY}
                              x1="0"
                              y1={lineY}
                              x2="420"
                              y2={lineY}
                              stroke="currentColor"
                              strokeOpacity="0.1"
                              strokeDasharray="4 4"
                            />
                          ))}
                          {padPaths.map((d, idx) => (
                            <path
                              key={idx}
                              d={d}
                              fill="none"
                              stroke={penColor}
                              strokeWidth="2.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          ))}
                          {activeStroke && (
                            <path
                              d={activeStroke}
                              fill="none"
                              stroke={penColor}
                              strokeWidth="2.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          )}
                        </svg>
                        {padPaths.length === 0 && !activeStroke && (
                          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400">
                            {tr(
                              lang,
                              'Kéo ngón tay, bút hoặc chuột tại đây để viết tay thói quen riêng...',
                              'Draw or handwrite personal habit notes here using mouse, touch, or stylus...'
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {(activeStudent.habitBaseline.handwrittenNotes || []).length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {(activeStudent.habitBaseline.handwrittenNotes || []).map((hw) => (
                          <div key={hw.id} className="glass-subtle rounded-2xl p-3 space-y-2">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="min-w-0">
                                <div className="font-bold truncate">{hw.title}</div>
                                <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                  {new Date(hw.createdAt).toLocaleString([], {
                                    day: '2-digit',
                                    month: '2-digit',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => void removeHandwrittenNote(hw.id)}
                                aria-label="Delete handwritten note"
                                className="text-slate-400 hover:text-rose-500 p-1.5 shrink-0"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                            <div className="rounded-xl bg-white/95 dark:bg-slate-900/90 border border-slate-200/70 dark:border-slate-700/70 p-1.5">
                              <svg viewBox={`0 0 ${hw.width || 420} ${hw.height || 160}`} className="w-full h-28 block">
                                {hw.paths.map((d, i) => (
                                  <path
                                    key={i}
                                    d={d}
                                    fill="none"
                                    stroke={hw.color || '#3B82F6'}
                                    strokeWidth="2.8"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                ))}
                              </svg>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </GlassCard>

              {/* Mục 4.5: Nhật ký các lần thông báo mốc 5 lần mất tập trung của hồ sơ */}
              <GlassCard interactive={false} className="rounded-3xl p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold flex items-center gap-2">
                    <Bell className="w-4 h-4 text-rose-500" />
                    <span>
                      {tr(
                        lang,
                        `Các lần thông báo (mỗi 5 lần mất tập trung) của ${activeStudent.name}`,
                        `${activeStudent.name}'s 5-Episode Alert Log`
                      )}{' '}
                      ({personAlerts.length})
                    </span>
                  </h3>
                </div>
                {personAlerts.length > 0 ? (
                  <div className="divide-y divide-slate-200/60 dark:divide-slate-700/50">
                    {personAlerts.map((al) => (
                      <div key={al.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm">
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                              #{al.episodeMilestone} {tr(lang, 'lần', 'episodes')}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold">{ALERT_LABELS[al.type]?.[lang] || al.type}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-slate-500">SEI {al.sei}</span>
                          </div>
                          <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200">{al.message}</p>
                        </div>
                        <span className="font-mono text-xs text-slate-500 shrink-0">
                          {new Date(al.timestamp).toLocaleString([], {
                            day: '2-digit',
                            month: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-3 text-center">
                    {tr(
                      lang,
                      'Chưa có lần thông báo mốc 5 lần nào được lưu cho người này.',
                      'No 5-episode alerts stored for this person yet.'
                    )}
                  </p>
                )}
              </GlassCard>

              {/* Mục 4.6: Bảng lịch sử các phiên đo đã lưu của hồ sơ */}
              <GlassCard interactive={false} className="rounded-3xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold">
                    {tr(lang, `Lịch sử phiên đo của ${activeStudent.name}`, `${activeStudent.name}'s Stored Sessions`)} ({personSessions.length})
                  </h3>
                  {personSessions.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        downloadFile(
                          `sessions_${activeStudent.id}.csv`,
                          sessionsToCsv(personSessions),
                          'text/csv;charset=utf-8'
                        )
                      }
                      className="text-xs font-semibold text-blue-600 dark:text-cyan-400 hover:underline inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {tr(lang, 'Tải CSV phiên đo', 'Download CSV')}
                    </button>
                  )}
                </div>

                {personSessions.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs sm:text-sm">
                      <thead>
                        <tr className="border-b border-slate-200/70 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 text-[11px] uppercase tracking-wider">
                          <th className="py-2.5 text-left font-semibold">{tr(lang, 'Thời điểm', 'Time')}</th>
                          <th className="py-2.5 text-right font-semibold">{tr(lang, 'Phút', 'Min')}</th>
                          <th className="py-2.5 text-right font-semibold">{tr(lang, 'SEI TB', 'Avg SEI')}</th>
                          <th className="py-2.5 text-right font-semibold">EAR / MAR</th>
                          <th className="py-2.5 text-right font-semibold">{tr(lang, 'Mất TT', 'Distr.')}</th>
                          <th className="py-2.5 text-right font-semibold">{tr(lang, 'Nguồn', 'Source')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/50 dark:divide-slate-700/40">
                        {personSessions.map((ses) => (
                          <tr key={ses.id} className="hover:bg-blue-500/[0.04] transition-colors">
                            <td className="py-2.5 pr-3 font-mono text-xs">
                              {new Date(ses.endedAt).toLocaleString([], {
                                day: '2-digit',
                                month: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </td>
                            <td className="py-2.5 text-right font-mono tabular-nums">{ses.validMin}</td>
                            <td className="py-2.5 text-right font-mono tabular-nums font-bold">{ses.avgSei}</td>
                            <td className="py-2.5 text-right font-mono tabular-nums">
                              {ses.avgEar.toFixed(2)} / {ses.avgMar.toFixed(2)}
                            </td>
                            <td className="py-2.5 text-right font-mono tabular-nums">
                              {ses.distractionsInSession}
                            </td>
                            <td className="py-2.5 text-right text-xs text-slate-500 dark:text-slate-400">
                              {ses.identitySource}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                    {tr(lang, 'Chưa có phiên đo nào được lưu cho người này.', 'No measurement sessions stored yet.')}
                  </p>
                )}
              </GlassCard>
            </>
          ) : (
            <GlassCard interactive={false} className="rounded-3xl p-8">
              <EmptyState
                icon={Database}
                title={tr(lang, 'Chưa chọn hoặc chưa có hồ sơ', 'No profile selected or stored')}
                description={tr(
                  lang,
                  'Bấm "Thêm người mới" ở trên để tạo hồ sơ Storage cá nhân đầu tiên.',
                  'Click "Add Person" above to create your first Storage vault.'
                )}
              />
            </GlassCard>
          )}
        </div>
      </div>

      {/* PHẦN 5: Kho lưu trữ vật thể YOLO đã nhận diện trên Cloud Firestore */}
      <GlassCard interactive={false} className="rounded-3xl p-5 sm:p-6 space-y-4">
        {(() => {
          const allObjects = storage.objects || [];
          const inFrameCount = allObjects.filter((o) => o.currentlyInFrame).length;
          const phoneAlerts = allObjects.filter((o) => o.category === 'cell phone').reduce((acc, o) => acc + o.detectionCount, 0);
          const filteredObjects = allObjects.filter((o) => {
            const group =
              o.primaryGroup ||
              (o.isDistractor ? 'distractor' : getPrimaryObjectCategoryGroup(o.category));
            if (objectFilter === 'in_frame' && !o.currentlyInFrame) return false;
            if (objectFilter === 'study_tool' && group !== 'study_tool') return false;
            if (objectFilter === 'decor' && group !== 'decor') return false;
            if (objectFilter === 'distractor' && group !== 'distractor' && !o.isDistractor) return false;
            if (objectSearch.trim()) {
              const q = objectSearch.toLowerCase();
              return (
                o.labelVi.toLowerCase().includes(q) ||
                o.category.toLowerCase().includes(q) ||
                (o.botReasonVi || '').toLowerCase().includes(q)
              );
            }
            return true;
          });

          return (
            <>
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-3 border-b border-slate-200/60 dark:border-slate-700/50">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-blue-600 dark:text-cyan-400">
                      <Box className="w-4 h-4" />
                      {tr(lang, 'Dữ liệu vật thể YOLO trong Storage', 'YOLO Object Detection Cloud Vault')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
                      {inFrameCount} {tr(lang, 'đang trong khung hình', 'in frame now')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {allObjects.length} {tr(lang, 'loại đã từng xuất hiện', 'classes ever seen')}
                    </span>
                    {phoneAlerts > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-rose-600 dark:text-rose-400 font-semibold inline-flex items-center gap-1">
                          <Smartphone className="w-3.5 h-3.5" />
                          {phoneAlerts} {tr(lang, 'lượt điện thoại', 'phone alerts')}
                        </span>
                      </>
                    )}
                  </div>
                  <h2 className="text-lg sm:text-xl font-bold">
                    {tr(lang, 'Vật thể đang có mặt & đã từng lọt vào khung hình', 'Objects Currently In-Frame & Ever Seen')}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={objectSearch}
                      onChange={(e) => setObjectSearch(e.target.value)}
                      placeholder={tr(lang, 'Tìm vật thể hoặc lý do...', 'Search object or reason...')}
                      className="glass-input rounded-xl pl-9 pr-3 py-2 text-xs sm:text-sm min-h-[40px]"
                    />
                  </div>
                  {(
                    [
                      { id: 'all', label: tr(lang, 'Tất cả', 'All') },
                      { id: 'study_tool', label: tr(lang, 'Vật dụng học tập', 'Study Tools') },
                      { id: 'decor', label: tr(lang, 'Đồ trang trí / Gia dụng', 'Decor / Household') },
                      { id: 'distractor', label: tr(lang, 'Vật gây mất tập trung', 'Distractors') },
                      { id: 'in_frame', label: tr(lang, 'Đang trong khung', 'In Frame Now') },
                    ] as const
                  ).map((f) => (
                    <GlassButton
                      key={f.id}
                      variant={objectFilter === f.id ? 'primary' : 'subtle'}
                      onClick={() => setObjectFilter(f.id)}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold"
                    >
                      {f.label}
                    </GlassButton>
                  ))}
                </div>
              </div>

              {filteredObjects.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs sm:text-sm">
                    <thead>
                      <tr className="border-b border-slate-200/70 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 text-[11px] uppercase tracking-wider">
                        <th className="py-2.5 text-left font-semibold">{tr(lang, 'Vật thể & Phân loại ngữ cảnh', 'Object & Contextual Classification')}</th>
                        <th className="py-2.5 text-left font-semibold">{tr(lang, 'Trạng thái khung hình', 'Frame Status')}</th>
                        <th className="py-2.5 text-right font-semibold">{tr(lang, 'Số đợt lọt vào', 'Appearances')}</th>
                        <th className="py-2.5 text-right font-semibold">{tr(lang, 'Độ tin cậy Max', 'Peak Conf.')}</th>
                        <th className="py-2.5 text-right font-semibold">{tr(lang, 'Lần đầu thấy', 'First Seen')}</th>
                        <th className="py-2.5 text-right font-semibold">{tr(lang, 'Gần nhất', 'Last Seen')}</th>
                        <th className="py-2.5 text-right font-semibold">{tr(lang, 'Xóa', 'Del')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/50 dark:divide-slate-700/40">
                      {filteredObjects.map((obj) => {
                        const objGroup =
                          obj.primaryGroup ||
                          (obj.isDistractor ? 'distractor' : getPrimaryObjectCategoryGroup(obj.category));
                        const objSubRole = obj.subRole || getObjectRole(obj.category);
                        const subRoleLabel =
                          objSubRole === 'decor'
                            ? tr(lang, 'Đồ trang trí', 'Decor')
                            : objSubRole === 'household'
                              ? tr(lang, 'Đồ gia dụng an toàn', 'Safe Household')
                              : objSubRole === 'ambiguous'
                                ? tr(lang, 'Thiết bị đa năng', 'Dual-Use Tech')
                                : objSubRole === 'study'
                                  ? tr(lang, 'Dụng cụ học tập', 'Study Supply')
                                  : tr(lang, 'Nhóm giải trí / xao nhãng', 'Leisure / Distractor');
                        const groupColorClass =
                          objGroup === 'distractor'
                            ? 'bg-rose-500/15 border-rose-500/35 text-rose-700 dark:text-rose-300'
                            : objGroup === 'decor'
                              ? 'bg-sky-500/15 border-sky-500/35 text-sky-700 dark:text-sky-300'
                              : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300';

                        return (
                        <tr key={obj.id} className="hover:bg-blue-500/[0.04] transition-colors">
                          <td className="py-2.5 pr-3 align-top">
                            <div className="font-semibold flex flex-wrap items-center gap-1.5">
                              {obj.category === 'cell phone' && (
                                <Smartphone className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                              )}
                              <span>{obj.labelVi}</span>
                              <span className="text-[11px] font-mono text-slate-400">({obj.category})</span>
                              <span className={`px-1.5 py-0.5 rounded-md border text-[10px] font-semibold ${groupColorClass}`}>
                                {getPrimaryGroupLabelVi(objGroup, lang)}
                              </span>
                              <span className="px-1.5 py-0.5 rounded-md bg-slate-500/10 border border-slate-400/30 text-[10px] text-slate-600 dark:text-slate-300">
                                {subRoleLabel}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${
                                  obj.evaluatedBy === 'gemini_prompt'
                                    ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30'
                                    : 'bg-slate-500/10 text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {obj.evaluatedBy === 'gemini_prompt'
                                  ? 'AI Prompt'
                                  : tr(lang, 'Cục bộ', 'Local')}
                              </span>
                            </div>
                            {obj.botReasonVi && (
                              <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 max-w-md leading-snug">
                                {obj.botReasonVi}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 pr-3">
                            {obj.currentlyInFrame ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                {tr(lang, 'Đang trong khung hình', 'In Frame Now')}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-500 dark:text-slate-400">
                                {tr(lang, 'Đã từng xuất hiện (đã rời khung)', 'Previously in frame')}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 text-right font-mono tabular-nums font-bold">
                            {obj.detectionCount}
                          </td>
                          <td className="py-2.5 text-right font-mono tabular-nums">
                            {Math.round((obj.maxConfidence || 0) * 100)}%
                          </td>
                          <td className="py-2.5 text-right font-mono text-xs text-slate-500">
                            {obj.firstSeenAt
                              ? new Date(obj.firstSeenAt).toLocaleString([], {
                                  day: '2-digit',
                                  month: '2-digit',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : '--'}
                          </td>
                          <td className="py-2.5 text-right font-mono text-xs text-slate-500">
                            {obj.lastSeenAt
                              ? new Date(obj.lastSeenAt).toLocaleString([], {
                                  day: '2-digit',
                                  month: '2-digit',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  second: '2-digit',
                                })
                              : '--'}
                          </td>
                          <td className="py-2.5 text-right">
                            {currentRole === 'owner' ? (
                              <button
                                type="button"
                                onClick={() => void onDeleteObject(obj.id)}
                                aria-label="Delete object record"
                                className="p-1.5 text-slate-400 hover:text-rose-500 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState
                  icon={Box}
                  title={allObjects.length === 0 ? tr(lang, 'Chưa có vật thể YOLO nào', 'No YOLO objects logged yet') : tr(lang, 'Không khớp bộ lọc vật thể', 'No matching objects')}
                  description={
                    allObjects.length === 0
                      ? tr(
                          lang,
                          'Hãy mở Camera AI hoặc Mô phỏng — mọi vật thể lọt vào khung hình sẽ tự lưu vào đây.',
                          'Open Camera AI or Simulation — detected objects will automatically appear here.'
                        )
                      : tr(lang, 'Thử đổi bộ lọc hoặc từ khóa tìm kiếm.', 'Try another filter or search query.')
                  }
                />
              )}
            </>
          );
        })()}
      </GlassCard>
    </div>
  );
}
