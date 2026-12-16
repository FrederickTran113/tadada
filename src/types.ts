// ============================================================================
// HỆ THỐNG KIỂU DỮ LIỆU DÙNG CHUNG (TYPES & INTERFACES)
// Gồm các phần:
//   PHẦN 1: Kiểu cơ bản, ngữ cảnh lớp học & mã cảnh báo
//   PHẦN 2: Kiểu dữ liệu nhận diện vật thể & phân tích bề mặt 3 vùng
//   PHẦN 3: Kiểu dữ liệu thói quen cá nhân, ghi chú & Chatbox AI
//   PHẦN 4: Kiểu hồ sơ học sinh, phiên đo & nhật ký cảnh báo
//   PHẦN 5: Kiểu cài đặt, phân quyền, kho lưu trữ & chỉ số Camera trực tiếp
// ============================================================================

// ----------------------------------------------------------------------------
// PHẦN 1: KIỂU CƠ BẢN, NGỮ CẢNH LỚP HỌC & MÃ CẢNH BÁO
// ----------------------------------------------------------------------------

/** Giới tính dùng trong hồ sơ học sinh */
export type Gender = 'Nam' | 'Nữ' | 'Khác';
/** Bậc tính năng của hệ thống */
export type ProductTier = 'basic' | 'pro' | 'promax' | 'ultra';
/** Ngữ cảnh tiết học để áp dụng quy tắc cúi đầu và ngưỡng mất tập trung phù hợp */
export type ClassContextId = 'lecture' | 'note_taking' | 'group_work' | 'exercise' | 'qa';

/** Các mã loại cảnh báo tập trung được hệ thống ghi nhận */
export type AlertType =
  | 'DROWSY'
  | 'LOOK_AWAY'
  | 'VISUAL_DRIFT'
  | 'YAWN'
  | 'PERCLOS_HIGH'
  | 'LOW_VS_PERSONAL'
  | 'TIC_PATTERN'
  | 'CONTEXT_DEVIATION'
  | 'PHONE_DETECTED'
  | 'OBJECT_DISTRACTION'
  | 'HEAD_DOWN';

// ----------------------------------------------------------------------------
// PHẦN 2: KIỂU DỮ LIỆU NHẬN DIỆN VẬT THỂ & PHÂN TÍCH BỀ MẶT 3 VÙNG
// ----------------------------------------------------------------------------

// Mục 2.1: Mốc xuất hiện & phân nhóm vật thể (học tập / trang trí / gây xao nhãng)
export interface DetectedObjectAppearance {
  seenAt: string;
  confidence: number;
}

/** 3 nhóm vật thể chuẩn: dụng cụ học tập, đồ trang trí/nền, và vật gây xao nhãng */
export type ObjectPrimaryGroup = 'study_tool' | 'decor' | 'distractor';
/** Nguồn đánh giá ngữ cảnh vật thể: mô hình Gemini trên server hoặc bộ luật cục bộ */
export type ObjectEvaluationSource = 'gemini_prompt' | 'local_context';
/** Vai trò chi tiết của vật thể trong không gian học */
export type ObjectRole = 'study' | 'decor' | 'household' | 'ambiguous' | 'distractor';
/** Phân loại tinh chỉnh phân biệt Điện thoại, Máy tính cầm tay và thiết bị chưa rõ */
export type FineGrainedDeviceClass =
  | 'SMARTPHONE'
  | 'HANDHELD_CALCULATOR'
  | 'UNKNOWN_ELECTRONIC_DEVICE'
  | 'OTHER_OBJECT';
/** Mức độ chắc chắn của phân loại thiết bị điện tử */
export type DeviceClassificationStatus =
  | 'CONFIRMED'
  | 'UNCERTAIN'
  | 'INSUFFICIENT_EVIDENCE';
/** Trạng thái tương tác thực tế của học sinh với vật thể */
export type ObjectUsageStatus =
  | 'active_study'
  | 'passive_study'
  | 'decor_background'
  | 'household_background'
  | 'unused_background'
  | 'active_distractor';

// Mục 2.2: Tín hiệu tương tác tay - mặt - ánh nhìn và kết quả đánh giá vật thể
/** Ảnh chụp các tín hiệu tương tác không gian quanh vật thể */
export interface ObjectInteractionSignalsSnapshot {
  nearHandPinch: boolean;
  nearWrist: boolean;
  nearFaceOrMouth: boolean;
  gazeDirectedAtObject: boolean;
  hasStudyToolsNearby: boolean;
  studentHeadDownOrFocused: boolean;
}

/** Ngữ cảnh đầy đủ của vật thể gửi sang bộ đánh giá ngữ cảnh hoặc server */
export interface ObjectInteractionContext extends ObjectInteractionSignalsSnapshot {
  primaryGroup: ObjectPrimaryGroup;
  subRole: ObjectRole;
  isBeingUsed: boolean;
  usageStatus: ObjectUsageStatus;
  usageVerdictVi: string;
  classContext?: ClassContextId;
  studentName?: string;
  surfaceSide?: 'front' | 'back' | 'unknown';
  fineGrainedClass?: FineGrainedDeviceClass;
  classificationStatus?: DeviceClassificationStatus;
  visualEvidence?: string[];
  imageCropDataUrl?: string;
}

/** Kết quả đánh giá ngữ cảnh vật thể sau khi tổng hợp tín hiệu */
export interface ObjectContextEvaluationResult {
  primaryGroup: ObjectPrimaryGroup;
  subRole: ObjectRole;
  isDistractor: boolean;
  isInteracting: boolean;
  reasonVi: string;
  evaluatedBy: ObjectEvaluationSource;
  fineGrainedClass?: FineGrainedDeviceClass;
  classificationStatus?: DeviceClassificationStatus;
  visualEvidence?: string[];
}

// Mục 2.3: Bản ghi vật thể lưu trong Storage & vật thể theo dõi trực tiếp trên Camera
/** Bản ghi thống kê vật thể được đồng bộ vào Firestore Storage */
export interface DetectedObjectRecord {
  id: string;
  category: string;
  labelVi: string;
  currentlyInFrame: boolean;
  detectionCount: number;
  maxConfidence: number;
  isDistractor: boolean;
  primaryGroup?: ObjectPrimaryGroup;
  subRole?: ObjectRole;
  botReasonVi?: string;
  evaluatedBy?: ObjectEvaluationSource;
  firstSeenAt: string;
  lastSeenAt: string;
  lastExitedAt: string | null;
  recentAppearances: DetectedObjectAppearance[];
}

/** Vật thể đang xuất hiện trực tiếp trên khung hình Camera kèm thông tin vùng và bộ đếm giữ */
export interface LiveDetectedObject {
  key: string;
  trackingId?: string;
  category: string;
  labelVi: string;
  confidence: number;
  detectionConfidence?: number;
  classificationConfidence?: number;
  fineGrainedClass?: FineGrainedDeviceClass;
  classificationStatus?: DeviceClassificationStatus;
  visualEvidence?: string[];
  isPhone: boolean;
  surfaceSide?: 'front' | 'back' | 'unknown';
  isDistractor: boolean;
  primaryGroup?: ObjectPrimaryGroup;
  objectRole?: ObjectRole;
  usageStatus?: ObjectUsageStatus;
  usageVerdictVi?: string;
  isBeingUsed?: boolean;
  evaluatedBy?: ObjectEvaluationSource;
  interactionSignals?: ObjectInteractionSignalsSnapshot;
  interactionZone?: 'hand' | 'face' | 'desk';
  confirmFrames?: number;
  holdMs?: number;
  holdTargetMs?: number;
  triggeredDistraction?: boolean;
  distractorGroupVi?: string;
  bbox: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

// ----------------------------------------------------------------------------
// PHẦN 3: KIỂU DỮ LIỆU THÓI QUEN CÁ NHÂN, GHI CHÚ & CHATBOX AI
// ----------------------------------------------------------------------------

// Mục 3.1: Ghi chú viết tay & đường cơ sở thói quen sinh trắc học
/** Nét vẽ bảng viết tay SVG lưu kèm hồ sơ học sinh */
export interface HandwrittenNote {
  id: string;
  title: string;
  color: string;
  paths: string[];
  width: number;
  height: number;
  createdAt: string;
}

/** Ngưỡng và thói quen sinh trắc học cá nhân hóa của từng học sinh */
export interface HabitBaseline {
  ready: boolean;
  meanSei: number;
  ciLow: number;
  ciHigh: number;
  usualEar: number;
  usualMar: number;
  usualBpm: number;
  thrGazeH: number;
  thrGazeV: number;
  thrLookYaw: number;
  thrLookPitch: number;
  thrPerclos: number;
  preferredDistanceCm: number;
  habitNotes: string[];
  handwrittenNotes: HandwrittenNote[];
  customTags: string[];
  autoDescription?: string;
  autoEvaluatedAt?: string;
  updatedAt: string;
}

// Mục 3.2: Kết quả phân tích ảnh & tin nhắn trong Chatbox phân tích
/** Vật thể phát hiện được khi người dùng tải ảnh vào Chatbox phân tích */
export interface BotDetectedItem {
  category: string;
  labelVi: string;
  groupVi: string;
  confidence: number;
  detectionConfidence?: number;
  classificationConfidence?: number;
  fineGrainedClass?: FineGrainedDeviceClass;
  classificationStatus?: DeviceClassificationStatus;
  visualEvidence?: string[];
  isDistractor: boolean;
  primaryGroup?: ObjectPrimaryGroup;
  objectRole?: ObjectRole;
  usageStatus?: ObjectUsageStatus;
  usageVerdictVi?: string;
  isBeingUsed?: boolean;
  evaluatedBy?: ObjectEvaluationSource;
  surfaceSide?: 'front' | 'back' | 'unknown';
  bbox?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

/** Cấu trúc một tin nhắn trong hội thoại Chatbox phân tích */
export interface BotChatMessage {
  id: string;
  role: 'user' | 'bot';
  text: string;
  timestamp: string;
  chartTitle?: string;
  chartMode?: 'line' | 'bar';
  chartPoints?: AiTimelinePoint[];
  targetStudentId?: string;
  savedToStorage?: boolean;
  imagePreviewUrl?: string;
  detectedItems?: BotDetectedItem[];
  primaryGroup?: ObjectPrimaryGroup;
  subRole?: ObjectRole;
  evaluatedBy?: ObjectEvaluationSource;
}

// ----------------------------------------------------------------------------
// PHẦN 4: KIỂU HỒ SƠ HỌC SINH, PHIÊN ĐO & NHẬT KÝ CẢNH BÁO
// ----------------------------------------------------------------------------

// Mục 4.1: Hồ sơ học sinh & chữ ký khuôn mặt 3D
/** Hồ sơ một học sinh bao gồm đồng thuận, vector nhận diện khuôn mặt, baseline và thống kê */
export interface StudentProfile {
  id: string;
  name: string;
  phoneNumber?: string;
  birthYear: number;
  gender: Gender;
  className: string;
  consent: {
    granted: boolean;
    note: string;
    updatedAt: string;
  };
  faceSignatures: number[][];
  habitBaseline: HabitBaseline;
  stats: {
    sessions: number;
    validMinutes: number;
    avgSei: number;
    lowestSei: number;
    lastMeasuredAt: string | null;
    ticDaysObserved: number;
    ticPatternDays: number;
    distractionStreak: number;
    totalDistractions: number;
    alertCount: number;
  };
  isPinned?: boolean;
  isSleeping?: boolean;
}

// Mục 4.2: Phiên đo Camera & bản ghi cảnh báo
/** Phiên đo mức độ tập trung được lưu sau khi kết thúc theo dõi */
export interface MeasurementSession {
  id: string;
  studentId: string;
  studentName: string;
  className: string;
  startedAt: string;
  endedAt: string;
  durationMin: number;
  validMin: number;
  avgSei: number;
  minSei: number;
  maxSei: number;
  avgEar: number;
  avgMar: number;
  avgBpm: number;
  perclos: number;
  avgDistanceCm: number;
  distractionsInSession: number;
  alertsTriggered: number;
  context: ClassContextId;
  identitySource: 'manual' | 'face' | 'sim';
  series: { minute: number; sei: number }[];
  notes: string;
}

/** Bản ghi thông báo khi học sinh chạm các mốc mất tập trung (bội số 5 lần) */
export interface AlertRecord {
  id: string;
  studentId: string;
  studentName: string;
  type: AlertType;
  level: 1 | 2 | 3;
  episodeMilestone: number;
  message: string;
  sei: number;
  timestamp: string;
  seen: boolean;
}

// Mục 4.3: Báo cáo phân tích AI, nhật ký hoạt động & kết quả Benchmark thiết bị
/** Điểm dữ liệu theo trục thời gian cho biểu đồ SEI kết hợp cột cảnh báo */
export interface AiTimelinePoint {
  label: string;
  sei: number;
  alerts: number;
}

/** Báo cáo tổng hợp xu hướng tập trung do động cơ phân tích chạy ngầm sinh ra */
export interface AiAnalysisReport {
  id: string;
  targetType: 'student' | 'all';
  studentId: string;
  studentName: string;
  summary: string;
  trendDirection: 'improving' | 'stable' | 'declining' | 'mixed';
  focusScoreAvg: number;
  peakWindow: string;
  distractionPattern: string;
  recommendations: string[];
  timelinePoints: AiTimelinePoint[];
  createdAtIso: string;
}

/** Một dòng nhật ký thao tác hệ thống */
export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  detail: string;
}

/** Một hàng kết quả kiểm thử hiệu năng theo từng độ phân giải */
export interface BenchmarkResultRow {
  requested: number;
  actual: string;
  camFps: number;
  procFps: number;
  p50: number;
  p95: number;
  detRate: number;
  jitter: number;
  verdict: 'good' | 'warn' | 'bad' | 'noface';
}

// ----------------------------------------------------------------------------
// PHẦN 5: KIỂU CÀI ĐẶT, PHÂN QUYỀN, KHO LƯU TRỮ & CHỈ SỐ CAMERA TRỰC TIẾP
// ----------------------------------------------------------------------------

// Mục 5.1: Cấu hình ứng dụng, phân quyền giáo viên & ảnh chụp kho lưu trữ
/** Thiết lập chung của ứng dụng, ngưỡng cảnh báo và cấu hình Camera AI */
export interface AppSettings {
  className: string;
  schoolYear: string;
  tier: ProductTier;
  lang: 'vi' | 'en';
  theme: 'light' | 'dark';
  soundEnabled: boolean;
  autoBackup: boolean;
  retentionDays: number;
  thresholds: {
    minRepeats: number;
    personalRepeats: number;
    cooldownSec: number;
  };
  camera: {
    delegate: 'GPU' | 'CPU';
    resolution: 'auto' | '1280' | '960' | '640' | '480' | '320';
    maxFaces: number;
    scanRate: 2 | 4 | 8;
    sensitivity: 0 | 1 | 2 | 3;
    autoId: boolean;
    autoEnrollNew?: boolean;
    recPeers: boolean;
  };
}

/** Vai trò truy cập kho dữ liệu: chủ kho hoặc giáo viên được mời */
export type StorageRole = 'owner' | 'teacher';

/** Lời mời chia sẻ kho dữ liệu cho giáo viên khác qua email Google */
export interface TeacherInvite {
  id: string;
  ownerUid: string;
  ownerEmail: string;
  ownerDisplayName: string;
  className: string;
  invitedEmail: string;
  role: 'teacher';
  status: 'pending' | 'active';
  teacherUid: string;
  teacherDisplayName: string;
  createdAtIso: string;
  updatedAtIso: string;
}

/** Toàn bộ dữ liệu đồng bộ của một không gian lưu trữ (Storage Snapshot) */
export interface StorageSnapshot {
  students: StudentProfile[];
  sessions: MeasurementSession[];
  alerts: AlertRecord[];
  analyses: AiAnalysisReport[];
  objects: DetectedObjectRecord[];
  activity: ActivityLogEntry[];
  settings: AppSettings;
  classContext: ClassContextId;
  updatedAt: string;
}

// Mục 5.2: Chỉ số sinh trắc học tức thời cho từng khuôn mặt trên Camera
/** Dữ liệu đo đạc thời gian thực của một khuôn mặt trong khung hình Camera */
export interface LiveFaceMetrics {
  faceIndex: number;
  trackId: string;
  studentId: string | null;
  studentName: string;
  identitySource: 'face' | 'manual' | 'unknown';
  calibrated: boolean;
  calibrationFrames: number;
  calibrationTarget: number;
  sei: number;
  earLeft: number;
  earRight: number;
  earAvg: number;
  mar: number;
  jawOpenScore: number;
  yawnHoldMs: number;
  yawnCount: number;
  blinkCount: number;
  bpm: number;
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  gazeH: number;
  gazeV: number;
  distanceCm: number;
  perclos: number;
  fatigueIndex: number;
  brightness: number;
  sharpness: number;
  qualityOk: boolean;
  qualityNote: string;
  alertCode: AlertType | null;
  alertMessage: string | null;
  personalSeiMean: number | null;
  contextPenalty: number;
  distractionStreak: number;
  sessionDistractions: number;
  headDownHoldMs?: number;
  lookAwayHoldMs?: number;
  closedHoldMs?: number;
  isSleeping?: boolean;
  isPinned?: boolean;
  ticStatus?: {
    alertActive: boolean;
    burstCount: number;
    activeMinuteBuckets: number;
    windowElapsedMs: number;
    recentSignsVi: string;
    windowSignsVi: string;
    messageVi: string | null;
  };
}
