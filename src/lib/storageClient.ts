import type {
  Gender,
  MeasurementSession,
  StudentProfile,
} from '../types';

export function createNewStudent(
  name: string,
  opts?: {
    id?: string;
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
 * Recompute a student's personal habit baseline after saving a session.
 * Requires >= 5 sessions and >= 10 valid minutes to mark baseline as `ready`.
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

let sharedAudioCtx: AudioContext | null = null;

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
        // Ignore cleanup noise
      }
    };
    osc.start();
    osc.stop(ctx.currentTime + 0.24);
  } catch {
    // Ignore audio context autoplay blocks
  }
}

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
    ].join(',')
  );
  return '\ufeff' + [header.join(','), ...rows].join('\n');
}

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
