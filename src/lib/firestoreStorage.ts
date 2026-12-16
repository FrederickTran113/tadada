/**
 * ============================================================================
 * TỆP: src/lib/firestoreStorage.ts
 * VAI TRÒ: Tầng truy xuất & đồng bộ dữ liệu thời gian thực với Cloud Firestore
 *          (hồ sơ học sinh, phiên đo, cảnh báo, phân tích AI, vật thể & lời mời)
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Cấu hình mặc định & chuẩn hóa chuyển đổi dữ liệu StudentProfile
 *   - PHẦN 2: Khởi tạo kho gốc người dùng & lắng nghe đồng bộ 6 collection thời gian thực
 *   - PHẦN 3: Các hàm ghi/xóa CRUD cho cài đặt, học sinh, phiên đo, cảnh báo & phân tích
 *   - PHẦN 4: Theo dõi vật thể phát hiện & quản lý lời mời cộng tác giáo viên qua Gmail
 * ============================================================================
 */

import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type {
  ActivityLogEntry,
  AiAnalysisReport,
  AlertRecord,
  AppSettings,
  ClassContextId,
  DetectedObjectRecord,
  HandwrittenNote,
  MeasurementSession,
  ObjectEvaluationSource,
  ObjectPrimaryGroup,
  ObjectRole,
  StorageSnapshot,
  StudentProfile,
  TeacherInvite,
} from '../types';
import { db, handleFirestoreError, OperationType } from './firebaseClient';
import { getObjectRole, getPrimaryObjectCategoryGroup } from './objectLabels';
import { sanitizePhoneNumber } from './storageClient';

// ============================================================================
// PHẦN 1: CẤU HÌNH MẶC ĐỊNH & CHUẨN HÓA CHUYỂN ĐỔI DỮ LIỆU STUDENTPROFILE
// ============================================================================

/** Tạo bộ cài đặt mặc định cho tài khoản mới */
export function createDefaultSettings(): AppSettings {
  return {
    className: 'Nhóm 1',
    schoolYear: '2026–2027',
    tier: 'promax',
    lang: 'vi',
    theme: 'light',
    soundEnabled: true,
    autoBackup: true,
    retentionDays: 90,
    thresholds: {
      minRepeats: 2,
      personalRepeats: 4,
      cooldownSec: 300,
    },
    camera: {
      delegate: 'GPU',
      resolution: 'auto',
      maxFaces: 6,
      scanRate: 2,
      sensitivity: 1,
      autoId: true,
      autoEnrollNew: true,
      recPeers: true,
    },
  };
}

export function createEmptySnapshot(): StorageSnapshot {
  return {
    students: [],
    sessions: [],
    alerts: [],
    analyses: [],
    objects: [],
    activity: [],
    settings: createDefaultSettings(),
    classContext: 'lecture',
    updatedAt: new Date().toISOString(),
  };
}

function sanitizeId(raw: string, fallbackPrefix: string, maxLen: number): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, maxLen);
  if (cleaned.length >= 2) return cleaned;
  return `${fallbackPrefix}_${Date.now()}`.slice(0, maxLen);
}

function serializeStudent(uid: string, s: StudentProfile, isCreate: boolean) {
  const cleanId = sanitizeId(s.id, 'HS', 32);
  const base = {
    id: cleanId,
    ownerId: uid,
    name: (s.name || 'Học sinh mới').trim().slice(0, 64),
    phoneNumber: sanitizePhoneNumber(s.phoneNumber),
    birthYear: Math.max(1950, Math.min(2035, Math.round(s.birthYear || 2014))),
    gender: (['Nam', 'Nữ', 'Khác'].includes(s.gender) ? s.gender : 'Khác') as StudentProfile['gender'],
    className: (s.className || 'Nhóm 1').trim().slice(0, 32),
    consent: {
      granted: Boolean(s.consent?.granted),
      note: String(s.consent?.note || '').slice(0, 200),
      updatedAt: String(s.consent?.updatedAt || new Date().toISOString()).slice(0, 40),
    },
    faceSignatureMaps: (s.faceSignatures || []).slice(0, 14).map((vec) => ({ vec })),
    habitBaseline: {
      ready: Boolean(s.habitBaseline.ready),
      meanSei: Number(s.habitBaseline.meanSei ?? 80),
      ciLow: Number(s.habitBaseline.ciLow ?? 70),
      ciHigh: Number(s.habitBaseline.ciHigh ?? 90),
      usualEar: Number(s.habitBaseline.usualEar ?? 0.28),
      usualMar: Number(s.habitBaseline.usualMar ?? 0.15),
      usualBpm: Number(s.habitBaseline.usualBpm ?? 16),
      thrGazeH: Number(s.habitBaseline.thrGazeH ?? 0.23),
      thrGazeV: Number(s.habitBaseline.thrGazeV ?? 0.20),
      thrLookYaw: Number(s.habitBaseline.thrLookYaw ?? 35),
      thrLookPitch: Number(s.habitBaseline.thrLookPitch ?? 35),
      thrPerclos: Number(s.habitBaseline.thrPerclos ?? 0.18),
      preferredDistanceCm: Number(s.habitBaseline.preferredDistanceCm ?? 55),
      habitNotes: (s.habitBaseline.habitNotes || []).slice(0, 30).map((n) => String(n).slice(0, 240)),
      handwrittenNotes: (s.habitBaseline.handwrittenNotes || []).slice(0, 12).map((hw) => ({
        id: String(hw.id || `HW_${Date.now()}`).slice(0, 48),
        title: String(hw.title || 'Ghi chú viết tay').slice(0, 80),
        color: String(hw.color || '#4f46e5').slice(0, 24),
        paths: (Array.isArray(hw.paths) ? hw.paths : []).slice(0, 50).map((p) => String(p).slice(0, 1500)),
        width: Number(hw.width || 420),
        height: Number(hw.height || 160),
        createdAt: String(hw.createdAt || new Date().toISOString()).slice(0, 40),
      })),
      customTags: (s.habitBaseline.customTags || []).slice(0, 15).map((t) => String(t).slice(0, 40)),
      autoDescription: String(s.habitBaseline.autoDescription || '').slice(0, 600),
      autoEvaluatedAt: String(s.habitBaseline.autoEvaluatedAt || '').slice(0, 40),
      updatedAt: String(s.habitBaseline.updatedAt || new Date().toISOString()).slice(0, 40),
    },
    stats: {
      sessions: Math.max(0, Math.round(s.stats.sessions || 0)),
      validMinutes: Math.max(0, Math.round(s.stats.validMinutes || 0)),
      avgSei: Math.max(0, Math.round(s.stats.avgSei || 0)),
      lowestSei: Math.max(0, Math.round(s.stats.lowestSei || 0)),
      lastMeasuredAt: s.stats.lastMeasuredAt ? String(s.stats.lastMeasuredAt).slice(0, 40) : null,
      ticDaysObserved: Math.max(0, Math.round(s.stats.ticDaysObserved || 0)),
      ticPatternDays: Math.max(0, Math.round(s.stats.ticPatternDays || 0)),
      distractionStreak: Math.max(0, Math.min(4, Math.round(s.stats.distractionStreak || 0))),
      totalDistractions: Math.max(0, Math.round(s.stats.totalDistractions || 0)),
      alertCount: Math.max(0, Math.round(s.stats.alertCount || 0)),
    },
    updatedAt: serverTimestamp(),
  };
  return isCreate ? { ...base, createdAt: serverTimestamp() } : base;
}

function deserializeStudent(raw: Record<string, unknown>): StudentProfile {
  const sigMaps = Array.isArray(raw.faceSignatureMaps)
    ? (raw.faceSignatureMaps as { vec?: number[] }[])
        .map((m) => (Array.isArray(m?.vec) ? m.vec : []))
        .filter((v) => v.length > 0)
    : [];
  const rawStats = (raw.stats || {}) as Record<string, unknown>;
  const rawHabit = (raw.habitBaseline || {}) as Record<string, unknown>;
  const rawConsent = (raw.consent || {}) as Record<string, unknown>;

  return {
    id: String(raw.id || ''),
    name: String(raw.name || ''),
    phoneNumber: typeof raw.phoneNumber === 'string' ? sanitizePhoneNumber(raw.phoneNumber) : '',
    birthYear: Number(raw.birthYear || 2014),
    gender: (raw.gender as StudentProfile['gender']) || 'Khác',
    className: String(raw.className || 'Nhóm 1'),
    consent: {
      granted: Boolean(rawConsent.granted ?? true),
      note: String(rawConsent.note || ''),
      updatedAt: String(rawConsent.updatedAt || new Date().toISOString()),
    },
    faceSignatures: sigMaps,
    habitBaseline: {
      ready: Boolean(rawHabit.ready),
      meanSei: Number(rawHabit.meanSei ?? 80),
      ciLow: Number(rawHabit.ciLow ?? 70),
      ciHigh: Number(rawHabit.ciHigh ?? 90),
      usualEar: Number(rawHabit.usualEar ?? 0.28),
      usualMar: Number(rawHabit.usualMar ?? 0.15),
      usualBpm: Number(rawHabit.usualBpm ?? 16),
      thrGazeH: Number(rawHabit.thrGazeH ?? 0.23),
      thrGazeV: Number(rawHabit.thrGazeV ?? 0.20),
      thrLookYaw: Number(rawHabit.thrLookYaw ?? 35),
      thrLookPitch: Number(rawHabit.thrLookPitch ?? 35),
      thrPerclos: Number(rawHabit.thrPerclos ?? 0.18),
      preferredDistanceCm: Number(rawHabit.preferredDistanceCm ?? 55),
      habitNotes: Array.isArray(rawHabit.habitNotes) ? (rawHabit.habitNotes as string[]) : [],
      handwrittenNotes: Array.isArray(rawHabit.handwrittenNotes)
        ? (rawHabit.handwrittenNotes as HandwrittenNote[])
        : [],
      customTags: Array.isArray(rawHabit.customTags) ? (rawHabit.customTags as string[]) : [],
      autoDescription: typeof rawHabit.autoDescription === 'string' ? rawHabit.autoDescription : '',
      autoEvaluatedAt: typeof rawHabit.autoEvaluatedAt === 'string' ? rawHabit.autoEvaluatedAt : '',
      updatedAt: String(rawHabit.updatedAt || new Date().toISOString()),
    },
    stats: {
      sessions: Number(rawStats.sessions || 0),
      validMinutes: Number(rawStats.validMinutes || 0),
      avgSei: Number(rawStats.avgSei || 0),
      lowestSei: Number(rawStats.lowestSei || 0),
      lastMeasuredAt: (rawStats.lastMeasuredAt as string | null) ?? null,
      ticDaysObserved: Number(rawStats.ticDaysObserved || 0),
      ticPatternDays: Number(rawStats.ticPatternDays || 0),
      distractionStreak: Number(rawStats.distractionStreak || 0),
      totalDistractions: Number(rawStats.totalDistractions || 0),
      alertCount: Number(rawStats.alertCount || 0),
    },
  };
}

// ============================================================================
// PHẦN 2: KHỞI TẠO KHO GỐC NGƯỜI DÙNG & LẮNG NGHE ĐỒNG BỘ 6 COLLECTION
// ============================================================================

/** Đảm bảo document gốc `users/{uid}` tồn tại trên Firestore khi người dùng đăng nhập lần đầu */
export async function ensureUserRoot(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
  if (!exists) {
    try {
      await setDoc(ref, {
        ownerId: user.uid,
        email: (user.email || 'user@google.com').trim().toLowerCase().slice(0, 160),
        displayName: (user.displayName || user.email || 'Người dùng Google').slice(0, 100),
        photoURL: (user.photoURL || '').slice(0, 512),
        classContext: 'lecture',
        settings: createDefaultSettings(),
        activity: [
          {
            id: `ACT_${Date.now()}`,
            timestamp: new Date().toISOString(),
            actor: (user.displayName || 'Tài khoản Google').slice(0, 64),
            action: 'Khởi tạo Storage riêng',
            detail: 'Tài khoản bắt đầu trống (0 người). Thêm tên mới để bắt đầu đo và lưu thói quen.',
          },
        ],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  }
}

/** Đăng ký lắng nghe đồng bộ thời gian thực cả 6 nhánh dữ liệu (cài đặt, học sinh, phiên, cảnh báo, phân tích, vật thể) */
export function subscribeUserStorage(
  targetOwnerUid: string,
  onChange: (next: StorageSnapshot) => void,
  onError: (err: Error) => void
): () => void {
  const uid = targetOwnerUid;
  const state: StorageSnapshot = createEmptySnapshot();
  let rootLoaded = false;
  let studentsLoaded = false;
  let sessionsLoaded = false;
  let alertsLoaded = false;
  let analysesLoaded = false;
  let objectsLoaded = false;

  const emit = () => {
    if (
      rootLoaded &&
      studentsLoaded &&
      sessionsLoaded &&
      alertsLoaded &&
      analysesLoaded &&
      objectsLoaded
    ) {
      onChange({
        ...state,
        updatedAt: new Date().toISOString(),
      });
    }
  };

  const userPath = `users/${uid}`;
  const unsubRoot = onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        state.settings = (d.settings as AppSettings) || createDefaultSettings();
        state.classContext = (d.classContext as ClassContextId) || 'lecture';
        state.activity = Array.isArray(d.activity) ? (d.activity as ActivityLogEntry[]) : [];
      }
      rootLoaded = true;
      emit();
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, userPath);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );

  const studentsPath = `users/${uid}/students`;
  const unsubStudents = onSnapshot(
    query(collection(db, 'users', uid, 'students'), where('ownerId', '==', uid), limit(200)),
    (snap) => {
      state.students = snap.docs.map((d) => deserializeStudent(d.data() as Record<string, unknown>));
      studentsLoaded = true;
      emit();
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, studentsPath);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );

  const sessionsPath = `users/${uid}/sessions`;
  const unsubSessions = onSnapshot(
    query(collection(db, 'users', uid, 'sessions'), where('ownerId', '==', uid), limit(250)),
    (snap) => {
      state.sessions = snap.docs
        .map((d) => {
          const raw = d.data() as Record<string, unknown>;
          return {
            id: String(raw.id || d.id),
            studentId: String(raw.studentId || ''),
            studentName: String(raw.studentName || ''),
            className: String(raw.className || ''),
            startedAt: String(raw.startedAt || ''),
            endedAt: String(raw.endedAt || ''),
            durationMin: Number(raw.durationMin || 1),
            validMin: Number(raw.validMin || 1),
            avgSei: Number(raw.avgSei || 0),
            minSei: Number(raw.minSei || 0),
            maxSei: Number(raw.maxSei || 0),
            avgEar: Number(raw.avgEar || 0.28),
            avgMar: Number(raw.avgMar || 0.14),
            avgBpm: Number(raw.avgBpm || 15),
            perclos: Number(raw.perclos || 0),
            avgDistanceCm: Number(raw.avgDistanceCm || 55),
            distractionsInSession: Number(raw.distractionsInSession || 0),
            alertsTriggered: Number(raw.alertsTriggered || 0),
            context: (raw.context as ClassContextId) || 'lecture',
            identitySource: (raw.identitySource as MeasurementSession['identitySource']) || 'manual',
            series: Array.isArray(raw.series) ? (raw.series as { minute: number; sei: number }[]) : [],
            notes: String(raw.notes || ''),
          };
        })
        .sort((a, b) => b.endedAt.localeCompare(a.endedAt));
      sessionsLoaded = true;
      emit();
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, sessionsPath);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );

  const alertsPath = `users/${uid}/alerts`;
  const unsubAlerts = onSnapshot(
    query(collection(db, 'users', uid, 'alerts'), where('ownerId', '==', uid), limit(250)),
    (snap) => {
      state.alerts = snap.docs
        .map((d) => {
          const raw = d.data() as Record<string, unknown>;
          return {
            id: String(raw.id || d.id),
            studentId: String(raw.studentId || ''),
            studentName: String(raw.studentName || ''),
            type: raw.type as AlertRecord['type'],
            level: (Number(raw.level) as 1 | 2 | 3) || 3,
            episodeMilestone: Number(raw.episodeMilestone || 5),
            message: String(raw.message || ''),
            sei: Number(raw.sei || 0),
            timestamp: String(raw.timestamp || ''),
            seen: Boolean(raw.seen),
          };
        })
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
      alertsLoaded = true;
      emit();
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, alertsPath);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );

  const analysesPath = `users/${uid}/analyses`;
  const unsubAnalyses = onSnapshot(
    query(collection(db, 'users', uid, 'analyses'), where('ownerId', '==', uid), limit(60)),
    (snap) => {
      state.analyses = snap.docs
        .map((d) => {
          const raw = d.data() as Record<string, unknown>;
          const createdAtTs = raw.createdAt as { toDate?: () => Date } | undefined;
          return {
            id: String(raw.id || d.id),
            targetType: (raw.targetType as 'student' | 'all') || 'student',
            studentId: String(raw.studentId || 'ALL'),
            studentName: String(raw.studentName || ''),
            summary: String(raw.summary || ''),
            trendDirection: (raw.trendDirection as AiAnalysisReport['trendDirection']) || 'stable',
            focusScoreAvg: Number(raw.focusScoreAvg || 0),
            peakWindow: String(raw.peakWindow || ''),
            distractionPattern: String(raw.distractionPattern || ''),
            recommendations: Array.isArray(raw.recommendations) ? (raw.recommendations as string[]) : [],
            timelinePoints: Array.isArray(raw.timelinePoints)
              ? (raw.timelinePoints as AiAnalysisReport['timelinePoints'])
              : [],
            createdAtIso: createdAtTs?.toDate ? createdAtTs.toDate().toISOString() : new Date().toISOString(),
          };
        })
        .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
      analysesLoaded = true;
      emit();
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, analysesPath);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );

  const objectsPath = `users/${uid}/objects`;
  const unsubObjects = onSnapshot(
    query(collection(db, 'users', uid, 'objects'), where('ownerId', '==', uid), limit(150)),
    (snap) => {
      state.objects = snap.docs
        .map((d) => {
          const raw = d.data() as Record<string, unknown>;
          const cat = String(raw.category || 'object');
          const primaryGroup: ObjectPrimaryGroup =
            raw.primaryGroup === 'study_tool' || raw.primaryGroup === 'decor' || raw.primaryGroup === 'distractor'
              ? raw.primaryGroup
              : raw.isDistractor
                ? 'distractor'
                : getPrimaryObjectCategoryGroup(cat);
          const subRole: ObjectRole =
            raw.subRole === 'study' ||
            raw.subRole === 'decor' ||
            raw.subRole === 'household' ||
            raw.subRole === 'ambiguous' ||
            raw.subRole === 'distractor'
              ? raw.subRole
              : getObjectRole(cat);
          const evaluatedBy: ObjectEvaluationSource =
            raw.evaluatedBy === 'gemini_prompt' ? 'gemini_prompt' : 'local_context';
          return {
            id: String(raw.id || d.id),
            category: cat,
            labelVi: String(raw.labelVi || raw.category || 'Vật thể'),
            currentlyInFrame: Boolean(raw.currentlyInFrame),
            detectionCount: Number(raw.detectionCount || 1),
            maxConfidence: Number(raw.maxConfidence || 0),
            isDistractor: Boolean(raw.isDistractor),
            primaryGroup,
            subRole,
            botReasonVi: raw.botReasonVi ? String(raw.botReasonVi) : undefined,
            evaluatedBy,
            firstSeenAt: String(raw.firstSeenAt || ''),
            lastSeenAt: String(raw.lastSeenAt || ''),
            lastExitedAt: raw.lastExitedAt ? String(raw.lastExitedAt) : null,
            recentAppearances: Array.isArray(raw.recentAppearances)
              ? (raw.recentAppearances as { seenAt: string; confidence: number }[]).slice(0, 10)
              : [],
          } satisfies DetectedObjectRecord;
        })
        .sort((a, b) => {
          if (a.currentlyInFrame !== b.currentlyInFrame) return a.currentlyInFrame ? -1 : 1;
          return b.lastSeenAt.localeCompare(a.lastSeenAt);
        });
      objectsLoaded = true;
      emit();
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, objectsPath);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );

  return () => {
    unsubRoot();
    unsubStudents();
    unsubSessions();
    unsubAlerts();
    unsubAnalyses();
    unsubObjects();
  };
}

// ============================================================================
// PHẦN 3: CÁC HÀM GHI/XÓA CRUD CHO CÀI ĐẶT, HỌC SINH, PHIÊN ĐO, CẢNH BÁO & PHÂN TÍCH
// ============================================================================

/** Cập nhật cài đặt lớp học, ngữ cảnh hoặc nhật ký hoạt động trên document gốc */
export async function updateUserRoot(
  uid: string,
  patch: Partial<{
    settings: AppSettings;
    classContext: ClassContextId;
    activity: ActivityLogEntry[];
    displayName: string;
    photoURL: string;
  }>
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const cleanPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.settings !== undefined) cleanPatch.settings = patch.settings;
    if (patch.classContext !== undefined) cleanPatch.classContext = patch.classContext;
    if (patch.activity !== undefined) cleanPatch.activity = patch.activity.slice(0, 40);
    if (patch.displayName !== undefined) cleanPatch.displayName = patch.displayName.slice(0, 100);
    if (patch.photoURL !== undefined) cleanPatch.photoURL = patch.photoURL.slice(0, 512);
    await updateDoc(doc(db, 'users', uid), cleanPatch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createStudentDoc(uid: string, student: StudentProfile): Promise<void> {
  const cleanId = sanitizeId(student.id, 'HS', 32);
  const path = `users/${uid}/students/${cleanId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'students', cleanId), serializeStudent(uid, { ...student, id: cleanId }, true));
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateStudentProfileFields(
  uid: string,
  student: StudentProfile
): Promise<void> {
  const path = `users/${uid}/students/${student.id}`;
  try {
    const serialized = serializeStudent(uid, student, false);
    await updateDoc(doc(db, 'users', uid, 'students', student.id), {
      name: serialized.name,
      phoneNumber: serialized.phoneNumber,
      birthYear: serialized.birthYear,
      gender: serialized.gender,
      className: serialized.className,
      consent: serialized.consent,
      faceSignatureMaps: serialized.faceSignatureMaps,
      habitBaseline: serialized.habitBaseline,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateStudentStatsAndHabits(
  uid: string,
  student: StudentProfile
): Promise<void> {
  const path = `users/${uid}/students/${student.id}`;
  try {
    const serialized = serializeStudent(uid, student, false);
    await updateDoc(doc(db, 'users', uid, 'students', student.id), {
      habitBaseline: serialized.habitBaseline,
      stats: serialized.stats,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteStudentCascade(
  uid: string,
  studentId: string,
  sessions: MeasurementSession[],
  alerts: AlertRecord[]
): Promise<void> {
  const path = `users/${uid}/students/${studentId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', uid, 'students', studentId));
    sessions
      .filter((s) => s.studentId === studentId)
      .slice(0, 150)
      .forEach((s) => batch.delete(doc(db, 'users', uid, 'sessions', s.id)));
    alerts
      .filter((a) => a.studentId === studentId)
      .slice(0, 150)
      .forEach((a) => batch.delete(doc(db, 'users', uid, 'alerts', a.id)));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveSessionDoc(uid: string, session: MeasurementSession): Promise<void> {
  const cleanId = sanitizeId(session.id, 'SES', 64);
  const path = `users/${uid}/sessions/${cleanId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'sessions', cleanId), {
      id: cleanId,
      ownerId: uid,
      studentId: session.studentId.slice(0, 32),
      studentName: session.studentName.slice(0, 64),
      className: session.className.slice(0, 32),
      startedAt: session.startedAt.slice(0, 40),
      endedAt: session.endedAt.slice(0, 40),
      durationMin: Number(session.durationMin || 1),
      validMin: Number(session.validMin || 1),
      avgSei: Number(session.avgSei || 0),
      minSei: Number(session.minSei || 0),
      maxSei: Number(session.maxSei || 0),
      avgEar: Number(session.avgEar || 0.28),
      avgMar: Number(session.avgMar || 0.14),
      avgBpm: Number(session.avgBpm || 15),
      perclos: Number(session.perclos || 0),
      avgDistanceCm: Number(session.avgDistanceCm || 55),
      distractionsInSession: Math.max(0, Math.round(session.distractionsInSession || 0)),
      alertsTriggered: Math.max(0, Math.round(session.alertsTriggered || 0)),
      context: session.context,
      identitySource: session.identitySource,
      series: (session.series || []).slice(0, 120),
      notes: (session.notes || '').slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function saveAlertDoc(uid: string, alert: AlertRecord): Promise<void> {
  const cleanId = sanitizeId(alert.id, 'ALT', 64);
  const path = `users/${uid}/alerts/${cleanId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'alerts', cleanId), {
      id: cleanId,
      ownerId: uid,
      studentId: alert.studentId.slice(0, 32),
      studentName: alert.studentName.slice(0, 64),
      type: alert.type,
      level: Math.max(1, Math.min(3, Math.round(alert.level))) as 1 | 2 | 3,
      episodeMilestone: Math.max(1, Math.round(alert.episodeMilestone || 5)),
      message: (alert.message || 'Cảnh báo mất tập trung').slice(0, 300),
      sei: Number(alert.sei || 0),
      timestamp: alert.timestamp.slice(0, 40),
      seen: Boolean(alert.seen),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function markAlertsSeenDocs(uid: string, alertIds: string[]): Promise<void> {
  if (!alertIds.length) return;
  const path = `users/${uid}/alerts`;
  try {
    const batch = writeBatch(db);
    alertIds.forEach((id) => {
      batch.update(doc(db, 'users', uid, 'alerts', id), {
        seen: true,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function saveAnalysisDoc(uid: string, report: AiAnalysisReport): Promise<void> {
  const cleanId = sanitizeId(report.id, 'AI', 64);
  const path = `users/${uid}/analyses/${cleanId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'analyses', cleanId), {
      id: cleanId,
      ownerId: uid,
      targetType: report.targetType,
      studentId: sanitizeId(report.studentId, 'ALL', 32),
      studentName: (report.studentName || 'Toàn bộ').slice(0, 64),
      summary: (report.summary || '').slice(0, 2000),
      trendDirection: report.trendDirection,
      focusScoreAvg: Number(report.focusScoreAvg || 0),
      peakWindow: (report.peakWindow || '').slice(0, 240),
      distractionPattern: (report.distractionPattern || '').slice(0, 600),
      recommendations: (report.recommendations || []).slice(0, 8).map((r) => String(r).slice(0, 300)),
      timelinePoints: (report.timelinePoints || []).slice(0, 60),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteAnalysisDoc(uid: string, analysisId: string): Promise<void> {
  const path = `users/${uid}/analyses/${analysisId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'analyses', analysisId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ============================================================================
// PHẦN 4: THEO DÕI VẬT THỂ PHÁT HIỆN & QUẢN LÝ LỜI MỜI CỘNG TÁC GIÁO VIÊN
// ============================================================================

/** Thêm mới hoặc cập nhật thông tin một vật thể phát hiện được vào subcollection `objects` */
export async function upsertDetectedObjectDoc(
  uid: string,
  params: {
    id: string;
    category: string;
    labelVi: string;
    confidence: number;
    isDistractor: boolean;
    primaryGroup?: ObjectPrimaryGroup;
    subRole?: ObjectRole;
    botReasonVi?: string;
    evaluatedBy?: ObjectEvaluationSource;
    incrementCount: boolean;
    currentlyInFrame: boolean;
    existing?: DetectedObjectRecord | null;
  }
): Promise<void> {
  const cleanId = sanitizeId(params.id, 'obj', 64);
  const path = `users/${uid}/objects/${cleanId}`;
  const nowIso = new Date().toISOString().slice(0, 40);
  const clampedConf = Math.max(0, Math.min(1, Number(params.confidence.toFixed(3))));
  const existing = params.existing;
  const cleanCategory = String(params.category || 'object').slice(0, 48);
  const resolvedPrimaryGroup: ObjectPrimaryGroup =
    params.primaryGroup ||
    existing?.primaryGroup ||
    (params.isDistractor ? 'distractor' : getPrimaryObjectCategoryGroup(cleanCategory));
  const resolvedSubRole: ObjectRole =
    params.subRole || existing?.subRole || getObjectRole(cleanCategory);
  const resolvedReason = String(
    params.botReasonVi ?? existing?.botReasonVi ?? ''
  )
    .trim()
    .slice(0, 240);
  const resolvedEvaluatedBy: ObjectEvaluationSource =
    params.evaluatedBy || existing?.evaluatedBy || 'local_context';

  try {
    if (!existing) {
      await setDoc(doc(db, 'users', uid, 'objects', cleanId), {
        id: cleanId,
        ownerId: uid,
        category: cleanCategory,
        labelVi: String(params.labelVi || cleanCategory || 'Vật thể').slice(0, 64),
        currentlyInFrame: Boolean(params.currentlyInFrame),
        detectionCount: 1,
        maxConfidence: clampedConf,
        isDistractor: Boolean(params.isDistractor),
        primaryGroup: resolvedPrimaryGroup,
        subRole: resolvedSubRole,
        botReasonVi: resolvedReason,
        evaluatedBy: resolvedEvaluatedBy,
        firstSeenAt: nowIso,
        lastSeenAt: nowIso,
        lastExitedAt: params.currentlyInFrame ? '' : nowIso,
        recentAppearances: [{ seenAt: nowIso, confidence: clampedConf }],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const nextCount = params.incrementCount
        ? Math.max(1, Math.round((existing.detectionCount || 0) + 1))
        : Math.max(1, Math.round(existing.detectionCount || 1));
      const nextMax = Math.max(existing.maxConfidence || 0, clampedConf);
      const nextRecent = params.incrementCount
        ? [{ seenAt: nowIso, confidence: clampedConf }, ...(existing.recentAppearances || [])].slice(0, 10)
        : (existing.recentAppearances || []).slice(0, 10);

      await updateDoc(doc(db, 'users', uid, 'objects', cleanId), {
        labelVi: String(params.labelVi || existing.labelVi).slice(0, 64),
        currentlyInFrame: Boolean(params.currentlyInFrame),
        detectionCount: nextCount,
        maxConfidence: nextMax,
        isDistractor: Boolean(params.isDistractor),
        primaryGroup: resolvedPrimaryGroup,
        subRole: resolvedSubRole,
        botReasonVi: resolvedReason,
        evaluatedBy: resolvedEvaluatedBy,
        lastSeenAt: nowIso,
        lastExitedAt: params.currentlyInFrame ? '' : nowIso,
        recentAppearances: nextRecent,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, existing ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function markDetectedObjectExitedDoc(uid: string, objectId: string): Promise<void> {
  const cleanId = sanitizeId(objectId, 'obj', 64);
  const path = `users/${uid}/objects/${cleanId}`;
  const nowIso = new Date().toISOString().slice(0, 40);
  try {
    await updateDoc(doc(db, 'users', uid, 'objects', cleanId), {
      currentlyInFrame: false,
      lastExitedAt: nowIso,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteDetectedObjectDoc(uid: string, objectId: string): Promise<void> {
  const cleanId = sanitizeId(objectId, 'obj', 64);
  const path = `users/${uid}/objects/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'objects', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

function hashEmailForInviteId(email: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < email.length; i += 1) {
    const ch = email.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(36)}_${h2.toString(36)}`;
}

function deserializeTeacherInvite(id: string, raw: Record<string, unknown>): TeacherInvite {
  const createdTs = raw.createdAt as { toDate?: () => Date } | undefined;
  const updatedTs = raw.updatedAt as { toDate?: () => Date } | undefined;
  return {
    id: String(raw.id || id),
    ownerUid: String(raw.ownerUid || ''),
    ownerEmail: String(raw.ownerEmail || ''),
    ownerDisplayName: String(raw.ownerDisplayName || 'Chủ kho'),
    className: String(raw.className || 'Nhóm 1'),
    invitedEmail: String(raw.invitedEmail || ''),
    role: 'teacher',
    status: raw.status === 'active' ? 'active' : 'pending',
    teacherUid: String(raw.teacherUid || ''),
    teacherDisplayName: String(raw.teacherDisplayName || ''),
    createdAtIso: createdTs?.toDate ? createdTs.toDate().toISOString() : new Date().toISOString(),
    updatedAtIso: updatedTs?.toDate ? updatedTs.toDate().toISOString() : new Date().toISOString(),
  };
}

/** Đăng ký lắng nghe danh sách lời mời chia sẻ kho dữ liệu mà chủ kho đã gửi */
export function subscribeSentTeacherInvites(
  ownerUid: string,
  onChange: (invites: TeacherInvite[]) => void,
  onError: (err: Error) => void
): () => void {
  const path = 'teacherInvites';
  return onSnapshot(
    query(collection(db, 'teacherInvites'), where('ownerUid', '==', ownerUid)),
    (snap) => {
      const list = snap.docs
        .map((d) => deserializeTeacherInvite(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
      onChange(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeReceivedTeacherInvites(
  userEmail: string,
  onChange: (invites: TeacherInvite[]) => void,
  onError: (err: Error) => void
): () => void {
  const normalized = userEmail.trim().toLowerCase();
  if (!normalized) {
    onChange([]);
    return () => {};
  }
  const path = 'teacherInvites';
  return onSnapshot(
    query(collection(db, 'teacherInvites'), where('invitedEmail', '==', normalized)),
    (snap) => {
      const list = snap.docs
        .map((d) => deserializeTeacherInvite(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
      onChange(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

/** Gửi lời mời chia sẻ kho dữ liệu lớp học qua địa chỉ Gmail của giáo viên đồng hành */
export async function inviteTeacherByGmail(params: {
  ownerUser: User;
  className: string;
  gmail: string;
}): Promise<TeacherInvite> {
  const ownerEmail = (params.ownerUser.email || '').trim().toLowerCase();
  const invitedEmail = params.gmail.trim().toLowerCase().slice(0, 160);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(invitedEmail)) {
    throw new Error('Địa chỉ Gmail không hợp lệ.');
  }
  if (!ownerEmail) {
    throw new Error('Tài khoản của bạn chưa có email xác thực.');
  }
  if (invitedEmail === ownerEmail) {
    throw new Error('Bạn đã là chủ sở hữu của kho dữ liệu này.');
  }

  const inviteId = sanitizeId(
    `INV_${params.ownerUser.uid.slice(0, 14)}_${hashEmailForInviteId(invitedEmail)}`,
    'INV',
    64
  );
  const path = `teacherInvites/${inviteId}`;
  const ownerDisplayName = (params.ownerUser.displayName || ownerEmail).slice(0, 100);
  const className = (params.className || 'Nhóm 1').trim().slice(0, 32);

  try {
    await setDoc(doc(db, 'teacherInvites', inviteId), {
      id: inviteId,
      ownerUid: params.ownerUser.uid,
      ownerEmail: ownerEmail.slice(0, 160),
      ownerDisplayName,
      className,
      invitedEmail,
      role: 'teacher',
      status: 'pending',
      teacherUid: '',
      teacherDisplayName: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  const nowIso = new Date().toISOString();
  return {
    id: inviteId,
    ownerUid: params.ownerUser.uid,
    ownerEmail,
    ownerDisplayName,
    className,
    invitedEmail,
    role: 'teacher',
    status: 'pending',
    teacherUid: '',
    teacherDisplayName: '',
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
}

export async function acceptTeacherInvite(user: User, invite: TeacherInvite): Promise<void> {
  const email = (user.email || '').trim().toLowerCase().slice(0, 160);
  const displayName = (user.displayName || email || 'Giáo viên').slice(0, 100);
  const path = `teacherInvites/${invite.id}`;

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'teacherInvites', invite.id), {
      status: 'active',
      teacherUid: user.uid,
      teacherDisplayName: displayName,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', invite.ownerUid, 'members', user.uid), {
      uid: user.uid,
      ownerId: invite.ownerUid,
      email,
      displayName,
      role: 'teacher',
      inviteId: invite.id,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function revokeOrRemoveTeacherInvite(
  ownerUid: string,
  invite: TeacherInvite
): Promise<void> {
  const path = `teacherInvites/${invite.id}`;
  try {
    const batch = writeBatch(db);
    if (invite.teacherUid) {
      batch.delete(doc(db, 'users', ownerUid, 'members', invite.teacherUid));
    }
    batch.delete(doc(db, 'teacherInvites', invite.id));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function leaveSharedStorage(teacherUid: string, invite: TeacherInvite): Promise<void> {
  const path = `users/${invite.ownerUid}/members/${teacherUid}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', invite.ownerUid, 'members', teacherUid));
    batch.delete(doc(db, 'teacherInvites', invite.id));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
