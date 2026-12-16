/**
 * TỆP: src/lib/ticDetector.ts
 * VAI TRÒ: Bộ nhận diện 9 dấu hiệu Tic ở khuôn mặt theo tài liệu tham khảo y tế cộng đồng
 *          và cơ chế tích lũy cửa sổ quan sát 4–5 phút trước khi phát thông báo màu vàng.
 * LƯU Ý: Chỉ mang tính nhận diện và theo dõi biểu hiện nghi ngờ — KHÔNG thay thế chẩn đoán y khoa.
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Hằng số cửa sổ 4–5 phút & từ điển 9 dấu hiệu Tic khuôn mặt
 *   - PHẦN 2: Kiểu dữ liệu Blendshape, trạng thái theo dõi & kết quả đánh giá
 *   - PHẦN 3: Trích xuất tín hiệu MediaPipe Blendshape + hình học mốc mặt dự phòng
 *   - PHẦN 4: Bộ phát hiện xung cử động đột ngột & tổng hợp cửa sổ 4–5 phút
 *   - PHẦN 5: Trình sinh dữ liệu khuôn mặt/Blendshape Tic giả lập cho chế độ Mô phỏng
 */

import type { LandmarkPoint } from './visionEngine';

// ============================================================================
// PHẦN 1: HẰNG SỐ CỬA SỐ 4–5 PHÚT & TỪ ĐIỂN 9 DẤU HIỆU TIC KHUÔN MẶT
// ============================================================================

/** Ngưỡng thời gian tối thiểu của cửa sổ theo dõi Tic: 4 phút (240.000 ms) */
export const TIC_OBSERVATION_MIN_MS = 4 * 60 * 1000;
/** Ngưỡng thời gian tối đa của cửa sổ trượt theo dõi Tic: 5 phút (300.000 ms) */
export const TIC_OBSERVATION_MAX_MS = 5 * 60 * 1000;
/** Số đợt cử động lặp lại tối thiểu trong cửa sổ 4–5 phút để báo có dấu hiệu bệnh tic */
export const TIC_MIN_BURSTS_IN_WINDOW = 6;
/** Số mốc phút khác nhau tối thiểu có xuất hiện đợt cử động (tránh dồn cục 1 thời điểm) */
export const TIC_MIN_ACTIVE_MINUTE_BUCKETS = 2;
/** Thời gian nghỉ giữa 2 lần phát thông báo vàng liên tiếp cho cùng 1 người (4 phút) */
export const TIC_ALERT_COOLDOWN_MS = 4 * 60 * 1000;
/** Thời lượng tối đa của một cơn co/nháy thoáng qua (1,6 giây — phân biệt với ngáp/ngủ kéo dài) */
const TIC_MAX_TRANSIENT_HOLD_MS = 1600;
/** Khoảng lặng dài tối đa giữa 2 đợt trước khi xem như đã ngắt chuỗi (2,5 phút) */
const TIC_MAX_GAP_MS = 150_000;

/** Mã 9 biểu hiện Tic ở khuôn mặt theo bảng Mục 2 của tài liệu tham khảo */
export type TicSignId =
  | 'rapid_blink'
  | 'eye_squeeze'
  | 'eye_roll'
  | 'nose_scrunch'
  | 'facial_grimace'
  | 'lip_tic'
  | 'jaw_tic'
  | 'cheek_tic'
  | 'tongue_tic';

export interface TicSignDescriptor {
  id: TicSignId;
  labelVi: string;
  labelEn: string;
  shortVi: string;
}

/** Từ điển song ngữ 9 dấu hiệu Tic khuôn mặt chuẩn theo tài liệu tham khảo */
export const TIC_SIGN_CATALOG: Record<TicSignId, TicSignDescriptor> = {
  rapid_blink: {
    id: 'rapid_blink',
    labelVi: 'Chớp mắt hoặc nháy mắt lặp lại',
    labelEn: 'Repeated rapid blinking',
    shortVi: 'Nháy mắt lặp lại',
  },
  eye_squeeze: {
    id: 'eye_squeeze',
    labelVi: 'Nheo hoặc nhắm chặt mắt',
    labelEn: 'Repeated squinting / tight eye squeeze',
    shortVi: 'Nheo/nhắm chặt mắt',
  },
  eye_roll: {
    id: 'eye_roll',
    labelVi: 'Đảo mắt đột ngột lặp lại',
    labelEn: 'Sudden repeated eye rolling',
    shortVi: 'Đảo mắt',
  },
  nose_scrunch: {
    id: 'nose_scrunch',
    labelVi: 'Nhăn mũi / chun mũi nhiều lần',
    labelEn: 'Repeated nose scrunching',
    shortVi: 'Nhăn mũi',
  },
  facial_grimace: {
    id: 'facial_grimace',
    labelVi: 'Nhăn mặt thoáng qua lặp lại',
    labelEn: 'Repeated transient facial grimacing',
    shortVi: 'Nhăn mặt',
  },
  lip_tic: {
    id: 'lip_tic',
    labelVi: 'Mím, chu hoặc kéo môi lặp lại',
    labelEn: 'Repeated lip pressing, puckering, or pulling',
    shortVi: 'Mím/chu/kéo môi',
  },
  jaw_tic: {
    id: 'jaw_tic',
    labelVi: 'Há miệng hoặc cử động hàm lặp lại',
    labelEn: 'Repeated brief mouth opening / jaw movement',
    shortVi: 'Cử động hàm/há miệng',
  },
  cheek_tic: {
    id: 'cheek_tic',
    labelVi: 'Phồng má hoặc co cơ má tái diễn',
    labelEn: 'Repeated cheek puffing or cheek twitch',
    shortVi: 'Phồng má/co cơ má',
  },
  tongue_tic: {
    id: 'tongue_tic',
    labelVi: 'Thè lưỡi hoặc cử động lưỡi lặp lại',
    labelEn: 'Repeated tongue protrusion / movement',
    shortVi: 'Thè/cử động lưỡi',
  },
};

// ============================================================================
// PHẦN 2: KIỂU DỮ LIỆU BLENDSHAPE, TRẠNG THÁI THEO DÕI & KẾT QUẢ ĐÁNH GIÁ
// ============================================================================

/** Ảnh chụp các hệ số MediaPipe FaceLandmarker Blendshapes liên quan đến 9 dấu hiệu Tic */
export interface FacialBlendshapeSnapshot {
  eyeBlinkLeft: number;
  eyeBlinkRight: number;
  eyeSquintLeft: number;
  eyeSquintRight: number;
  eyeLookUpLeft: number;
  eyeLookUpRight: number;
  eyeLookDownLeft: number;
  eyeLookDownRight: number;
  eyeLookInLeft: number;
  eyeLookInRight: number;
  eyeLookOutLeft: number;
  eyeLookOutRight: number;
  noseSneerLeft: number;
  noseSneerRight: number;
  browDownLeft: number;
  browDownRight: number;
  browInnerUp: number;
  mouthPressLeft: number;
  mouthPressRight: number;
  mouthPucker: number;
  mouthLeft: number;
  mouthRight: number;
  mouthStretchLeft: number;
  mouthStretchRight: number;
  mouthSmileLeft: number;
  mouthSmileRight: number;
  mouthRollLower: number;
  mouthRollUpper: number;
  jawOpen: number;
  jawLeft: number;
  jawRight: number;
  cheekPuff: number;
  cheekSquintLeft: number;
  cheekSquintRight: number;
  tongueOut: number;
}

/** Một xung/đợt cử động nghi ngờ Tic đã hoàn tất (có khởi phát và hạ xuống nhanh) */
export interface TicBurstRecord {
  sign: TicSignId;
  ts: number;
  intensity: number;
}

interface SignPulseState {
  active: boolean;
  startedAtMs: number;
  peakIntensity: number;
  baselineEma: number;
  initialized: boolean;
  cooldownUntilMs: number;
}

/** Trạng thái bộ theo dõi Tic độc lập cho từng khuôn mặt (khóa 1-1) */
export interface TicTrackerState {
  signStates: Record<TicSignId, SignPulseState>;
  blinkTimestamps: number[];
  lastBlinkSpikeAtMs: number;
  prevBlinkAvg: number;
  prevGazeH: number;
  prevGazeV: number;
  eyeRollJumpTimestamps: number[];
  lastNoseMetric: number | null;
  lastMouthSymMetric: number | null;
  lastJawLatMetric: number | null;
  bursts: TicBurstRecord[];
  latestDetectedSigns: { sign: TicSignId; atMs: number }[];
  alertActiveUntilMs: number;
  alertCooldownUntilMs: number;
  lastAlertSigns: TicSignId[];
  lastAlertWindowMs: number;
  totalAlertsTriggered: number;
}

/** Kết quả đánh giá Tic tức thời trả về cho CameraView, Telemetry HUD & Cảnh báo vàng */
export interface TicEvaluationResult {
  /** Đạt ngưỡng 4–5 phút lặp lại và vừa kích hoạt thông báo màu vàng ở khung hình này */
  justTriggeredAlert: boolean;
  /** Đang trong trạng thái hiển thị thông báo màu vàng ("có dấu hiệu bệnh tic") */
  alertActive: boolean;
  /** Các dấu hiệu vừa xuất hiện trong ~6 giây gần đây */
  recentSigns: TicSignId[];
  /** Tổng hợp các dấu hiệu xuất hiện trong cửa sổ 4–5 phút hiện tại */
  windowSigns: TicSignId[];
  /** Số đợt cử động lặp lại trong cửa sổ trượt 5 phút */
  burstCount: number;
  /** Số mốc phút riêng biệt có cử động trong cửa sổ hiện tại */
  activeMinuteBuckets: number;
  /** Thời gian đã theo dõi từ đợt đầu tiên trong cửa sổ hiện tại (ms) */
  windowElapsedMs: number;
  /** Chuỗi mô tả ngắn gọn các dấu hiệu đang ghi nhận */
  signsSummaryVi: string;
  /** Nội dung thông báo màu vàng khi đạt ngưỡng 4–5 phút */
  yellowAlertMessageVi: string | null;
}

const ALL_TIC_SIGNS: TicSignId[] = [
  'rapid_blink',
  'eye_squeeze',
  'eye_roll',
  'nose_scrunch',
  'facial_grimace',
  'lip_tic',
  'jaw_tic',
  'cheek_tic',
  'tongue_tic',
];

function createEmptySignState(): SignPulseState {
  return {
    active: false,
    startedAtMs: 0,
    peakIntensity: 0,
    baselineEma: 0,
    initialized: false,
    cooldownUntilMs: 0,
  };
}

/** Khởi tạo bộ theo dõi Tic riêng biệt cho từng học sinh/khuôn mặt */
export function createTicTracker(): TicTrackerState {
  const signStates = {} as Record<TicSignId, SignPulseState>;
  ALL_TIC_SIGNS.forEach((s) => {
    signStates[s] = createEmptySignState();
  });
  return {
    signStates,
    blinkTimestamps: [],
    lastBlinkSpikeAtMs: 0,
    prevBlinkAvg: 0,
    prevGazeH: 0,
    prevGazeV: 0,
    eyeRollJumpTimestamps: [],
    lastNoseMetric: null,
    lastMouthSymMetric: null,
    lastJawLatMetric: null,
    bursts: [],
    latestDetectedSigns: [],
    alertActiveUntilMs: 0,
    alertCooldownUntilMs: 0,
    lastAlertSigns: [],
    lastAlertWindowMs: 0,
    totalAlertsTriggered: 0,
  };
}

// ============================================================================
// PHẦN 3: TRÍCH XUẤT TÍN HIỆU MEDIAPIPE BLENDSHAPE & HÌNH HỌC MỐC MẶT
// ============================================================================

const ZERO_BLENDSHAPES: FacialBlendshapeSnapshot = {
  eyeBlinkLeft: 0,
  eyeBlinkRight: 0,
  eyeSquintLeft: 0,
  eyeSquintRight: 0,
  eyeLookUpLeft: 0,
  eyeLookUpRight: 0,
  eyeLookDownLeft: 0,
  eyeLookDownRight: 0,
  eyeLookInLeft: 0,
  eyeLookInRight: 0,
  eyeLookOutLeft: 0,
  eyeLookOutRight: 0,
  noseSneerLeft: 0,
  noseSneerRight: 0,
  browDownLeft: 0,
  browDownRight: 0,
  browInnerUp: 0,
  mouthPressLeft: 0,
  mouthPressRight: 0,
  mouthPucker: 0,
  mouthLeft: 0,
  mouthRight: 0,
  mouthStretchLeft: 0,
  mouthStretchRight: 0,
  mouthSmileLeft: 0,
  mouthSmileRight: 0,
  mouthRollLower: 0,
  mouthRollUpper: 0,
  jawOpen: 0,
  jawLeft: 0,
  jawRight: 0,
  cheekPuff: 0,
  cheekSquintLeft: 0,
  cheekSquintRight: 0,
  tongueOut: 0,
};

/** Chuyển mảng `categories` từ MediaPipe `res.faceBlendshapes[i]` thành snapshot có kiểu rõ ràng */
export function extractFacialBlendshapeSnapshot(
  categories?: { categoryName?: string; score?: number }[] | null
): FacialBlendshapeSnapshot | null {
  if (!categories || categories.length === 0) return null;
  const snap: FacialBlendshapeSnapshot = { ...ZERO_BLENDSHAPES };
  const map = new Map<string, number>();
  for (const c of categories) {
    if (c.categoryName) {
      map.set(c.categoryName, Number(c.score || 0));
    }
  }
  (Object.keys(ZERO_BLENDSHAPES) as (keyof FacialBlendshapeSnapshot)[]).forEach((k) => {
    const val = map.get(k);
    if (val !== undefined) snap[k] = val;
  });
  return snap;
}

function dist2d(a?: LandmarkPoint, b?: LandmarkPoint): number {
  if (!a || !b) return 0;
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// ============================================================================
// PHẦN 4: BỘ PHÁT HIỆN XUNG ĐỘT NGỘT & TỔNG HỢP CỬA SỐ 4–5 PHÚT
// ============================================================================

function updateTransientImpulse(params: {
  state: SignPulseState;
  rawSignal: number;
  deltaThreshold: number;
  absFloor: number;
  minHoldMs: number;
  cooldownMs: number;
  suppressed: boolean;
  now: number;
}): { burstConfirmed: boolean; intensity: number } {
  const { state, rawSignal, deltaThreshold, absFloor, minHoldMs, cooldownMs, suppressed, now } = params;
  if (!state.initialized) {
    state.baselineEma = rawSignal;
    state.initialized = true;
    return { burstConfirmed: false, intensity: 0 };
  }

  const delta = rawSignal - state.baselineEma;
  const triggeredOn = !suppressed && delta >= deltaThreshold && rawSignal >= absFloor;

  if (suppressed) {
    // Khi bị loại trừ bởi hành vi khác (ngáp 7s, ngủ nhắm mắt lâu), hủy xung hiện tại và không học baseline sai
    state.active = false;
    state.startedAtMs = 0;
    state.peakIntensity = 0;
    return { burstConfirmed: false, intensity: 0 };
  }

  if (!state.active) {
    if (triggeredOn && now >= state.cooldownUntilMs) {
      state.active = true;
      state.startedAtMs = now;
      state.peakIntensity = rawSignal;
    } else {
      // Cập nhật đường cơ sở nghỉ chậm để không bắt nhầm cấu trúc khuôn mặt tự nhiên
      state.baselineEma = state.baselineEma * 0.96 + rawSignal * 0.04;
    }
    return { burstConfirmed: false, intensity: 0 };
  }

  // Đang trong một đợt co cơ mặt thoáng qua
  state.peakIntensity = Math.max(state.peakIntensity, rawSignal);
  const heldMs = now - state.startedAtMs;

  if (heldMs > TIC_MAX_TRANSIENT_HOLD_MS) {
    // Giữ quá lâu -> hành vi duy trì (ngủ, nheo mắt do chói nắng, ngáp), KHÔNG phải Tic đột ngột thoáng qua
    state.active = false;
    state.startedAtMs = 0;
    state.peakIntensity = 0;
    state.baselineEma = state.baselineEma * 0.92 + rawSignal * 0.08;
    return { burstConfirmed: false, intensity: 0 };
  }

  // Hạ về gần ngưỡng nghỉ -> xác nhận hoàn tất 1 cử động đột ngột thoáng qua
  const releaseLevel = state.baselineEma + deltaThreshold * 0.45;
  if (rawSignal <= releaseLevel || delta < deltaThreshold * 0.4) {
    const validDuration = heldMs >= minHoldMs;
    const peak = state.peakIntensity;
    state.active = false;
    state.startedAtMs = 0;
    state.peakIntensity = 0;
    if (validDuration) {
      state.cooldownUntilMs = now + cooldownMs;
      return { burstConfirmed: true, intensity: peak };
    }
  }

  return { burstConfirmed: false, intensity: 0 };
}

/**
 * Đánh giá từng khung hình khuôn mặt cho 9 dấu hiệu Tic ở khuôn mặt
 * và kiểm tra điều kiện lặp lại trong cửa sổ 4 đến 5 phút (`240.000` – `300.000` ms).
 */
export function evaluateFacialTicFrame(params: {
  tracker: TicTrackerState;
  pts: LandmarkPoint[];
  blendshapes: FacialBlendshapeSnapshot | null;
  earAvg: number;
  mar: number;
  gazeH: number;
  gazeV: number;
  isSustainedYawning?: boolean;
  isSustainedEyeClosed?: boolean;
  isSustainedLookAway?: boolean;
  now: number;
}): TicEvaluationResult {
  const {
    tracker,
    pts,
    blendshapes: bs,
    earAvg,
    mar,
    gazeH,
    gazeV,
    isSustainedYawning = false,
    isSustainedEyeClosed = false,
    isSustainedLookAway = false,
    now,
  } = params;

  const pushBurst = (sign: TicSignId, intensity: number) => {
    tracker.bursts.push({ sign, ts: now, intensity: Number(intensity.toFixed(2)) });
    tracker.latestDetectedSigns.push({ sign, atMs: now });
  };

  // --------------------------------------------------------------------------
  // 1) Chớp mắt / nháy mắt lặp lại (tách biệt với 1 cái chớp mắt đơn lẻ)
  // --------------------------------------------------------------------------
  const blinkStrength = bs
    ? Math.max(bs.eyeBlinkLeft, bs.eyeBlinkRight, (bs.eyeBlinkLeft + bs.eyeBlinkRight) * 0.6)
    : earAvg < 0.19
      ? Math.min(1, (0.24 - earAvg) * 5.2)
      : 0;

  if (!isSustainedEyeClosed) {
    const isBlinkPeak = bs ? blinkStrength >= 0.56 : earAvg < 0.185;
    const wasBlinkPeak = tracker.prevBlinkAvg >= 0.52;
    if (isBlinkPeak && !wasBlinkPeak && now - tracker.lastBlinkSpikeAtMs >= 130) {
      tracker.lastBlinkSpikeAtMs = now;
      tracker.blinkTimestamps.push(now);
      // Giữ lịch sử chớp mắt trong 4 giây gần nhất để bắt cụm chớp mắt thành từng đợt
      tracker.blinkTimestamps = tracker.blinkTimestamps.filter((t) => now - t <= 4000);
      const stBlink = tracker.signStates.rapid_blink;
      if (tracker.blinkTimestamps.length >= 3 && now >= stBlink.cooldownUntilMs) {
        pushBurst('rapid_blink', blinkStrength);
        stBlink.cooldownUntilMs = now + 2200;
        tracker.blinkTimestamps = [];
      }
    }
  } else {
    tracker.blinkTimestamps = [];
  }
  tracker.prevBlinkAvg = blinkStrength;

  // --------------------------------------------------------------------------
  // 2) Nheo hoặc nhắm chặt mắt lặp lại
  // --------------------------------------------------------------------------
  const squeezeRaw = bs
    ? Math.max(bs.eyeSquintLeft, bs.eyeSquintRight)
    : earAvg < 0.165
      ? Math.min(1, (0.22 - earAvg) * 5.5)
      : 0;
  const squeezeEval = updateTransientImpulse({
    state: tracker.signStates.eye_squeeze,
    rawSignal: squeezeRaw,
    deltaThreshold: bs ? 0.25 : 0.26,
    absFloor: bs ? 0.42 : 0.35,
    minHoldMs: 90,
    cooldownMs: 1200,
    suppressed: isSustainedEyeClosed,
    now,
  });
  if (squeezeEval.burstConfirmed) {
    pushBurst('eye_squeeze', squeezeEval.intensity);
  }

  // --------------------------------------------------------------------------
  // 3) Đảo mắt (mắt chuyển hướng đột ngột / lặp lại nhanh)
  // --------------------------------------------------------------------------
  const gazeJump = Math.hypot(gazeH - tracker.prevGazeH, gazeV - tracker.prevGazeV);
  const lookBlendPeak = bs
    ? Math.max(
        bs.eyeLookUpLeft,
        bs.eyeLookUpRight,
        bs.eyeLookDownLeft,
        bs.eyeLookDownRight,
        bs.eyeLookInLeft,
        bs.eyeLookOutLeft,
        bs.eyeLookInRight,
        bs.eyeLookOutRight
      )
    : 0;
  if (!isSustainedLookAway && (gazeJump >= 0.18 || lookBlendPeak >= 0.62)) {
    const lastRollJump = tracker.eyeRollJumpTimestamps[tracker.eyeRollJumpTimestamps.length - 1] || 0;
    if (now - lastRollJump >= 160) {
      tracker.eyeRollJumpTimestamps.push(now);
      tracker.eyeRollJumpTimestamps = tracker.eyeRollJumpTimestamps.filter((t) => now - t <= 3500);
      const stRoll = tracker.signStates.eye_roll;
      if (tracker.eyeRollJumpTimestamps.length >= 2 && now >= stRoll.cooldownUntilMs) {
        pushBurst('eye_roll', Math.max(gazeJump, lookBlendPeak));
        stRoll.cooldownUntilMs = now + 2000;
        tracker.eyeRollJumpTimestamps = [];
      }
    }
  }
  tracker.prevGazeH = gazeH;
  tracker.prevGazeV = gazeV;

  // --------------------------------------------------------------------------
  // 4) Nhăn mũi (noseSneer hoặc khoảng cách cánh mũi - khóe mắt thu hẹp đột ngột)
  // --------------------------------------------------------------------------
  let noseRaw = bs ? Math.max(bs.noseSneerLeft, bs.noseSneerRight) : 0;
  if (!bs && pts.length > 200) {
    const faceH = Math.max(0.05, dist2d(pts[10], pts[152]));
    const noseToEye = (dist2d(pts[98], pts[133]) + dist2d(pts[327], pts[362])) * 0.5 / faceH;
    if (tracker.lastNoseMetric !== null) {
      const compression = Math.max(0, tracker.lastNoseMetric - noseToEye);
      noseRaw = Math.min(1, compression * 18);
    }
    tracker.lastNoseMetric =
      tracker.lastNoseMetric === null ? noseToEye : tracker.lastNoseMetric * 0.94 + noseToEye * 0.06;
  }
  const noseEval = updateTransientImpulse({
    state: tracker.signStates.nose_scrunch,
    rawSignal: noseRaw,
    deltaThreshold: 0.22,
    absFloor: 0.34,
    minHoldMs: 80,
    cooldownMs: 1200,
    suppressed: false,
    now,
  });
  if (noseEval.burstConfirmed) {
    pushBurst('nose_scrunch', noseEval.intensity);
  }

  // --------------------------------------------------------------------------
  // 5) Nhăn mặt (co cơ mày + mũi/mặt thoáng qua lặp lại)
  // --------------------------------------------------------------------------
  const browComp = bs
    ? Math.max(bs.browDownLeft, bs.browDownRight, bs.browInnerUp * 0.92)
    : 0;
  const grimaceRaw = bs
    ? browComp * 0.65 +
      Math.max(bs.noseSneerLeft, bs.noseSneerRight, bs.cheekSquintLeft, bs.cheekSquintRight) * 0.35
    : 0;
  const grimaceEval = updateTransientImpulse({
    state: tracker.signStates.facial_grimace,
    rawSignal: grimaceRaw,
    deltaThreshold: 0.22,
    absFloor: 0.38,
    minHoldMs: 85,
    cooldownMs: 1400,
    suppressed: isSustainedYawning,
    now,
  });
  if (grimaceEval.burstConfirmed) {
    pushBurst('facial_grimace', grimaceEval.intensity);
  }

  // --------------------------------------------------------------------------
  // 6) Mím, chu hoặc kéo môi lặp lại
  // --------------------------------------------------------------------------
  let lipRaw = bs
    ? Math.max(
        bs.mouthPressLeft,
        bs.mouthPressRight,
        bs.mouthPucker,
        bs.mouthLeft,
        bs.mouthRight,
        bs.mouthRollLower,
        bs.mouthRollUpper,
        Math.abs(bs.mouthSmileLeft - bs.mouthSmileRight) * 1.15,
        Math.max(bs.mouthStretchLeft, bs.mouthStretchRight)
      )
    : 0;
  if (!bs && pts.length > 310) {
    const faceW = Math.max(0.05, dist2d(pts[234], pts[454]));
    const mouthW = dist2d(pts[61], pts[291]) / faceW;
    const lipAsym = Math.abs(dist2d(pts[61], pts[1]) - dist2d(pts[291], pts[1])) / faceW;
    const metric = lipAsym * 3.5 + Math.abs(0.38 - mouthW);
    if (tracker.lastMouthSymMetric !== null) {
      lipRaw = Math.min(1, Math.max(0, metric - tracker.lastMouthSymMetric) * 6.5);
    }
    tracker.lastMouthSymMetric =
      tracker.lastMouthSymMetric === null ? metric : tracker.lastMouthSymMetric * 0.94 + metric * 0.06;
  }
  const lipEval = updateTransientImpulse({
    state: tracker.signStates.lip_tic,
    rawSignal: lipRaw,
    deltaThreshold: 0.23,
    absFloor: 0.36,
    minHoldMs: 85,
    cooldownMs: 1200,
    suppressed: isSustainedYawning,
    now,
  });
  if (lipEval.burstConfirmed) {
    pushBurst('lip_tic', lipEval.intensity);
  }

  // --------------------------------------------------------------------------
  // 7) Há miệng hoặc cử động hàm thoáng qua lặp lại (tách biệt với ngáp kéo dài)
  // --------------------------------------------------------------------------
  let jawRaw = bs
    ? Math.max(bs.jawLeft * 1.2, bs.jawRight * 1.2, bs.jawOpen)
    : mar > 0.34
      ? Math.min(1, mar * 1.3)
      : 0;
  if (!bs && pts.length > 200) {
    const faceW = Math.max(0.05, dist2d(pts[234], pts[454]));
    const chinOffset = Math.abs((pts[152]?.x ?? 0.5) - (pts[1]?.x ?? 0.5)) / faceW;
    if (tracker.lastJawLatMetric !== null) {
      jawRaw = Math.max(jawRaw, Math.min(1, Math.max(0, chinOffset - tracker.lastJawLatMetric) * 10));
    }
    tracker.lastJawLatMetric =
      tracker.lastJawLatMetric === null ? chinOffset : tracker.lastJawLatMetric * 0.94 + chinOffset * 0.06;
  }
  const jawEval = updateTransientImpulse({
    state: tracker.signStates.jaw_tic,
    rawSignal: jawRaw,
    deltaThreshold: 0.22,
    absFloor: 0.32,
    minHoldMs: 80,
    cooldownMs: 1300,
    suppressed: isSustainedYawning,
    now,
  });
  if (jawEval.burstConfirmed) {
    pushBurst('jaw_tic', jawEval.intensity);
  }

  // --------------------------------------------------------------------------
  // 8) Phồng má hoặc co cơ má thoáng qua
  // --------------------------------------------------------------------------
  const cheekRaw = bs ? Math.max(bs.cheekPuff, bs.cheekSquintLeft * 0.9, bs.cheekSquintRight * 0.9) : 0;
  const cheekEval = updateTransientImpulse({
    state: tracker.signStates.cheek_tic,
    rawSignal: cheekRaw,
    deltaThreshold: 0.21,
    absFloor: 0.32,
    minHoldMs: 80,
    cooldownMs: 1200,
    suppressed: false,
    now,
  });
  if (cheekEval.burstConfirmed) {
    pushBurst('cheek_tic', cheekEval.intensity);
  }

  // --------------------------------------------------------------------------
  // 9) Thè lưỡi hoặc cử động lưỡi lặp lại
  // --------------------------------------------------------------------------
  const tongueRaw = bs ? bs.tongueOut : 0;
  const tongueEval = updateTransientImpulse({
    state: tracker.signStates.tongue_tic,
    rawSignal: tongueRaw,
    deltaThreshold: 0.20,
    absFloor: 0.26,
    minHoldMs: 80,
    cooldownMs: 1200,
    suppressed: false,
    now,
  });
  if (tongueEval.burstConfirmed) {
    pushBurst('tongue_tic', tongueEval.intensity);
  }

  // --------------------------------------------------------------------------
  // Cửa sổ trượt 4 đến 5 phút (240.000 ms – 300.000 ms)
  // --------------------------------------------------------------------------
  tracker.bursts = tracker.bursts.filter((b) => now - b.ts <= TIC_OBSERVATION_MAX_MS);
  tracker.latestDetectedSigns = tracker.latestDetectedSigns.filter((s) => now - s.atMs <= 7000);

  // Nếu ngắt quãng quá lâu (> 2,5 phút không có bất kỳ cử động mới nào), dọn chuỗi cũ
  if (tracker.bursts.length > 0 && now - tracker.bursts[tracker.bursts.length - 1].ts > TIC_MAX_GAP_MS) {
    tracker.bursts = [];
  } else if (tracker.bursts.length >= 2) {
    const latestTs = tracker.bursts[tracker.bursts.length - 1].ts;
    const prevTs = tracker.bursts[tracker.bursts.length - 2].ts;
    if (latestTs - prevTs > TIC_MAX_GAP_MS) {
      tracker.bursts = [tracker.bursts[tracker.bursts.length - 1]];
    }
  }

  const firstTs = tracker.bursts.length > 0 ? tracker.bursts[0].ts : now;
  const latestBurstTs = tracker.bursts.length > 0 ? tracker.bursts[tracker.bursts.length - 1].ts : now;
  const burstSpanMs = tracker.bursts.length >= 2 ? Math.max(0, latestBurstTs - firstTs) : 0;
  const windowElapsedMs = tracker.bursts.length >= 2 ? Math.max(0, now - firstTs) : 0;

  const minuteBuckets = new Set<number>();
  const windowSignsSet = new Set<TicSignId>();
  for (const b of tracker.bursts) {
    minuteBuckets.add(Math.floor((b.ts - firstTs) / 60_000));
    windowSignsSet.add(b.sign);
  }

  const recentSigns = Array.from(new Set(tracker.latestDetectedSigns.map((s) => s.sign)));
  const windowSigns = Array.from(windowSignsSet);

  let justTriggeredAlert = false;
  if (
    tracker.bursts.length >= TIC_MIN_BURSTS_IN_WINDOW &&
    burstSpanMs >= TIC_OBSERVATION_MIN_MS &&
    burstSpanMs <= TIC_OBSERVATION_MAX_MS &&
    minuteBuckets.size >= TIC_MIN_ACTIVE_MINUTE_BUCKETS &&
    now >= tracker.alertCooldownUntilMs
  ) {
    justTriggeredAlert = true;
    tracker.totalAlertsTriggered += 1;
    tracker.alertActiveUntilMs = now + 45_000;
    tracker.alertCooldownUntilMs = now + TIC_ALERT_COOLDOWN_MS;
    tracker.lastAlertSigns = windowSigns;
    tracker.lastAlertWindowMs = burstSpanMs;
  }

  const alertActive = now < tracker.alertActiveUntilMs;
  const effectiveSigns = alertActive && tracker.lastAlertSigns.length > 0 ? tracker.lastAlertSigns : windowSigns;
  const signsSummaryVi = effectiveSigns.map((s) => TIC_SIGN_CATALOG[s].shortVi).join(', ');
  const yellowAlertMessageVi =
    alertActive || justTriggeredAlert
      ? `Có dấu hiệu bệnh tic (quan sát lặp lại ${(
          Math.max(burstSpanMs, tracker.lastAlertWindowMs) / 60_000
        ).toFixed(1)} phút: ${signsSummaryVi || 'cử động khuôn mặt lặp lại'}). Chỉ mang tính theo dõi tham khảo — không thay thế chẩn đoán y khoa.`
      : null;

  return {
    justTriggeredAlert,
    alertActive,
    recentSigns,
    windowSigns,
    burstCount: tracker.bursts.length,
    activeMinuteBuckets: minuteBuckets.size,
    windowElapsedMs,
    signsSummaryVi,
    yellowAlertMessageVi,
  };
}

// ============================================================================
// PHẦN 5: TRÌNH SINH DỮ LIỆU KHUÔN MẶT / BLENDSHAPE TIC CHO CHẾ ĐỘ MÔ PHỎNG
// ============================================================================

/** Tạo ảnh chụp Blendshape + điều chỉnh mốc mặt giả lập khi bật cờ Mô phỏng Tic */
export function generateSimulatedTicBlendshapes(
  tSec: number,
  faceIndex: number,
  enabled: boolean
): FacialBlendshapeSnapshot | null {
  if (!enabled || faceIndex !== 0) return null;
  const snap: FacialBlendshapeSnapshot = { ...ZERO_BLENDSHAPES };
  // Tạo các xung ngắn ~220ms lặp lại theo chu kỳ ~2.6s xoay vòng qua các dấu hiệu Tic từ PDF
  const cycle = tSec % 16;
  const pulse = (start: number, dur = 0.28) => cycle >= start && cycle <= start + dur;

  // Nháy mắt nhanh thành cụm 3 lần liên tiếp ở đầu chu kỳ
  if (pulse(0.4, 0.14) || pulse(0.75, 0.14) || pulse(1.1, 0.14)) {
    snap.eyeBlinkLeft = 0.92;
    snap.eyeBlinkRight = 0.92;
  }
  // Nheo chặt mắt
  if (pulse(2.8, 0.32)) {
    snap.eyeSquintLeft = 0.78;
    snap.eyeSquintRight = 0.76;
  }
  // Đảo mắt nhanh 2 nhịp
  if (pulse(4.4, 0.18)) {
    snap.eyeLookUpLeft = 0.82;
    snap.eyeLookUpRight = 0.82;
  }
  if (pulse(4.8, 0.18)) {
    snap.eyeLookOutLeft = 0.78;
    snap.eyeLookInRight = 0.78;
  }
  // Nhăn mũi + nhăn mặt
  if (pulse(6.4, 0.32)) {
    snap.noseSneerLeft = 0.74;
    snap.noseSneerRight = 0.72;
    snap.browDownLeft = 0.62;
    snap.browDownRight = 0.62;
  }
  // Mím / kéo lệch môi
  if (pulse(8.6, 0.3)) {
    snap.mouthPressLeft = 0.76;
    snap.mouthPressRight = 0.76;
    snap.mouthLeft = 0.68;
  }
  // Há / giật hàm thoáng qua
  if (pulse(10.6, 0.26)) {
    snap.jawOpen = 0.56;
    snap.jawRight = 0.45;
  }
  // Phồng má
  if (pulse(12.5, 0.3)) {
    snap.cheekPuff = 0.68;
  }
  // Thè lưỡi
  if (pulse(14.3, 0.25)) {
    snap.tongueOut = 0.64;
  }
  return snap;
}
