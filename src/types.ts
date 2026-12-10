export type Gender = 'Nam' | 'Nữ' | 'Khác';
export type ProductTier = 'basic' | 'pro' | 'promax' | 'ultra';
export type ClassContextId = 'lecture' | 'note_taking' | 'group_work' | 'exercise' | 'qa';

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

export interface DetectedObjectAppearance {
  seenAt: string;
  confidence: number;
}

export type ObjectPrimaryGroup = 'study_tool' | 'decor' | 'distractor';
export type ObjectEvaluationSource = 'gemini_prompt' | 'local_context';
export type ObjectRole = 'study' | 'decor' | 'household' | 'ambiguous' | 'distractor';
export type FineGrainedDeviceClass =
  | 'SMARTPHONE'
  | 'HANDHELD_CALCULATOR'
  | 'UNKNOWN_ELECTRONIC_DEVICE'
  | 'OTHER_OBJECT';
export type DeviceClassificationStatus =
  | 'CONFIRMED'
  | 'UNCERTAIN'
  | 'INSUFFICIENT_EVIDENCE';
export type ObjectUsageStatus =
  | 'active_study'
  | 'passive_study'
  | 'decor_background'
  | 'household_background'
  | 'unused_background'
  | 'active_distractor';

export interface ObjectInteractionSignalsSnapshot {
  nearHandPinch: boolean;
  nearWrist: boolean;
  nearFaceOrMouth: boolean;
  gazeDirectedAtObject: boolean;
  hasStudyToolsNearby: boolean;
  studentHeadDownOrFocused: boolean;
}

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

export interface HandwrittenNote {
  id: string;
  title: string;
  color: string;
  paths: string[];
  width: number;
  height: number;
  createdAt: string;
}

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

export interface StudentProfile {
  id: string;
  name: string;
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

export interface AiTimelinePoint {
  label: string;
  sei: number;
  alerts: number;
}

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

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  detail: string;
}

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

export type StorageRole = 'owner' | 'teacher';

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
}
