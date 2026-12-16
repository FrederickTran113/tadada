/**
 * ============================================================================
 * TỆP: src/lib/storageClient.ts
 * VAI TRÒ: Khởi tạo hồ sơ học sinh mặc định, cập nhật baseline thói quen sau mỗi phiên đo,
 *          phát âm thanh cảnh báo Web Audio và xuất dữ liệu CSV nhanh
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Khởi tạo hồ sơ học sinh & tính toán lại baseline thói quen cá nhân
 *   - PHẦN 2: Phát âm thanh cảnh báo qua Web Audio API dùng chung
 *   - PHẦN 3: Tiện ích tải file & chuyển đổi danh sách học sinh/phiên đo sang CSV
 * ============================================================================
 */

import type {
  Gender,
  MeasurementSession,
  StudentProfile,
} from '../types';

// ============================================================================
// PHẦN 1: KHỞI TẠO HỒ SƠ HỌC SINH & TÍNH TOÁN LẠI BASELINE THÓI QUEN CÁ NHÂN
// ============================================================================

/** Độ dài và định dạng hợp lệ dùng chung cho số điện thoại lưu trong Storage (đồng bộ với Firestore Rules) */
export const PHONE_NUMBER_MAX_LENGTH = 24;
export const PHONE_NUMBER_PATTERN = /^[+0-9().\s-]{0,24}$/;

/** Chuẩn hóa chuỗi số điện thoại nhập tay, loại bỏ ký tự không hợp lệ và giới hạn 24 ký tự */
export function sanitizePhoneNumber(raw?: string): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/[^+0-9().\s-]/g, '')
    .slice(0, PHONE_NUMBER_MAX_LENGTH)
    .trim();
}

/** Kiểm tra chuỗi số điện thoại nhập tay (cho phép để trống hoặc khớp định dạng chuẩn) */
export function isValidPhoneNumberInput(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed.length <= PHONE_NUMBER_MAX_LENGTH && PHONE_NUMBER_PATTERN.test(trimmed);
}

/** Khởi tạo một hồ sơ StudentProfile mới với các ngưỡng thói quen mặc định an toàn */
export function createNewStudent(
  name: string,
  opts?: {
    id?: string;
    phoneNumber?: string;
    birthYear?: number;
    gender?: Gender;
    className?: string;
    faceSignatures?: number[][];
  }
): StudentProfile {
  const now = new Date().toISOString();
  const suffix = `${Date.now().toString(36).slice(-4)}${Math.floor(10 + Math.random() * 89)}`.toUpperCase();
  const rawId = opts?.id ? opts.id.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') : `HS_${suffix}`;
  const id = rawId.slice(0, 32) || `HS_${suffix}`;

  return {
    id,
    name: name.trim().slice(0, 64) || 'Người dùng mới',
    phoneNumber: sanitizePhoneNumber(opts?.phoneNumber),
    birthYear: opts?.birthYear || 2014,
    gender: opts?.gender || 'Khác',
    className: (opts?.className || 'Nhóm 1').trim().slice(0, 32),
    consent: {
      granted: true,
      note: 'Đã xác nhận lưu thói quen và mẫu nhận diện',
      updatedAt: now,
    },
    faceSignatures: (opts?.faceSignatures || []).slice(0, 14),
    habitBaseline: {
      ready: false,
      meanSei: 80,
      ciLow: 70,
      ciHigh: 90,
      usualEar: 0.28,
      usualMar: 0.15,
      usualBpm: 16,
      thrGazeH: 0.23,
      thrGazeV: 0.20,
      thrLookYaw: 35,
      thrLookPitch: 35,
      thrPerclos: 0.18,
      preferredDistanceCm: 55,
      habitNotes: [],
      handwrittenNotes: [],
      customTags: [],
      autoDescription: '',
      autoEvaluatedAt: '',
      updatedAt: now,
    },
    stats: {
      sessions: 0,
      validMinutes: 0,
      avgSei: 0,
      lowestSei: 0,
      lastMeasuredAt: null,
      ticDaysObserved: 0,
      ticPatternDays: 0,
      distractionStreak: 0,
      totalDistractions: 0,
      alertCount: 0,
    },
  };
}

/**
 * Tính toán lại đường cơ sở thói quen cá nhân của học sinh sau khi lưu phiên đo.
 * Yêu cầu từ 5 phiên trở lên và tối thiểu 10 phút hợp lệ để đánh dấu `ready`.
 */
export function applySessionToStudent(
  student: StudentProfile,
  session: MeasurementSession,
  latestStreak?: number,
  extraDistractions = 0,
  extraAlerts = 0
): StudentProfile {
  const prevCount = student.stats.sessions;
  const nextCount = prevCount + 1;
  const nextValidMin = student.stats.validMinutes + session.validMin;
  const nextAvgSei = Math.round(
    (student.stats.avgSei * prevCount + session.avgSei) / Math.max(1, nextCount)
  );
  const nextLowest =
    student.stats.lowestSei > 0
      ? Math.min(student.stats.lowestSei, session.minSei)
      : session.minSei;

  const blend = (prev: number, next: number, weight = 0.3) =>
    Number((prev * (1 - weight) + next * weight).toFixed(3));

  const ready = nextCount >= 5 && nextValidMin >= 10;
  const meanSei =
    prevCount === 0
      ? session.avgSei
      : Math.round(blend(student.habitBaseline.meanSei, session.avgSei, 0.35));

  return {
    ...student,
    habitBaseline: {
      ...student.habitBaseline,
      ready,
      meanSei,
      ciLow: Math.max(35, meanSei - 9),
      ciHigh: Math.min(100, meanSei + 9),
      usualEar: blend(student.habitBaseline.usualEar, session.avgEar, 0.25),
      usualMar: blend(student.habitBaseline.usualMar, session.avgMar, 0.25),
      usualBpm: Math.round(blend(student.habitBaseline.usualBpm, session.avgBpm, 0.25)),
      preferredDistanceCm: Math.round(
        blend(student.habitBaseline.preferredDistanceCm, session.avgDistanceCm, 0.25)
      ),
      updatedAt: session.endedAt,
    },
    stats: {
      ...student.stats,
      sessions: nextCount,
      validMinutes: nextValidMin,
      avgSei: nextAvgSei,
      lowestSei: nextLowest,
      lastMeasuredAt: session.endedAt,
      ticDaysObserved: student.stats.ticDaysObserved + 1,
      distractionStreak:
        latestStreak !== undefined
          ? Math.max(0, Math.min(4, latestStreak))
          : student.stats.distractionStreak,
      totalDistractions: student.stats.totalDistractions + extraDistractions,
      alertCount: student.stats.alertCount + extraAlerts,
    },
  };
}

// ============================================================================
// PHẦN 2: PHÁT ÂM THANH CẢNH BÁO QUA WEB AUDIO API DÙNG CHUNG
// ============================================================================

let sharedAudioCtx: AudioContext | null = null;

/** Lấy hoặc khởi tạo AudioContext dùng chung để tránh tạo nhiều luồng âm thanh */
function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

/** Phát tiếng bíp cảnh báo nhẹ với tần số theo cấp độ (1: thấp, 2: vừa, 3: cao) */
export function playAlertBeep(level: 1 | 2 | 3 = 2): void {
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = level === 3 ? 880 : level === 2 ? 660 : 520;
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {
        // Bỏ qua lỗi dọn tài nguyên nút âm thanh
      }
    };
    osc.start();
    osc.stop(ctx.currentTime + 0.24);
  } catch {
    // Bỏ qua nếu trình duyệt chặn tự động phát âm thanh
  }
}

// ============================================================================
// PHẦN 3: TIỆN ÍCH TẢI FILE & CHUYỂN ĐỔI DANH SÁCH HỌC SINH/PHIÊN ĐO SANG CSV
// ============================================================================

/** Tạo URL tải xuống tệp bất kỳ từ chuỗi nội dung và kiểu MIME */
export function downloadFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Chuyển danh sách hồ sơ học sinh sang chuỗi CSV có UTF-8 BOM */
export function studentsToCsv(students: StudentProfile[]): string {
  const header = [
    'student_id',
    'name',
    'birth_year',
    'gender',
    'class',
    'consent',
    'sessions',
    'valid_min',
    'avg_sei',
    'total_distractions',
    'alerts_5x',
    'habit_ready',
    'phone_number',
  ];
  const rows = students.map((s) =>
    [
      s.id,
      `"${s.name.replace(/"/g, '""')}"`,
      s.birthYear,
      s.gender,
      s.className,
      s.consent.granted ? 'yes' : 'no',
      s.stats.sessions,
      s.stats.validMinutes,
      s.stats.avgSei,
      s.stats.totalDistractions,
      s.stats.alertCount,
      s.habitBaseline.ready ? 'ready' : 'learning',
      `"${sanitizePhoneNumber(s.phoneNumber).replace(/"/g, '""')}"`,
    ].join(',')
  );
  return '\ufeff' + [header.join(','), ...rows].join('\n');
}

/** Chuyển danh sách phiên đo tập trung sang chuỗi CSV có UTF-8 BOM */
export function sessionsToCsv(sessions: MeasurementSession[]): string {
  const header = [
    'session_id',
    'student_id',
    'student_name',
    'class',
    'started_at',
    'ended_at',
    'valid_min',
    'avg_sei',
    'min_sei',
    'avg_ear',
    'avg_mar',
    'avg_bpm',
    'perclos',
    'distance_cm',
    'distractions',
    'alerts_5x',
    'context',
  ];
  const rows = sessions.map((s) =>
    [
      s.id,
      s.studentId,
      `"${s.studentName.replace(/"/g, '""')}"`,
      s.className,
      s.startedAt,
      s.endedAt,
      s.validMin,
      s.avgSei,
      s.minSei,
      s.avgEar.toFixed(3),
      s.avgMar.toFixed(3),
      s.avgBpm,
      s.perclos.toFixed(3),
      s.avgDistanceCm,
      s.distractionsInSession,
      s.alertsTriggered,
      s.context,
    ].join(',')
  );
  return '\ufeff' + [header.join(','), ...rows].join('\n');
}
