/**
 * TỆP: src/lib/backgroundBot.ts
 * VAI TRÒ: Trợ lý nền (Background Bot) đánh giá ngữ cảnh vật thể, tổng hợp hồ sơ học sinh và giao tiếp với AI Backend.
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Kiểu dữ liệu & Đánh giá ngữ cảnh đồ vật (Học tập vs Trang trí vs Gia dụng vs Xao nhãng)
 *   - PHẦN 2: Hàm toán học xu hướng, định dạng thời gian & dựng chuỗi timeline SEI/Cảnh báo
 *   - PHẦN 3: Tính chữ ký thay đổi & Tự động viết mô tả thói quen từng học sinh / toàn lớp
 *   - PHẦN 4: Xử lý lệnh chat cục bộ & Định dạng kết quả nhận diện đồ vật
 *   - PHẦN 5: Điều phối gọi Gemini AI Backend & Tạo thông báo chatbox khi phát hiện vật thể
 */
import type {
  AiAnalysisReport,
  AiTimelinePoint,
  AlertRecord,
  BotChatMessage,
  BotDetectedItem,
  ClassContextId,
  DetectedObjectRecord,
  DeviceClassificationStatus,
  FineGrainedDeviceClass,
  LiveDetectedObject,
  MeasurementSession,
  ObjectContextEvaluationResult,
  ObjectEvaluationSource,
  ObjectInteractionContext,
  ObjectPrimaryGroup,
  ObjectRole,
  ObjectUsageStatus,
  StorageSnapshot,
  StudentProfile,
} from '../types';
import { ALERT_LABELS, CONTEXT_LABELS, type Lang } from './i18n';
import {
  buildObjectClassifierPromptGuide,
  getDistractorGroupVi,
  getObjectRole,
  getPrimaryGroupLabelVi,
  getPrimaryObjectCategoryGroup,
  normalizeObjectCategory,
  translateObjectLabelVi,
} from './objectLabels';
import { auth } from './firebaseClient';

// PHẦN 1: Kiểu dữ liệu & Đánh giá ngữ cảnh đồ vật
export interface ObjectContextSignals {
  category: string;
  labelVi?: string;
  confidence: number;
  bbox?: { x: number; y: number; width: number; height: number };
  nearHandPinch?: boolean;
  nearWrist?: boolean;
  nearFaceOrMouth?: boolean;
  gazeDirectedAtObject?: boolean;
  hasStudyToolsNearby?: boolean;
  studentHeadDownOrFocused?: boolean;
  fineGrainedClass?: FineGrainedDeviceClass;
  classificationStatus?: DeviceClassificationStatus;
  visualEvidence?: string[];
  lang?: Lang;
}

export interface BotObjectEvaluation {
  category: string;
  primaryGroup: ObjectPrimaryGroup;
  objectRole: ObjectRole;
  usageStatus: ObjectUsageStatus;
  isBeingUsed: boolean;
  isDistractor: boolean;
  usageVerdictVi: string;
  groupVi: string;
}

/**
 * Bộ đánh giá ngữ cảnh đồ vật chạy nền:
 * Xác định (1) vai trò bản chất (học tập / trang trí / gia dụng / đa năng / gây xao nhãng),
 * (2) học sinh có đang cầm hoặc nhìn trực tiếp vào vật đó không,
 * (3) kết luận cuối cùng xem vật thể có gây mất tập trung hay không.
 */
export function evaluateObjectContextWithBot(signals: ObjectContextSignals): BotObjectEvaluation {
  const lang: Lang = signals.lang || 'vi';
  const cat = normalizeObjectCategory(signals.category);
  const role = getObjectRole(cat);
  const area = signals.bbox ? signals.bbox.width * signals.bbox.height : 0.14;
  const aspect = signals.bbox ? signals.bbox.width / Math.max(0.01, signals.bbox.height) : 1;
  const centerY = signals.bbox ? signals.bbox.y + signals.bbox.height * 0.5 : 0.55;

  const isSmallBackgroundEdge =
    Boolean(signals.bbox) &&
    centerY < 0.44 &&
    area < 0.18 &&
    !signals.nearHandPinch &&
    !signals.nearWrist &&
    !signals.nearFaceOrMouth &&
    !signals.gazeDirectedAtObject;

  // Mục 1.1: Nhóm đồ trang trí nền (chậu cây, bức tranh, lọ hoa...) -> Luôn an toàn
  if (role === 'decor') {
    return {
      category: cat,
      primaryGroup: 'decor',
      objectRole: 'decor',
      usageStatus: 'decor_background',
      isBeingUsed: false,
      isDistractor: false,
      usageVerdictVi:
        lang === 'en'
          ? 'Decor item (Background ambiance — safe, not a distractor)'
          : 'Đồ trang trí nền · Không sử dụng (An toàn · Không gây mất tập trung)',
      groupVi: getDistractorGroupVi(cat, lang),
    };
  }

  // Mục 1.2: Nhóm đồ gia dụng (đèn bàn, ghế, bình nước, cốc, quạt, TV...)
  if (role === 'household') {
    if (cat === 'tv' && signals.gazeDirectedAtObject && !signals.hasStudyToolsNearby) {
      return {
        category: cat,
        primaryGroup: 'distractor',
        objectRole: 'household',
        usageStatus: 'active_distractor',
        isBeingUsed: true,
        isDistractor: true,
        usageVerdictVi:
          lang === 'en'
            ? 'Household TV · Student gazing without study tools (Distractor)'
            : 'Đồ gia dụng (TV) · Đang nhìn màn hình giải trí (Gây mất tập trung)',
        groupVi: lang === 'en' ? 'Household TV (Distracting)' : 'Đồ gia dụng đang xem giải trí',
      };
    }

    const isDrinking = Boolean(
      (cat === 'bottle' || cat === 'cup') && (signals.nearHandPinch || signals.nearFaceOrMouth)
    );
    return {
      category: cat,
      primaryGroup: 'decor',
      objectRole: 'household',
      usageStatus: 'household_background',
      isBeingUsed: isDrinking,
      isDistractor: false,
      usageVerdictVi: isDrinking
        ? lang === 'en'
          ? 'Household item · Drinking water briefly (Safe)'
          : 'Đồ gia dụng · Cầm uống nước bình thường (An toàn)'
        : lang === 'en'
          ? 'Household item · Room utility (Safe, non-distractor)'
          : 'Đồ gia dụng · Đặt cố định trong phòng (An toàn · Không gây mất tập trung)',
      groupVi: getDistractorGroupVi(cat, lang),
    };
  }

  // Mục 1.3: Thiết bị điện tử chưa đủ chứng cứ phân loại -> KHÔNG phạt hay cảnh báo nhầm
  if (
    cat === 'unknown electronic device' ||
    signals.fineGrainedClass === 'UNKNOWN_ELECTRONIC_DEVICE' ||
    signals.classificationStatus === 'INSUFFICIENT_EVIDENCE'
  ) {
    const evText =
      signals.visualEvidence && signals.visualEvidence.length > 0
        ? ` (${signals.visualEvidence.slice(0, 3).join(', ')})`
        : '';
    return {
      category: cat,
      primaryGroup: 'study_tool',
      objectRole: 'ambiguous',
      usageStatus: 'unused_background',
      isBeingUsed: Boolean(signals.nearHandPinch),
      isDistractor: false,
      usageVerdictVi:
        lang === 'en'
          ? `Unknown electronic device · Insufficient visual evidence between phone/calculator${evText} (No alert)`
          : `Thiết bị chưa đủ chứng cứ phân biệt điện thoại/máy tính${evText} · Không phát cảnh báo`,
      groupVi: getDistractorGroupVi('unknown electronic device', lang),
    };
  }

  // Mục 1.4: Dụng cụ học tập chính thức (bút, sách, vở, thước, máy tính cầm tay...)
  if (role === 'study') {
    const activeStudy = Boolean(
      signals.nearHandPinch || signals.studentHeadDownOrFocused || signals.gazeDirectedAtObject
    );
    const calcEvidence =
      cat === 'calculator' && signals.visualEvidence && signals.visualEvidence.length > 0
        ? ` [${signals.visualEvidence.slice(0, 2).join(', ')}]`
        : '';
    return {
      category: cat,
      primaryGroup: 'study_tool',
      objectRole: 'study',
      usageStatus: activeStudy ? 'active_study' : 'passive_study',
      isBeingUsed: activeStudy,
      isDistractor: false,
      usageVerdictVi: activeStudy
        ? lang === 'en'
          ? `Study tool${calcEvidence} · Actively used for learning (Focused)`
          : `Vật dụng học tập${calcEvidence} · Học sinh đang cầm/dùng để học (Tập trung)`
        : lang === 'en'
          ? `Study tool${calcEvidence} · Ready on study desk (Safe · Focused)`
          : `Vật dụng học tập${calcEvidence} · Đặt sẵn trên bàn học (An toàn · Tập trung)`,
      groupVi: getDistractorGroupVi(cat, lang),
    };
  }

  // Mục 1.5: Thiết bị đa năng (Laptop & Máy tính bảng: phân biệt học tập hay giải trí)
  if (role === 'ambiguous') {
    const handheldLandscapeGaming =
      cat === 'tablet' && signals.nearHandPinch && aspect >= 1.28 && !signals.hasStudyToolsNearby;
    const casualFaceViewing =
      signals.nearFaceOrMouth && !signals.hasStudyToolsNearby && !signals.studentHeadDownOrFocused;
    const isEntertainmentUse = handheldLandscapeGaming || casualFaceViewing;

    if (isEntertainmentUse) {
      return {
        category: cat,
        primaryGroup: 'distractor',
        objectRole: 'ambiguous',
        usageStatus: 'active_distractor',
        isBeingUsed: true,
        isDistractor: true,
        usageVerdictVi:
          lang === 'en'
            ? 'Dual-use tech · Handheld entertainment posture without study tools (Distractor)'
            : 'Thiết bị đa năng · Cầm ngang/xem giải trí, không kèm vở bút (Gây mất tập trung)',
        groupVi:
          lang === 'en'
            ? 'Personal Entertainment Tech (Distractor)'
            : 'Thiết bị dùng để giải trí (Gây mất tập trung)',
      };
    }

    const activeStudy = Boolean(
      signals.nearHandPinch || signals.gazeDirectedAtObject || signals.studentHeadDownOrFocused || signals.hasStudyToolsNearby
    );
    return {
      category: cat,
      primaryGroup: 'study_tool',
      objectRole: 'ambiguous',
      usageStatus: activeStudy ? 'active_study' : 'passive_study',
      isBeingUsed: activeStudy,
      isDistractor: false,
      usageVerdictVi: signals.hasStudyToolsNearby
        ? lang === 'en'
          ? 'Laptop / Tablet · Used alongside notebooks/pens (Study tool · Safe)'
          : 'Laptop / Tablet · Đang dùng kèm sách vở/bút (Vật dụng học tập · Tập trung)'
        : lang === 'en'
          ? 'Laptop / Tablet · Steady study posture (Safe · Focused)'
          : 'Laptop / Tablet · Đặt/sử dụng tư thế học tập nghiêm túc (An toàn)',
      groupVi:
        lang === 'en'
          ? 'Study Tech Device (Safe · Focused)'
          : 'Thiết bị học tập (An toàn · Tập trung)',
    };
  }

  // Mục 1.6: Nhóm vật dễ gây xao nhãng (điện thoại, tai nghe, đồ chơi, đồ ăn vặt...)
  const isWearable = cat === 'wireless earbuds' || cat === 'headphones' || cat === 'smartwatch' || cat === 'watch';
  const isToyOrPlush = [
    'teddy bear',
    'teddy',
    'toy car',
    'toy figure',
    'rubik cube',
    'fidget spinner',
    'pop it',
    'playing cards',
    'slime',
    'puzzle toy',
  ].includes(cat);

  // Đồng hồ thông minh đeo trên cổ tay nhưng học sinh không nhìn và không chạm tay -> An toàn
  if ((cat === 'smartwatch' || cat === 'watch') && signals.nearWrist && !signals.gazeDirectedAtObject && !signals.nearHandPinch) {
    return {
      category: cat,
      primaryGroup: 'distractor',
      objectRole: 'distractor',
      usageStatus: 'unused_background',
      isBeingUsed: false,
      isDistractor: false,
      usageVerdictVi:
        lang === 'en'
          ? 'Smartwatch · Worn passively on wrist without looking/tapping (Safe)'
          : 'Đồng hồ thông minh · Đeo trên tay, không nhìn hay thao tác (Không mất tập trung)',
      groupVi: getDistractorGroupVi(cat, lang),
    };
  }

  // Đồ chơi / vật nhỏ đặt xa trên kệ nền phía sau (không cầm, không nhìn) -> Không tính xao nhãng
  if (isSmallBackgroundEdge && cat !== 'cell phone' && cat !== 'game console') {
    return {
      category: cat,
      primaryGroup: isToyOrPlush ? 'decor' : 'distractor',
      objectRole: isToyOrPlush ? 'decor' : 'distractor',
      usageStatus: 'unused_background',
      isBeingUsed: false,
      isDistractor: false,
      usageVerdictVi:
        lang === 'en'
          ? 'Background shelf item · Untouched and outside active study gaze (Safe)'
          : 'Vật đặt phía sau nền · Học sinh không cầm/không nhìn (Không tính mất tập trung)',
      groupVi: getDistractorGroupVi(cat, lang),
    };
  }

  const isDirectlyUsed = Boolean(
    signals.nearHandPinch ||
      signals.nearFaceOrMouth ||
      signals.gazeDirectedAtObject ||
      (isWearable && signals.nearWrist && signals.gazeDirectedAtObject)
  );

  let usageVerdictVi: string;
  if (signals.nearHandPinch) {
    usageVerdictVi =
      lang === 'en'
        ? 'Actively holding/using in hand (Distractor)'
        : 'Đang cầm trực tiếp trên tay sử dụng → Gây mất tập trung';
  } else if (signals.nearFaceOrMouth) {
    usageVerdictVi =
      cat === 'wireless earbuds' || cat === 'headphones'
        ? lang === 'en'
          ? 'Wearing headphones/earbuds during lesson (Distractor)'
          : 'Đang đeo tai nghe khi học → Gây mất tập trung'
        : lang === 'en'
          ? 'Holding near face/mouth (Distractor)'
          : 'Đang đưa lên gần mặt/miệng → Gây mất tập trung';
  } else if (signals.gazeDirectedAtObject) {
    usageVerdictVi =
      lang === 'en'
        ? 'Eyes/head looking at distractor object (Distractor)'
        : 'Đang nhìn chú ý vào vật dụng giải trí → Gây mất tập trung';
  } else {
    usageVerdictVi =
      lang === 'en'
        ? 'Placed within reach on study desk (Distractor >=2s rule)'
        : 'Đặt ngay trong tầm với trên bàn học → Vật gây mất tập trung';
  }

  return {
    category: cat,
    primaryGroup: 'distractor',
    objectRole: 'distractor',
    usageStatus: 'active_distractor',
    isBeingUsed: isDirectlyUsed,
    isDistractor: true,
    usageVerdictVi,
    groupVi: getDistractorGroupVi(cat, lang),
  };
}

// PHẦN 2: Hàm toán học xu hướng, định dạng thời gian & dựng chuỗi timeline SEI/Cảnh báo
const AUTO_EVAL_NOTE_PREFIX_VI = '[Bot tự đánh giá] ';
const AUTO_EVAL_NOTE_PREFIX_EN = '[Bot Auto-Eval] ';

export interface StudentEvaluationOutcome {
  studentId: string;
  updatedStudent: StudentProfile;
  report: AiAnalysisReport;
  timelinePoints: AiTimelinePoint[];
  autoDescription: string;
  extractedTags: string[];
}

export interface BotChatResponse {
  replyText: string;
  chartTitle?: string;
  chartMode?: 'line' | 'bar';
  chartPoints?: AiTimelinePoint[];
  targetStudentId?: string;
  syncAction?: 'none' | 'student' | 'all';
}

function linearTrendSlope(values: number[]): number {
  if (values.length < 2) return 0;
  const n = values.length;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i++) {
    sumX += i;
    sumY += values[i];
    sumXY += i * values[i];
    sumXX += i * i;
  }
  const denom = n * sumXX - sumX * sumX;
  if (denom === 0) return 0;
  return (n * sumXY - sumX * sumY) / denom;
}

function stdDev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / values.length;
  return Math.sqrt(variance);
}

function computeTrendDirection(values: number[]): AiAnalysisReport['trendDirection'] {
  if (values.length < 2) return 'stable';
  const slope = linearTrendSlope(values);
  const spread = stdDev(values);
  if (slope >= 2.2) return 'improving';
  if (slope <= -2.2) return 'declining';
  if (spread >= 13) return 'mixed';
  return 'stable';
}

function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(11, 16) || '--:--';
  return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

function formatDateTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function buildTimelinePointsWithAlerts(
  sessions: MeasurementSession[],
  alerts: AlertRecord[]
): AiTimelinePoint[] {
  const ordered = [...sessions].sort(
    (a, b) => new Date(a.endedAt).getTime() - new Date(b.endedAt).getTime()
  );

  if (ordered.length === 0) {
    if (alerts.length === 0) return [];
    const sortedAlerts = [...alerts].sort(
      (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );
    return sortedAlerts.slice(-18).map((a) => ({
      label: formatDateTimeShort(a.timestamp),
      sei: Math.max(0, Math.min(100, Math.round(a.sei || 55))),
      alerts: 1,
    }));
  }

  if (ordered.length === 1) {
    const ses = ordered[0];
    const startMs = new Date(ses.startedAt).getTime();
    const endMs = new Date(ses.endedAt).getTime();
    const span = Math.max(1000, endMs - startMs);
    const pts = ses.series && ses.series.length > 0 ? ses.series : [{ minute: 1, sei: ses.avgSei }];
    const sessionAlerts = alerts.filter((a) => {
      if (a.studentId !== ses.studentId) return false;
      const t = new Date(a.timestamp).getTime();
      return t >= startMs - 60_000 && t <= endMs + 60_000;
    });
    const totalAlerts = Math.max(ses.alertsTriggered || 0, sessionAlerts.length, ses.distractionsInSession > 0 ? 1 : 0);

    return pts.slice(-24).map((p, idx) => {
      const ts =
        pts.length === 1
          ? endMs
          : Math.round(startMs + (idx / Math.max(1, pts.length - 1)) * span);
      let bucketAlerts = 0;
      if (sessionAlerts.length > 0) {
        const bucketStart = startMs + (idx / pts.length) * span - 5000;
        const bucketEnd = startMs + ((idx + 1) / pts.length) * span + 5000;
        bucketAlerts = sessionAlerts.filter((a) => {
          const t = new Date(a.timestamp).getTime();
          return t >= bucketStart && t <= bucketEnd;
        }).length;
      } else if (idx === pts.length - 1) {
        bucketAlerts = totalAlerts;
      }
      return {
        label: new Date(ts).toLocaleTimeString('vi-VN', {
          hour: '2-digit',
          minute: '2-digit',
          second: pts.length > 2 ? '2-digit' : undefined,
        }),
        sei: Math.max(0, Math.min(100, Math.round(p.sei))),
        alerts: bucketAlerts,
      };
    });
  }

  return ordered.slice(-28).map((ses) => {
    const startMs = new Date(ses.startedAt).getTime();
    const endMs = new Date(ses.endedAt).getTime();
    const matchedAlerts = alerts.filter((a) => {
      if (a.studentId !== ses.studentId) return false;
      const t = new Date(a.timestamp).getTime();
      return t >= startMs - 60_000 && t <= endMs + 60_000;
    }).length;
    const alertCount = Math.max(ses.alertsTriggered || 0, matchedAlerts);
    return {
      label: formatDateTimeShort(ses.endedAt),
      sei: Math.max(0, Math.min(100, Math.round(ses.avgSei))),
      alerts: alertCount,
    };
  });
}

// PHẦN 3: Tính chữ ký thay đổi & Tự động viết mô tả thói quen từng học sinh / toàn lớp
export function computeStudentEvalSignature(
  student: StudentProfile,
  sessions: MeasurementSession[],
  alerts: AlertRecord[],
  objects: DetectedObjectRecord[],
  lang: Lang
): string {
  const stSessions = sessions.filter((s) => s.studentId === student.id);
  const stAlerts = alerts.filter((a) => a.studentId === student.id);
  const latestSes = stSessions[0]?.endedAt || '';
  const latestAlert = stAlerts[0]?.timestamp || '';
  const distractorSig = objects
    .filter((o) => o.isDistractor)
    .map((o) => `${o.id}:${o.detectionCount}:${o.currentlyInFrame ? 1 : 0}`)
    .sort()
    .join(',');
  return [
    student.id,
    student.name,
    stSessions.length,
    latestSes,
    student.stats.avgSei,
    student.stats.totalDistractions,
    student.stats.alertCount,
    stAlerts.length,
    latestAlert,
    distractorSig,
    lang,
  ].join('|');
}

export function computeGlobalEvalSignature(storage: StorageSnapshot): string {
  const distractorSig = storage.objects
    .filter((o) => o.isDistractor)
    .map((o) => `${o.id}:${o.detectionCount}:${o.currentlyInFrame ? 1 : 0}`)
    .sort()
    .join(',');
  return [
    storage.students.length,
    storage.sessions.length,
    storage.sessions[0]?.endedAt || '',
    storage.alerts.length,
    storage.alerts[0]?.timestamp || '',
    storage.objects.length,
    distractorSig,
    storage.settings.lang,
  ].join('|');
}

function summarizeTopAlertTypes(alerts: AlertRecord[], lang: Lang): { topType: string; breakdown: string } {
  if (alerts.length === 0) {
    return {
      topType: '',
      breakdown: lang === 'en' ? 'No 5-episode distraction alerts logged yet.' : 'Chưa phát sinh cảnh báo mốc 5 lần mất tập trung.',
    };
  }
  const counts = new Map<string, number>();
  for (const a of alerts) {
    counts.set(a.type, (counts.get(a.type) || 0) + 1);
  }
  const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  const topCode = sorted[0][0];
  const labelFn = (code: string) => (ALERT_LABELS[code] ? ALERT_LABELS[code][lang] : code);
  const parts = sorted.slice(0, 3).map(([code, n]) => `${labelFn(code)} (${n})`);
  return {
    topType: topCode,
    breakdown:
      lang === 'en'
        ? `Main triggers across ${alerts.length} alerts: ${parts.join(', ')}.`
        : `Nguyên nhân chính qua ${alerts.length} lần cảnh báo: ${parts.join(', ')}.`,
  };
}

export function evaluateStudentForStorage(params: {
  student: StudentProfile;
  sessions: MeasurementSession[];
  alerts: AlertRecord[];
  objects: DetectedObjectRecord[];
  lang: Lang;
}): StudentEvaluationOutcome {
  const { student, sessions, alerts, objects, lang } = params;
  const stSessions = sessions
    .filter((s) => s.studentId === student.id)
    .sort((a, b) => new Date(a.endedAt).getTime() - new Date(b.endedAt).getTime());
  const stAlerts = alerts
    .filter((a) => a.studentId === student.id)
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  const timelinePoints = buildTimelinePointsWithAlerts(stSessions, stAlerts);
  const seiSeries = stSessions.map((s) => s.avgSei);
  const focusScoreAvg = seiSeries.length
    ? Math.round(seiSeries.reduce((a, b) => a + b, 0) / seiSeries.length)
    : Math.round(student.stats.avgSei || student.habitBaseline.meanSei || 0);

  const trendDirection = computeTrendDirection(seiSeries);

  const avgEar = stSessions.length
    ? Number((stSessions.reduce((a, s) => a + s.avgEar, 0) / stSessions.length).toFixed(3))
    : student.habitBaseline.usualEar;
  const avgMar = stSessions.length
    ? Number((stSessions.reduce((a, s) => a + s.avgMar, 0) / stSessions.length).toFixed(3))
    : student.habitBaseline.usualMar;
  const avgBpm = stSessions.length
    ? Math.round(stSessions.reduce((a, s) => a + s.avgBpm, 0) / stSessions.length)
    : student.habitBaseline.usualBpm;
  const avgPerclos = stSessions.length
    ? Number((stSessions.reduce((a, s) => a + s.perclos, 0) / stSessions.length).toFixed(3))
    : 0.08;
  const avgDist = stSessions.length
    ? Math.round(stSessions.reduce((a, s) => a + s.avgDistanceCm, 0) / stSessions.length)
    : student.habitBaseline.preferredDistanceCm;

  // Mục 3.1: Xác định khung giờ & ngữ cảnh đạt phong độ cao nhất
  const bestSession =
    stSessions.length > 0
      ? [...stSessions].sort((a, b) => b.avgSei - a.avgSei)[0]
      : null;
  const peakCtxLabel = bestSession
    ? CONTEXT_LABELS[bestSession.context]?.[lang] || bestSession.context
    : lang === 'en'
      ? 'Initial baseline'
      : 'Khởi tạo hồ sơ';
  const peakWindow = bestSession
    ? lang === 'en'
      ? `${formatTimeShort(bestSession.startedAt)}–${formatTimeShort(bestSession.endedAt)} (${peakCtxLabel}, SEI ${Math.round(bestSession.avgSei)})`
      : `${formatTimeShort(bestSession.startedAt)}–${formatTimeShort(bestSession.endedAt)} (${peakCtxLabel}, SEI ${Math.round(bestSession.avgSei)})`
    : lang === 'en'
      ? 'Awaiting first measured session'
      : 'Chờ phiên đo đầu tiên';

  const { topType, breakdown } = summarizeTopAlertTypes(stAlerts, lang);
  const distractorObjects = objects
    .filter((o) => o.isDistractor && (o.currentlyInFrame || o.detectionCount > 0))
    .sort((a, b) => b.detectionCount - a.detectionCount);
  const hasDistractorObjects = distractorObjects.length > 0;
  const distractorNamesText = distractorObjects
    .slice(0, 4)
    .map((o) => `${o.labelVi} (${o.detectionCount}x)`)
    .join(', ');

  // Mục 3.2: Mô tả cấp độ tập trung và xu hướng qua các phiên
  const tierDescVi =
    focusScoreAvg >= 82
      ? 'tập trung rất tốt và ổn định'
      : focusScoreAvg >= 70
        ? 'tập trung khá, giữ nhịp đều'
        : focusScoreAvg >= 55
          ? 'tập trung trung bình, dễ phân tán nhẹ'
          : 'cần hỗ trợ giữ nhịp chú ý';

  const trendTextVi =
    trendDirection === 'improving'
      ? 'xu hướng đang cải thiện rõ rệt qua các phiên'
      : trendDirection === 'declining'
        ? 'xu hướng giảm dần ở các phiên gần đây'
        : trendDirection === 'mixed'
          ? 'mức tập trung dao động theo từng giai đoạn'
          : 'nhịp tập trung duy trì ổn định';

  const tierDescEn =
    focusScoreAvg >= 82
      ? 'highly focused and consistent'
      : focusScoreAvg >= 70
        ? 'steadily engaged'
        : focusScoreAvg >= 55
          ? 'moderately focused with mild drift'
          : 'needs focus reinforcement';

  const trendTextEn =
    trendDirection === 'improving'
      ? 'clearly improving across recent sessions'
      : trendDirection === 'declining'
        ? 'gradually declining in recent sessions'
        : trendDirection === 'mixed'
          ? 'fluctuating between sessions'
          : 'holding steady';

  // Mục 3.3: Trích xuất thẻ hành vi nổi bật (tối đa 8 thẻ)
  const extractedTags: string[] = [];
  if (focusScoreAvg >= 80) extractedTags.push(lang === 'en' ? 'High Focus' : 'Tập trung cao');
  else if (focusScoreAvg > 0 && focusScoreAvg < 62) extractedTags.push(lang === 'en' ? 'Needs Check-in' : 'Cần nhắc tập trung');
  if (trendDirection === 'improving') extractedTags.push(lang === 'en' ? 'Improving' : 'Đang tiến bộ');
  if (avgEar < 0.24 || topType === 'DROWSY' || topType === 'PERCLOS_HIGH') {
    extractedTags.push(lang === 'en' ? 'Eye Fatigue Watch' : 'Cần nghỉ mắt');
  }
  if (topType === 'YAWN' || avgMar > 0.28) {
    extractedTags.push(lang === 'en' ? 'Yawn Signs' : 'Hay ngáp mỏi');
  }
  if (topType === 'LOOK_AWAY' || topType === 'VISUAL_DRIFT') {
    extractedTags.push(lang === 'en' ? 'Gaze Drift' : 'Dễ quay đầu / lệch nhìn');
  }
  if (topType === 'HEAD_DOWN') {
    extractedTags.push(lang === 'en' ? 'Head Bowed >3m' : 'Cúi đầu >3 phút');
  }
  if (avgDist < 42) extractedTags.push(lang === 'en' ? 'Sits Close' : 'Ngồi hơi sát màn hình');
  if (hasDistractorObjects) {
    extractedTags.push(
      lang === 'en'
        ? `Distractor: ${distractorObjects[0].labelVi}`
        : `Vật xao nhãng: ${distractorObjects[0].labelVi}`
    );
  }
  const finalTags = Array.from(new Set([...extractedTags, ...(student.habitBaseline.customTags || []).filter((t) => !extractedTags.includes(t))])).slice(0, 8);

  const nowIso = new Date().toISOString();
  const autoDescription =
    stSessions.length === 0 && stAlerts.length === 0
      ? lang === 'en'
        ? `${student.name}: Profile created in Storage. No completed camera sessions yet; background bot will automatically write focus trends and habit traits after the first session.`
        : `${student.name}: Đã lưu hồ sơ vào Storage (chưa có phiên đo). Bot chạy ngầm sẽ tự động đánh giá thói quen và ghi mô tả ngay khi có dữ liệu phiên đầu tiên.`
      : lang === 'en'
        ? `${student.name} is ${tierDescEn} (Avg SEI ${focusScoreAvg}/100 across ${stSessions.length} session(s), ${trendTextEn}). Habit profile: EAR ${avgEar.toFixed(2)}, ${avgBpm} blinks/min, sitting distance ~${avgDist} cm, ${student.stats.totalDistractions} distraction episodes (${stAlerts.length} 5x alerts). Peak focus: ${peakWindow}.`
        : `${student.name} có mức ${tierDescVi} (SEI TB ${focusScoreAvg}/100 qua ${stSessions.length} phiên, ${trendTextVi}). Thói quen ghi nhận: độ mở mắt EAR ${avgEar.toFixed(2)}, chớp mắt ${avgBpm} lần/phút, khoảng cách ngồi ~${avgDist} cm, tổng ${student.stats.totalDistractions} lần mất tập trung (${stAlerts.length} cảnh báo mốc 5). Đạt phong độ cao nhất lúc ${peakWindow}.`;

  const recommendations: string[] = [];
  if (avgEar < 0.24 || avgPerclos > 0.16 || topType === 'DROWSY' || topType === 'PERCLOS_HIGH') {
    recommendations.push(
      lang === 'en'
        ? 'Take a 2-minute eye-rest break every 20 minutes; eyelids show drowsiness/fatigue above baseline.'
        : 'Cho nghỉ mắt 2 phút sau mỗi 20 phút học vì chỉ số khép mí (EAR/PERCLOS) có dấu hiệu mỏi mắt.'
    );
  }
  if (topType === 'YAWN' || avgMar > 0.26) {
    recommendations.push(
      lang === 'en'
        ? 'Increase room ventilation or stand up briefly between tasks to reduce sustained yawning (>=7s).'
        : 'Tăng thông thoáng hoặc đứng dậy vận động nhẹ giữa buổi để giảm tình trạng ngáp kéo dài (>=7 giây).'
    );
  }
  if (topType === 'LOOK_AWAY' || topType === 'VISUAL_DRIFT') {
    recommendations.push(
      lang === 'en'
        ? 'Keep study materials centered directly below camera/screen to minimize lateral head turns.'
        : 'Đặt tài liệu học ngay trước mặt để giảm quay đầu lệch vùng quan sát.'
    );
  }
  if (topType === 'HEAD_DOWN') {
    recommendations.push(
      lang === 'en'
        ? 'During lecture/Q&A, keep head bowed under 3 minutes; continuous bowing >3m triggers distraction.'
        : 'Khi nghe giảng hoặc hỏi đáp, tránh cúi gầm mặt chép bài liên tục quá 3 phút để không bị ghi nhận mất tập trung.'
    );
  }
  if (avgDist < 42) {
    recommendations.push(
      lang === 'en'
        ? `Adjust seating posture back to 50–65 cm (currently averaging ~${avgDist} cm).`
        : `Điều chỉnh tư thế ngồi cách màn hình 50–65 cm (hiện trung bình ~${avgDist} cm hơi gần).`
    );
  }
  if (hasDistractorObjects) {
    recommendations.push(
      lang === 'en'
        ? `Keep non-study distractor items (${distractorNamesText}) out of the desk camera zone — 2s+ presence counts as a distraction.`
        : `Cất gọn vật dụng không phục vụ học tập (${distractorNamesText}) khỏi bàn học — hệ thống tính mất tập trung khi xuất hiện từ 2 giây.`
    );
  }
  if (recommendations.length < 3) {
    recommendations.push(
      lang === 'en'
        ? `Schedule demanding exercises during peak window (${peakWindow}) to maximize retention.`
        : `Ưu tiên làm bài tập trọng tâm vào khung hiệu suất cao (${peakWindow}).`
    );
    recommendations.push(
      lang === 'en'
        ? 'Maintain steady lighting so facial tracking and eye baselines stay accurate.'
        : 'Giữ ánh sáng ổn định phía trước mặt để hệ thống bám sát thói quen chính xác.'
    );
  }

  const summary =
    stSessions.length === 0 && stAlerts.length === 0
      ? autoDescription
      : `${autoDescription} ${breakdown}${
          hasDistractorObjects
            ? lang === 'en'
              ? ` Distractor objects logged (>=2s rule): ${distractorNamesText}.`
              : ` Vật thể gây mất tập trung đã ghi nhận (>=2 giây): ${distractorNamesText}.`
            : ''
        }`;

  // Làm mới dòng ghi chú tự động duy nhất trong habitNotes (giữ nguyên ghi chú của giáo viên)
  const cleanedUserNotes = (student.habitBaseline.habitNotes || []).filter(
    (n) => !n.startsWith(AUTO_EVAL_NOTE_PREFIX_VI) && !n.startsWith(AUTO_EVAL_NOTE_PREFIX_EN)
  );
  const botNoteLine = `${lang === 'en' ? AUTO_EVAL_NOTE_PREFIX_EN : AUTO_EVAL_NOTE_PREFIX_VI}${autoDescription}`.slice(0, 238);

  const updatedStudent: StudentProfile = {
    ...student,
    habitBaseline: {
      ...student.habitBaseline,
      autoDescription: autoDescription.slice(0, 580),
      autoEvaluatedAt: nowIso,
      customTags: finalTags,
      habitNotes: [botNoteLine, ...cleanedUserNotes].slice(0, 30),
      updatedAt: nowIso,
    },
  };

  const report: AiAnalysisReport = {
    id: `BOT_${student.id}_${Date.now()}`.slice(0, 64),
    targetType: 'student',
    studentId: student.id,
    studentName: student.name,
    summary: summary.slice(0, 1950),
    trendDirection,
    focusScoreAvg,
    peakWindow: peakWindow.slice(0, 235),
    distractionPattern: breakdown.slice(0, 580),
    recommendations: recommendations.slice(0, 6),
    timelinePoints,
    createdAtIso: nowIso,
  };

  return {
    studentId: student.id,
    updatedStudent,
    report,
    timelinePoints,
    autoDescription,
    extractedTags: finalTags,
  };
}

export function evaluateRosterOverall(storage: StorageSnapshot): AiAnalysisReport {
  const lang = storage.settings.lang;
  const sessions = [...storage.sessions].sort(
    (a, b) => new Date(a.endedAt).getTime() - new Date(b.endedAt).getTime()
  );
  const alerts = storage.alerts;
  const timelinePoints = buildTimelinePointsWithAlerts(sessions, alerts);
  const seiVals = sessions.map((s) => s.avgSei);
  const focusScoreAvg = seiVals.length
    ? Math.round(seiVals.reduce((a, b) => a + b, 0) / seiVals.length)
    : storage.students.length
      ? Math.round(
          storage.students.reduce((a, s) => a + (s.stats.avgSei || s.habitBaseline.meanSei), 0) /
            storage.students.length
        )
      : 0;

  const trendDirection = computeTrendDirection(seiVals);
  const { breakdown } = summarizeTopAlertTypes(alerts, lang);
  const bestSes = sessions.length ? [...sessions].sort((a, b) => b.avgSei - a.avgSei)[0] : null;
  const peakWindow = bestSes
    ? `${bestSes.studentName} · ${formatTimeShort(bestSes.startedAt)}–${formatTimeShort(bestSes.endedAt)} (SEI ${Math.round(bestSes.avgSei)})`
    : lang === 'en'
      ? 'Awaiting measurement sessions'
      : 'Chờ dữ liệu phiên đo đầu tiên';

  const topStudent = [...storage.students].sort((a, b) => (b.stats.avgSei || 0) - (a.stats.avgSei || 0))[0];
  const needsHelpStudent = [...storage.students]
    .filter((s) => s.stats.sessions > 0)
    .sort((a, b) => (a.stats.avgSei || 999) - (b.stats.avgSei || 999))[0];

  const summary =
    sessions.length === 0
      ? lang === 'en'
        ? `Background Focus Bot is monitoring ${storage.students.length} profile(s) in Storage. Start Camera or Simulation to record sessions and generate SEI + alert charts automatically.`
        : `Chatbox chạy ngầm đang theo dõi ${storage.students.length} hồ sơ trong Storage. Mở Camera hoặc Mô phỏng để ghi nhận phiên đo, hệ thống sẽ tự động vẽ đồ thị SEI và ghi mô tả từng học sinh.`
      : lang === 'en'
        ? `Evaluated ${storage.students.length} student(s) across ${sessions.length} stored sessions (Overall Avg SEI ${focusScoreAvg}/100, trend: ${trendDirection}). ${
            topStudent ? `Highest focus: ${topStudent.name} (SEI ${topStudent.stats.avgSei}). ` : ''
          }${
            needsHelpStudent && needsHelpStudent.id !== topStudent?.id
              ? `Needs extra attention: ${needsHelpStudent.name} (SEI ${needsHelpStudent.stats.avgSei}, ${needsHelpStudent.stats.totalDistractions} distractions). `
              : ''
          }${breakdown}`
        : `Chatbox chạy ngầm đã tổng hợp ${storage.students.length} học sinh qua ${sessions.length} phiên đo trong Storage (SEI trung bình ${focusScoreAvg}/100). ${
            topStudent ? `Tập trung cao nhất: ${topStudent.name} (SEI ${topStudent.stats.avgSei}). ` : ''
          }${
            needsHelpStudent && needsHelpStudent.id !== topStudent?.id
              ? `Cần chú ý thêm: ${needsHelpStudent.name} (SEI ${needsHelpStudent.stats.avgSei}, ${needsHelpStudent.stats.totalDistractions} lần mất tập trung). `
              : ''
          }${breakdown}`;

  const recommendations: string[] = [
    lang === 'en'
      ? 'Review the SEI line + crimson alert bars to pinpoint exact minutes where distraction spikes occur.'
      : 'Theo dõi các cột cảnh báo màu đỏ bên dưới đường SEI để xác định chính xác thời điểm học sinh dễ phân tâm.',
    lang === 'en'
      ? 'Check each student’s auto-written habit description in Storage to customize break schedules.'
      : 'Xem phần mô tả tự động trong Storage của từng học sinh để điều chỉnh nhịp nghỉ giải lao phù hợp.',
    lang === 'en'
      ? 'Keep distractor objects (especially phones) outside the desk area during active focus blocks.'
      : 'Loại bỏ điện thoại và vật gây xao nhãng khỏi khung bàn học trong thời gian tập trung.',
  ];

  return {
    id: `BOT_ALL_${Date.now()}`.slice(0, 64),
    targetType: 'all',
    studentId: 'ALL',
    studentName: lang === 'en' ? 'All Profiles' : 'Toàn bộ danh sách',
    summary: summary.slice(0, 1950),
    trendDirection,
    focusScoreAvg,
    peakWindow: peakWindow.slice(0, 235),
    distractionPattern: breakdown.slice(0, 580),
    recommendations,
    timelinePoints,
    createdAtIso: new Date().toISOString(),
  };
}

// PHẦN 4: Xử lý lệnh chat cục bộ & Định dạng kết quả nhận diện đồ vật
export function processBackgroundBotCommand(params: {
  query: string;
  storage: StorageSnapshot;
  selectedTargetId: string;
  liveDetectedObjects?: LiveDetectedObject[];
}): BotChatResponse {
  const { query, storage, selectedTargetId, liveDetectedObjects = [] } = params;
  const lang = storage.settings.lang;
  const q = query.trim().toLowerCase();

  // Tìm học sinh được nhắc trong câu hỏi theo tên hoặc mã, nếu không có thì lấy đối tượng đang chọn
  const mentionedStudent =
    storage.students.find(
      (s) => q.includes(s.name.toLowerCase()) || q.includes(s.id.toLowerCase())
    ) ||
    (selectedTargetId !== 'ALL'
      ? storage.students.find((s) => s.id === selectedTargetId) || null
      : null);

  const wantsWriteStorage =
    q.includes('ghi') ||
    q.includes('lưu') ||
    q.includes('storage') ||
    q.includes('mô tả') ||
    q.includes('mo ta') ||
    q.includes('cập nhật') ||
    q.includes('write') ||
    q.includes('save');

  const wantsChart =
    q.includes('biểu đồ') ||
    q.includes('bieu do') ||
    q.includes('đồ thị') ||
    q.includes('do thi') ||
    q.includes('sơ đồ') ||
    q.includes('so do') ||
    q.includes('chart') ||
    q.includes('graph') ||
    q.includes('plot');

  const wantsBarChart =
    q.includes('cột') || q.includes('cot') || q.includes('bar') || q.includes('column');

  const wantsHandheldComparison =
    q.includes('điện thoại') ||
    q.includes('dien thoai') ||
    q.includes('smartphone') ||
    q.includes('phone') ||
    q.includes('máy tính') ||
    q.includes('may tinh') ||
    q.includes('calculator') ||
    q.includes('cầm') ||
    q.includes('cam') ||
    q.includes('holding') ||
    q.includes('confidence') ||
    q.includes('tin cậy') ||
    q.includes('tin cay') ||
    q.includes('tại sao') ||
    q.includes('tai sao') ||
    q.includes('why');

  const wantsObjects =
    wantsHandheldComparison ||
    q.includes('vật thể') ||
    q.includes('vat the') ||
    q.includes('đồ vật') ||
    q.includes('do vat') ||
    q.includes('nhận diện') ||
    q.includes('nhan dien') ||
    q.includes('đồ dùng') ||
    q.includes('trang trí') ||
    q.includes('gia dụng') ||
    q.includes('chậu cây') ||
    q.includes('bức tranh') ||
    q.includes('vật nhỏ') ||
    q.includes('sử dụng') ||
    q.includes('yolo') ||
    q.includes('visible') ||
    q.includes('hiện có') ||
    q.includes('object');

  if (wantsObjects) {
    // Ưu tiên danh sách vật thể trực tiếp từ khung hình camera/mô phỏng, kết hợp với dữ liệu đã lưu trong Storage
    const activeLive = liveDetectedObjects.filter((o) => o.category !== 'person');
    if (activeLive.length > 0) {
      const liveLines = activeLive.map((o, idx) => {
        const detPct = Math.round((o.detectionConfidence ?? o.confidence) * 100);
        const clsPct = Math.round((o.classificationConfidence ?? o.confidence) * 100);
        const fg = o.fineGrainedClass || (o.category === 'calculator' ? 'HANDHELD_CALCULATOR' : o.category === 'cell phone' ? 'SMARTPHONE' : 'OTHER_OBJECT');
        const status = o.classificationStatus || 'CONFIRMED';
        const ev = o.visualEvidence?.length ? o.visualEvidence.slice(0, 4).join(', ') : (lang === 'en' ? 'frame ROI features' : 'đặc trưng bề mặt ROI');
        const trackTag = o.trackingId ? ` · Track ${o.trackingId}` : '';
        const holdTag = o.interactionSignals?.nearHandPinch
          ? lang === 'en' ? 'In hand' : 'Đang cầm trên tay'
          : lang === 'en' ? 'On desk/scene' : 'Trên bàn/khung hình';
        return `${idx + 1}. ${o.labelVi} [${fg} · ${status}${trackTag}] — ${holdTag} | Det ${detPct}% / Cls ${clsPct}% | ${lang === 'en' ? 'Evidence' : 'Chứng cứ'}: ${ev}`;
      });

      const unknownCount = activeLive.filter(
        (o) => o.category === 'unknown electronic device' || o.fineGrainedClass === 'UNKNOWN_ELECTRONIC_DEVICE'
      ).length;
      const calcCount = activeLive.filter((o) => o.category === 'calculator' || o.fineGrainedClass === 'HANDHELD_CALCULATOR').length;
      const phoneCount = activeLive.filter((o) => o.category === 'cell phone' || o.fineGrainedClass === 'SMARTPHONE').length;

      return {
        replyText:
          lang === 'en'
            ? `Live Tracked Frame Analysis (${activeLive.length} object(s) · ${calcCount} calculator, ${phoneCount} smartphone, ${unknownCount} uncertain):\n${liveLines.join('\n')}${unknownCount > 0 ? '\nNote: Unknown electronic devices are NOT flagged as distractors due to insufficient visual evidence.' : ''}`
            : `Phân tích trực tiếp trên khung hình (${activeLive.length} vật thể · ${calcCount} máy tính cầm tay, ${phoneCount} điện thoại, ${unknownCount} thiết bị chưa rõ):\n${liveLines.join('\n')}${unknownCount > 0 ? '\nLưu ý: Thiết bị chưa đủ chứng cứ thị giác KHÔNG bị gắn cờ mất tập trung.' : ''}`,
      };
    }

    const inFrame = storage.objects.filter((o) => o.currentlyInFrame);
    const distractors = storage.objects.filter((o) => o.isDistractor && o.detectionCount > 0);
    const safeItems = storage.objects.filter((o) => !o.isDistractor && o.detectionCount > 0);
    const studyItems = safeItems.filter((o) => getObjectRole(o.category) === 'study' || getObjectRole(o.category) === 'ambiguous');
    const decorAndHousehold = safeItems.filter((o) => {
      const r = getObjectRole(o.category);
      return r === 'decor' || r === 'household';
    });

    if (storage.objects.length === 0) {
      return {
        replyText:
          lang === 'en'
            ? 'No objects detected in the current live frame or Storage yet. Start Camera or upload an image — I distinguish Smartphone (front screen & rear camera lenses) vs Handheld Calculator (physical keypad & small LCD) vs Unknown Electronic Device (insufficient evidence, no false alert).'
            : 'Chưa có vật thể nào trong khung hình trực tiếp hoặc Storage. Hãy mở Camera hoặc tải ảnh lên — Trợ lý ảo phân biệt rạch ròi Điện thoại (màn hình/cụm camera sau) với Máy tính cầm tay (bàn phím vật lý + LCD nhỏ) và Thiết bị chưa rõ (thiếu chứng cứ -> không báo nhầm).',
      };
    }

    const distractorList = distractors
      .slice(0, 10)
      .map(
        (o) =>
          `${o.labelVi || translateObjectLabelVi(o.category)} [${getDistractorGroupVi(o.category, lang)}] (${Math.round(o.maxConfidence * 100)}%, ${o.currentlyInFrame ? (lang === 'en' ? 'in frame' : 'đang trong khung') : `${o.detectionCount}x`})${o.botReasonVi ? ` — ${o.botReasonVi}` : ''}`
      )
      .join('\n  • ');
    const studyList = studyItems
      .slice(0, 10)
      .map((o) => `${o.labelVi || translateObjectLabelVi(o.category)} (${Math.round(o.maxConfidence * 100)}%, ${o.detectionCount}x)${o.botReasonVi ? ` — ${o.botReasonVi}` : ''}`)
      .join('\n  • ');
    const decorList = decorAndHousehold
      .slice(0, 8)
      .map(
        (o) =>
          `${o.labelVi || translateObjectLabelVi(o.category)} [${getObjectRole(o.category) === 'decor' ? (lang === 'en' ? 'Decor' : 'Trang trí') : lang === 'en' ? 'Household' : 'Gia dụng'}]`
      )
      .join(', ');

    return {
      replyText:
        lang === 'en'
          ? `Session Object Recognition Summary (${inFrame.length} active in frame):\n• Study tools (Safe · Focused):\n  • ${studyList || 'None'}\n• Decor & Household (Safe): ${decorList || 'None'}\n• Potential distractors (>=2s rule):\n  • ${distractorList || 'None'}\nTip: Upload/paste an image below for frame-level fine-grained inspection.`
          : `Tổng hợp nhận diện vật thể trong phiên (${inFrame.length} đang hiện diện):\n• Dụng cụ học tập (An toàn · Tập trung):\n  • ${studyList || 'Chưa có'}\n• Đồ trang trí & Gia dụng (An toàn): ${decorList || 'Chưa có'}\n• Vật gây mất tập trung (>=2s):\n  • ${distractorList || 'Chưa có'}\nMẹo: Tải/dán ảnh bên dưới hoặc mở Kiểm thử Ma trận nhầm lẫn để đo độ chính xác thực tế.`,
    };
  }

  if (mentionedStudent && (q.includes('tất cả') === false && q.includes('toàn bộ') === false)) {
    const outcome = evaluateStudentForStorage({
      student: mentionedStudent,
      sessions: storage.sessions,
      alerts: storage.alerts,
      objects: storage.objects,
      lang,
    });
    return {
      replyText: wantsWriteStorage
        ? lang === 'en'
          ? `Evaluated ${mentionedStudent.name} and wrote description to Storage:\n${outcome.autoDescription}`
          : `Đã đánh giá ${mentionedStudent.name} và ghi mô tả trực tiếp vào Storage:\n${outcome.autoDescription}`
        : outcome.report.summary,
      chartTitle:
        wantsChart || wantsBarChart || outcome.timelinePoints.length > 0
          ? wantsBarChart
            ? lang === 'en'
              ? `SEI Bar Chart — ${mentionedStudent.name}`
              : `Biểu đồ cột SEI — ${mentionedStudent.name}`
            : lang === 'en'
              ? `Focus SEI & Alert Bars — ${mentionedStudent.name}`
              : `Đồ thị SEI & Cột cảnh báo — ${mentionedStudent.name}`
          : undefined,
      chartMode: wantsBarChart ? 'bar' : 'line',
      chartPoints: outcome.timelinePoints,
      targetStudentId: mentionedStudent.id,
      syncAction: wantsWriteStorage ? 'student' : 'none',
    };
  }

  // Đánh giá tổng thể cả lớp / vẽ biểu đồ / ghi hàng loạt vào Storage
  const overall = evaluateRosterOverall(storage);
  return {
    replyText: wantsWriteStorage
      ? lang === 'en'
        ? `Updated evaluations & descriptions in Storage for all ${storage.students.length} profile(s). ${overall.summary}`
        : `Đã đánh giá toàn bộ ${storage.students.length} học sinh và ghi mô tả vào Storage. ${overall.summary}`
      : overall.summary,
    chartTitle:
      wantsChart || wantsBarChart || overall.timelinePoints.length > 0
        ? wantsBarChart
          ? lang === 'en'
            ? 'Overall Focus SEI Bar Chart'
            : 'Biểu đồ cột SEI theo thời gian (Toàn bộ)'
          : lang === 'en'
            ? 'Overall Focus SEI & Alert Bars Over Time'
            : 'Sơ đồ SEI & Cột cảnh báo theo thời gian (Toàn bộ)'
        : undefined,
    chartMode: wantsBarChart ? 'bar' : 'line',
    chartPoints: overall.timelinePoints,
    targetStudentId: 'ALL',
    syncAction: wantsWriteStorage ? 'all' : 'none',
  };
}

export function formatRecognizedObjectsReply(items: BotDetectedItem[], lang: Lang): string {
  if (items.length === 0) {
    return lang === 'en'
      ? 'No distinct objects met the confidence threshold in this photo. Try a clearer, well-lit angle showing the object clearly.'
      : 'Chưa nhận diện rõ đồ vật nào trong ảnh này. Hãy thử chụp gần hơn, đủ sáng và tách riêng đồ vật khỏi nền tối.';
  }

  const studyCount = items.filter((i) => !i.isDistractor && (i.objectRole === 'study' || i.objectRole === 'ambiguous' || !i.objectRole)).length;
  const decorHouseholdCount = items.filter(
    (i) => !i.isDistractor && (i.objectRole === 'decor' || i.objectRole === 'household')
  ).length;
  const unusedBgCount = items.filter((i) => !i.isDistractor && i.usageStatus === 'unused_background').length;
  const distractorCount = items.filter((i) => i.isDistractor).length;

  const lines = items.map((item, idx) => {
    const pct = Math.round(item.confidence * 100);
    const verdict =
      item.usageVerdictVi ||
      (item.isDistractor
        ? lang === 'en'
          ? 'Distractor (>=2s penalty)'
          : 'Gây mất tập trung (tính >=2s)'
        : lang === 'en'
          ? 'Safe · Non-distractor'
          : 'An toàn · Không gây mất tập trung');
    return `${idx + 1}. ${item.labelVi} (${item.category}) — ${pct}% · ${item.groupVi} → ${verdict}`;
  });

  const header =
    lang === 'en'
      ? `Bot Contextual Evaluation of ${items.length} object(s) (${studyCount} study, ${decorHouseholdCount + unusedBgCount} safe decor/household/unused, ${distractorCount} active distractor):`
      : `Chatbox AI đã phân tích ${items.length} đồ vật (${studyCount} dụng cụ học tập, ${decorHouseholdCount} đồ trang trí/gia dụng an toàn${unusedBgCount > 0 ? `, ${unusedBgCount} vật nền chưa dùng` : ''}, ${distractorCount} vật gây mất tập trung):`;

  return `${header}\n${lines.join('\n')}`;
}

// PHẦN 5: Điều phối gọi Gemini AI Backend & Tạo thông báo chatbox khi phát hiện vật thể
export function buildInteractionSignature(
  context: Pick<
    ObjectInteractionContext,
    | 'primaryGroup'
    | 'subRole'
    | 'isBeingUsed'
    | 'gazeDirectedAtObject'
    | 'nearHandPinch'
    | 'hasStudyToolsNearby'
  >
): string {
  return [
    context.primaryGroup,
    context.subRole,
    context.isBeingUsed ? 1 : 0,
    context.gazeDirectedAtObject ? 1 : 0,
    context.nearHandPinch ? 1 : 0,
    context.hasStudyToolsNearby ? 1 : 0,
  ].join('|');
}

const CONTEXT_SENSITIVE_CATEGORIES = new Set([
  'laptop',
  'tablet',
  'tv',
  'smartwatch',
  'watch',
  'teddy bear',
  'teddy',
  'potted plant',
  'painting',
  'vase',
  'cup',
  'bottle',
  'book',
  'comic book',
  'magazine',
  'cell phone',
  'calculator',
  'unknown electronic device',
]);

export function shouldTriggerGeminiObjectPrompt(params: {
  category: string;
  existing: DetectedObjectRecord | null;
  context: ObjectInteractionContext;
  lastPromptedAtMs: number;
  lastPromptSig?: string;
  nowMs: number;
}): boolean {
  const { category, existing, context, lastPromptedAtMs, lastPromptSig, nowMs } = params;
  const cooldownMs = 15_000;
  if (lastPromptedAtMs > 0 && nowMs - lastPromptedAtMs < cooldownMs) {
    return false;
  }

  const currentSig = buildInteractionSignature(context);
  if (!existing) return true;
  if (lastPromptSig !== undefined && lastPromptSig !== currentSig) return true;

  const norm = normalizeObjectCategory(category);
  const needsCropDisambiguation =
    context.fineGrainedClass === 'UNKNOWN_ELECTRONIC_DEVICE' ||
    context.classificationStatus === 'INSUFFICIENT_EVIDENCE' ||
    context.classificationStatus === 'UNCERTAIN' ||
    norm === 'unknown electronic device';

  const isContextSensitive =
    needsCropDisambiguation ||
    context.subRole === 'ambiguous' ||
    CONTEXT_SENSITIVE_CATEGORIES.has(norm);
  if (isContextSensitive && existing.evaluatedBy !== 'gemini_prompt') {
    return true;
  }

  return false;
}

export async function callServerObjectPromptEvaluator(params: {
  category: string;
  labelVi: string;
  confidence: number;
  context: ObjectInteractionContext;
  lang?: Lang;
}): Promise<ObjectContextEvaluationResult> {
  const { category, labelVi, confidence, context, lang = 'vi' } = params;
  const defaultPrimaryGroup = context.primaryGroup || getPrimaryObjectCategoryGroup(category);
  const defaultSubRole = context.subRole || getObjectRole(category);

  const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }

  const response = await fetch('/api/bot/evaluate-object-context', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      category,
      labelVi,
      confidence,
      defaultPrimaryGroup,
      defaultSubRole,
      classContext: context.classContext || 'lecture',
      studentName: context.studentName || 'Học sinh',
      surfaceSide: context.surfaceSide || 'unknown',
      fineGrainedClass: context.fineGrainedClass,
      classificationStatus: context.classificationStatus,
      visualEvidence: context.visualEvidence,
      imageCropDataUrl: context.imageCropDataUrl,
      lang,
      promptGuide: buildObjectClassifierPromptGuide(),
      signals: {
        nearHandPinch: context.nearHandPinch,
        nearWrist: context.nearWrist,
        nearFaceOrMouth: context.nearFaceOrMouth,
        gazeDirectedAtObject: context.gazeDirectedAtObject,
        hasStudyToolsNearby: context.hasStudyToolsNearby,
        studentHeadDownOrFocused: context.studentHeadDownOrFocused,
      },
    }),
  });

  let payload: {
    ok?: boolean;
    error?: string;
    result?: ObjectContextEvaluationResult;
  } | null = null;
  try {
    payload = (await response.json()) as {
      ok?: boolean;
      error?: string;
      result?: ObjectContextEvaluationResult;
    };
  } catch {
    payload = null;
  }

  if (!response.ok || !payload?.ok || !payload.result) {
    throw new Error(
      payload?.error || `Server prompt error (${response.status})`
    );
  }

  return {
    ...payload.result,
    evaluatedBy: 'gemini_prompt',
  };
}

export function buildStorageContextSummary(storage: StorageSnapshot): string {
  const studentLines = storage.students.slice(0, 30).map((st) => {
    const notes = st.habitBaseline.habitNotes.slice(0, 3).join('; ') || (st.habitBaseline.ready ? 'Đã khóa mốc cá nhân' : 'Đang học mốc');
    return `- [id=${st.id}] ${st.name} (${st.className || 'N/A'}): SEI TB=${Math.round(st.stats.avgSei)}%, phiên=${st.stats.sessions}, phút hợp lệ=${st.stats.validMinutes}, mất TT=${st.stats.totalDistractions}, cảnh báo 5x=${st.stats.alertCount}, ghi chú=${notes}`;
  });
  const recentSessions = storage.sessions.slice(0, 10).map((s) => {
    return `- ${s.studentName}: SEI=${Math.round(s.avgSei)}%, ${s.durationMin} phút (${s.context}), mất TT=${s.distractionsInSession}`;
  });
  const recentAlerts = storage.alerts.slice(0, 12).map((a) => {
    return `- ${a.studentName}: ${a.type} (level ${a.level}, SEI ${Math.round(a.sei)}%) lúc ${a.timestamp}`;
  });
  const activeObjects = storage.objects.slice(0, 12).map((o) => {
    return `- ${o.labelVi} (${o.category}): group=${o.primaryGroup || 'study_tool'}, xao nhãng=${o.isDistractor ? 'CÓ' : 'KHÔNG'}, số lần=${o.detectionCount}`;
  });

  return [
    `Lớp: ${storage.settings.className} (${storage.settings.schoolYear}), ngữ cảnh hiện tại=${storage.classContext}`,
    `Tổng học sinh=${storage.students.length}, tổng phiên=${storage.sessions.length}, tổng cảnh báo=${storage.alerts.length}`,
    studentLines.length ? `Danh sách học sinh:\n${studentLines.join('\n')}` : 'Danh sách học sinh: Trống',
    recentSessions.length ? `Phiên đo gần nhất:\n${recentSessions.join('\n')}` : '',
    recentAlerts.length ? `Cảnh báo gần nhất:\n${recentAlerts.join('\n')}` : '',
    activeObjects.length ? `Vật thể đã ghi nhận:\n${activeObjects.join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 5800);
}

export async function callServerBotChat(params: {
  message: string;
  storage: StorageSnapshot;
  lang?: Lang;
}): Promise<{ reply: string; suggestedChartStudentId?: string }> {
  const { message, storage, lang = 'vi' } = params;
  const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }

  const response = await fetch('/api/bot/chat', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      message,
      lang,
      contextSummary: buildStorageContextSummary(storage),
    }),
  });

  let payload: {
    ok?: boolean;
    error?: string;
    reply?: string;
    suggestedChartStudentId?: string;
  } | null = null;
  try {
    payload = (await response.json()) as {
      ok?: boolean;
      error?: string;
      reply?: string;
      suggestedChartStudentId?: string;
    };
  } catch {
    payload = null;
  }

  if (!response.ok || !payload?.ok || !payload.reply) {
    throw new Error(payload?.error || `AI chat error (${response.status})`);
  }

  return {
    reply: payload.reply,
    suggestedChartStudentId: payload.suggestedChartStudentId,
  };
}

export function formatBotObjectContextChatMessage(params: {
  labelVi: string;
  category: string;
  confidence: number;
  primaryGroup: ObjectPrimaryGroup;
  subRole: ObjectRole;
  isDistractor: boolean;
  isBeingUsed: boolean;
  reasonVi: string;
  evaluatedBy: ObjectEvaluationSource;
  studentName?: string;
  lang?: Lang;
}): BotChatMessage {
  const {
    labelVi,
    category,
    confidence,
    primaryGroup,
    subRole,
    isDistractor,
    isBeingUsed,
    reasonVi,
    evaluatedBy,
    studentName,
    lang = 'vi',
  } = params;

  const groupLabel = getPrimaryGroupLabelVi(primaryGroup, lang);
  const subRoleTag =
    subRole === 'decor'
      ? lang === 'en'
        ? 'Decor'
        : 'Đồ trang trí'
      : subRole === 'household'
        ? lang === 'en'
          ? 'Household Utility'
          : 'Đồ gia dụng an toàn'
        : subRole === 'ambiguous'
          ? lang === 'en'
            ? 'Dual-Use Tech'
            : 'Thiết bị đa năng'
          : subRole === 'study'
            ? lang === 'en'
              ? 'Study Tool'
              : 'Dụng cụ học tập'
            : lang === 'en'
              ? 'Distractor Item'
              : 'Nhóm giải trí / xao nhãng';

  const sourceTag =
    evaluatedBy === 'gemini_prompt'
      ? 'AI Prompt'
      : lang === 'en'
        ? 'Local Context'
        : 'Bộ lọc ngữ cảnh';

  const usageLine = isBeingUsed
    ? lang === 'en'
      ? 'Student interacting/holding'
      : 'Học sinh đang trực tiếp cầm/tương tác'
    : lang === 'en'
      ? 'Not actively handled'
      : 'Đặt trên bàn / nền, chưa thao tác trực tiếp';

  const conclusionLine = isDistractor
    ? lang === 'en'
      ? '⚠ Conclusion: Causes distraction'
      : '⚠ Kết luận: Có gây mất tập trung'
    : lang === 'en'
      ? '✓ Conclusion: Safe / Focused'
      : '✓ Kết luận: An toàn · Không gây mất tập trung';

  const pct = Math.round(confidence * 100);
  const text =
    lang === 'en'
      ? `[${sourceTag}] ${labelVi} (${category}, ${pct}%)${studentName ? ` · ${studentName}` : ''}\n• Group: ${groupLabel} (${subRoleTag})\n• Interaction: ${usageLine}\n• Reason: ${reasonVi}\n${conclusionLine}`
      : `[${sourceTag}] ${labelVi} (${category}, ${pct}%)${studentName ? ` · ${studentName}` : ''}\n• Phân loại: ${groupLabel} (${subRoleTag})\n• Tương tác: ${usageLine}\n• Lý do: ${reasonVi}\n${conclusionLine}`;

  return {
    id: `BOT_OBJ_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
    role: 'bot',
    text,
    timestamp: new Date().toISOString(),
    savedToStorage: true,
    primaryGroup,
    subRole,
    evaluatedBy,
  };
}


