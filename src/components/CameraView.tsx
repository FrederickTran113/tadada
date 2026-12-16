/**
 * TỆP: src/components/CameraView.tsx
 * VAI TRÒ: Màn hình Camera AI thời gian thực — mở webcam tức thì hoặc chạy mô phỏng đa khuôn mặt,
 *          khóa danh tính 1-1, chấm điểm sinh trắc học SEI và phát hiện vật thể 3 vùng (Tay · Mặt · Bàn học).
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Kiểu dữ liệu giao tiếp & trạng thái theo dõi nội bộ
 *   - PHẦN 2: Bộ theo dõi hành vi, cắt vùng ROI & đánh giá ngữ cảnh vật thể
 *   - PHẦN 3: Thành phần CameraView — trạng thái, đồng bộ vật thể & lưu phiên đo
 *   - PHẦN 4: Vòng lặp xử lý khung hình — khóa mặt 1-1, chấm điểm & quy tắc vật thể
 *   - PHẦN 5: Khởi động webcam, chế độ mô phỏng, phím tắt & khẩu lệnh giọng nói
 *   - PHẦN 6: Giao diện hiển thị thanh điều khiển, khung hình Camera & cột HUD
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FaceLandmarker,
  HandLandmarker,
  ImageClassifier,
  ObjectDetector,
} from '@mediapipe/tasks-vision';
import {
  AlertTriangle,
  Bell,
  Camera,
  Check,
  Edit3,
  FlipHorizontal,
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  PhoneCall,
  Play,
  Plus,
  RefreshCw,
  Save,
  ScanFace,
  Sliders,
  Smartphone,
  Sparkles,
  Square,
  UserCheck,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  createVideoFaceLandmarker,
  createVideoHandLandmarkerSafe,
  createVideoImageClassifierSafe,
  createVideoObjectDetectorSafe,
} from '../lib/aiModelRegistry';
import { createAdaptiveBudgetState, updateAdaptiveBudget } from '../lib/adaptiveFrameBudget';
import {
  TIC_EMERGENCY_CALL_NUMBER,
  buildTelActionUri,
  type TicDispatchResult,
} from '../lib/ticDispatch';
import {
  classifyObjectInteractionZone,
  computeDeskZones,
  computeFaceZones,
  computeHandGripRegions,
  isBoxDominatedByFace,
  isBoxNearHandGrip,
  isBoxNearWrist,
  toSafeRoi,
  type DeskStudyZone,
  type FaceZoneBox,
} from '../lib/roiHelpers';
import { CameraTelemetryPanel } from './camera/CameraTelemetryPanel';
import type {
  AlertRecord,
  ClassContextId,
  DeviceClassificationStatus,
  FineGrainedDeviceClass,
  LiveDetectedObject,
  LiveFaceMetrics,
  MeasurementSession,
  ObjectEvaluationSource,
  ObjectInteractionContext,
  ObjectPrimaryGroup,
  ObjectRole,
  StorageSnapshot,
  StudentProfile,
} from '../types';
import { CONTEXT_LABELS, SENSITIVITY_NAMES, tr } from '../lib/i18n';
import { buildInteractionSignature, evaluateObjectContextWithBot } from '../lib/backgroundBot';
import {
  isValidPhoneNumberInput,
  PHONE_NUMBER_MAX_LENGTH,
  playAlertBeep,
  sanitizePhoneNumber,
} from '../lib/storageClient';
import {
  PEN_OR_PHONE_CONFUSABLE_COCO_CATEGORIES,
  STUDY_TOOL_CATEGORIES,
  extractStudyItemFromImageNet,
  extractUniversalImageNetObject,
  formatPhoneLabelWithSide,
  getDistractorGroupVi,
  getObjectRole,
  isDistractorObject,
  isPhoneObject,
  isStudyAllowedObject,
  normalizeObjectCategory,
  resolveHybridObjectCategory,
  toObjectStorageKey,
  translateObjectLabelVi,
} from '../lib/objectLabels';
import { analyzePhoneSurfaceSignals } from '../lib/phoneSurfaceAnalyzer';
import { analyzePenPencilSignals } from '../lib/penPencilAnalyzer';
import {
  applyTemporalObjectVoting,
  createTemporalTrackerState,
} from '../lib/temporalObjectTracker';
import {
  assignFacesOneToOne,
  computeCentroidSignature,
  computeHeadPose,
  computeMar,
  computeSignatureDistance,
  createFaceOverlaySmootherState,
  drawFaceOverlay,
  evaluateEyeClosure,
  evaluateHeadDown,
  evaluateLookAway,
  evaluateBlinkIrregularity,
  evaluateYawnHold,
  extractFaceSignature,
  findAnyMatchingStudent,
  generateSimulatedFace,
  matchFacesToPersistentTracks,
  resolveHeadPoseThresholds,
  scoreFaceMetrics,
  shouldEnrichStudentSignature,
  smoothFacesForOverlay,
  DISTRACTOR_OBJECT_HOLD_TARGET_MS,
  YAWN_HOLD_TARGET_MS,
  LOOK_AWAY_HOLD_TARGET_MS,
  BLINK_CHECK_WINDOW_MS,
  type EyeClosedTrackerState,
  type HeadDownTrackerState,
  type LookAwayTrackerState,
  type BlinkIrregularityTrackerState,
  type LandmarkPoint,
  type PersistentSpatialTrack,
  type YawnTrackerState,
} from '../lib/visionEngine';
import {
  TIC_SIGN_CATALOG,
  createTicTracker,
  evaluateFacialTicFrame,
  extractFacialBlendshapeSnapshot,
  generateSimulatedTicBlendshapes,
  type FacialBlendshapeSnapshot,
  type TicTrackerState,
} from '../lib/ticDetector';
import { GlassButton, GlassCard } from './GlassTouch';

// ============================================================================
// PHẦN 1: KIỂU DỮ LIỆU GIAO TIẾP & TRẠNG THÁI THEO DÕI NỘI BỘ
// ============================================================================

// Mục 1.1: Kiểu dữ liệu đầu ra phiên đo, mẫu timeline và phán quyết vật thể từ Bot
export interface MultiCommitItem {
  session: MeasurementSession;
  latestStreak: number;
  uncommittedDistractions: number;
}

export interface LiveTimelineSample {
  label: string;
  studentId: string;
  studentName: string;
  sei: number;
}

export interface BotLiveObjectVerdict {
  primaryGroup: ObjectPrimaryGroup;
  subRole: ObjectRole;
  fineGrainedClass?: FineGrainedDeviceClass;
  classificationStatus?: DeviceClassificationStatus;
  visualEvidence?: string[];
  isDistractor: boolean;
  isBeingUsed: boolean;
  reasonVi: string;
  evaluatedBy: ObjectEvaluationSource;
  updatedAtMs: number;
  interactionSig: string;
}

interface CameraViewProps {
  storage: StorageSnapshot;
  selectedStudentId: string;
  botObjectVerdicts?: Record<string, BotLiveObjectVerdict>;
  onSelectStudent: (id: string) => void;
  onAddStudent: (name: string, phoneNumber?: string) => Promise<StudentProfile>;
  onAutoRegisterPerson: (suggestedName: string, faceSignatures: number[][]) => Promise<StudentProfile>;
  onRenameStudent: (studentId: string, nextName: string) => Promise<void>;
  onSaveFaceSignatures: (studentId: string, signatures: number[][]) => Promise<void>;
  onEnrichFaceSignature?: (studentId: string, newSig: number[]) => Promise<void>;
  onTriggerFiveEpisodeAlert: (
    student: StudentProfile,
    alert: AlertRecord,
    nextStreak: number,
    totalDistractionsDelta: number
  ) => Promise<void>;
  onTriggerObjectDistractionAlert?: (
    student: StudentProfile | null,
    category: string,
    labelVi: string,
    confidence: number
  ) => Promise<void>;
  onTriggerTicAlert?: (
    student: StudentProfile | null,
    studentName: string,
    messageVi: string,
    sei: number
  ) => Promise<void>;
  ticDispatchStatus?: TicDispatchResult | null;
  onUpsertObjectDetection?: (payload: {
    id: string;
    category: string;
    labelVi: string;
    confidence: number;
    isDistractor: boolean;
    incrementCount: boolean;
    currentlyInFrame: boolean;
    interactionContext?: ObjectInteractionContext;
  }) => Promise<void>;
  onMarkObjectsExited?: (objectIds: string[]) => Promise<void>;
  onCommitMultiSessions: (items: MultiCommitItem[]) => Promise<void>;
  onChangeContext: (ctx: ClassContextId) => void;
  onToggleSound: () => void;
  onUpdateCameraSettings: (patch: Partial<StorageSnapshot['settings']['camera']>) => void;
  onLiveSeiChange: (sei: number | null, running: boolean) => void;
  onLiveTimelineSample?: (samples: LiveTimelineSample[]) => void;
  onLiveObjectsChange?: (objects: LiveDetectedObject[]) => void;
}

// Mục 1.2: Kiểu trạng thái bộ tích lũy theo dõi từng khuôn mặt & hàng chờ đăng ký mới
interface FaceAccumulator {
  key: string;
  studentId: string | null;
  studentName: string;
  identitySource: 'face' | 'manual' | 'unknown';
  blinkCount: number;
  eyeClosedPrev: boolean;
  closedFrames: number;
  totalFrames: number;
  distractActive: boolean;
  lastEpisodeAt: number;
  initialAlertCount: number;
  streak: number;
  sessionDistractions: number;
  committedDistractions: number;
  alertsTriggered: number;
  distractorCounts: Record<string, number>;
  yawn: YawnTrackerState;
  eyeClosure: EyeClosedTrackerState;
  headDown: HeadDownTrackerState;
  lookAway: LookAwayTrackerState;
  blinkIrregularity: BlinkIrregularityTrackerState;
  tic: TicTrackerState;
  headPoseSmooth?: { yaw: number; pitch: number; roll: number } | null;
  samples: { sei: number; ear: number; mar: number; bpm: number; perclos: number; dist: number; ts: number }[];
}

interface DistractorHoldState {
  firstSeenMs: number;
  lastSeenMs: number;
  latched: boolean;
  cooldownUntilMs: number;
  labelVi: string;
  category: string;
  maxConf: number;
}

interface PendingFaceSlot {
  slotKey: string;
  trackId: string;
  cx: number;
  cy: number;
  sigs: number[][];
  lastSigAt: number;
  creating: boolean;
  resolvedStudent: StudentProfile | null;
  acc: FaceAccumulator;
}

// ============================================================================
// PHẦN 2: BỘ THEO DÕI HÀNH VI, CẮT VÙNG ROI & ĐÁNH GIÁ NGỮ CẢNH VẬT THỂ
// ============================================================================

// Tập mã cảnh báo tổng hợp dùng để ghi nhận sự kiện mất tập trung theo chu kỳ
const AGGREGATE_DISTRACT_CODES = new Set(['DROWSY', 'LOOK_AWAY', 'VISUAL_DRIFT', 'PERCLOS_HIGH', 'LOW_VS_PERSONAL']);

function createYawnTracker(): YawnTrackerState {
  return {
    openedAtMs: null,
    lastWideAtMs: 0,
    latched: false,
    cooldownUntilMs: 0,
    yawnCount: 0,
  };
}

function createEyeClosureTracker(): EyeClosedTrackerState {
  return {
    closedSinceMs: null,
    latched: false,
    cooldownUntilMs: 0,
  };
}

function createHeadDownTracker(): HeadDownTrackerState {
  return {
    bowedSinceMs: null,
    lastBowedAtMs: 0,
    latched: false,
    cooldownUntilMs: 0,
  };
}

// Mục 2.1: Các hàm hình học ROI và lọc vùng tay/mặt được nhập từ ../lib/roiHelpers

let roiCropCanvas: HTMLCanvasElement | null = null;

// Cắt ảnh vùng ROI chuẩn hóa (tối đa 192px) từ video để gửi Bot/Gemini kiểm tra chi tiết khi cần
function captureNormalizedRoiCrop(
  videoEl: HTMLVideoElement | null,
  bbox: { x: number; y: number; width: number; height: number }
): string | undefined {
  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
    return undefined;
  }
  try {
    const vw = videoEl.videoWidth;
    const vh = videoEl.videoHeight;
    const pad = 0.04;
    const x1 = Math.max(0, Math.floor((bbox.x - pad) * vw));
    const y1 = Math.max(0, Math.floor((bbox.y - pad) * vh));
    const x2 = Math.min(vw, Math.ceil((bbox.x + bbox.width + pad) * vw));
    const y2 = Math.min(vh, Math.ceil((bbox.y + bbox.height + pad) * vh));
    const sw = Math.max(16, x2 - x1);
    const sh = Math.max(16, y2 - y1);
    const maxSide = 192;
    const scale = Math.min(1, maxSide / Math.max(sw, sh));
    const tw = Math.max(16, Math.round(sw * scale));
    const th = Math.max(16, Math.round(sh * scale));

    if (!roiCropCanvas && typeof document !== 'undefined') {
      roiCropCanvas = document.createElement('canvas');
    }
    if (!roiCropCanvas) return undefined;
    roiCropCanvas.width = tw;
    roiCropCanvas.height = th;
    const ctx = roiCropCanvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(videoEl, x1, y1, sw, sh, 0, 0, tw, th);
    return roiCropCanvas.toDataURL('image/jpeg', 0.72);
  } catch {
    return undefined;
  }
}

// Mục 2.2: Gắn ngữ cảnh tương tác (tay, mặt, hướng nhìn) và áp dụng phán quyết Bot cho vật thể
function applyBotContextToLiveObjects(
  objects: LiveDetectedObject[],
  faces: LandmarkPoint[][],
  metricsList: LiveFaceMetrics[],
  handBoxes: ReturnType<typeof computeHandGripRegions>,
  lang: 'vi' | 'en',
  botObjectVerdicts?: Record<string, BotLiveObjectVerdict>,
  nowWallMs: number = Date.now()
): LiveDetectedObject[] {
  const faceBounds = faces.map((pts) => {
    let minX = 1;
    let minY = 1;
    let maxX = 0;
    let maxY = 0;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX, minY, maxX, maxY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
  });

  const hasStudyToolsNearby = objects.some(
    (o) => getObjectRole(o.category) === 'study' && o.category !== 'person'
  );
  const studentHeadDownOrFocused = metricsList.some(
    (m) => (m.headDownHoldMs || 0) > 400 || Math.abs(m.yawDeg) < 26
  );

  return objects.map((obj) => {
    const nearHandPinch = isBoxNearHandGrip(obj.bbox, handBoxes);
    const nearWrist = isBoxNearWrist(obj.bbox, handBoxes);
    const objCx = obj.bbox.x + obj.bbox.width / 2;
    const objCy = obj.bbox.y + obj.bbox.height / 2;

    const nearFaceOrMouth = faceBounds.some(
      (fb) =>
        objCx >= fb.minX - 0.10 &&
        objCx <= fb.maxX + 0.10 &&
        objCy >= fb.minY - 0.06 &&
        objCy <= fb.maxY + 0.12
    );

    const gazeDirectedAtObject = metricsList.some((m, idx) => {
      const fb = faceBounds[idx];
      if (!fb) return false;
      const dx = objCx - fb.cx;
      const alignedHoriz = Math.abs(dx) < 0.16 || (dx > 0.08 && m.yawDeg > 8) || (dx < -0.08 && m.yawDeg < -8);
      const lookingDownOrDirect = objCy > fb.cy ? m.pitchDeg >= 4 : Math.abs(m.pitchDeg) < 26;
      return alignedHoriz && lookingDownOrDirect && (nearHandPinch || nearFaceOrMouth || obj.bbox.y >= 0.36);
    });

    const botEval = evaluateObjectContextWithBot({
      category: obj.category,
      labelVi: obj.labelVi,
      confidence: obj.confidence,
      bbox: obj.bbox,
      nearHandPinch,
      nearWrist,
      nearFaceOrMouth,
      gazeDirectedAtObject,
      hasStudyToolsNearby,
      studentHeadDownOrFocused,
      fineGrainedClass: obj.fineGrainedClass,
      classificationStatus: obj.classificationStatus,
      visualEvidence: obj.visualEvidence,
      lang,
    });

    const interactionSignals = {
      nearHandPinch,
      nearWrist,
      nearFaceOrMouth,
      gazeDirectedAtObject,
      hasStudyToolsNearby,
      studentHeadDownOrFocused,
    };

    const localSig = buildInteractionSignature({
      primaryGroup: botEval.primaryGroup,
      subRole: botEval.objectRole,
      isBeingUsed: botEval.isBeingUsed,
      gazeDirectedAtObject,
      nearHandPinch,
      hasStudyToolsNearby,
    });

    const serverVerdict = botObjectVerdicts?.[obj.key];
    const canApplyServerVerdict =
      Boolean(serverVerdict) &&
      nowWallMs - (serverVerdict?.updatedAtMs || 0) <= 60_000 &&
      serverVerdict?.interactionSig === localSig;

    const resolvedFineGrained = canApplyServerVerdict && serverVerdict?.fineGrainedClass
      ? serverVerdict.fineGrainedClass
      : obj.fineGrainedClass;
    const resolvedStatus = canApplyServerVerdict && serverVerdict?.classificationStatus
      ? serverVerdict.classificationStatus
      : obj.classificationStatus;
    const resolvedEvidence = canApplyServerVerdict && serverVerdict?.visualEvidence?.length
      ? serverVerdict.visualEvidence
      : obj.visualEvidence;

    const resolvedCategory =
      resolvedFineGrained === 'HANDHELD_CALCULATOR'
        ? 'calculator'
        : resolvedFineGrained === 'UNKNOWN_ELECTRONIC_DEVICE'
          ? 'unknown electronic device'
          : obj.category;
    const resolvedLabelVi =
      resolvedFineGrained === 'HANDHELD_CALCULATOR'
        ? translateObjectLabelVi('calculator')
        : resolvedFineGrained === 'UNKNOWN_ELECTRONIC_DEVICE'
          ? translateObjectLabelVi('unknown electronic device')
          : obj.labelVi;
    const resolvedIsPhone = resolvedCategory === 'cell phone';
    const resolvedIsDistractor =
      resolvedFineGrained === 'HANDHELD_CALCULATOR' ||
      resolvedFineGrained === 'UNKNOWN_ELECTRONIC_DEVICE' ||
      resolvedStatus === 'INSUFFICIENT_EVIDENCE'
        ? false
        : canApplyServerVerdict
          ? serverVerdict!.isDistractor
          : botEval.isDistractor;

    return {
      ...obj,
      category: resolvedCategory,
      labelVi: resolvedLabelVi,
      isPhone: resolvedIsPhone,
      fineGrainedClass: resolvedFineGrained,
      classificationStatus: resolvedStatus,
      visualEvidence: resolvedEvidence,
      isDistractor: resolvedIsDistractor,
      primaryGroup: canApplyServerVerdict ? serverVerdict!.primaryGroup : botEval.primaryGroup,
      objectRole: canApplyServerVerdict ? serverVerdict!.subRole : botEval.objectRole,
      usageStatus: botEval.usageStatus,
      usageVerdictVi: canApplyServerVerdict ? serverVerdict!.reasonVi : botEval.usageVerdictVi,
      isBeingUsed: canApplyServerVerdict ? serverVerdict!.isBeingUsed : botEval.isBeingUsed,
      evaluatedBy: canApplyServerVerdict ? serverVerdict!.evaluatedBy : 'local_context',
      interactionSignals,
      distractorGroupVi: botEval.groupVi,
    };
  });
}

// ============================================================================
// PHẦN 3: THÀNH PHẦN CAMERAVIEW — TRẠNG THÁI, ĐỒNG BỘ VẬT THỂ & LƯU PHIÊN ĐO
// ============================================================================

export function CameraView({
  storage,
  selectedStudentId,
  botObjectVerdicts,
  onSelectStudent,
  onAddStudent,
  onAutoRegisterPerson,
  onRenameStudent,
  onSaveFaceSignatures,
  onEnrichFaceSignature,
  onTriggerFiveEpisodeAlert,
  onTriggerObjectDistractionAlert,
  onTriggerTicAlert,
  ticDispatchStatus,
  onUpsertObjectDetection,
  onMarkObjectsExited,
  onCommitMultiSessions,
  onChangeContext,
  onToggleSound,
  onUpdateCameraSettings,
  onLiveSeiChange,
  onLiveTimelineSample,
  onLiveObjectsChange,
}: CameraViewProps) {
  const lang = storage.settings.lang;
  const camCfg = storage.settings.camera;
  const autoEnrollNew = camCfg.autoEnrollNew ?? true;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const probeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const objectDetectorRef = useRef<ObjectDetector | null>(null);
  const handLandmarkerRef = useRef<HandLandmarker | null>(null);
  const imageClassifierRef = useRef<ImageClassifier | null>(null);
  const rafRef = useRef<number>(0);

  const [mode, setMode] = useState<'idle' | 'webcam' | 'simulation'>('idle');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [statusMsg, setStatusMsg] = useState<string>(
    tr(
      lang,
      'Sẵn sàng. Bấm Bật camera hoặc Mô phỏng — khóa 1 người 1 tên, nhận diện vật trên tay/mặt và cảnh báo cúi đầu >3 phút.',
      'Ready. Turn on Camera or Simulation — strict 1-to-1 face lock, hand/face object tracking, and >3 min head-down alert.'
    )
  );
  const [loadingModel, setLoadingModel] = useState(false);
  const [aiStatusStage, setAiStatusStage] = useState<'warming' | 'face_ready' | 'full'>('warming');
  const [yoloReady, setYoloReady] = useState(false);
  const [devices, setDevices] = useState<{ deviceId: string; label: string }[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');

  // Mục 3.1: Các cờ bật/tắt lớp phủ trên khung hình (phím tắt F, Y, O, G, H, N, V)
  const [showBox, setShowBox] = useState(false);
  const [showPersonBox, setShowPersonBox] = useState(true);
  const [showObjects, setShowObjects] = useState(true);
  const [showNumbersOnFrame, setShowNumbersOnFrame] = useState(false);
  const [enhanceLight, setEnhanceLight] = useState(true);
  const [hideColumn, setHideColumn] = useState(false);
  const [activeFaceIdx, setActiveFaceIdx] = useState(0);

  // Gán thủ công danh tính theo trackId bền vững (không dùng chỉ số mảng thô)
  const [trackAssignments, setTrackAssignments] = useState<Record<string, string>>({});

  // Trạng thái đổi tên trực tiếp cho hồ sơ tự động đăng ký hoặc hồ sơ đang đo
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Hộp thoại thêm người mới (không dùng window.prompt)
  const [showAddModal, setShowAddModal] = useState(false);
  const [newPersonName, setNewPersonName] = useState('');
  const [newPersonPhone, setNewPersonPhone] = useState('');
  const [newPersonError, setNewPersonError] = useState('');
  const [addingPerson, setAddingPerson] = useState(false);

  // Điểm danh sĩ số & số khuôn mặt thực tế đang đo
  const [rollCallOn, setRollCallOn] = useState(false);
  const [rollCallExpected, setRollCallExpected] = useState(1);
  const [measuredCount, setMeasuredCount] = useState(0);

  // Mục 3.2: Chỉ số sinh trắc học trực tiếp, vật thể nhận diện & cấu hình mô phỏng
  const [liveList, setLiveList] = useState<LiveFaceMetrics[]>([]);
  const [liveObjects, setLiveObjects] = useState<LiveDetectedObject[]>([]);
  const [simProps, setSimProps] = useState<{
    phone: boolean;
    phoneBack: boolean;
    toy: boolean;
    beauty: boolean;
    headDown: boolean;
    tic: boolean;
    book: boolean;
    pen: boolean;
    laptop: boolean;
  }>({
    phone: false,
    phoneBack: false,
    toy: false,
    beauty: false,
    headDown: false,
    tic: false,
    book: true,
    pen: true,
    laptop: true,
  });
  const [fps, setFps] = useState(0);
  const [seiHistory, setSeiHistory] = useState<number[]>([]);
  const [simFaceCount, setSimFaceCount] = useState(2);
  const [showSettingsPanel, setShowSettingsPanel] = useState(false);
  const [savingSnapshot, setSavingSnapshot] = useState(false);

  // Học mẫu khuôn mặt thủ công trong 4 giây
  const [learningState, setLearningState] = useState<{ active: boolean; got: number; target: number }>({
    active: false,
    got: 0,
    target: 14,
  });
  const learningSamplesRef = useRef<number[][]>([]);
  const learningEndRef = useRef<number>(0);

  // Nhận diện khẩu lệnh giọng nói chọn ngữ cảnh lớp học
  const [listeningVoice, setListeningVoice] = useState(false);
  const [lastHeardVoice, setLastHeardVoice] = useState('');
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  // Mục 3.3: Bộ tích lũy 1-1 theo từng người & biến tham chiếu giữ trạng thái thời gian thực
  const startedAtRef = useRef<string>('');
  const calibrationFramesRef = useRef<number>(0);
  const fpsTimestampsRef = useRef<number[]>([]);
  const lastSampleSecRef = useRef<number>(0);
  const lastUiSyncRef = useRef<number>(0);
  const lastFaceCountUiRef = useRef<number>(0);
  const lastBrightnessProbeRef = useRef<number>(0);
  const lastBrightnessValRef = useRef<number>(128);
  const lastSharpnessValRef = useRef<number>(26);
  const lastObjectRunRef = useRef<number>(0);
  const lastHandStudyRunRef = useRef<number>(0);
  const adaptiveBudgetRef = useRef(createAdaptiveBudgetState(155, 140));
  const deskProbeCycleRef = useRef<number>(0);
  const latestHandBoxesRef = useRef<ReturnType<typeof computeHandGripRegions>>([]);
  const latestFaceZonesRef = useRef<FaceZoneBox[]>([]);
  const latestDeskZonesRef = useRef<DeskStudyZone[]>([]);
  const smoothFaceOverlayRef = useRef(createFaceOverlaySmootherState());
  const cachedClassifierStudyRef = useRef<{ item: LiveDetectedObject; expiresAt: number }[]>([]);
  const latestObjectsRef = useRef<LiveDetectedObject[]>([]);
  const temporalTrackerRef = useRef(createTemporalTrackerState());
  const distractorHoldRef = useRef<Map<string, DistractorHoldState>>(new Map());
  const activeObjectTrackerRef = useRef<
    Map<
      string,
      {
        lastSeenMs: number;
        maxConf: number;
        lastSyncedMs: number;
        category: string;
        labelVi: string;
        isDistractor: boolean;
        isBeingUsed: boolean;
      }
    >
  >(new Map());
  const lastEnrichAtRef = useRef<Record<string, number>>({});

  const perFaceRef = useRef<Record<string, FaceAccumulator>>({});
  const prevTracksRef = useRef<PersistentSpatialTrack[]>([]);
  const trackSeqRef = useRef<number>(1);
  const pendingSlotsRef = useRef<PendingFaceSlot[]>([]);
  const recentCreatedRef = useRef<{ student: StudentProfile; sig: number[]; at: number }[]>([]);
  const autoSeqRef = useRef<number>(1);
  const simTicFastForwardMsRef = useRef<number>(0);
  const [distractionBanner, setDistractionBanner] = useState<string>('');
  const [distractorObjectBanner, setDistractorObjectBanner] = useState<string>('');
  const [ticYellowBanner, setTicYellowBanner] = useState<string>('');

  const propsRef = useRef({
    storage,
    selectedStudentId,
    botObjectVerdicts,
    trackAssignments,
    showBox,
    showPersonBox,
    showObjects,
    showNumbersOnFrame,
    enhanceLight,
    activeFaceIdx,
    simFaceCount,
    simProps,
    facingMode,
    mode,
  });
  propsRef.current = {
    storage,
    selectedStudentId,
    botObjectVerdicts,
    trackAssignments,
    showBox,
    showPersonBox,
    showObjects,
    showNumbersOnFrame,
    enhanceLight,
    activeFaceIdx,
    simFaceCount,
    simProps,
    facingMode,
    mode,
  };

  const primaryMetric = liveList[activeFaceIdx] || liveList[0] || null;

  useEffect(() => {
    onLiveSeiChange(primaryMetric ? primaryMetric.sei : null, mode !== 'idle');
  }, [primaryMetric, mode, onLiveSeiChange]);

  // Mục 3.4: Đồng bộ trạng thái vật thể xuất hiện/rời khung hình lên Storage
  const syncDetectedObjectsState = useCallback(
    (detected: LiveDetectedObject[], now: number, studentName?: string) => {
      const tracker = activeObjectTrackerRef.current;
      const currentClassContext = propsRef.current.storage.classContext;

      // Loại bỏ vật thể trùng khóa trong cùng khung hình (giữ độ tin cậy cao nhất)
      const bestPerKey = new Map<string, LiveDetectedObject>();
      for (const d of detected) {
        const prev = bestPerKey.get(d.key);
        if (!prev || d.confidence > prev.confidence) {
          bestPerKey.set(d.key, d);
        }
      }

      const buildContext = (obj: LiveDetectedObject, includeCrop: boolean): ObjectInteractionContext => {
        const needsCrop =
          includeCrop &&
          (obj.fineGrainedClass === 'UNKNOWN_ELECTRONIC_DEVICE' ||
            obj.classificationStatus !== 'CONFIRMED' ||
            obj.category === 'cell phone' ||
            obj.category === 'calculator');
        return {
          primaryGroup: obj.primaryGroup || 'study_tool',
          subRole: obj.objectRole || getObjectRole(obj.category),
          isBeingUsed: Boolean(obj.isBeingUsed),
          usageStatus: obj.usageStatus || (obj.isDistractor ? 'active_distractor' : 'passive_study'),
          usageVerdictVi: obj.usageVerdictVi || '',
          nearHandPinch: Boolean(obj.interactionSignals?.nearHandPinch),
          nearWrist: Boolean(obj.interactionSignals?.nearWrist),
          nearFaceOrMouth: Boolean(obj.interactionSignals?.nearFaceOrMouth),
          gazeDirectedAtObject: Boolean(obj.interactionSignals?.gazeDirectedAtObject),
          hasStudyToolsNearby: Boolean(obj.interactionSignals?.hasStudyToolsNearby),
          studentHeadDownOrFocused: Boolean(obj.interactionSignals?.studentHeadDownOrFocused),
          classContext: currentClassContext,
          studentName,
          surfaceSide: obj.surfaceSide,
          fineGrainedClass: obj.fineGrainedClass,
          classificationStatus: obj.classificationStatus,
          visualEvidence: obj.visualEvidence,
          imageCropDataUrl: needsCrop ? captureNormalizedRoiCrop(videoRef.current, obj.bbox) : undefined,
        };
      };

      for (const [key, obj] of bestPerKey.entries()) {
        const existingTrack = tracker.get(key);
        const nowUsing = Boolean(obj.isBeingUsed);
        if (!existingTrack) {
          tracker.set(key, {
            lastSeenMs: now,
            maxConf: obj.confidence,
            lastSyncedMs: now,
            category: obj.category,
            labelVi: obj.labelVi,
            isDistractor: obj.isDistractor,
            isBeingUsed: nowUsing,
          });
          if (onUpsertObjectDetection) {
            void onUpsertObjectDetection({
              id: key,
              category: obj.category,
              labelVi: obj.labelVi,
              confidence: obj.confidence,
              isDistractor: obj.isDistractor,
              incrementCount: true,
              currentlyInFrame: true,
              interactionContext: buildContext(obj, true),
            });
          }
        } else {
          existingTrack.lastSeenMs = now;
          existingTrack.maxConf = Math.max(existingTrack.maxConf, obj.confidence);
          const stateFlipped =
            existingTrack.isDistractor !== obj.isDistractor ||
            existingTrack.isBeingUsed !== nowUsing;
          const elapsed = now - existingTrack.lastSyncedMs;

          if ((elapsed >= 12000 || (stateFlipped && elapsed >= 2200)) && onUpsertObjectDetection) {
            existingTrack.lastSyncedMs = now;
            existingTrack.isDistractor = obj.isDistractor;
            existingTrack.isBeingUsed = nowUsing;
            void onUpsertObjectDetection({
              id: key,
              category: obj.category,
              labelVi: obj.labelVi,
              confidence: existingTrack.maxConf,
              isDistractor: obj.isDistractor,
              incrementCount: false,
              currentlyInFrame: true,
              interactionContext: buildContext(obj, true),
            });
          }
        }
      }

      // Kiểm tra vật thể đã rời khung hình (độ trễ 1,6 giây để tránh nhấp nháy khi rớt 1-2 khung)
      const exitedKeys: string[] = [];
      for (const [key, info] of tracker.entries()) {
        if (!bestPerKey.has(key) && now - info.lastSeenMs >= 1600) {
          exitedKeys.push(key);
        }
      }
      if (exitedKeys.length > 0) {
        exitedKeys.forEach((k) => tracker.delete(k));
        if (onMarkObjectsExited) {
          void onMarkObjectsExited(exitedKeys);
        }
      }
    },
    [onMarkObjectsExited, onUpsertObjectDetection]
  );

  // Mục 3.5: Tổng hợp phiên đo đa người, lưu mốc nhanh và dừng camera/mô phỏng
  const buildCommitItems = useCallback((resetSamplesAfter: boolean): MultiCommitItem[] => {
    const currentMode = propsRef.current.mode;
    const stSnapshot = propsRef.current.storage;
    const items: MultiCommitItem[] = [];
    const endedAt = new Date().toISOString();
    const durationMin = Math.max(
      1,
      Math.round((Date.now() - new Date(startedAtRef.current || Date.now()).getTime()) / 60000)
    );

    const knownStudentsMap = new Map<string, StudentProfile>();
    stSnapshot.students.forEach((s) => knownStudentsMap.set(s.id, s));
    recentCreatedRef.current.forEach((r) => {
      if (!knownStudentsMap.has(r.student.id)) knownStudentsMap.set(r.student.id, r.student);
    });

    Object.values(perFaceRef.current).forEach((acc) => {
      if (!acc.studentId || acc.samples.length === 0) return;
      const student = knownStudentsMap.get(acc.studentId);
      if (!student) return;

      const samples = acc.samples;
      const avg = (fn: (x: (typeof samples)[0]) => number) =>
        samples.reduce((s, item) => s + fn(item), 0) / samples.length;
      const seiArr = samples.map((s) => s.sei);
      const step = Math.max(1, Math.floor(samples.length / 10));
      const series = samples
        .filter((_, i) => i % step === 0)
        .slice(0, 12)
        .map((s, idx) => ({ minute: idx + 1, sei: s.sei }));

      const uncommitted = Math.max(0, acc.sessionDistractions - acc.committedDistractions);
      const distractorEntries = Object.entries(acc.distractorCounts || {});
      const distractorNote =
        distractorEntries.length > 0
          ? ` · Vật gây mất TT: ${distractorEntries.map(([name, cnt]) => `${name} (${cnt}x)`).join(', ')}`
          : '';
      const session: MeasurementSession = {
        id: `SES_${Date.now()}_${student.id}`.slice(0, 64),
        studentId: student.id,
        studentName: student.name,
        className: stSnapshot.settings.className,
        startedAt: startedAtRef.current || endedAt,
        endedAt,
        durationMin,
        validMin: Math.max(1, Math.round(durationMin * 0.9)),
        avgSei: Math.round(avg((s) => s.sei)),
        minSei: Math.min(...seiArr),
        maxSei: Math.max(...seiArr),
        avgEar: Number(avg((s) => s.ear).toFixed(3)),
        avgMar: Number(avg((s) => s.mar).toFixed(3)),
        avgBpm: Math.round(avg((s) => s.bpm)),
        perclos: Number(avg((s) => s.perclos).toFixed(3)),
        avgDistanceCm: Math.round(avg((s) => s.dist)),
        distractionsInSession: uncommitted,
        alertsTriggered: acc.alertsTriggered,
        context: stSnapshot.classContext,
        identitySource:
          currentMode === 'simulation'
            ? 'sim'
            : acc.identitySource === 'face'
              ? 'face'
              : 'manual',
        series,
        notes: `Đo 1-1 (${samples.length} mẫu) · ${uncommitted} mất tập trung (${acc.yawn.yawnCount} ngáp >=7s, ${acc.alertsTriggered} cảnh báo mốc 5)${distractorNote}.`.slice(0, 500),
      };

      items.push({
        session,
        latestStreak: acc.streak,
        uncommittedDistractions: uncommitted,
      });

      if (resetSamplesAfter) {
        acc.samples = [];
        acc.committedDistractions = acc.sessionDistractions;
        acc.alertsTriggered = 0;
        acc.distractorCounts = {};
      }
    });

    if (resetSamplesAfter && items.length > 0) {
      startedAtRef.current = endedAt;
    }
    return items;
  }, []);

  const saveSnapshotNow = async () => {
    if (savingSnapshot || mode === 'idle') return;
    setSavingSnapshot(true);
    try {
      const items = buildCommitItems(true);
      if (items.length > 0) {
        await onCommitMultiSessions(items);
        setStatusMsg(
          tr(
            lang,
            `Đã lưu mốc ${items.length} hồ sơ vào Storage & Biểu đồ (${items.map((i) => `${i.session.studentName}: SEI ${i.session.avgSei}`).join(', ')}). Camera vẫn tiếp tục đo.`,
            `Saved snapshot for ${items.length} profile(s) to Storage & Charts. Live tracking continues.`
          )
        );
      } else {
        setStatusMsg(
          tr(
            lang,
            'Đang ổn định nhận diện khuôn mặt — đợi thêm vài giây rồi bấm Lưu mốc ngay.',
            'Stabilizing face recognition — wait a couple seconds and try Save Snapshot again.'
          )
        );
      }
    } finally {
      setSavingSnapshot(false);
    }
  };

  const stopAll = useCallback(
    async (commit = true) => {
      cancelAnimationFrame(rafRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }

      // Đánh dấu mọi vật thể còn trong khung là đã rời khung hình trên Cloud Storage
      const remainingObjKeys = Array.from(activeObjectTrackerRef.current.keys());
      activeObjectTrackerRef.current.clear();
      distractorHoldRef.current.clear();
      latestHandBoxesRef.current = [];
      latestFaceZonesRef.current = [];
      latestDeskZonesRef.current = [];
      smoothFaceOverlayRef.current = createFaceOverlaySmootherState();
      cachedClassifierStudyRef.current = [];
      latestObjectsRef.current = [];
      temporalTrackerRef.current = createTemporalTrackerState();
      setLiveObjects([]);
      onLiveObjectsChange?.([]);
      if (remainingObjKeys.length > 0 && onMarkObjectsExited) {
        void onMarkObjectsExited(remainingObjKeys);
      }

      const stSnapshot = propsRef.current.storage;

      if (commit) {
        const items = buildCommitItems(false);
        if (items.length > 0) {
          await onCommitMultiSessions(items);
          setStatusMsg(
            tr(
              lang,
              `Đã lưu đồng thời ${items.length} hồ sơ riêng biệt vào Storage (${items.map((i) => `${i.session.studentName}: SEI ${i.session.avgSei}`).join(', ')}).`,
              `Saved ${items.length} distinct profiles simultaneously into Storage.`
            )
          );
        } else if (stSnapshot.students.length === 0) {
          setStatusMsg(
            tr(
              lang,
              'Chưa phát hiện đủ khung hình khuôn mặt để lưu hồ sơ mới vào Storage.',
              'Not enough face frames detected yet to save a new profile.'
            )
          );
        }
      }

      perFaceRef.current = {};
      prevTracksRef.current = [];
      pendingSlotsRef.current = [];
      recentCreatedRef.current = [];
      calibrationFramesRef.current = 0;
      simTicFastForwardMsRef.current = 0;
      setMeasuredCount(0);
      setLearningState({ active: false, got: 0, target: 14 });
      setLiveList([]);
      setMode('idle');
    },
    [buildCommitItems, lang, onCommitMultiSessions, onMarkObjectsExited]
  );

  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current);
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
      // Các thực thể MediaPipe VIDEO dùng chung trong aiModelRegistry vẫn được giữ cache khi chuyển màn hình
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Bỏ qua lỗi khi dừng nhận diện giọng nói lúc dọn dẹp
        }
      }
    };
  }, []);

  // ============================================================================
  // PHẦN 4: VÒNG LẶP XỬ LÝ KHUNG HÌNH — KHÓA MẶT 1-1, CHẤM ĐIỂM & QUY TẮC VẬT THỂ
  // ============================================================================

  const processFrameLandmarks = useCallback(
    (
      faces: LandmarkPoint[][],
      jawOpenScores: (number | null)[],
      blendshapeSnapshots: (FacialBlendshapeSnapshot | null)[],
      detectedObjects: LiveDetectedObject[],
      width: number,
      height: number,
      brightness: number,
      sharpness: number,
      now: number
    ) => {
      const {
        storage: st,
        selectedStudentId: selId,
        trackAssignments: tAssignments,
        showBox: boxOn,
        showPersonBox: personOn,
        showObjects: objsOn,
        showNumbersOnFrame: numOn,
        activeFaceIdx: activeIdx,
        facingMode: fMode,
        mode: currentMode,
      } = propsRef.current;

      calibrationFramesRef.current += 1;
      fpsTimestampsRef.current.push(now);
      while (fpsTimestampsRef.current.length && now - fpsTimestampsRef.current[0] > 1000) {
        fpsTimestampsRef.current.shift();
      }

      const elapsedMin = Math.max(0.15, (now - new Date(startedAtRef.current || now).getTime()) / 60000);
      const shouldEnrollNew = st.settings.camera.autoEnrollNew ?? true;

      // Hợp nhất danh sách học sinh từ Firestore với các hồ sơ vừa tạo cục bộ chưa kịp phản hồi
      recentCreatedRef.current = recentCreatedRef.current.filter(
        (r) => Date.now() - r.at < 15000 && !st.students.some((s) => s.id === r.student.id)
      );
      const combinedStudents: StudentProfile[] = [
        ...st.students,
        ...recentCreatedRef.current.map((r) => r.student),
      ];

      // Xóa các khe chờ tạm khi hồ sơ tương ứng đã được xác nhận trong st.students
      pendingSlotsRef.current = pendingSlotsRef.current.filter((slot) => {
        if (slot.resolvedStudent && st.students.some((s) => s.id === slot.resolvedStudent?.id)) {
          return false;
        }
        return true;
      });

      // Mục 4.1: Gán Track ID không gian bền vững & cập nhật 3 vùng neo không gian (Tay · Mặt · Bàn học)
      latestFaceZonesRef.current = computeFaceZones(faces);
      latestDeskZonesRef.current = computeDeskZones(latestFaceZonesRef.current);
      const { faceTrackIds, bounds, sigs } = matchFacesToPersistentTracks({
        faces,
        prevTracks: prevTracksRef.current,
        now,
        nextTrackIdFn: () => `trk_${trackSeqRef.current++}`,
      });

      // Mục 4.2: Xử lý học lại mẫu khuôn mặt thủ công trong 4 giây khi người dùng kích hoạt
      const learnIdx = Math.min(activeIdx, Math.max(0, faces.length - 1));
      const learnFacePts = faces[learnIdx] || faces[0];
      const learnTrackId = faceTrackIds[learnIdx] || '';
      const learningTargetStudent =
        st.students.find((s) => s.id === (tAssignments[learnTrackId] || selId)) || null;
      if (learningSamplesRef.current.length < 14 && learningEndRef.current > now && learnFacePts) {
        const sig = extractFaceSignature(learnFacePts);
        if (sig) {
          learningSamplesRef.current.push(sig);
          setLearningState({ active: true, got: learningSamplesRef.current.length, target: 14 });
          if (learningSamplesRef.current.length >= 14 || now >= learningEndRef.current - 50) {
            if (learningTargetStudent) {
              void onSaveFaceSignatures(learningTargetStudent.id, learningSamplesRef.current.slice(0, 14));
              setStatusMsg(
                tr(
                  lang,
                  `Đã học ${learningSamplesRef.current.length} mẫu khuôn mặt cho ${learningTargetStudent.name} và lưu vào Storage.`,
                  `Learned ${learningSamplesRef.current.length} face samples for ${learningTargetStudent.name} in Storage.`
                )
              );
            }
            learningEndRef.current = 0;
            setLearningState({ active: false, got: 0, target: 14 });
          }
        }
      } else if (learningEndRef.current > 0 && now >= learningEndRef.current) {
        if (learningTargetStudent && learningSamplesRef.current.length > 0) {
          void onSaveFaceSignatures(learningTargetStudent.id, learningSamplesRef.current);
        }
        learningEndRef.current = 0;
        setLearningState({ active: false, got: 0, target: 14 });
      }

      const shouldSampleThisTick = now - lastSampleSecRef.current >= 1000;
      if (shouldSampleThisTick) {
        lastSampleSecRef.current = now;
      }

      // Mục 4.3: Gán danh tính khuôn mặt toàn cục 1-1 nghiêm ngặt — không trùng lặp, không tráo tên
      const baseAssignments = assignFacesOneToOne({
        faces,
        faceTrackIds,
        bounds,
        sigs,
        students: combinedStudents,
        manualOverridesByTrack: tAssignments,
        prevTracks: prevTracksRef.current,
        allowAutoId: st.settings.camera.autoId,
      });

      const usedIdsInFrame = new Set<string>();
      baseAssignments.forEach((a) => {
        if (a.student) usedIdsInFrame.add(a.student.id);
      });

      const prevTrackMap = new Map<string, PersistentSpatialTrack>();
      prevTracksRef.current.forEach((t) => prevTrackMap.set(t.trackId, t));

      const nextTracks: PersistentSpatialTrack[] = [];
      const claimedSlotKeys = new Set<string>();

      const activeAccumulators: FaceAccumulator[] = [];
      const metricsList: LiveFaceMetrics[] = faces.map((pts, idx) => {
        const assign = baseAssignments[idx];
        const trackId = assign.trackId;
        const b = bounds[idx];
        const sig = assign.sig;
        let matchedStudent: StudentProfile | null = assign.student;
        let idSource: 'face' | 'manual' | 'unknown' = assign.identitySource;
        let activeAcc: FaceAccumulator;

        const createAcc = (key: string, student: StudentProfile | null, src: 'face' | 'manual' | 'unknown'): FaceAccumulator => ({
          key,
          studentId: student?.id ?? null,
          studentName: student?.name ?? tr(lang, 'Đang ổn định khuôn mặt...', 'Stabilizing face...'),
          identitySource: src,
          blinkCount: 0,
          eyeClosedPrev: false,
          closedFrames: 0,
          totalFrames: 0,
          distractActive: false,
          lastEpisodeAt: 0,
          initialAlertCount: student?.stats.alertCount ?? 0,
          streak: student?.stats.distractionStreak ?? 0,
          sessionDistractions: 0,
          committedDistractions: 0,
          alertsTriggered: 0,
          distractorCounts: {},
          yawn: createYawnTracker(),
          eyeClosure: createEyeClosureTracker(),
          headDown: createHeadDownTracker(),
          lookAway: { turnedSinceMs: null, lastTurnedAtMs: 0, latched: false, cooldownUntilMs: 0 },
          blinkIrregularity: { unusualSinceMs: null, lastUnusualAtMs: 0, latched: false, cooldownUntilMs: 0 },
          tic: createTicTracker(),
          headPoseSmooth: null,
          samples: [],
        });

        if (matchedStudent) {
          const accKey = matchedStudent.id;
          if (!perFaceRef.current[accKey]) {
            perFaceRef.current[accKey] = createAcc(accKey, matchedStudent, idSource);
          }
          activeAcc = perFaceRef.current[accKey];
          activeAcc.studentId = matchedStudent.id;
          activeAcc.studentName = matchedStudent.name;
          activeAcc.identitySource = idSource;

          const prevTr = prevTrackMap.get(trackId);
          const nextStreak = prevTr?.studentId === matchedStudent.id ? (prevTr.lockStreak || 0) + 1 : 1;
          nextTracks.push({
            trackId,
            cx: b.cx,
            cy: b.cy,
            size: b.size,
            lastSeenAt: now,
            studentId: matchedStudent.id,
            lockStreak: nextStreak,
            lastSig: sig,
          });

          // Bổ sung dần góc mặt đa dạng cho hồ sơ hiện có (1 người = 1 hồ sơ giàu mẫu, tối đa 14 mẫu)
          if (
            onEnrichFaceSignature &&
            sig &&
            idSource === 'face' &&
            assign.confidenceDist <= 0.125 &&
            nextStreak >= 10 &&
            now - (lastEnrichAtRef.current[matchedStudent.id] || 0) > 12000 &&
            shouldEnrichStudentSignature(sig, matchedStudent)
          ) {
            lastEnrichAtRef.current[matchedStudent.id] = now;
            void onEnrichFaceSignature(matchedStudent.id, sig);
          }
        } else {
          // Khuôn mặt chưa nhận ra: gắn vào khe theo dõi bền vững và kiểm tra tính duy nhất trước khi tạo hồ sơ mới
          let slot: PendingFaceSlot | null = null;
          let bestSlotDist = Infinity;
          for (const candidate of pendingSlotsRef.current) {
            if (claimedSlotKeys.has(candidate.slotKey)) continue;
            if (candidate.resolvedStudent && usedIdsInFrame.has(candidate.resolvedStudent.id)) continue;
            if (candidate.trackId === trackId) {
              slot = candidate;
              break;
            }
            const spDist = Math.hypot(candidate.cx - b.cx, candidate.cy - b.cy);
            const sigMatch =
              sig && candidate.sigs.length > 0
                ? computeSignatureDistance(sig, candidate.sigs[0]) < 0.15
                : false;
            if ((spDist < 0.12 || sigMatch) && spDist < bestSlotDist) {
              bestSlotDist = spDist;
              slot = candidate;
            }
          }

          if (!slot) {
            const slotKey = `pending_${trackId}_${Date.now()}`;
            const existingNums = combinedStudents
              .map((s) => {
                const m = /#(\d+)/.exec(s.name);
                return m ? Number(m[1]) : 0;
              })
              .filter((n) => n > 0);
            const maxNum = Math.max(0, ...existingNums, autoSeqRef.current - 1);
            autoSeqRef.current = maxNum + 2;
            const tempNum = maxNum + 1;

            slot = {
              slotKey,
              trackId,
              cx: b.cx,
              cy: b.cy,
              sigs: [],
              lastSigAt: 0,
              creating: false,
              resolvedStudent: null,
              acc: createAcc(slotKey, null, 'unknown'),
            };
            slot.acc.studentName = tr(lang, `Đang quét người mới #${tempNum}`, `Scanning New #${tempNum}`);
            pendingSlotsRef.current.push(slot);
          }

          claimedSlotKeys.add(slot.slotKey);
          slot.trackId = trackId;
          slot.cx = b.cx;
          slot.cy = b.cy;

          if (slot.resolvedStudent && !usedIdsInFrame.has(slot.resolvedStudent.id)) {
            matchedStudent = slot.resolvedStudent;
            idSource = 'face';
            usedIdsInFrame.add(matchedStudent.id);
            activeAcc = perFaceRef.current[matchedStudent.id] || slot.acc;
            activeAcc.studentId = matchedStudent.id;
            activeAcc.studentName = matchedStudent.name;
            activeAcc.identitySource = 'face';
            perFaceRef.current[matchedStudent.id] = activeAcc;
            nextTracks.push({
              trackId,
              cx: b.cx,
              cy: b.cy,
              size: b.size,
              lastSeenAt: now,
              studentId: matchedStudent.id,
              lockStreak: 2,
              lastSig: sig,
            });
          } else {
            activeAcc = slot.acc;
            nextTracks.push({
              trackId,
              cx: b.cx,
              cy: b.cy,
              size: b.size,
              lastSeenAt: now,
              studentId: null,
              lockStreak: 0,
              lastSig: sig,
            });

            if (shouldEnrollNew && sig && !slot.creating && now - slot.lastSigAt >= 75) {
              slot.sigs.push(sig);
              slot.lastSigAt = now;

              if (slot.sigs.length >= 8) {
                const centroid = computeCentroidSignature(slot.sigs) || sig;

                // Lớp bảo vệ chống trùng 1: kiểm tra toàn bộ hồ sơ đã lưu trong Storage
                const existingMatch = findAnyMatchingStudent(centroid, combinedStudents, 0.175);
                // Lớp bảo vệ chống trùng 2: kiểm tra các hồ sơ vừa tạo trong recentCreatedRef
                const recentMatch = recentCreatedRef.current.find(
                  (r) => computeSignatureDistance(centroid, r.sig) <= 0.175
                );
                // Lớp bảo vệ chống trùng 3: kiểm tra các khe hàng xóm vừa được xác định danh tính song song
                const siblingSlotMatch = pendingSlotsRef.current.find(
                  (other) =>
                    other !== slot &&
                    other.resolvedStudent &&
                    other.sigs.length >= 4 &&
                    computeSignatureDistance(
                      centroid,
                      computeCentroidSignature(other.sigs) || centroid
                    ) <= 0.175
                );

                const duplicateProfile =
                  existingMatch?.student || recentMatch?.student || siblingSlotMatch?.resolvedStudent || null;

                if (duplicateProfile) {
                  if (!usedIdsInFrame.has(duplicateProfile.id)) {
                    slot.resolvedStudent = duplicateProfile;
                    matchedStudent = duplicateProfile;
                    idSource = 'face';
                    usedIdsInFrame.add(matchedStudent.id);
                    activeAcc.studentId = matchedStudent.id;
                    activeAcc.studentName = matchedStudent.name;
                    activeAcc.identitySource = 'face';
                    perFaceRef.current[matchedStudent.id] = activeAcc;
                  } else {
                    // Hồ sơ này đã gán cho khuôn mặt khác trong cùng khung hình -> tiếp tục quét, không tạo trùng
                    slot.sigs = slot.sigs.slice(-5);
                  }
                } else {
                  slot.creating = true;
                  const usedNums = new Set(
                    [...combinedStudents, ...pendingSlotsRef.current.map((p) => p.resolvedStudent).filter(Boolean)]
                      .map((s) => {
                        const m = /#(\d+)/.exec((s as StudentProfile).name);
                        return m ? Number(m[1]) : 0;
                      })
                      .filter((n) => n > 0)
                  );
                  let nextLabelNum = combinedStudents.length + 1;
                  while (usedNums.has(nextLabelNum)) nextLabelNum += 1;

                  const suggestedName = tr(lang, `Người mới #${nextLabelNum}`, `New Person #${nextLabelNum}`);
                  const sigsToSave = slot.sigs.slice(0, 8);
                  const targetSlot = slot;

                  void onAutoRegisterPerson(suggestedName, sigsToSave)
                    .then((created) => {
                      targetSlot.resolvedStudent = created;
                      targetSlot.acc.key = created.id;
                      targetSlot.acc.studentId = created.id;
                      targetSlot.acc.studentName = created.name;
                      targetSlot.acc.identitySource = 'face';
                      perFaceRef.current[created.id] = targetSlot.acc;
                      recentCreatedRef.current.push({
                        student: created,
                        sig: centroid,
                        at: Date.now(),
                      });
                      setStatusMsg(
                        tr(
                          lang,
                          `Khóa danh tính 1-1: Đã tạo đúng 1 hồ sơ ${created.name} (đang đo độc lập ${Object.keys(perFaceRef.current).length} người).`,
                          `1-to-1 Lock: Registered ${created.name} into Storage.`
                        )
                      );
                    })
                    .catch(() => {
                      targetSlot.creating = false;
                      targetSlot.sigs = targetSlot.sigs.slice(-5);
                    });
                }
              }
            }
          }
        }

        // Mục 4.4: Đánh giá bộ đếm mở miệng/ngáp (giữ 0,6 giây / 7 giây) cho từng người
        const rawMar = computeMar(pts);
        const yawnEval = evaluateYawnHold({
          tracker: activeAcc.yawn,
          mar: rawMar,
          jawOpenBlendshape: jawOpenScores[idx] ?? null,
          now,
        });

        const recordDistractionEpisode = (
          code: AlertRecord['type'],
          alertMsgText: string,
          seiScore: number
        ) => {
          activeAcc.lastEpisodeAt = now;
          activeAcc.sessionDistractions += 1;
          activeAcc.streak += 1;

          if (activeAcc.streak >= 5) {
            activeAcc.streak = 0;
            activeAcc.alertsTriggered += 1;

            if (matchedStudent) {
              const milestone = (activeAcc.initialAlertCount + activeAcc.alertsTriggered) * 5;
              const msg = `${matchedStudent.name} vừa đạt mốc ${milestone} lần mất tập trung (${alertMsgText}).`;
              setDistractionBanner(msg);
              if (st.settings.soundEnabled) playAlertBeep(3);

              const alertRecord: AlertRecord = {
                id: `ALT_${Date.now()}_${matchedStudent.id}`.slice(0, 64),
                studentId: matchedStudent.id,
                studentName: matchedStudent.name,
                type: code,
                level: 3,
                episodeMilestone: milestone,
                message: msg.slice(0, 300),
                sei: seiScore,
                timestamp: new Date().toISOString(),
                seen: false,
              };
              const delta = Math.max(0, activeAcc.sessionDistractions - activeAcc.committedDistractions);
              activeAcc.committedDistractions = activeAcc.sessionDistractions;
              void onTriggerFiveEpisodeAlert(matchedStudent, alertRecord, 0, delta);
            }
          } else if (st.settings.soundEnabled && (code === 'DROWSY' || code === 'YAWN')) {
            playAlertBeep(2);
          }
        };

        const poseThresholds = resolveHeadPoseThresholds({
          baseline: matchedStudent?.habitBaseline,
          sensitivity: st.settings.camera.sensitivity,
          context: st.classContext,
        });

        // Làm mượt góc xoay đầu 3D bằng EMA cho từng người để nhiễu 1 khung không làm giật góc
        const rawPose = computeHeadPose(pts);
        const prevPose = activeAcc.headPoseSmooth;
        const smoothPose = prevPose
          ? {
              yaw: Number((0.38 * rawPose.yaw + 0.62 * prevPose.yaw).toFixed(1)),
              pitch: Number((0.38 * rawPose.pitch + 0.62 * prevPose.pitch).toFixed(1)),
              roll: Number((0.38 * rawPose.roll + 0.62 * prevPose.roll).toFixed(1)),
            }
          : rawPose;
        activeAcc.headPoseSmooth = smoothPose;

        const headDownEval = evaluateHeadDown({
          tracker: activeAcc.headDown,
          pitchDeg: smoothPose.pitch,
          pitchThreshold: poseThresholds.headDownPitchLimit,
          context: st.classContext,
          now,
        });

        // Mục 4.5: Chấm điểm sinh trắc học sơ bộ & toàn diện bằng góc đầu 3D và bộ đếm thời gian
        const quickPreview = scoreFaceMetrics({
          faceIndex: idx,
          trackId,
          pts,
          frameW: width,
          student: matchedStudent,
          identitySource: idSource,
          sensitivity: st.settings.camera.sensitivity,
          context: st.classContext,
          calibrationFrames: calibrationFramesRef.current,
          blinkCount: activeAcc.blinkCount,
          bpm: 16,
          perclos: 0.08,
          brightness,
          sharpness,
          distractionStreak: activeAcc.streak,
          sessionDistractions: activeAcc.sessionDistractions,
          jawOpenScore: yawnEval.jawOpenScore,
          yawnHoldMs: yawnEval.yawnHoldMs,
          yawnCount: activeAcc.yawn.yawnCount,
          yawnActive: yawnEval.isYawningNow,
          headDownHoldMs: headDownEval.headDownHoldMs,
          headDownActive: headDownEval.headDownTriggered,
          yawDegOverride: smoothPose.yaw,
          pitchDegOverride: smoothPose.pitch,
        });

        const eyeClosureEval = evaluateEyeClosure({
          tracker: activeAcc.eyeClosure,
          ear: quickPreview.earAvg,
          earThreshold: 0.235,
          now,
        });

        const isTurnedAway =
          Math.abs(smoothPose.yaw) > poseThresholds.yawLimit ||
          smoothPose.pitch < -poseThresholds.lookUpPitchLimit;
        const lookAwayEval = evaluateLookAway({
          tracker: activeAcc.lookAway,
          isTurned: isTurnedAway,
          now,
        });

        activeAcc.totalFrames += 1;
        const closed = quickPreview.earAvg < 0.235;
        if (closed) activeAcc.closedFrames += 1;
        if (closed && !activeAcc.eyeClosedPrev) activeAcc.blinkCount += 1;
        activeAcc.eyeClosedPrev = closed;

        const perclos = activeAcc.closedFrames / Math.max(1, activeAcc.totalFrames);
        const bpm = Math.min(45, Math.max(4, Math.round(activeAcc.blinkCount / elapsedMin)));

        const isBlinkUnusual = perclos > (matchedStudent?.habitBaseline?.thrPerclos ?? 0.14) || bpm < 6 || bpm > 38;
        const blinkIrregEval = evaluateBlinkIrregularity({
          tracker: activeAcc.blinkIrregularity,
          isIrregular: isBlinkUnusual,
          now,
        });

        const activeStudyObjectsInFrame = detectedObjects
          .filter((o) => !o.isDistractor && o.category !== 'person' && getObjectRole(o.category) === 'study')
          .map((o) => o.labelVi);

        const scored = scoreFaceMetrics({
          faceIndex: idx,
          trackId,
          pts,
          frameW: width,
          student: matchedStudent,
          identitySource: idSource,
          sensitivity: st.settings.camera.sensitivity,
          context: st.classContext,
          calibrationFrames: calibrationFramesRef.current,
          blinkCount: activeAcc.blinkCount,
          bpm,
          perclos,
          brightness,
          sharpness,
          distractionStreak: activeAcc.streak,
          sessionDistractions: activeAcc.sessionDistractions,
          jawOpenScore: yawnEval.jawOpenScore,
          yawnHoldMs: yawnEval.yawnHoldMs,
          yawnCount: activeAcc.yawn.yawnCount,
          yawnActive: yawnEval.isYawningNow,
          headDownHoldMs: headDownEval.headDownHoldMs,
          headDownActive: headDownEval.headDownTriggered,
          lookAwayHoldMs: lookAwayEval.lookAwayHoldMs,
          lookAwayActive: lookAwayEval.lookAwayTriggered,
          yawDegOverride: smoothPose.yaw,
          pitchDegOverride: smoothPose.pitch,
          studyObjectsInFrame: activeStudyObjectsInFrame,
        });

        // Ngáp >= 7 giây tính 1 lần mất tập trung
        if (yawnEval.yawnTriggered && scored.calibrated) {
          recordDistractionEpisode('YAWN', 'Ngáp kéo dài (>= 7 giây) — 1 lần mất tập trung', scored.sei);
          activeAcc.distractActive = true;
        }

        // Cúi đầu > 3 phút (trong giờ giảng/hỏi đáp, >= ~35°) tính 1 lần mất tập trung
        if (headDownEval.headDownTriggered && scored.calibrated) {
          recordDistractionEpisode(
            'HEAD_DOWN',
            `Cúi đầu quá 3 phút (>= ${poseThresholds.headDownPitchLimit}°) — 1 lần mất tập trung`,
            scored.sei
          );
          if (st.settings.soundEnabled) playAlertBeep(2);
          activeAcc.distractActive = true;
        }

        // Nhắm mắt liên tục >= 2 phút ghi nhận buồn ngủ/ngủ gật
        if (eyeClosureEval.drowsyTriggered && scored.calibrated) {
          recordDistractionEpisode('DROWSY', 'Nhắm mắt liên tục >= 2 phút — ngủ gật', scored.sei);
          activeAcc.distractActive = true;
        }

        // Quay mặt đi hướng khác >= 45 giây (> ~35° yaw) tính 1 lần mất tập trung
        if (lookAwayEval.lookAwayTriggered && scored.calibrated) {
          recordDistractionEpisode(
            'LOOK_AWAY',
            `Quay mặt đi hướng khác quá 45 giây (> ${poseThresholds.yawLimit}°) — mất tập trung`,
            scored.sei
          );
          activeAcc.distractActive = true;
        }

        // Tần suất chớp mắt / PERCLOS bất thường quá 3,0 giây tính 1 lần mất tập trung
        if (blinkIrregEval.irregularityTriggered && scored.calibrated) {
          recordDistractionEpisode('PERCLOS_HIGH', 'Tần suất chớp mắt bất thường trong 3.0 giây — mất tập trung', scored.sei);
          activeAcc.distractActive = true;
        }

        // Mục 4.5b: Theo dõi 9 dấu hiệu bệnh Tic ở khuôn mặt trong cửa sổ 4–5 phút
        const ticEval = evaluateFacialTicFrame({
          tracker: activeAcc.tic,
          pts,
          blendshapes: blendshapeSnapshots[idx] ?? null,
          earAvg: scored.earAvg,
          mar: rawMar,
          gazeH: scored.gazeH,
          gazeV: scored.gazeV,
          isSustainedYawning: yawnEval.isYawningNow || yawnEval.yawnHoldMs >= 1600,
          isSustainedEyeClosed: eyeClosureEval.closedHoldMs >= 1500,
          isSustainedLookAway: lookAwayEval.lookAwayHoldMs >= 1500,
          now,
        });
        if (ticEval.justTriggeredAlert && ticEval.yellowAlertMessageVi) {
          const personLabel = matchedStudent?.name || activeAcc.studentName;
          const fullTicBanner = `${personLabel}: ${ticEval.yellowAlertMessageVi}`;
          setTicYellowBanner(fullTicBanner);
          if (st.settings.soundEnabled) playAlertBeep(2);
          if (onTriggerTicAlert) {
            void onTriggerTicAlert(matchedStudent, personLabel, ticEval.yellowAlertMessageVi, scored.sei);
          }
        }

        if (shouldSampleThisTick) {
          activeAcc.samples.push({
            sei: scored.sei,
            ear: scored.earAvg,
            mar: scored.mar,
            bpm: scored.bpm,
            perclos: scored.perclos,
            dist: scored.distanceCm,
            ts: now,
          });

          const isAggregateDistracted = Boolean(
            scored.calibrated && scored.alertCode && AGGREGATE_DISTRACT_CODES.has(scored.alertCode)
          );
          if (isAggregateDistracted && !activeAcc.distractActive && now - activeAcc.lastEpisodeAt >= 2500) {
            recordDistractionEpisode(
              scored.alertCode || 'LOOK_AWAY',
              scored.alertMessage || 'Cần nhắc tập trung lại',
              scored.sei
            );
          }
          activeAcc.distractActive =
            isAggregateDistracted || yawnEval.isYawningNow || headDownEval.headDownTriggered;
        }

        activeAccumulators[idx] = activeAcc;
        return {
          ...scored,
          studentName: matchedStudent ? matchedStudent.name : activeAcc.studentName,
          distractionStreak: activeAcc.streak,
          sessionDistractions: activeAcc.sessionDistractions,
          yawnHoldMs: yawnEval.yawnHoldMs,
          yawnCount: activeAcc.yawn.yawnCount,
          jawOpenScore: yawnEval.jawOpenScore,
          headDownHoldMs: headDownEval.headDownHoldMs,
          lookAwayHoldMs: lookAwayEval.lookAwayHoldMs,
          ticStatus: {
            alertActive: ticEval.alertActive,
            burstCount: ticEval.burstCount,
            activeMinuteBuckets: ticEval.activeMinuteBuckets,
            windowElapsedMs: ticEval.windowElapsedMs,
            recentSignsVi: ticEval.recentSigns.map((s) => TIC_SIGN_CATALOG[s].shortVi).join(', '),
            windowSignsVi: ticEval.signsSummaryVi,
            messageVi: ticEval.yellowAlertMessageVi,
          },
        };
      });

      prevTracksRef.current = nextTracks;

      // Mục 4.6: Đánh giá vật thể theo ngữ cảnh Bot nền & quy tắc giữ vật gây xao nhãng >= 2 giây
      const contextualObjects = applyBotContextToLiveObjects(
        detectedObjects,
        faces,
        metricsList,
        latestHandBoxesRef.current,
        lang,
        propsRef.current.botObjectVerdicts,
        Date.now()
      );

      const primaryIdx = Math.min(activeIdx, Math.max(0, metricsList.length - 1));
      const primaryAssignedStudent =
        metricsList[primaryIdx]?.studentId
          ? combinedStudents.find((s) => s.id === metricsList[primaryIdx]?.studentId) || null
          : combinedStudents[0] || null;
      const primaryAcc = activeAccumulators[primaryIdx] || activeAccumulators[0] || null;
      const primarySei = metricsList[primaryIdx]?.sei ?? 45;

      const holdMap = distractorHoldRef.current;
      const seenDistractorKeys = new Set<string>();
      let justTriggeredDistractor = false;

      const enrichedObjects: LiveDetectedObject[] = contextualObjects.map((obj) => {
        if (!obj.isDistractor) {
          return {
            ...obj,
            holdMs: 0,
            holdTargetMs: DISTRACTOR_OBJECT_HOLD_TARGET_MS,
            triggeredDistraction: false,
            distractorGroupVi: obj.distractorGroupVi || getDistractorGroupVi(obj.category, lang),
          };
        }

        seenDistractorKeys.add(obj.key);
        let entry = holdMap.get(obj.key);
        if (!entry) {
          entry = {
            firstSeenMs: now,
            lastSeenMs: now,
            latched: false,
            cooldownUntilMs: 0,
            labelVi: obj.labelVi,
            category: obj.category,
            maxConf: obj.confidence,
          };
          holdMap.set(obj.key, entry);
        } else {
          entry.lastSeenMs = now;
          entry.maxConf = Math.max(entry.maxConf, obj.confidence);
        }

        // Sau khi hết thời gian chờ 10 giây khi vẫn giữ vật, bắt đầu chu kỳ 2 giây mới
        if (entry.latched && now >= entry.cooldownUntilMs) {
          entry.latched = false;
          entry.firstSeenMs = now;
        }

        const holdMs = entry.latched
          ? DISTRACTOR_OBJECT_HOLD_TARGET_MS
          : Math.min(DISTRACTOR_OBJECT_HOLD_TARGET_MS, Math.max(0, Math.round(now - entry.firstSeenMs)));

        if (!entry.latched && holdMs >= DISTRACTOR_OBJECT_HOLD_TARGET_MS) {
          entry.latched = true;
          entry.cooldownUntilMs = now + 10_000;
          justTriggeredDistractor = true;

          if (primaryAcc) {
            primaryAcc.sessionDistractions += 1;
            primaryAcc.streak += 1;
            primaryAcc.distractorCounts[obj.labelVi] = (primaryAcc.distractorCounts[obj.labelVi] || 0) + 1;
            if (metricsList[primaryIdx]) {
              metricsList[primaryIdx].sessionDistractions = primaryAcc.sessionDistractions;
              metricsList[primaryIdx].distractionStreak = primaryAcc.streak;
            }
            if (primaryAcc.streak >= 5) {
              primaryAcc.streak = 0;
              primaryAcc.alertsTriggered += 1;
              if (metricsList[primaryIdx]) {
                metricsList[primaryIdx].distractionStreak = 0;
              }
              if (primaryAssignedStudent) {
                const milestone = (primaryAcc.initialAlertCount + primaryAcc.alertsTriggered) * 5;
                const msg = `${primaryAssignedStudent.name} vừa đạt mốc ${milestone} lần mất tập trung (Vật gây xao nhãng: ${obj.labelVi} >= 2 giây).`;
                setDistractionBanner(msg);
                const milestoneAlert: AlertRecord = {
                  id: `ALT_${Date.now()}_${primaryAssignedStudent.id}`.slice(0, 64),
                  studentId: primaryAssignedStudent.id,
                  studentName: primaryAssignedStudent.name,
                  type: obj.isPhone ? 'PHONE_DETECTED' : 'OBJECT_DISTRACTION',
                  level: 3,
                  episodeMilestone: milestone,
                  message: msg.slice(0, 300),
                  sei: primarySei,
                  timestamp: new Date().toISOString(),
                  seen: false,
                };
                const delta = Math.max(0, primaryAcc.sessionDistractions - primaryAcc.committedDistractions);
                primaryAcc.committedDistractions = primaryAcc.sessionDistractions;
                void onTriggerFiveEpisodeAlert(primaryAssignedStudent, milestoneAlert, 0, delta);
              }
            }
          }

          const groupName = getDistractorGroupVi(obj.category, lang);
          setDistractorObjectBanner(
            tr(
              lang,
              `Mất tập trung (+1): "${obj.labelVi}" [${groupName}] xuất hiện liên tục 2.0 giây!`,
              `Distraction (+1): "${obj.labelVi}" [${groupName}] appeared continuously for 2.0s!`
            )
          );
          if (st.settings.soundEnabled) playAlertBeep(obj.isPhone ? 3 : 2);
          if (onTriggerObjectDistractionAlert) {
            void onTriggerObjectDistractionAlert(
              primaryAssignedStudent,
              obj.category,
              obj.labelVi,
              entry.maxConf
            );
          }
        }

        return {
          ...obj,
          holdMs,
          holdTargetMs: DISTRACTOR_OBJECT_HOLD_TARGET_MS,
          triggeredDistraction: entry.latched,
          distractorGroupVi: getDistractorGroupVi(obj.category, lang),
        };
      });

      // Đặt lại bộ đếm giữ vật nếu vật gây xao nhãng đã rời khung hình >= 1,2 giây
      for (const [key, entry] of holdMap.entries()) {
        if (!seenDistractorKeys.has(key) && now - entry.lastSeenMs >= 1200) {
          holdMap.delete(key);
        }
      }

      // Đồng bộ trạng thái vật thể với Cloud Firestore Storage & bộ phân tích ngữ cảnh Gemini
      syncDetectedObjectsState(
        enrichedObjects,
        now,
        primaryAssignedStudent?.name || metricsList[primaryIdx]?.studentName
      );

      // Giảm tần suất cập nhật React state nặng xuống ~4Hz (250ms), giữ lớp phủ Canvas chạy mượt 60FPS
      const faceCountChanged = metricsList.length !== lastFaceCountUiRef.current;
      if (justTriggeredDistractor || faceCountChanged || now - lastUiSyncRef.current >= 250) {
        lastUiSyncRef.current = now;
        lastFaceCountUiRef.current = metricsList.length;
        setFps(fpsTimestampsRef.current.length);
        setLiveList(metricsList);
        setLiveObjects(enrichedObjects);
        onLiveObjectsChange?.(enrichedObjects);

        const activeProfileCount = Object.values(perFaceRef.current).filter((a) => Boolean(a.studentId)).length;
        const currentMeasured = Math.max(activeProfileCount, metricsList.length);
        setMeasuredCount(currentMeasured);
        if (metricsList.length > 0) {
          setRollCallExpected((prev) => (metricsList.length > prev ? metricsList.length : prev));
        }
      }

      if (shouldSampleThisTick && metricsList.length > 0) {
        const primary = metricsList[Math.min(activeIdx, metricsList.length - 1)] || metricsList[0];
        if (primary) {
          setSeiHistory((prev) => [...prev.slice(-119), primary.sei]);
        }
        if (onLiveTimelineSample) {
          const timeLabel = new Date().toLocaleTimeString('vi-VN', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          });
          const livePoints: LiveTimelineSample[] = metricsList
            .filter((m) => Boolean(m.studentId))
            .map((m) => ({
              label: timeLabel,
              studentId: m.studentId!,
              studentName: m.studentName,
              sei: m.sei,
            }));
          if (livePoints.length > 0) onLiveTimelineSample(livePoints);
        }
      }

      const cv = canvasRef.current;
      if (cv) {
        if (cv.width !== width || cv.height !== height) {
          cv.width = width;
          cv.height = height;
        }
        const ctx = cv.getContext('2d');
        if (ctx) {
          const mirrored = currentMode === 'simulation' || fMode === 'user';
          const { smoothedFaces, smoothedBounds } = smoothFacesForOverlay({
            stateMap: smoothFaceOverlayRef.current,
            faces,
            faceTrackIds,
            nowMs: now,
          });
          drawFaceOverlay(ctx, width, height, smoothedFaces, metricsList, enrichedObjects, {
            showBox: boxOn,
            showPersonBox: personOn,
            showObjects: objsOn,
            showNumbersOnFrame: numOn,
            activeFaceIdx: Math.min(activeIdx, Math.max(0, smoothedFaces.length - 1)),
            mirrored,
            smoothedBounds,
          });
        }
      }
    },
    [
      lang,
      onAutoRegisterPerson,
      onEnrichFaceSignature,
      onLiveTimelineSample,
      onSaveFaceSignatures,
      onTriggerFiveEpisodeAlert,
      onTriggerObjectDistractionAlert,
      onTriggerTicAlert,
      syncDetectedObjectsState,
    ]
  );

  // ============================================================================
  // PHẦN 5: KHỞI ĐỘNG WEBCAM, MÔ PHỎNG ĐA NGƯỜI, PHÍM TẮT & GIỌNG NÓI
  // ============================================================================

  // Mục 5.1: Mở camera tức thì, nạp AI nền và chạy vòng lặp suy luận thích ứng
  const startWebcam = async (overrideDeviceId?: string, overrideFacing?: 'user' | 'environment') => {
    await stopAll(false);
    setLoadingModel(true);
    setStatusMsg(
      tr(
        lang,
        'Đang mở camera tức thì...',
        'Opening camera immediately...'
      )
    );
    try {
      const resWidth = camCfg.resolution === 'auto' ? 640 : Number(camCfg.resolution) || 640;
      const deviceId = overrideDeviceId ?? selectedDeviceId;
      const targetFacing = overrideFacing ?? facingMode;
      const stream = await navigator.mediaDevices.getUserMedia({
        video: deviceId
          ? { deviceId: { exact: deviceId }, width: { ideal: resWidth }, height: { ideal: Math.round(resWidth * 0.75) } }
          : { facingMode: targetFacing, width: { ideal: resWidth }, height: { ideal: Math.round(resWidth * 0.75) } },
        audio: false,
      });
      streamRef.current = stream;

      if (navigator.mediaDevices.enumerateDevices) {
        void navigator.mediaDevices.enumerateDevices().then((all) => {
          const list = all
            .filter((d) => d.kind === 'videoinput')
            .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Camera ${i + 1}` }));
          setDevices(list);
        }).catch(() => {});
      }

      const vid = videoRef.current;
      if (!vid) throw new Error('Video element missing');
      vid.srcObject = stream;
      await vid.play();

      startedAtRef.current = new Date().toISOString();
      calibrationFramesRef.current = 0;
      lastSampleSecRef.current = 0;
      lastUiSyncRef.current = 0;
      lastFaceCountUiRef.current = 0;
      lastBrightnessProbeRef.current = 0;
      lastObjectRunRef.current = 0;
      lastHandStudyRunRef.current = 0;
      adaptiveBudgetRef.current = createAdaptiveBudgetState(155, 140);
      latestHandBoxesRef.current = [];
      latestFaceZonesRef.current = [];
      latestDeskZonesRef.current = computeDeskZones([]);
      smoothFaceOverlayRef.current = createFaceOverlaySmootherState();
      cachedClassifierStudyRef.current = [];
      distractorHoldRef.current.clear();
      setSeiHistory([]);
      setDistractionBanner('');
      setDistractorObjectBanner('');

      // Hiển thị khung hình camera ngay lập tức trong khi các mô hình AI được nạp từ cache / chạy nền song song
      setMode('webcam');
      setLoadingModel(false);

      const attachVisionModels = async () => {
        const hasInitialAll =
          Boolean(landmarkerRef.current) &&
          Boolean(objectDetectorRef.current) &&
          Boolean(handLandmarkerRef.current) &&
          Boolean(imageClassifierRef.current);

        setAiStatusStage(
          hasInitialAll ? 'full' : landmarkerRef.current ? 'face_ready' : 'warming'
        );

        const facePromise = (async () => {
          const fm = await createVideoFaceLandmarker({
            delegate: camCfg.delegate,
            maxFaces: camCfg.maxFaces,
          });
          if (streamRef.current === stream) {
            landmarkerRef.current = fm;
            setAiStatusStage((prev) => (prev === 'warming' ? 'face_ready' : prev));
          }
        })();

        const auxPromise = Promise.allSettled([
          createVideoObjectDetectorSafe(camCfg.delegate),
          createVideoHandLandmarkerSafe(camCfg.delegate),
          createVideoImageClassifierSafe(camCfg.delegate),
        ]).then(([objRes, handRes, clsRes]) => {
          if (streamRef.current !== stream) return;
          if (objRes.status === 'fulfilled') objectDetectorRef.current = objRes.value;
          if (handRes.status === 'fulfilled') handLandmarkerRef.current = handRes.value;
          if (clsRes.status === 'fulfilled') imageClassifierRef.current = clsRes.value;
          setYoloReady(Boolean(objectDetectorRef.current));
        });

        await Promise.allSettled([facePromise, auxPromise]);
        if (streamRef.current === stream) {
          setAiStatusStage('full');
          setStatusMsg(
            tr(
              lang,
              'Đang đo đa mặt (4–8 người) & lọc vật thể 3 vùng (Tay · Mặt · Bàn học).',
              'Live 4–8 multi-face lock & 3-zone (Hand · Face · Desk) object filtering.'
            )
          );
        }
      };

      void attachVisionModels();

      const DESK_IGNORED_FURNITURE = new Set([
        'chair',
        'couch',
        'bed',
        'dining table',
        'refrigerator',
        'sink',
        'toilet',
        'oven',
        'microwave',
      ]);

      const tick = () => {
        if (!streamRef.current || !videoRef.current) return;
        const v = videoRef.current;
        if (v.readyState >= 2 && v.videoWidth > 0) {
          const now = performance.now();
          const frameStartMs = now;
          let brightness = lastBrightnessValRef.current;
          let sharpness = lastSharpnessValRef.current;
          const probe = probeCanvasRef.current;
          // Giảm tần suất quét pixel getImageData xuống 2Hz (mỗi 500ms) để tiết kiệm CPU
          if (probe && now - lastBrightnessProbeRef.current >= 500) {
            lastBrightnessProbeRef.current = now;
            probe.width = 160;
            probe.height = 120;
            const pctx = probe.getContext('2d', { willReadFrequently: true });
            if (pctx) {
              pctx.drawImage(v, 0, 0, 160, 120);
              const data = pctx.getImageData(0, 0, 160, 120).data;
              let sum = 0;
              for (let i = 0; i < data.length; i += 16) {
                sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
              }
              brightness = sum / (data.length / 16);
              sharpness = brightness > 35 ? 24 : 10;
              lastBrightnessValRef.current = brightness;
              lastSharpnessValRef.current = sharpness;
            }
          }

          // Điều tiết FPS thích ứng cho HandLandmarker + phân tích bề mặt ROI/bút/ImageNet để FaceLandmarker luôn mượt
          if (now - lastHandStudyRunRef.current >= adaptiveBudgetRef.current.handIntervalMs) {
            lastHandStudyRunRef.current = now;
            if (handLandmarkerRef.current) {
              try {
                const handRes = handLandmarkerRef.current.detectForVideo(v, now);
                latestHandBoxesRef.current = computeHandGripRegions(handRes.landmarks || []);
              } catch {
                // Bỏ qua lỗi nhận diện bàn tay ở khung hình hiện tại
              }
            }

            const newCachedItems: { item: LiveDetectedObject; expiresAt: number }[] = [];
            for (const h of latestHandBoxesRef.current) {
              const roiProbes: { box: { x: number; y: number; width: number; height: number }; isWristProbe?: boolean }[] = [
                { box: h.pinchBox },
                { box: h.box },
              ];
              if (h.wristBox) {
                roiProbes.push({ box: h.wristBox, isWristProbe: true });
              }

              for (const probeRoi of roiProbes) {
                try {
                  const surface = analyzePhoneSurfaceSignals(v, probeRoi.box);
                  const penSignal = !probeRoi.isWristProbe ? analyzePenPencilSignals(v, probeRoi.box) : null;
                  let cats: { categoryName?: string; score?: number }[] = [];
                  if (imageClassifierRef.current) {
                    const clsRes = imageClassifierRef.current.classifyForVideo(v, now, {
                      regionOfInterest: toSafeRoi(probeRoi.box, 0.03),
                    });
                    cats = clsRes.classifications?.[0]?.categories || [];
                  }

                  const studyHit = extractStudyItemFromImageNet(cats, 0.14);
                  const isHardStationery = studyHit && STUDY_TOOL_CATEGORIES.has(studyHit.category);
                  const maxPhoneSurface = Math.max(surface.backScore, surface.frontScore);
                  const nonSkinSurface = (surface.skinRatio ?? 0) < 0.42;

                  // Kiểm tra chuyên biệt bút mực/bút chì ở vùng tay cầm trước các heuristic thiết bị
                  if (
                    penSignal &&
                    penSignal.detected &&
                    Math.max(penSignal.penScore, penSignal.pencilScore) >= 0.52 &&
                    maxPhoneSurface < 0.58 &&
                    surface.calculatorScore < 0.52 &&
                    surface.rubikScore < 0.62
                  ) {
                    const penCat = penSignal.kind === 'pencil' ? 'pencil' : 'pen';
                    const rawScore = Math.max(penSignal.penScore, penSignal.pencilScore);
                    newCachedItems.push({
                      item: {
                        key: toObjectStorageKey(penCat),
                        category: penCat,
                        labelVi: translateObjectLabelVi(penCat),
                        confidence: Number(Math.min(0.92, 0.52 + rawScore * 0.36).toFixed(3)),
                        detectionConfidence: Number(rawScore.toFixed(3)),
                        classificationConfidence: Number(Math.min(0.92, 0.54 + rawScore * 0.35).toFixed(3)),
                        fineGrainedClass: 'OTHER_OBJECT',
                        classificationStatus: 'CONFIRMED',
                        visualEvidence: penSignal.visualEvidence.slice(0, 5),
                        isPhone: false,
                        isDistractor: false,
                        interactionZone: 'hand',
                        bbox: probeRoi.box,
                      },
                      expiresAt: now + 1100,
                    });
                    break;
                  }

                  // Phát hiện khối Rubik (Đồ chơi) trong vùng ROI bàn tay (kích hoạt cảnh báo mất tập trung sau 2 giây)
                  if (
                    !probeRoi.isWristProbe &&
                    nonSkinSurface &&
                    surface.rubikScore >= 0.64 &&
                    surface.rubikScore >= Math.max(surface.calculatorScore, maxPhoneSurface)
                  ) {
                    newCachedItems.push({
                      item: {
                        key: toObjectStorageKey('rubik cube'),
                        category: 'rubik cube',
                        labelVi: translateObjectLabelVi('rubik cube'),
                        confidence: Number(Math.min(0.95, 0.54 + surface.rubikScore * 0.4).toFixed(3)),
                        detectionConfidence: Number(surface.rubikScore.toFixed(3)),
                        classificationConfidence: Number(
                          Math.min(0.95, 0.55 + surface.rubikScore * 0.4).toFixed(3)
                        ),
                        fineGrainedClass: 'OTHER_OBJECT',
                        classificationStatus: 'CONFIRMED',
                        visualEvidence: surface.visualEvidence.slice(0, 6),
                        isPhone: false,
                        isDistractor: true,
                        interactionZone: 'hand',
                        bbox: probeRoi.box,
                      },
                      expiresAt: now + 1100,
                    });
                    break;
                  }

                  // Bộ lọc máy tính cầm tay chi tiết: yêu cầu có lưới phím vật lý và bề mặt không phải da người
                  if (
                    !probeRoi.isWristProbe &&
                    !isHardStationery &&
                    nonSkinSurface &&
                    surface.calculatorScore >= 0.52 &&
                    surface.calculatorScore >= maxPhoneSurface + 0.04
                  ) {
                    newCachedItems.push({
                      item: {
                        key: toObjectStorageKey('calculator'),
                        category: 'calculator',
                        labelVi: translateObjectLabelVi('calculator'),
                        confidence: Number(
                          Math.min(0.94, 0.56 + surface.calculatorScore * 0.36).toFixed(3)
                        ),
                        detectionConfidence: Number(surface.calculatorScore.toFixed(3)),
                        classificationConfidence: Number(
                          Math.min(0.95, 0.55 + surface.calculatorScore * 0.4).toFixed(3)
                        ),
                        fineGrainedClass: 'HANDHELD_CALCULATOR',
                        classificationStatus: 'CONFIRMED',
                        visualEvidence: surface.visualEvidence.slice(0, 6),
                        isPhone: false,
                        isDistractor: false,
                        interactionZone: 'hand',
                        bbox: probeRoi.box,
                      },
                      expiresAt: now + 1150,
                    });
                    break;
                  }

                  if (
                    !probeRoi.isWristProbe &&
                    !isHardStationery &&
                    nonSkinSurface &&
                    surface.calculatorScore < 0.46 &&
                    maxPhoneSurface >= surface.calculatorScore + 0.08 &&
                    ((surface.backScore >= 0.54 && surface.backScore >= surface.frontScore) ||
                      surface.frontScore >= 0.56)
                  ) {
                    const side = surface.backScore >= surface.frontScore ? 'back' : 'front';
                    newCachedItems.push({
                      item: {
                        key: toObjectStorageKey('cell phone'),
                        category: 'cell phone',
                        labelVi: formatPhoneLabelWithSide(side, lang),
                        confidence: Number(
                          Math.min(0.94, 0.58 + maxPhoneSurface * 0.34).toFixed(3)
                        ),
                        detectionConfidence: Number(maxPhoneSurface.toFixed(3)),
                        classificationConfidence: Number(
                          Math.min(0.95, 0.56 + maxPhoneSurface * 0.38).toFixed(3)
                        ),
                        fineGrainedClass: 'SMARTPHONE',
                        classificationStatus: 'CONFIRMED',
                        visualEvidence: surface.visualEvidence.slice(0, 6),
                        isPhone: true,
                        surfaceSide: side,
                        isDistractor: true,
                        interactionZone: 'hand',
                        bbox: probeRoi.box,
                      },
                      expiresAt: now + 1100,
                    });
                    break;
                  }

                  const uni = extractUniversalImageNetObject(
                    cats,
                    0.18,
                    probeRoi.isWristProbe ? 0.30 : 0.28,
                    probeRoi.box
                  );
                  if (uni && uni.category !== 'person') {
                    if (probeRoi.isWristProbe && !['smartwatch', 'watch'].includes(uni.category)) {
                      continue;
                    }
                    if (
                      uni.category === 'calculator' &&
                      !((nonSkinSurface && surface.calculatorScore >= 0.46) || uni.score >= 0.34)
                    ) {
                      continue;
                    }
                    const overrideToRubik =
                      !probeRoi.isWristProbe &&
                      nonSkinSurface &&
                      ['puzzle toy', 'sports ball', 'wall clock', 'clock'].includes(uni.category) &&
                      surface.rubikScore >= 0.56;
                    const overrideToCalc =
                      !overrideToRubik &&
                      nonSkinSurface &&
                      uni.category === 'cell phone' &&
                      surface.calculatorScore >= 0.50 &&
                      surface.calculatorScore >= maxPhoneSurface + 0.04;
                    const finalCat = overrideToRubik
                      ? 'rubik cube'
                      : overrideToCalc
                        ? 'calculator'
                        : uni.category;
                    const isPhoneHit = finalCat === 'cell phone';
                    const side = isPhoneHit ? surface.surfaceSide : undefined;
                    newCachedItems.push({
                      item: {
                        key: toObjectStorageKey(finalCat),
                        category: finalCat,
                        labelVi: isPhoneHit
                          ? formatPhoneLabelWithSide(side, lang)
                          : overrideToRubik
                            ? translateObjectLabelVi('rubik cube')
                            : overrideToCalc
                              ? translateObjectLabelVi('calculator')
                              : (uni.labelVi || translateObjectLabelVi(finalCat)).slice(0, 64),
                        confidence: Number(Math.min(0.95, uni.score * 1.4 + 0.36).toFixed(3)),
                        detectionConfidence: Number(uni.score.toFixed(3)),
                        classificationConfidence: Number(Math.min(0.95, uni.score * 1.4 + 0.36).toFixed(3)),
                        fineGrainedClass:
                          finalCat === 'calculator'
                            ? 'HANDHELD_CALCULATOR'
                            : isPhoneHit
                              ? 'SMARTPHONE'
                              : 'OTHER_OBJECT',
                        classificationStatus: 'CONFIRMED',
                        visualEvidence: surface.visualEvidence.slice(0, 6),
                        isPhone: isPhoneHit,
                        surfaceSide: side,
                        isDistractor: overrideToRubik ? true : overrideToCalc ? false : !uni.isStudy,
                        interactionZone: 'hand',
                        bbox: probeRoi.box,
                      },
                      expiresAt: now + 1200,
                    });
                  }
                } catch {
                  // Bỏ qua lỗi phân loại vật thể ở vùng tay
                }
              }
            }

            // Thăm dò vùng mặt/đầu CHỈ cho phụ kiện đeo hoặc vật sát tai (không nhận diện da mặt thành máy tính/Rubik)
            if (imageClassifierRef.current && latestFaceZonesRef.current.length > 0) {
              const faceZones = latestFaceZonesRef.current;
              const probeIdx = deskProbeCycleRef.current % faceZones.length;
              deskProbeCycleRef.current = probeIdx + 1;
              const fBox = faceZones[probeIdx];
              try {
                const clsRes = imageClassifierRef.current.classifyForVideo(v, now, {
                  regionOfInterest: toSafeRoi(fBox, 0),
                });
                const cats = clsRes.classifications?.[0]?.categories || [];
                const faceAllowedCats = new Set([
                  'cell phone',
                  'glasses',
                  'headphones',
                  'wireless earbuds',
                  'bottle',
                  'cup',
                ]);
                const uni = extractUniversalImageNetObject(cats, 0.28, 0.38, fBox);
                if (uni && faceAllowedCats.has(uni.category)) {
                  const surface = analyzePhoneSurfaceSignals(v, fBox);
                  const maxPhoneSurface = Math.max(surface.backScore, surface.frontScore);
                  const isPhoneHit = uni.category === 'cell phone';
                  // Chỉ chấp nhận điện thoại ở vùng mặt khi tỷ lệ da không chiếm ưu thế VÀ bằng chứng điện thoại đủ mạnh
                  if (!isPhoneHit || ((surface.skinRatio ?? 0) < 0.36 && (uni.score >= 0.42 || maxPhoneSurface >= 0.56))) {
                    const side = isPhoneHit ? surface.surfaceSide : undefined;
                    newCachedItems.push({
                      item: {
                        key: toObjectStorageKey(uni.category),
                        category: uni.category,
                        labelVi: isPhoneHit
                          ? formatPhoneLabelWithSide(side, lang)
                          : (uni.labelVi || translateObjectLabelVi(uni.category)).slice(0, 64),
                        confidence: Number(Math.min(0.95, uni.score * 1.25 + 0.34).toFixed(3)),
                        detectionConfidence: Number(uni.score.toFixed(3)),
                        classificationConfidence: Number(Math.min(0.95, uni.score * 1.25 + 0.34).toFixed(3)),
                        fineGrainedClass: isPhoneHit ? 'SMARTPHONE' : 'OTHER_OBJECT',
                        classificationStatus: 'CONFIRMED',
                        visualEvidence: isPhoneHit ? surface.visualEvidence.slice(0, 5) : [`face_accessory:${uni.category}`],
                        isPhone: isPhoneHit,
                        surfaceSide: side,
                        isDistractor: !uni.isStudy,
                        interactionZone: 'face',
                        bbox: fBox,
                      },
                      expiresAt: now + 1050,
                    });
                  }
                }
              } catch {
                // Bỏ qua lỗi thăm dò vùng ROI mặt
              }
            }

            if (newCachedItems.length > 0) {
              const keptOld = cachedClassifierStudyRef.current.filter(
                (c) => c.expiresAt > now && !newCachedItems.some((n) => n.item.category === c.item.category)
              );
              cachedClassifierStudyRef.current = [...newCachedItems, ...keptOld];
            } else {
              cachedClassifierStudyRef.current = cachedClassifierStudyRef.current.filter((c) => c.expiresAt > now);
            }
          }

          // Chạy ObjectDetector kết hợp lọc 3 vùng (Tay + Mặt + Bàn học) & xác thực đa khung hình
          if (objectDetectorRef.current && now - lastObjectRunRef.current >= adaptiveBudgetRef.current.objectIntervalMs) {
            lastObjectRunRef.current = now;
            try {
              const objRes = objectDetectorRef.current.detectForVideo(v, now);
              const vw = v.videoWidth || 640;
              const vh = v.videoHeight || 480;
              const handBoxes = latestHandBoxesRef.current;
              const faceZones = latestFaceZonesRef.current;
              const deskZones = latestDeskZonesRef.current;
              let roiChecksUsed = 0;

              const candidates: LiveDetectedObject[] = (objRes.detections || [])
                .map((det): LiveDetectedObject | null => {
                  const box = det.boundingBox;
                  if (!box || !det.categories?.length) return null;
                  const normBox = {
                    x: Math.max(0, Math.min(1, box.originX / vw)),
                    y: Math.max(0, Math.min(1, box.originY / vh)),
                    width: Math.max(0.012, Math.min(1, box.width / vw)),
                    height: Math.max(0.012, Math.min(1, box.height / vh)),
                  };

                  const rawTopCat = normalizeObjectCategory(det.categories[0]?.categoryName || 'object');
                  const rawTopScore = Number(det.categories[0]?.score || 0);
                  if (rawTopScore < 0.14 || rawTopCat === 'person') return null;

                  // Cổng không gian 3 vùng: Tay học sinh | Vùng mặt | Vùng bàn học suy luận
                  const zone = classifyObjectInteractionZone(normBox, handBoxes, faceZones, deskZones);
                  if (!zone) return null;

                  // Loại bỏ đồ nội thất tĩnh ở vùng bàn & nâng ngưỡng điểm thô để giảm nhiễu trên mặt bàn
                  if (zone === 'desk') {
                    if (DESK_IGNORED_FURNITURE.has(rawTopCat)) return null;
                    if (rawTopScore < 0.22) return null;
                  }

                  let imageNetCats: { categoryName?: string; score?: number }[] | undefined;
                  if (
                    imageClassifierRef.current &&
                    roiChecksUsed < 4 &&
                    (PEN_OR_PHONE_CONFUSABLE_COCO_CATEGORIES.has(rawTopCat) ||
                      rawTopScore < 0.56 ||
                      normBox.width * normBox.height < 0.04)
                  ) {
                    roiChecksUsed += 1;
                    try {
                      const clsRes = imageClassifierRef.current.classifyForVideo(v, now, {
                        regionOfInterest: toSafeRoi(normBox, 0.04),
                      });
                      imageNetCats = clsRes.classifications?.[0]?.categories;
                    } catch {
                      // Dự phòng sạch về kết hợp COCO + bề mặt + tay cầm
                    }
                  }

                  const phoneSurface = analyzePhoneSurfaceSignals(v, normBox);
                  const dominatedByFace = isBoxDominatedByFace(normBox, faceZones);

                  // Loại bỏ hộp bao trùm chính khuôn mặt học sinh (khuôn mặt không thể là máy tính/Rubik/thiết bị lạ)
                  if (
                    dominatedByFace &&
                    !new Set(['glasses', 'headphones', 'wireless earbuds', 'cup', 'bottle']).has(rawTopCat) &&
                    ((phoneSurface.skinRatio ?? 0) >= 0.30 || rawTopScore < 0.62)
                  ) {
                    return null;
                  }

                  const penPencilAnalysis = analyzePenPencilSignals(v, normBox);

                  const resolved = resolveHybridObjectCategory({
                    cocoCategories: det.categories,
                    normBox,
                    imageNetCategories: imageNetCats,
                    nearHandPinch: zone === 'hand' || isBoxNearHandGrip(normBox, handBoxes),
                    phoneSurface,
                    penPencilAnalysis,
                  });
                  if (!resolved) return null;

                  const cat = normalizeObjectCategory(resolved.category);
                  if (
                    dominatedByFace &&
                    ['calculator', 'rubik cube', 'unknown electronic device', 'remote', 'book'].includes(cat)
                  ) {
                    return null;
                  }
                  if (
                    ['calculator', 'cell phone', 'unknown electronic device', 'rubik cube'].includes(cat) &&
                    (phoneSurface.skinRatio ?? 0) >= 0.45 &&
                    resolved.detectionConfidence < 0.72
                  ) {
                    return null;
                  }

                  const isStudy = isStudyAllowedObject(cat);
                  const isPhone = isPhoneObject(cat);
                  const isUnknown = cat === 'unknown electronic device';
                  if (isPhone && resolved.score < 0.22) return null;
                  if (!isStudy && !isPhone && !isUnknown && resolved.score < 0.24) return null;
                  if ((isStudy || isUnknown) && resolved.score < (zone === 'desk' ? 0.20 : 0.16)) return null;

                  const labelVi =
                    isPhone && resolved.surfaceSide
                      ? formatPhoneLabelWithSide(resolved.surfaceSide, lang)
                      : resolved.labelViOverride || translateObjectLabelVi(cat);

                  const conf = Number(resolved.score.toFixed(3));
                  return {
                    key: toObjectStorageKey(cat),
                    category: cat,
                    labelVi: labelVi.slice(0, 64),
                    confidence: conf,
                    detectionConfidence: resolved.detectionConfidence,
                    classificationConfidence: resolved.classificationConfidence,
                    fineGrainedClass: resolved.fineGrainedClass,
                    classificationStatus: resolved.classificationStatus,
                    visualEvidence: resolved.visualEvidence,
                    isPhone,
                    surfaceSide: resolved.surfaceSide,
                    isDistractor: isUnknown ? false : isDistractorObject(cat),
                    interactionZone: zone,
                    bbox: normBox,
                  } satisfies LiveDetectedObject;
                })
                .filter((x): x is LiveDetectedObject => x !== null)
                .sort((a, b) => b.confidence - a.confidence);

              // Gộp các vật thể từ ImageNet / ROI tay / ROI mặt còn nằm trong vùng tương tác hợp lệ
              const activeCached = cachedClassifierStudyRef.current
                .filter(
                  (c) =>
                    c.expiresAt > now &&
                    classifyObjectInteractionZone(c.item.bbox, handBoxes, faceZones, deskZones) !== null
                )
                .map((c) => c.item);
              for (const cachedItem of activeCached) {
                const alreadyIn = candidates.some((c) => c.category === cachedItem.category);
                if (!alreadyIn) {
                  candidates.push(cachedItem);
                }
              }

              // Lọc NMS không gian để các hộp chồng chéo lên cùng một vật không bị nhân đôi
              const deduped: LiveDetectedObject[] = [];
              for (const item of candidates) {
                const overlaps = deduped.some((kept) => {
                  const x1 = Math.max(kept.bbox.x, item.bbox.x);
                  const y1 = Math.max(kept.bbox.y, item.bbox.y);
                  const x2 = Math.min(kept.bbox.x + kept.bbox.width, item.bbox.x + item.bbox.width);
                  const y2 = Math.min(kept.bbox.y + kept.bbox.height, item.bbox.y + item.bbox.height);
                  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
                  if (inter <= 0) return false;
                  const iou = inter / Math.max(1e-5, kept.bbox.width * kept.bbox.height + item.bbox.width * item.bbox.height - inter);
                  return iou >= 0.56 || (kept.category === item.category && iou >= 0.34);
                });
                if (!overlaps) deduped.push(item);
              }
              latestObjectsRef.current = applyTemporalObjectVoting(
                temporalTrackerRef.current,
                deduped.slice(0, 12),
                now,
                lang
              );
            } catch {
              // Bỏ qua lỗi phát hiện vật thể ở khung hình hiện tại
            }
          }

          let detectedFaceCount = 0;
          if (landmarkerRef.current) {
            try {
              const res = landmarkerRef.current.detectForVideo(v, now);
              const faces = (res.faceLandmarks || []) as LandmarkPoint[][];
              detectedFaceCount = faces.length;
              const blendshapeSnapshots = faces.map((_, i) =>
                extractFacialBlendshapeSnapshot(res.faceBlendshapes?.[i]?.categories)
              );
              const jawOpenScores = blendshapeSnapshots.map((snap) => (snap ? snap.jawOpen : null));
              processFrameLandmarks(
                faces,
                jawOpenScores,
                blendshapeSnapshots,
                latestObjectsRef.current,
                v.videoWidth,
                v.videoHeight,
                brightness,
                sharpness,
                now
              );
            } catch {
              // Bỏ qua lỗi khung hình nhận diện khuôn mặt
            }
          }
          updateAdaptiveBudget(
            adaptiveBudgetRef.current,
            performance.now() - frameStartMs,
            155,
            140,
            detectedFaceCount
          );
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      setLoadingModel(false);
      const msg = err instanceof Error ? err.message : 'Camera error';
      setStatusMsg(
        tr(
          lang,
          `Không mở được camera (${msg}). Bạn có thể dùng "Mô phỏng nhiều người" để kiểm thử ngay.`,
          `Cannot open camera (${msg}). Use Multi-Person Simulation to test immediately.`
        )
      );
    }
  };

  // Mục 5.2: Khởi chạy chế độ mô phỏng nhiều người và đồ vật thử nghiệm
  const startSimulation = async () => {
    await stopAll(false);
    startedAtRef.current = new Date().toISOString();
    calibrationFramesRef.current = 0;
    lastSampleSecRef.current = 0;
    lastUiSyncRef.current = 0;
    lastFaceCountUiRef.current = 0;
    lastObjectRunRef.current = 0;
    latestFaceZonesRef.current = [];
    smoothFaceOverlayRef.current = createFaceOverlaySmootherState();
    distractorHoldRef.current.clear();
    simTicFastForwardMsRef.current = 0;
    setYoloReady(true);
    setSeiHistory([]);
    setDistractionBanner('');
    setDistractorObjectBanner('');
    setTicYellowBanner('');
    setMode('simulation');
    setStatusMsg(
      tr(
        lang,
        'Đang chạy chế độ Mô phỏng — đồ dùng học tập (Bút viết, Sách/Vở, Laptop) là AN TOÀN & đang tập trung; vật gây xao nhãng xuất hiện 2 giây tính 1 lần mất tập trung.',
        'Running Multi-Person Simulation — study items (Pen, Book, Laptop) count as SAFE & Focused; distracting objects trigger +1 distraction at 2s.'
      )
    );

    const tick = () => {
      const simNow = performance.now() + simTicFastForwardMsRef.current;
      const now = simNow;
      const tSec = simNow / 1000;
      const count = propsRef.current.simFaceCount;
      const faces: LandmarkPoint[][] = [];
      for (let i = 0; i < count; i++) {
        const st =
          i === 0
            ? propsRef.current.storage.students.find((s) => s.id === propsRef.current.selectedStudentId) || null
            : propsRef.current.storage.students[i] || null;
        faces.push(generateSimulatedFace(tSec, i, st, propsRef.current.simProps.headDown));
      }

      if (now - lastObjectRunRef.current >= 220) {
        lastObjectRunRef.current = now;
        const simFlags = propsRef.current.simProps;
        const simObjs: LiveDetectedObject[] = [];
        if (simFlags.pen) {
          simObjs.push({
            key: toObjectStorageKey('pen'),
            category: 'pen',
            labelVi: translateObjectLabelVi('pen'),
            confidence: 0.93,
            isPhone: false,
            isDistractor: false,
            bbox: { x: 0.28, y: 0.69, width: 0.12, height: 0.14 },
          });
        }
        if (simFlags.book) {
          simObjs.push({
            key: toObjectStorageKey('book'),
            category: 'book',
            labelVi: translateObjectLabelVi('book'),
            confidence: 0.91,
            isPhone: false,
            isDistractor: false,
            bbox: { x: 0.08, y: 0.64, width: 0.18, height: 0.2 },
          });
        }
        if (simFlags.laptop) {
          simObjs.push({
            key: toObjectStorageKey('laptop'),
            category: 'laptop',
            labelVi: translateObjectLabelVi('laptop'),
            confidence: 0.94,
            isPhone: false,
            isDistractor: false,
            bbox: { x: 0.72, y: 0.63, width: 0.22, height: 0.24 },
          });
        }
        if (simFlags.phone || simFlags.phoneBack) {
          const simSide = simFlags.phoneBack ? 'back' : 'front';
          simObjs.push({
            key: toObjectStorageKey('cell phone'),
            category: 'cell phone',
            labelVi: formatPhoneLabelWithSide(simSide, lang),
            confidence: simSide === 'back' ? 0.91 : 0.96,
            isPhone: true,
            surfaceSide: simSide,
            isDistractor: true,
            bbox: { x: 0.42, y: 0.68, width: 0.12, height: 0.21 },
          });
        }
        if (simFlags.toy) {
          simObjs.push({
            key: toObjectStorageKey('teddy bear'),
            category: 'teddy bear',
            labelVi: translateObjectLabelVi('teddy bear'),
            confidence: 0.89,
            isPhone: false,
            isDistractor: true,
            bbox: { x: 0.28, y: 0.64, width: 0.15, height: 0.22 },
          });
        }
        if (simFlags.beauty) {
          simObjs.push({
            key: toObjectStorageKey('hair drier'),
            category: 'hair drier',
            labelVi: translateObjectLabelVi('hair drier'),
            confidence: 0.87,
            isPhone: false,
            isDistractor: true,
            bbox: { x: 0.56, y: 0.66, width: 0.14, height: 0.2 },
          });
        }
        latestObjectsRef.current = simObjs;
      }

      const simBlendshapes = faces.map((_, i) =>
        generateSimulatedTicBlendshapes(tSec, i, propsRef.current.simProps.tic)
      );
      processFrameLandmarks(
        faces,
        faces.map(() => null),
        simBlendshapes,
        latestObjectsRef.current,
        640,
        480,
        142,
        30,
        simNow
      );
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  // Mục 5.3: Phím tắt điều khiển lớp phủ (F, Y, O, G, H, N, V), học mặt & khẩu lệnh giọng nói
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.target && /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test((ev.target as HTMLElement).tagName)) return;
      const k = ev.key.toLowerCase();
      if (k === 'f') setShowBox((v) => !v);
      else if (k === 'y') setShowPersonBox((v) => !v);
      else if (k === 'v') setShowObjects((v) => !v);
      else if (k === 'o') setShowNumbersOnFrame((v) => !v);
      else if (k === 'g') setEnhanceLight((v) => !v);
      else if (k === 'h') setHideColumn((v) => !v);
      else if (k === 'n') setActiveFaceIdx((v) => (liveList.length ? (v + 1) % liveList.length : 0));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [liveList.length]);

  const startFaceLearning = () => {
    if (mode === 'idle') {
      setStatusMsg(tr(lang, 'Hãy mở Camera hoặc Mô phỏng trước khi học mặt.', 'Start Camera or Simulation before learning face.'));
      return;
    }
    if (!selectedStudentId && storage.students.length === 0) {
      setShowAddModal(true);
      return;
    }
    learningSamplesRef.current = [];
    learningEndRef.current = performance.now() + 4000;
    setLearningState({ active: true, got: 0, target: 14 });
    setStatusMsg(tr(lang, 'Đang học khuôn mặt trong 4 giây — nhìn thẳng vào camera...', 'Learning face for 4 seconds — look straight ahead...'));
  };

  const toggleVoiceListener = () => {
    if (listeningVoice) {
      recognitionRef.current?.stop();
      setListeningVoice(false);
      return;
    }
    const SR =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SR) {
      setLastHeardVoice(
        tr(lang, 'Trình duyệt không hỗ trợ micro Web Speech — hãy chọn ngữ cảnh thủ công bên dưới.', 'Browser does not support Web Speech — choose context manually below.')
      );
      return;
    }
    const rec = new SR() as {
      lang: string;
      continuous: boolean;
      interimResults: boolean;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
      stop: () => void;
    };
    rec.lang = lang === 'en' ? 'en-US' : 'vi-VN';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (event) => {
      const last = event.results[event.results.length - 1];
      const text = (last?.[0]?.transcript || '').toLowerCase();
      setLastHeardVoice(text);
      if (text.includes('nhóm') || text.includes('group')) onChangeContext('group_work');
      else if (text.includes('ghi') || text.includes('vở') || text.includes('note')) onChangeContext('note_taking');
      else if (text.includes('bài tập') || text.includes('tự làm') || text.includes('exercise')) onChangeContext('exercise');
      else if (text.includes('hỏi') || text.includes('trả lời') || text.includes('question')) onChangeContext('qa');
      else if (text.includes('bảng') || text.includes('giảng') || text.includes('lecture')) onChangeContext('lecture');
    };
    rec.onerror = () => setListeningVoice(false);
    rec.onend = () => setListeningVoice(false);
    rec.start();
    recognitionRef.current = rec;
    setListeningVoice(true);
  };

  const handleSubmitNewPerson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPersonName.trim() || addingPerson) return;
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
    setAddingPerson(true);
    try {
      const created = await onAddStudent(newPersonName.trim(), sanitizePhoneNumber(newPersonPhone));
      onSelectStudent(created.id);
      setNewPersonName('');
      setNewPersonPhone('');
      setShowAddModal(false);
    } finally {
      setAddingPerson(false);
    }
  };

  // ============================================================================
  // PHẦN 6: HIỂN THỊ GIAO DIỆN CHÍNH — THANH ĐIỀU KHIỂN, KHUNG CAMERA & CỘT HUD
  // ============================================================================

  const rollCallOk = liveList.length >= rollCallExpected;
  const mirroredCanvas = mode === 'simulation' || facingMode === 'user';

  return (
    <div className="space-y-5">
      <canvas ref={probeCanvasRef} className="hidden" />

      {/* Mục 6.1: Thanh điều khiển phiên đo, chọn đối tượng và khóa danh tính 1-1 */}
      <GlassCard interactive={false} className="rounded-3xl p-4 sm:p-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2.5">
            {storage.students.length > 0 ? (
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center gap-2">
                <span className="hidden sm:inline">{tr(lang, 'Theo dõi:', 'Target:')}</span>
                <select
                  value={selectedStudentId}
                  onChange={(e) => {
                    onSelectStudent(e.target.value);
                  }}
                  className="glass-input rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold min-h-[42px]"
                >
                  {storage.students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.stats.distractionStreak}/5)
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span className="text-xs font-medium text-blue-600 dark:text-cyan-400 px-2">
                {tr(
                  lang,
                  'Chế độ 1-1 tự động (0 hồ sơ) — mỗi khuôn mặt mới tạo 1 tên duy nhất.',
                  'Auto 1-to-1 mode (0 profiles) — each unique face creates 1 profile.'
                )}
              </span>
            )}

            <GlassButton
              variant={autoEnrollNew ? 'cyan' : 'subtle'}
              onClick={() => onUpdateCameraSettings({ autoEnrollNew: !autoEnrollNew })}
              className="min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold"
            >
              <ScanFace className="w-4 h-4" />
              <span>
                {autoEnrollNew
                  ? tr(lang, 'Khóa 1 mặt = 1 tên: BẬT', '1-Face-1-Name Auto: ON')
                  : tr(lang, 'Khóa 1 mặt = 1 tên: TẮT', '1-Face-1-Name Auto: OFF')}
              </span>
            </GlassButton>

            <GlassButton
              onClick={() => setShowAddModal(true)}
              className="min-h-[42px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium"
            >
              <UserPlus className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
              <span>{tr(lang, 'Thêm thủ công', 'Manual Add')}</span>
            </GlassButton>

            <GlassButton
              onClick={startFaceLearning}
              disabled={learningState.active || storage.students.length === 0}
              className="min-h-[42px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium disabled:opacity-50"
            >
              <ScanFace className="w-4 h-4 text-violet-600 dark:text-violet-400" />
              <span>
                {learningState.active
                  ? `${tr(lang, 'Đang học...', 'Learning...')} ${learningState.got}/${learningState.target}`
                  : tr(lang, 'Học lại mặt (4s)', 'Re-learn (4s)')}
              </span>
            </GlassButton>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {mode === 'idle' ? (
              <>
                <GlassButton
                  variant="primary"
                  onClick={() => startWebcam()}
                  disabled={loadingModel}
                  className="min-h-[42px] px-5 py-2 rounded-xl text-xs sm:text-sm font-semibold"
                >
                  <Play className="w-4 h-4" />
                  <span>{loadingModel ? tr(lang, 'Đang mở...', 'Starting...') : tr(lang, 'Bật camera', 'Start Camera')}</span>
                </GlassButton>
                <GlassButton
                  variant="indigo"
                  onClick={startSimulation}
                  className="min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{tr(lang, 'Mô phỏng nhiều người', 'Simulate Multi-Person')}</span>
                </GlassButton>
              </>
            ) : (
              <>
                {mode === 'webcam' && (
                  <GlassButton
                    onClick={() => {
                      const nextFacing = facingMode === 'user' ? 'environment' : 'user';
                      setFacingMode(nextFacing);
                      void startWebcam('', nextFacing);
                    }}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold"
                  >
                    <FlipHorizontal className="w-4 h-4" />
                    <span>{tr(lang, 'Đổi cam', 'Flip')}</span>
                  </GlassButton>
                )}
                <GlassButton
                  variant="emerald"
                  disabled={savingSnapshot}
                  onClick={() => void saveSnapshotNow()}
                  className="min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold"
                >
                  <Save className="w-4 h-4" />
                  <span>{savingSnapshot ? tr(lang, 'Đang lưu...', 'Saving...') : tr(lang, 'Lưu mốc ngay', 'Save Snapshot')}</span>
                </GlassButton>
                <GlassButton
                  variant="danger"
                  onClick={() => void stopAll(true)}
                  className="min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold"
                >
                  <Square className="w-4 h-4" />
                  <span>{tr(lang, 'Dừng & Lưu Storage', 'Stop & Save')}</span>
                </GlassButton>
              </>
            )}

            <GlassButton
              onClick={onToggleSound}
              aria-label="Toggle Alert Sound"
              className="min-h-[42px] min-w-[42px] px-3 py-2 rounded-xl text-xs font-semibold"
            >
              {storage.settings.soundEnabled ? (
                <Volume2 className="w-4 h-4 text-emerald-500" />
              ) : (
                <VolumeX className="w-4 h-4 text-slate-400" />
              )}
              <span className="hidden sm:inline">
                {storage.settings.soundEnabled ? tr(lang, 'Âm: BẬT', 'Sound: ON') : tr(lang, 'Âm: TẮT', 'Sound: OFF')}
              </span>
            </GlassButton>
          </div>
        </div>
      </GlassCard>

      {/* Hộp thoại thêm người mới vào Storage */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={() => setShowAddModal(false)}
        >
          <div
            className="glass-panel w-full max-w-md rounded-3xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">{tr(lang, 'Thêm người mới vào Storage', 'Add New Person to Storage')}</h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="min-h-[36px] min-w-[36px] rounded-xl glass-subtle flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitNewPerson} className="space-y-4">
              <input
                type="text"
                autoFocus
                value={newPersonName}
                onChange={(e) => setNewPersonName(e.target.value)}
                placeholder={tr(lang, 'Nhập họ và tên...', 'Enter full name...')}
                maxLength={64}
                className="glass-input w-full rounded-2xl px-4 py-3 text-sm min-h-[46px]"
              />
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  value={newPersonPhone}
                  onChange={(e) => {
                    setNewPersonPhone(e.target.value);
                    if (newPersonError) setNewPersonError('');
                  }}
                  placeholder={tr(lang, 'Số điện thoại (tùy chọn, lưu Storage)', 'Phone number (optional, saved in Storage)')}
                  maxLength={PHONE_NUMBER_MAX_LENGTH}
                  className="glass-input w-full rounded-2xl pl-10 pr-4 py-3 text-sm font-mono min-h-[46px]"
                />
              </div>
              {newPersonError && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{newPersonError}</p>
              )}
              <div className="flex justify-end gap-2">
                <GlassButton
                  onClick={() => {
                    setShowAddModal(false);
                    setNewPersonError('');
                  }}
                  className="min-h-[42px] px-4 py-2 rounded-xl text-sm"
                >
                  {tr(lang, 'Hủy', 'Cancel')}
                </GlassButton>
                <GlassButton
                  type="submit"
                  variant="primary"
                  disabled={addingPerson || !newPersonName.trim()}
                  className="min-h-[42px] px-5 py-2 rounded-xl text-sm font-semibold"
                >
                  <Plus className="w-4 h-4" />
                  <span>{addingPerson ? tr(lang, 'Đang lưu...', 'Saving...') : tr(lang, 'Thêm ngay', 'Add Now')}</span>
                </GlassButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Biểu ngữ cảnh báo vật thể gây xao nhãng (quy tắc giữ 2 giây) */}
      {distractorObjectBanner && (
        <div className="glass-panel rounded-2xl px-4 py-3 border-rose-500/60 bg-rose-500/12 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm font-bold text-rose-700 dark:text-rose-200">
            <Smartphone className="w-4 h-4 shrink-0 text-rose-500" />
            <span>{distractorObjectBanner}</span>
          </div>
          <GlassButton
            onClick={() => setDistractorObjectBanner('')}
            className="text-xs font-semibold px-3 py-1.5 rounded-xl shrink-0"
          >
            {tr(lang, 'Đã hiểu', 'Dismiss')}
          </GlassButton>
        </div>
      )}

      {/* Thông báo màu vàng khi phát hiện dấu hiệu bệnh Tic trong cửa sổ 4–5 phút kèm hành động SMS & Gọi 0913850939 */}
      {ticYellowBanner && (
        <div className="glass-panel rounded-2xl px-4 py-3 border-2 border-yellow-400 bg-yellow-400/20 dark:bg-yellow-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg shadow-yellow-500/10">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2.5 text-xs sm:text-sm font-bold text-yellow-950 dark:text-yellow-100">
              <AlertTriangle className="w-5 h-5 shrink-0 text-yellow-600 dark:text-yellow-300" />
              <span>{ticYellowBanner}</span>
            </div>
            {ticDispatchStatus && (
              <div className="pl-7 text-[11px] font-semibold text-yellow-900 dark:text-yellow-200">
                {lang === 'vi'
                  ? ticDispatchStatus.statusSummaryVi
                  : ticDispatchStatus.statusSummaryEn}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {ticDispatchStatus?.smsUri && ticDispatchStatus.studentPhoneDisplay && (
              <a
                href={ticDispatchStatus.smsUri}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-slate-950 text-xs font-bold transition-colors"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>
                  {tr(
                    lang,
                    `SMS ${ticDispatchStatus.studentPhoneDisplay}`,
                    `SMS ${ticDispatchStatus.studentPhoneDisplay}`
                  )}
                </span>
              </a>
            )}
            <a
              href={
                ticDispatchStatus?.telUri ||
                buildTelActionUri(TIC_EMERGENCY_CALL_NUMBER) ||
                `tel:${TIC_EMERGENCY_CALL_NUMBER}`
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              <span>
                {tr(
                  lang,
                  `Gọi ${TIC_EMERGENCY_CALL_NUMBER}`,
                  `Call ${TIC_EMERGENCY_CALL_NUMBER}`
                )}
              </span>
            </a>
            <GlassButton
              onClick={() => setTicYellowBanner('')}
              className="text-xs font-semibold px-3 py-1.5 rounded-xl shrink-0 border-yellow-400/60"
            >
              {tr(lang, 'Đã ghi nhận', 'Dismiss')}
            </GlassButton>
          </div>
        </div>
      )}

      {/* Biểu ngữ cảnh báo khi đạt mốc mỗi 5 lần mất tập trung */}
      {distractionBanner && (
        <div className="glass-panel rounded-2xl px-4 py-3 border-amber-400/60 bg-amber-500/12 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-amber-800 dark:text-amber-200">
            <Bell className="w-4 h-4 shrink-0 text-amber-500" />
            <span>{distractionBanner}</span>
          </div>
          <GlassButton
            onClick={() => setDistractionBanner('')}
            className="text-xs font-semibold px-3 py-1.5 rounded-xl shrink-0"
          >
            {tr(lang, 'Đã ghi nhận', 'Dismiss')}
          </GlassButton>
        </div>
      )}

      {/* Mục 6.2: Bố cục chia đôi chính — Sân khấu Camera bên trái & Cột HUD bên phải */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Cột trái: Khung hình Camera AI và bảng phím tắt điều khiển */}
        <div className={`${hideColumn ? 'lg:col-span-12' : 'lg:col-span-7'} space-y-4`}>
          {/* Thanh phím tắt bật/tắt lớp phủ (F, Y, V, O, G, H, N) */}
          <div className="flex flex-wrap gap-1.5">
            {[
              { key: 'F', label: tr(lang, 'Hộp mặt', 'Face box'), active: showBox, onClick: () => setShowBox((v) => !v) },
              { key: 'Y', label: tr(lang, 'Hộp người', 'Person box'), active: showPersonBox, onClick: () => setShowPersonBox((v) => !v) },
              { key: 'V', label: tr(lang, 'Vật thể YOLO', 'YOLO Objects'), active: showObjects, onClick: () => setShowObjects((v) => !v) },
              { key: 'O', label: tr(lang, 'Số đè khung', 'On-frame HUD'), active: showNumbersOnFrame, onClick: () => setShowNumbersOnFrame((v) => !v) },
              { key: 'G', label: tr(lang, 'Tăng sáng', 'Brighten'), active: enhanceLight, onClick: () => setEnhanceLight((v) => !v) },
              { key: 'H', label: hideColumn ? tr(lang, 'Hiện HUD', 'Show HUD') : tr(lang, 'Ẩn HUD', 'Hide HUD'), active: hideColumn, onClick: () => setHideColumn((v) => !v) },
              { key: 'N', label: tr(lang, 'Đổi người', 'Next face'), active: false, onClick: () => setActiveFaceIdx((v) => (liveList.length ? (v + 1) % liveList.length : 0)) },
            ].map((btn) => (
              <GlassButton
                key={btn.key}
                variant={btn.active ? 'cyan' : 'subtle'}
                onClick={btn.onClick}
                className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap"
              >
                <span>{btn.label}</span>
                <span className="font-mono text-[10px] opacity-75">[{btn.key}]</span>
              </GlassButton>
            ))}
          </div>

          {/* Khung hiển thị Video trực tiếp & lớp vẽ Canvas AI */}
          <GlassCard interactive={false} className="rounded-3xl p-2.5 sm:p-3">
            <div className="relative w-full aspect-[4/3] rounded-2xl overflow-hidden bg-[#060B16] border border-cyan-500/20">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`absolute inset-0 w-full h-full object-cover ${
                  facingMode === 'user' ? '-scale-x-100' : ''
                } ${mode === 'webcam' ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
                style={{
                  filter: enhanceLight && primaryMetric && primaryMetric.brightness < 85 ? 'brightness(1.32) contrast(1.14)' : undefined,
                }}
              />
              {mode === 'simulation' && (
                <div className="absolute inset-0 bg-gradient-to-br from-[#0B1220] via-[#111C30] to-[#0B1220]" />
              )}
              <canvas
                ref={canvasRef}
                className={`absolute inset-0 w-full h-full object-cover pointer-events-none ${
                  mirroredCanvas ? '-scale-x-100' : ''
                }`}
              />

              {/* Khung góc trang trí HUD */}
              <div aria-hidden="true" className="pointer-events-none absolute inset-3">
                <span className="absolute top-0 left-0 w-5 h-5 border-t-2 border-l-2 border-cyan-400/50 rounded-tl-md" />
                <span className="absolute top-0 right-0 w-5 h-5 border-t-2 border-r-2 border-cyan-400/50 rounded-tr-md" />
                <span className="absolute bottom-11 left-0 w-5 h-5 border-b-2 border-l-2 border-cyan-400/50 rounded-bl-md" />
                <span className="absolute bottom-11 right-0 w-5 h-5 border-b-2 border-r-2 border-cyan-400/50 rounded-br-md" />
              </div>

              {/* Thẻ trạng thái chế độ hoạt động ở góc trên bên trái */}
              <div className="pointer-events-none absolute top-3.5 left-4 flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-950/70 backdrop-blur-md border border-white/10 text-[11px] font-mono text-slate-200">
                <span
                  className={`w-2 h-2 rounded-full ${
                    mode === 'idle' ? 'bg-slate-400' : 'bg-emerald-400 animate-pulse'
                  }`}
                />
                <span>
                  {mode === 'webcam'
                    ? aiStatusStage === 'warming'
                      ? tr(lang, 'CAM · Đang kích hoạt AI...', 'CAM · Warming AI...')
                      : aiStatusStage === 'face_ready'
                        ? tr(lang, 'CAM · Đang nạp vật thể...', 'CAM · Loading objects...')
                        : tr(lang, 'CAM · 478 Đa mặt & Vật thể', 'CAM · 478 Multi-Face & Objects')
                    : mode === 'simulation'
                      ? 'SIM · MULTI-FACE'
                      : 'STANDBY'}
                </span>
              </div>

              {mode === 'idle' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-white/85 space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-blue-500/15 border border-cyan-400/30 flex items-center justify-center">
                    <Camera className="w-7 h-7 text-cyan-400" />
                  </div>
                  <p className="text-xs sm:text-sm max-w-md text-slate-300">{statusMsg}</p>
                </div>
              )}

              {/* Thanh thông số FPS, số mặt và bộ điều khiển mô phỏng ở cạnh dưới */}
              <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-slate-950/80 backdrop-blur-md border border-white/10 text-white text-xs">
                <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                  {mode !== 'idle' && <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />}
                  <span className="text-cyan-300">{mode === 'idle' ? '-- FPS' : `${fps} FPS`}</span>
                  <span aria-hidden="true" className="opacity-40">·</span>
                  <span>
                    {liveList.length} {tr(lang, 'mặt', 'faces')}
                    {measuredCount > 0 ? ` (${tr(lang, 'hồ sơ', 'profiles')}: ${measuredCount})` : ''}
                  </span>
                  <span aria-hidden="true" className="opacity-40">·</span>
                  <span>
                    {tr(lang, 'Vật thể', 'Objects')}: {liveObjects.length}
                  </span>
                  {primaryMetric && (
                    <>
                      <span aria-hidden="true" className="opacity-40">·</span>
                      <span className="text-slate-300">{primaryMetric.qualityNote}</span>
                    </>
                  )}
                </div>
                {mode === 'simulation' && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <label className="flex items-center gap-1">
                      <span>{tr(lang, 'Người:', 'Faces:')}</span>
                      <select
                        value={simFaceCount}
                        onChange={(e) => setSimFaceCount(Number(e.target.value))}
                        className="bg-slate-800 text-white rounded px-1.5 py-0.5 text-xs"
                      >
                        <option value={1}>1</option>
                        <option value={2}>2</option>
                        <option value={3}>3</option>
                        <option value={4}>4</option>
                        <option value={5}>5</option>
                        <option value={6}>6</option>
                        <option value={8}>8</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      onClick={() => setSimProps((p) => ({ ...p, phone: !p.phone, phoneBack: false }))}
                      className={`px-2 py-0.5 rounded font-semibold cursor-pointer whitespace-nowrap ${
                        simProps.phone ? 'bg-rose-600 text-white' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {simProps.phone ? tr(lang, 'ĐT Mặt trước: CÓ', 'Front Phone: ON') : tr(lang, '+ ĐT Mặt trước', '+ Front Phone')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimProps((p) => ({ ...p, phoneBack: !p.phoneBack, phone: false }))}
                      className={`px-2 py-0.5 rounded font-semibold cursor-pointer whitespace-nowrap ${
                        simProps.phoneBack ? 'bg-rose-600 text-white' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {simProps.phoneBack ? tr(lang, 'ĐT Mặt sau: CÓ', 'Back Phone: ON') : tr(lang, '+ ĐT Mặt sau (Ốp)', '+ Back Phone')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimProps((p) => ({ ...p, toy: !p.toy }))}
                      className={`px-2 py-0.5 rounded font-semibold cursor-pointer whitespace-nowrap ${
                        simProps.toy ? 'bg-amber-600 text-white' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {simProps.toy ? tr(lang, 'Gấu bông: CÓ', 'Toy: ON') : tr(lang, '+ Gấu bông', '+ Toy')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimProps((p) => ({ ...p, beauty: !p.beauty }))}
                      className={`px-2 py-0.5 rounded font-semibold cursor-pointer whitespace-nowrap ${
                        simProps.beauty ? 'bg-amber-600 text-white' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {simProps.beauty ? tr(lang, 'Máy sấy: CÓ', 'Beauty: ON') : tr(lang, '+ Máy sấy tóc', '+ Beauty')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimProps((p) => ({ ...p, headDown: !p.headDown }))}
                      className={`px-2 py-0.5 rounded font-semibold cursor-pointer whitespace-nowrap ${
                        simProps.headDown ? 'bg-rose-600 text-white' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {simProps.headDown ? tr(lang, 'Cúi đầu: CÓ', 'Head Down: ON') : tr(lang, '+ Cúi đầu (>3 phút)', '+ Head Down (>3 min)')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimProps((p) => ({ ...p, pen: !p.pen }))}
                      className={`px-2 py-0.5 rounded font-semibold cursor-pointer whitespace-nowrap ${
                        simProps.pen ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {simProps.pen ? tr(lang, 'Bút viết: AN TOÀN', 'Pen: SAFE') : tr(lang, '+ Bút viết', '+ Pen')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimProps((p) => ({ ...p, book: !p.book }))}
                      className={`px-2 py-0.5 rounded font-semibold cursor-pointer whitespace-nowrap ${
                        simProps.book ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {simProps.book ? tr(lang, 'Sách: AN TOÀN', 'Book: SAFE') : tr(lang, '+ Sách/Vở', '+ Book')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimProps((p) => ({ ...p, tic: !p.tic }))}
                      className={`px-2 py-0.5 rounded font-semibold cursor-pointer whitespace-nowrap ${
                        simProps.tic ? 'bg-yellow-400 text-slate-950' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {simProps.tic ? tr(lang, 'Dấu hiệu Tic: BẬT', 'Tic Signs: ON') : tr(lang, '+ Dấu hiệu Tic', '+ Tic Signs')}
                    </button>
                    {simProps.tic && (
                      <button
                        type="button"
                        onClick={() => {
                          simTicFastForwardMsRef.current += 125_000;
                        }}
                        className="px-2 py-0.5 rounded font-semibold cursor-pointer whitespace-nowrap bg-yellow-500/85 text-slate-950"
                        title={tr(lang, 'Tua nhanh đồng hồ mô phỏng thêm 2 phút để kiểm thử ngưỡng 4–5 phút', 'Advance simulation clock +2m to test 4-5m alert')}
                      >
                        {tr(lang, 'Tua +2p Tic', '+2m Tic')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="px-2 pt-2.5 pb-1 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
              <span>{statusMsg}</span>
              {mode !== 'idle' && (
                <span className="font-mono text-[11px] text-cyan-600 dark:text-cyan-400">
                  {yoloReady ? 'YOLO ObjectDetector: ON · FaceLandmarker: ON' : 'FaceLandmarker: ON'}
                </span>
              )}
            </div>
          </GlassCard>

          {/* Mục 6.3: Bảng điểm danh, độ nhạy, khẩu lệnh giọng nói & cấu hình camera */}
          <GlassCard interactive={false} className="rounded-3xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <GlassButton
                  variant={rollCallOn ? 'primary' : 'subtle'}
                  onClick={() => setRollCallOn((v) => !v)}
                  className="min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold"
                >
                  <UserCheck className="w-4 h-4" />
                  <span>{rollCallOn ? tr(lang, 'Điểm danh: BẬT', 'Roll Call: ON') : tr(lang, 'Điểm danh: TẮT', 'Roll Call: OFF')}</span>
                </GlassButton>
                <label className="text-xs flex items-center gap-1.5">
                  <span>{tr(lang, 'Số người cần:', 'Target:')}</span>
                  <select
                    value={rollCallExpected}
                    onChange={(e) => setRollCallExpected(Number(e.target.value))}
                    className="glass-input rounded-lg px-2 py-1.5 text-xs min-h-[38px]"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                {rollCallOn && (
                  <span
                    className={`text-xs font-bold font-mono tabular-nums ${
                      rollCallOk ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {rollCallOk ? tr(lang, 'Đủ', 'Present') : tr(lang, 'Thiếu', 'Missing')} ({liveList.length}/{rollCallExpected})
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <GlassButton
                  onClick={() =>
                    onUpdateCameraSettings({
                      sensitivity: ((camCfg.sensitivity + 1) % 4) as 0 | 1 | 2 | 3,
                    })
                  }
                  className="min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold"
                >
                  {tr(lang, 'Độ nhạy:', 'Sensitivity:')} {SENSITIVITY_NAMES[lang][camCfg.sensitivity]}
                </GlassButton>
                <GlassButton
                  onClick={() => {
                    calibrationFramesRef.current = 0;
                    setSeiHistory([]);
                    setStatusMsg(tr(lang, 'Đang hiệu chuẩn lại mốc 30 khung...', 'Recalibrating 30-frame baseline...'));
                  }}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{tr(lang, 'Hiệu chuẩn', 'Recalibrate')}</span>
                </GlassButton>
                <GlassButton
                  variant={showSettingsPanel ? 'cyan' : 'subtle'}
                  onClick={() => setShowSettingsPanel((v) => !v)}
                  aria-label="Camera parameters"
                  className="min-h-[42px] min-w-[42px] px-3 py-2 rounded-xl"
                >
                  <Sliders className="w-4 h-4" />
                </GlassButton>
              </div>
            </div>

            {/* Ngữ cảnh lớp học & nhận diện khẩu lệnh giáo viên */}
            <div className="pt-3 border-t border-slate-200/70 dark:border-white/10 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {tr(lang, 'Khẩu lệnh giáo viên & Ngữ cảnh lớp học', 'Teacher Voice Commands & Class Context')}
                </span>
                <GlassButton
                  variant={listeningVoice ? 'danger' : 'subtle'}
                  onClick={toggleVoiceListener}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold"
                >
                  {listeningVoice ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                  <span>{listeningVoice ? tr(lang, 'Tắt nghe micro', 'Stop mic') : tr(lang, 'Nghe khẩu lệnh', 'Listen mic')}</span>
                </GlassButton>
              </div>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(CONTEXT_LABELS) as ClassContextId[]).map((ctxId) => {
                  const active = storage.classContext === ctxId;
                  return (
                    <GlassButton
                      key={ctxId}
                      variant={active ? 'primary' : 'subtle'}
                      onClick={() => onChangeContext(ctxId)}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold"
                    >
                      {CONTEXT_LABELS[ctxId][lang]}
                    </GlassButton>
                  );
                })}
              </div>
              {lastHeardVoice && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {tr(lang, 'Nghe được:', 'Heard:')} “{lastHeardVoice}”
                </p>
              )}
            </div>

            {showSettingsPanel && (
              <div className="pt-3 border-t border-slate-200/70 dark:border-white/10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-500 dark:text-slate-400">{tr(lang, 'Bộ xử lý', 'Processor')}</span>
                  <select
                    value={camCfg.delegate}
                    onChange={(e) => onUpdateCameraSettings({ delegate: e.target.value as 'GPU' | 'CPU' })}
                    className="glass-input w-full rounded-xl px-2.5 py-2"
                  >
                    <option value="GPU">GPU (WebGL)</option>
                    <option value="CPU">CPU</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500 dark:text-slate-400">{tr(lang, 'Độ phân giải', 'Resolution')}</span>
                  <select
                    value={camCfg.resolution}
                    onChange={(e) =>
                      onUpdateCameraSettings({
                        resolution: e.target.value as StorageSnapshot['settings']['camera']['resolution'],
                      })
                    }
                    className="glass-input w-full rounded-xl px-2.5 py-2"
                  >
                    <option value="auto">{tr(lang, 'Tự động (640px)', 'Auto (640px)')}</option>
                    <option value="1280">1280x960 (HD)</option>
                    <option value="960">960x720</option>
                    <option value="640">640x480</option>
                    <option value="480">480x360</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500 dark:text-slate-400">{tr(lang, 'Số mặt đo cùng lúc', 'Max concurrent faces')}</span>
                  <select
                    value={camCfg.maxFaces}
                    onChange={(e) => onUpdateCameraSettings({ maxFaces: Number(e.target.value) })}
                    className="glass-input w-full rounded-xl px-2.5 py-2"
                  >
                    {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                {devices.length > 0 && (
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-slate-500 dark:text-slate-400">{tr(lang, 'Chọn nguồn Camera', 'Camera Source')}</span>
                    <select
                      value={selectedDeviceId}
                      onChange={(e) => {
                        setSelectedDeviceId(e.target.value);
                        if (mode === 'webcam') void startWebcam(e.target.value);
                      }}
                      className="glass-input w-full rounded-xl px-2.5 py-2"
                    >
                      <option value="">{tr(lang, 'Camera mặc định', 'Default Camera')}</option>
                      {devices.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="flex items-center gap-4 pt-2">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={camCfg.autoId}
                      onChange={(e) => onUpdateCameraSettings({ autoId: e.target.checked })}
                      className="w-4 h-4 accent-[#3B82F6]"
                    />
                    <span>{tr(lang, 'Tự nhận diện', 'Auto-ID')}</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={camCfg.recPeers}
                      onChange={(e) => onUpdateCameraSettings({ recPeers: e.target.checked })}
                      className="w-4 h-4 accent-[#3B82F6]"
                    />
                    <span>{tr(lang, 'Lưu đồng thời nhiều người', 'Save multi-person')}</span>
                  </label>
                </div>
              </div>
            )}
          </GlassCard>
        </div>

        {/* Mục 6.4: Cột phải — Cột thông số sinh trắc học HUD thời gian thực */}
        {!hideColumn && (
          <div className="lg:col-span-5 space-y-4">
            <GlassCard interactive={false} className="rounded-3xl p-5 sm:p-6 space-y-5">
              {/* Thẻ điểm SEI trực tiếp & trạng thái chu kỳ cảnh báo */}
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-blue-600 dark:text-cyan-400">
                    {primaryMetric ? primaryMetric.studentName : tr(lang, 'Chưa có dữ liệu đo', 'No live measurement')}
                  </p>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span
                      className={`text-4xl sm:text-5xl font-bold font-mono tabular-nums ${
                        !primaryMetric
                          ? 'text-slate-400'
                          : primaryMetric.sei >= 75
                            ? 'text-emerald-500'
                            : primaryMetric.sei >= 58
                              ? 'text-amber-500'
                              : 'text-rose-500'
                      }`}
                    >
                      {primaryMetric ? primaryMetric.sei : '--'}
                    </span>
                    <span className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-mono">/ 100 SEI</span>
                  </div>
                </div>
                <div className="text-right text-xs text-slate-500 dark:text-slate-400 space-y-1">
                  <div className="font-mono font-bold text-amber-600 dark:text-amber-400">
                    {primaryMetric
                      ? `${tr(lang, 'Chu kỳ báo:', 'Cycle:')} ${primaryMetric.distractionStreak}/5`
                      : tr(lang, 'Chờ camera', 'Standby')}
                  </div>
                  <div className="font-mono">{CONTEXT_LABELS[storage.classContext][lang]}</div>
                </div>
              </div>

              {/* Thanh đo chất lượng tín hiệu & tiến trình hiệu chuẩn */}
              <div className="glass-subtle rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-slate-500 dark:text-slate-400">
                    {tr(lang, 'Chất lượng tín hiệu & Hiệu chuẩn', 'Signal Quality & Calibration')}
                  </span>
                  <span
                    className={`font-bold ${
                      !primaryMetric
                        ? 'text-slate-400'
                        : primaryMetric.qualityOk
                          ? 'text-emerald-500'
                          : 'text-amber-500'
                    }`}
                  >
                    {primaryMetric
                      ? `${primaryMetric.qualityOk ? 'SIGNAL OK' : 'LOW SIGNAL'} · ${Math.round(primaryMetric.brightness)} lux · ${primaryMetric.calibrationFrames}/${primaryMetric.calibrationTarget}`
                      : '--'}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      !primaryMetric
                        ? 'bg-slate-400'
                        : primaryMetric.qualityOk
                          ? 'bg-gradient-to-r from-[#3B82F6] to-[#22D3EE]'
                          : 'bg-amber-500'
                    }`}
                    style={{
                      width: primaryMetric
                        ? `${Math.min(100, Math.max(12, Math.round((primaryMetric.brightness / 140) * 100)))}%`
                        : '0%',
                    }}
                  />
                </div>
              </div>

              {/* Biểu đồ đường SEI 120 mẫu gần nhất */}
              <div className="glass-subtle rounded-2xl p-3.5">
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1.5">
                  <span>{tr(lang, 'Timeline chú ý 120 mẫu gần nhất', '120-sample live SEI timeline')}</span>
                  <span className="font-mono tabular-nums">
                    {primaryMetric?.personalSeiMean
                      ? `${tr(lang, 'Mốc quen:', 'Baseline:')} ${primaryMetric.personalSeiMean}`
                      : tr(lang, 'Chưa đủ mốc', 'No baseline')}
                  </span>
                </div>
                <svg viewBox="0 0 300 54" className="w-full h-14 overflow-visible">
                  <line x1="0" y1="21.6" x2="300" y2="21.6" stroke="currentColor" strokeOpacity="0.18" strokeDasharray="4 4" />
                  {seiHistory.length >= 2 && (
                    <polyline
                      fill="none"
                      stroke="#22D3EE"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={seiHistory
                        .map((val, idx) => {
                          const x = (idx / Math.max(1, seiHistory.length - 1)) * 300;
                          const y = 52 - (val / 100) * 50;
                          return `${x.toFixed(1)},${y.toFixed(1)}`;
                        })
                        .join(' ')}
                    />
                  )}
                </svg>
              </div>

              <CameraTelemetryPanel
                lang={lang}
                mode={mode}
                primaryMetric={primaryMetric}
                liveObjects={liveObjects}
                savedObjectsCount={(storage.objects || []).length}
              />

              {/* Mục 6.5: Danh sách nhiều người đang đo — khóa 1-1 cô lập chỉ số & đổi tên tại chỗ */}
              {liveList.length > 0 && (
                <div className="pt-3 border-t border-slate-200/70 dark:border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-blue-600 dark:text-cyan-400">
                    <span className="inline-flex items-center gap-1.5">
                      <Users className="w-4 h-4" />
                      <span>{tr(lang, 'Khóa danh tính 1-1 (Không tráo mặt)', 'Strict 1-to-1 Multi-Face Lock')}</span>
                    </span>
                    <span className="font-mono">{liveList.length}</span>
                  </div>
                  <div className="space-y-2">
                    {liveList.map((m, idx) => {
                      const isRenaming = Boolean(m.studentId && renamingId === m.studentId);
                      return (
                        <div
                          key={m.studentId || m.trackId || `face-card-${idx}`}
                          className={`p-3 rounded-2xl text-xs space-y-2 transition-colors ${
                            idx === activeFaceIdx
                              ? 'bg-blue-500/12 border border-blue-500/40'
                              : 'glass-subtle'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setActiveFaceIdx(idx)}
                              className="font-bold text-left truncate hover:underline cursor-pointer"
                            >
                              #{idx + 1} · {m.studentName}
                            </button>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {m.studentId && !isRenaming && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenamingId(m.studentId);
                                    setRenameDraft(m.studentName);
                                  }}
                                  aria-label="Rename person"
                                  className="p-1 rounded-lg hover:bg-white/60 dark:hover:bg-slate-800/60 text-slate-500 hover:text-blue-600 cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <span className="font-mono tabular-nums font-bold">
                                SEI {m.sei} · {m.distractionStreak}/5 · Ngáp {m.yawnCount}
                              </span>
                            </div>
                          </div>

                          {m.yawnHoldMs >= 120 && (
                            <div className="h-1 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                              <div
                                className="h-full bg-amber-500 transition-all"
                                style={{ width: `${Math.min(100, (m.yawnHoldMs / YAWN_HOLD_TARGET_MS) * 100)}%` }}
                              />
                            </div>
                          )}

                          {isRenaming && m.studentId && (
                            <form
                              onSubmit={async (e) => {
                                e.preventDefault();
                                if (!renameDraft.trim()) return;
                                await onRenameStudent(m.studentId!, renameDraft.trim());
                                setRenamingId(null);
                              }}
                              className="flex items-center gap-1.5"
                            >
                              <input
                                type="text"
                                autoFocus
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                maxLength={64}
                                className="glass-input flex-1 rounded-lg px-2.5 py-1 text-xs min-h-[34px]"
                              />
                              <button
                                type="submit"
                                className="px-2.5 py-1 rounded-lg bg-[#3B82F6] text-white text-xs font-semibold min-h-[34px] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setRenamingId(null)}
                                className="px-2 py-1 rounded-lg glass-input text-xs min-h-[34px] cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </form>
                          )}

                          {storage.students.length > 0 && (
                            <select
                              value={trackAssignments[m.trackId] || m.studentId || ''}
                              onChange={(e) => {
                                const nextId = e.target.value;
                                setTrackAssignments((prev) => {
                                  const cleaned: Record<string, string> = {};
                                  Object.entries(prev).forEach(([k, v]) => {
                                    if (k !== m.trackId && v && v !== nextId) cleaned[k] = v;
                                  });
                                  if (nextId) cleaned[m.trackId] = nextId;
                                  return cleaned;
                                });
                              }}
                              className="glass-input w-full rounded-xl px-2.5 py-1.5 text-xs"
                            >
                              <option value="">{tr(lang, '-- Khóa nhận diện 1-1 tự động --', '-- Auto 1-to-1 Face Lock --')}</option>
                              {storage.students.map((st) => (
                                <option key={st.id} value={st.id}>
                                  {st.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </GlassCard>
          </div>
        )}
      </div>
    </div>
  );
}
