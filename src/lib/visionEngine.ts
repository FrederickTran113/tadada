/**
 * ============================================================================
 * TỆP: src/lib/visionEngine.ts
 * VAI TRÒ: Bộ máy phân tích sinh trắc học khuôn mặt (EAR, MAR, Tư thế đầu, Hướng nhìn),
 *          làm mượt One-Euro, bám vết & gán danh tính 1-1 và vẽ lớp phủ Canvas
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Chỉ số mốc khuôn mặt, ngưỡng hành vi & cấu hình độ nhạy
 *   - PHẦN 2: Bộ lọc làm mượt One-Euro cho lưới khuôn mặt và khung bao hiển thị
 *   - PHẦN 3: Tính toán sinh trắc học mắt/miệng/tư thế đầu 3D & đặc trưng nhận diện
 *   - PHẦN 4: Theo dõi không gian bền vững & ghép đôi danh tính 1-1 tối ưu toàn cục
 *   - PHẦN 5: Đánh giá giữ trạng thái ngáp/nhắm mắt/cúi đầu/quay mặt & chấm điểm SEI
 *   - PHẦN 6: Vẽ lớp phủ Canvas (Vật thể, Khung mặt, Lưới điểm & Nhãn) + Mô phỏng
 * ============================================================================
 */

import type {
  AlertType,
  ClassContextId,
  LiveDetectedObject,
  LiveFaceMetrics,
  StudentProfile,
} from '../types';

// ============================================================================
// PHẦN 1: CHỈ SỐ MỐC KHUÔN MẶT, NGƯỠNG HÀNH VI & CẤU HÌNH ĐỘ NHẠY
// ============================================================================

/** Tọa độ chuẩn hóa một điểm mốc khuôn mặt (x, y từ 0..1; z là độ sâu tương đối) */
export interface LandmarkPoint {
  x: number;
  y: number;
  z?: number;
}

const FACE_OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378,
  400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21,
  54, 103, 67, 109, 10,
];

const LEFT_EYE = [33, 160, 158, 133, 153, 144];
const RIGHT_EYE = [362, 385, 387, 263, 373, 380];
const EYE_RING_INDICES = [...LEFT_EYE, ...RIGHT_EYE];
const MOUTH_RING_INDICES = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95, 78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308];

export const DISTRACTOR_OBJECT_HOLD_TARGET_MS = 2000;
export const HEAD_DOWN_HOLD_TARGET_MS = 180000; // Cúi đầu liên tục 3 phút trong tiết giảng/hỏi đáp = mất tập trung
export const DEFAULT_LOOK_AWAY_YAW_DEG = 35;
export const DEFAULT_LOOK_AWAY_UP_PITCH_DEG = 28;
export const DEFAULT_HEAD_DOWN_PITCH_DEG = 35;

/** Tính ngưỡng góc quay/cúi/ngửa đầu theo hồ sơ thói quen, độ nhạy và ngữ cảnh lớp học */
export function resolveHeadPoseThresholds(params: {
  baseline?: StudentProfile['habitBaseline'];
  sensitivity: number;
  context: ClassContextId;
}): { yawLimit: number; headDownPitchLimit: number; lookUpPitchLimit: number } {
  const { baseline, sensitivity, context } = params;
  // Hiệu chỉnh quanh ~35° để liếc nhẹ màn hình không bị phạt oan, còn quay hẳn hoặc gục đầu vẫn bắt chính xác
  const sensMult = [1.12, 1.0, 0.94, 0.88][sensitivity] ?? 1.0;
  const baseYaw = Math.max(DEFAULT_LOOK_AWAY_YAW_DEG, baseline?.thrLookYaw ?? DEFAULT_LOOK_AWAY_YAW_DEG);
  const basePitch = Math.max(DEFAULT_HEAD_DOWN_PITCH_DEG, baseline?.thrLookPitch ?? DEFAULT_HEAD_DOWN_PITCH_DEG);

  const yawLimit = Number(
    (baseYaw * (context === 'group_work' ? 1.35 : 1) * sensMult).toFixed(1)
  );
  const headDownPitchLimit = Number(
    (basePitch * (context === 'note_taking' || context === 'exercise' ? 1.25 : 1) * sensMult).toFixed(1)
  );
  const lookUpPitchLimit = Number(
    (Math.max(DEFAULT_LOOK_AWAY_UP_PITCH_DEG, basePitch * 0.8) * sensMult).toFixed(1)
  );
  return { yawLimit, headDownPitchLimit, lookUpPitchLimit };
}

function dist(a: LandmarkPoint, b: LandmarkPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function dist3d(a: LandmarkPoint, b: LandmarkPoint): number {
  const dz = ((a.z ?? 0) - (b.z ?? 0)) * 0.45;
  return Math.hypot(a.x - b.x, a.y - b.y, dz);
}

export function getFaceBoundsCenter(pts: LandmarkPoint[]): { cx: number; cy: number; size: number } {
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
  return {
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    size: Math.max(0.05, maxX - minX),
  };
}

// ============================================================================
// PHẦN 2: BỘ LỌC LÀM MƯỢT ONE-EURO CHO LƯỚI KHUÔN MẶT VÀ KHUNG BAO HIỂN THỊ
// ============================================================================

interface OneEuroPointState {
  x: number;
  y: number;
  dx: number;
  dy: number;
}

interface OneEuroBoxState {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  dMinX: number;
  dMinY: number;
  dMaxX: number;
  dMaxY: number;
}

export interface FaceOverlayFilterEntry {
  trackId: string;
  lastTimeMs: number;
  points: OneEuroPointState[];
  box: OneEuroBoxState;
}

export type FaceOverlaySmootherMap = Map<string, FaceOverlayFilterEntry>;

/** Khởi tạo bộ lưu trạng thái làm mượt khung hiển thị khuôn mặt */
export function createFaceOverlaySmootherState(): FaceOverlaySmootherMap {
  return new Map<string, FaceOverlayFilterEntry>();
}

function oneEuroAlpha(cutoffHz: number, dtSec: number): number {
  const tau = 1 / (2 * Math.PI * Math.max(0.05, cutoffHz));
  return 1 / (1 + tau / Math.max(1 / 240, dtSec));
}

function stepOneEuroAxis(
  prevX: number,
  prevDx: number,
  rawX: number,
  dtSec: number,
  minCutoffHz: number,
  beta: number,
  dCutoffHz: number,
  deadZone: number
): { x: number; dx: number } {
  const rawDx = (rawX - prevX) / dtSec;
  const aD = oneEuroAlpha(dCutoffHz, dtSec);
  const edx = aD * rawDx + (1 - aD) * prevDx;
  const delta = Math.abs(rawX - prevX);
  const cutoff = minCutoffHz + beta * Math.abs(edx);
  let a = oneEuroAlpha(cutoff, dtSec);
  // Triệt tiêu nhiễu rung siêu nhỏ dưới mức pixel khi mặt đứng yên, nhưng vẫn theo kịp chuyển động chậm
  if (delta < deadZone) {
    a = Math.min(a, 0.045);
  } else if (delta < deadZone * 2) {
    const t = (delta - deadZone) / deadZone;
    a = 0.045 + (a - 0.045) * t;
  }
  const nextX = a * rawX + (1 - a) * prevX;
  return { x: nextX, dx: edx };
}

/**
 * Lọc làm mượt thích ứng One-Euro + vùng chết chống rung cho 478 điểm mốc
 * và khung bao khuôn mặt khi vẽ overlay (giữ nguyên tín hiệu EAR/MAR thô để đo sinh trắc học).
 */
export function smoothFacesForOverlay(params: {
  stateMap: FaceOverlaySmootherMap;
  faces: LandmarkPoint[][];
  faceTrackIds: string[];
  nowMs: number;
}): {
  smoothedFaces: LandmarkPoint[][];
  smoothedBounds: { minX: number; minY: number; maxX: number; maxY: number }[];
} {
  const { stateMap, faces, faceTrackIds, nowMs } = params;

  // Dọn dẹp các track khuôn mặt đã biến mất quá 2.4 giây
  for (const [id, entry] of stateMap.entries()) {
    if (nowMs - entry.lastTimeMs > 2400) {
      stateMap.delete(id);
    }
  }

  const smoothedFaces: LandmarkPoint[][] = [];
  const smoothedBounds: { minX: number; minY: number; maxX: number; maxY: number }[] = [];

  for (let idx = 0; idx < faces.length; idx += 1) {
    const pts = faces[idx];
    const trackId = faceTrackIds[idx] || `face_${idx}`;

    let rawMinX = 1;
    let rawMinY = 1;
    let rawMaxX = 0;
    let rawMaxY = 0;
    for (const p of pts) {
      if (p.x < rawMinX) rawMinX = p.x;
      if (p.y < rawMinY) rawMinY = p.y;
      if (p.x > rawMaxX) rawMaxX = p.x;
      if (p.y > rawMaxY) rawMaxY = p.y;
    }

    const existing = stateMap.get(trackId);
    const dtMs = existing ? nowMs - existing.lastTimeMs : 0;
    const rawCx = (rawMinX + rawMaxX) * 0.5;
    const rawCy = (rawMinY + rawMaxY) * 0.5;
    const prevCx = existing ? (existing.box.minX + existing.box.maxX) * 0.5 : rawCx;
    const prevCy = existing ? (existing.box.minY + existing.box.maxY) * 0.5 : rawCy;
    const suddenJump = existing ? Math.hypot(rawCx - prevCx, rawCy - prevCy) > 0.24 : false;

    if (!existing || dtMs <= 0 || dtMs > 750 || existing.points.length !== pts.length || suddenJump) {
      const freshEntry: FaceOverlayFilterEntry = {
        trackId,
        lastTimeMs: nowMs,
        points: pts.map((p) => ({ x: p.x, y: p.y, dx: 0, dy: 0 })),
        box: {
          minX: rawMinX,
          minY: rawMinY,
          maxX: rawMaxX,
          maxY: rawMaxY,
          dMinX: 0,
          dMinY: 0,
          dMaxX: 0,
          dMaxY: 0,
        },
      };
      stateMap.set(trackId, freshEntry);
      smoothedFaces.push(pts.map((p) => ({ x: p.x, y: p.y, z: p.z })));
      smoothedBounds.push({ minX: rawMinX, minY: rawMinY, maxX: rawMaxX, maxY: rawMaxY });
      continue;
    }

    const dtSec = Math.max(1 / 120, Math.min(0.12, dtMs / 1000));
    existing.lastTimeMs = nowMs;

    const nextPts: LandmarkPoint[] = new Array(pts.length);
    for (let i = 0; i < pts.length; i += 1) {
      const prevP = existing.points[i];
      const rawP = pts[i];
      const sx = stepOneEuroAxis(prevP.x, prevP.dx, rawP.x, dtSec, 0.85, 14.0, 1.0, 0.0015);
      const sy = stepOneEuroAxis(prevP.y, prevP.dy, rawP.y, dtSec, 0.85, 14.0, 1.0, 0.0015);
      prevP.x = sx.x;
      prevP.dx = sx.dx;
      prevP.y = sy.x;
      prevP.dy = sy.dx;
      nextPts[i] = { x: sx.x, y: sy.x, z: rawP.z };
    }

    const b = existing.box;
    const sMinX = stepOneEuroAxis(b.minX, b.dMinX, rawMinX, dtSec, 0.65, 11.5, 1.0, 0.0022);
    const sMinY = stepOneEuroAxis(b.minY, b.dMinY, rawMinY, dtSec, 0.65, 11.5, 1.0, 0.0022);
    const sMaxX = stepOneEuroAxis(b.maxX, b.dMaxX, rawMaxX, dtSec, 0.65, 11.5, 1.0, 0.0022);
    const sMaxY = stepOneEuroAxis(b.maxY, b.dMaxY, rawMaxY, dtSec, 0.65, 11.5, 1.0, 0.0022);
    b.minX = sMinX.x;
    b.dMinX = sMinX.dx;
    b.minY = sMinY.x;
    b.dMinY = sMinY.dx;
    b.maxX = sMaxX.x;
    b.dMaxX = sMaxX.dx;
    b.maxY = sMaxY.x;
    b.dMaxY = sMaxY.dx;

    smoothedFaces.push(nextPts);
    smoothedBounds.push({
      minX: Math.min(b.minX, b.maxX - 0.02),
      minY: Math.min(b.minY, b.maxY - 0.02),
      maxX: Math.max(b.maxX, b.minX + 0.02),
      maxY: Math.max(b.maxY, b.minY + 0.02),
    });
  }

  return { smoothedFaces, smoothedBounds };
}

// ============================================================================
// PHẦN 3: TÍNH TOÁN SINH TRẮC HỌC MẮT / MIỆNG / TƯ THẾ ĐẦU 3D & ĐẶC TRƯNG MẶT
// ============================================================================

/** Tính tỷ lệ mở mắt EAR (Eye Aspect Ratio) */
export function computeEar(pts: LandmarkPoint[], indices: number[]): number {
  if (pts.length < 400) return 0.28;
  const [p1, p2, p3, p4, p5, p6] = indices.map((i) => pts[i]);
  const v1 = dist(p2, p6);
  const v2 = dist(p3, p5);
  const h = dist(p1, p4) || 1e-4;
  return (v1 + v2) / (2 * h);
}

/** Tính tỷ lệ mở miệng MAR (Mouth Aspect Ratio) */
export function computeMar(pts: LandmarkPoint[]): number {
  if (pts.length < 400) return 0.14;
  const top = pts[13];
  const bottom = pts[14];
  const left = pts[78];
  const right = pts[308];
  const h = dist(left, right) || 1e-4;
  return dist(top, bottom) / h;
}

/**
 * Bộ ước lượng tư thế đầu lai 3D Z-depth + hình học mũi–mắt–cằm chuẩn hóa:
 * - Yaw (>0 quay phải, <0 quay trái): kết hợp độ lệch ngang của mũi so với trục mắt/má và chênh lệch chiều sâu Z.
 * - Pitch (>0 cúi đầu, <0 ngửa đầu): kết hợp tỷ lệ dọc mắt–mũi–cằm và độ dốc Z trán–cằm.
 * - Roll: góc nghiêng nối hai đuôi mắt ngoài.
 */
export function computeHeadPose(pts: LandmarkPoint[]): { yaw: number; pitch: number; roll: number } {
  if (pts.length < 460) return { yaw: 0, pitch: 0, roll: 0 };
  const nose = pts[1];
  const leftCheek = pts[234];
  const rightCheek = pts[454];
  const forehead = pts[10];
  const chin = pts[152];
  const leftEye = pts[33];
  const rightEye = pts[263];

  const iod2d = Math.max(0.03, Math.hypot(rightEye.x - leftEye.x, rightEye.y - leftEye.y));
  const eyeMidX = (leftEye.x + rightEye.x) * 0.5;
  const eyeMidY = (leftEye.y + rightEye.y) * 0.5;
  const faceMidX = (leftCheek.x + rightCheek.x) * 0.5;
  const faceW = Math.max(iod2d * 1.12, Math.abs(rightCheek.x - leftCheek.x));
  const anchorX = 0.55 * eyeMidX + 0.45 * faceMidX;

  const lateralRatio = (nose.x - anchorX) / (faceW * 0.5);
  const yaw2dDeg = (Math.atan2(lateralRatio * 0.96, 1) * 180) / Math.PI * 1.42;

  const hasYawZ =
    leftEye.z !== undefined &&
    rightEye.z !== undefined &&
    leftCheek.z !== undefined &&
    rightCheek.z !== undefined;
  const zDiffYaw = hasYawZ
    ? (0.62 * ((rightEye.z ?? 0) - (leftEye.z ?? 0)) +
        0.38 * ((rightCheek.z ?? 0) - (leftCheek.z ?? 0))) /
      iod2d
    : 0;
  const hasSignificantYawZ = hasYawZ && Math.abs(zDiffYaw) > 0.025;
  const yaw3dDeg = (Math.atan2(zDiffYaw, 0.85) * 180) / Math.PI;
  const rawYaw = hasSignificantYawZ ? 0.55 * yaw2dDeg + 0.45 * yaw3dDeg : yaw2dDeg;

  const faceMidY = (forehead.y + chin.y) * 0.5;
  const faceH = Math.max(iod2d * 1.25, Math.abs(chin.y - forehead.y));
  const eyeToChin = Math.max(0.035, chin.y - eyeMidY);
  const ratioEyeChin = (nose.y - eyeMidY) / eyeToChin;
  const ratioForeheadChin = (nose.y - faceMidY) / (faceH * 0.5);
  const pitch2dDeg =
    (Math.atan2(0.56 * (ratioEyeChin - 0.25) + 0.44 * (ratioForeheadChin - 0.09), 0.58) * 180) /
    Math.PI;

  const hasPitchZ = forehead.z !== undefined && chin.z !== undefined;
  const dzPitch = hasPitchZ ? (chin.z ?? 0) - (forehead.z ?? 0) : 0;
  const zSlopePitch = dzPitch / Math.max(0.05, Math.abs(chin.y - forehead.y));
  const hasSignificantPitchZ = hasPitchZ && Math.abs(dzPitch) > 0.02;
  const pitch3dDeg = (Math.atan2(zSlopePitch - 0.04, 0.72) * 180) / Math.PI;
  const rawPitch = hasSignificantPitchZ ? 0.52 * pitch2dDeg + 0.48 * pitch3dDeg : pitch2dDeg;

  const yaw = Math.max(-80, Math.min(80, rawYaw));
  const pitch = Math.max(-75, Math.min(75, rawPitch));
  const roll = (Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x) * 180) / Math.PI;
  return {
    yaw: Number(yaw.toFixed(1)),
    pitch: Number(pitch.toFixed(1)),
    roll: Number(roll.toFixed(1)),
  };
}

export function computeGaze(pts: LandmarkPoint[]): { gazeH: number; gazeV: number } {
  if (pts.length < 478) return { gazeH: 0, gazeV: 0 };
  const iris = pts[468];
  const leftCorner = pts[33];
  const rightCorner = pts[133];
  const topLid = pts[159];
  const botLid = pts[145];
  const w = Math.abs(rightCorner.x - leftCorner.x) || 1e-4;
  const h = Math.abs(botLid.y - topLid.y) || 1e-4;
  const cx = (leftCorner.x + rightCorner.x) / 2;
  const cy = (topLid.y + botLid.y) / 2;
  return {
    gazeH: Number(((iris.x - cx) / w).toFixed(2)),
    gazeV: Number(((iris.y - cy) / h).toFixed(2)),
  };
}

export function computeDistanceCm(pts: LandmarkPoint[], frameW: number): number {
  if (pts.length < 300) return 55;
  const iodPx = Math.hypot((pts[33].x - pts[263].x) * frameW, (pts[33].y - pts[263].y) * frameW);
  if (iodPx < 8) return 90;
  const cm = Math.round((6.3 * frameW * 0.92) / iodPx);
  return Math.max(25, Math.min(140, cm));
}

/**
 * Trích xuất chữ ký cấu trúc xương mặt 3D gồm 24 tỷ lệ bất biến theo biểu cảm (tránh nhiễu khi chớp mắt/nói).
 */
export function extractFaceSignature(pts: LandmarkPoint[]): number[] | null {
  if (!pts || pts.length < 460) return null;
  const iod = dist3d(pts[33], pts[263]);
  if (iod < 0.025) return null;

  const pairs: [number, number][] = [
    [33, 133],
    [362, 263],
    [133, 362],
    [70, 300],
    [105, 334],
    [70, 33],
    [300, 263],
    [168, 6],
    [6, 1],
    [1, 2],
    [98, 327],
    [1, 33],
    [1, 263],
    [10, 152],
    [1, 152],
    [168, 152],
    [234, 454],
    [50, 280],
    [93, 323],
    [172, 397],
    [61, 291],
    [1, 61],
    [1, 291],
    [10, 168],
  ];
  return pairs.map(([a, b]) => Number((dist3d(pts[a], pts[b]) / iod).toFixed(4)));
}

export function computeSignatureDistance(sigA: number[], sigB: number[]): number {
  const len = Math.min(sigA.length, sigB.length);
  if (len === 0) return Infinity;
  let sum = 0;
  for (let i = 0; i < len; i++) {
    const d = sigA[i] - sigB[i];
    sum += d * d;
  }
  return Math.sqrt(sum / len);
}

export function computeCosineDistance(sigA: number[], sigB: number[]): number {
  const len = Math.min(sigA.length, sigB.length);
  if (len === 0) return Infinity;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += sigA[i] * sigB[i];
    normA += sigA[i] * sigA[i];
    normB += sigB[i] * sigB[i];
  }
  if (normA <= 0 || normB <= 0) return Infinity;
  const cos = Math.max(-1, Math.min(1, dot / (Math.sqrt(normA) * Math.sqrt(normB))));
  return (1 - cos) * 4;
}

export function computeCentroidSignature(samples: number[][]): number[] | null {
  if (!samples.length) return null;
  const dims = samples[0].length;
  if (!dims) return null;
  const out = new Array<number>(dims).fill(0);
  let validCount = 0;
  for (const s of samples) {
    if (s.length !== dims) continue;
    validCount += 1;
    for (let i = 0; i < dims; i++) out[i] += s[i];
  }
  if (validCount === 0) return null;
  return out.map((v) => Number((v / validCount).toFixed(4)));
}

export function studentDistanceToSig(sig: number[], student: StudentProfile): number {
  if (!student.consent.granted || !student.faceSignatures.length) return Infinity;
  const dists = student.faceSignatures
    .map((sample) => computeSignatureDistance(sig, sample))
    .sort((a, b) => a - b);
  const minSample = dists.length >= 2 ? (dists[0] + dists[1]) / 2 : dists[0];
  const centroid = computeCentroidSignature(student.faceSignatures);
  if (!centroid) return minSample;
  const centroidDist = computeSignatureDistance(sig, centroid);
  const cosDist = computeCosineDistance(sig, centroid);
  return 0.55 * minSample + 0.30 * centroidDist + 0.15 * cosDist;
}

// ============================================================================
// PHẦN 4: THEO DÕI KHÔNG GIAN BỀN VỮNG & GHÉP ĐÔI DANH TÍNH 1-1 TOÀN CỤC
// ============================================================================

export interface PersistentSpatialTrack {
  trackId: string;
  cx: number;
  cy: number;
  size: number;
  lastSeenAt: number;
  studentId: string | null;
  lockStreak: number;
  lastSig: number[] | null;
}

export interface TrackedFaceAssignment {
  faceIndex: number;
  trackId: string;
  student: StudentProfile | null;
  identitySource: 'face' | 'manual' | 'unknown';
  sig: number[] | null;
  cx: number;
  cy: number;
  size: number;
  confidenceDist: number;
}

/**
 * Gán Track ID không gian bền vững qua từng khung hình để việc MediaPipe đổi thứ tự mảng
 * không bao giờ làm tráo danh tính, ghi đè thủ công hay bộ đếm của từng người.
 */
export function matchFacesToPersistentTracks(params: {
  faces: LandmarkPoint[][];
  prevTracks: PersistentSpatialTrack[];
  now: number;
  nextTrackIdFn: () => string;
}): { faceTrackIds: string[]; bounds: { cx: number; cy: number; size: number }[]; sigs: (number[] | null)[] } {
  const { faces, prevTracks, now, nextTrackIdFn } = params;
  const bounds = faces.map((pts) => getFaceBoundsCenter(pts));
  const sigs = faces.map((pts) => extractFaceSignature(pts));

  const activePrev = prevTracks.filter((t) => now - t.lastSeenAt < 4200);
  const pairs: { faceIdx: number; trackIdx: number; cost: number }[] = [];

  for (let i = 0; i < faces.length; i++) {
    const b = bounds[i];
    const sig = sigs[i];
    for (let j = 0; j < activePrev.length; j++) {
      const tr = activePrev[j];
      const spDist = Math.hypot(tr.cx - b.cx, tr.cy - b.cy);
      const normScale = Math.max(0.08, (tr.size + b.size) * 0.5);
      const maxSpatialJump = Math.max(0.14, Math.min(0.24, normScale * 1.45));
      const sizeRatio = Math.abs(tr.size - b.size) / Math.max(tr.size, b.size, 0.05);
      const sigDist = sig && tr.lastSig ? computeSignatureDistance(sig, tr.lastSig) : 0.1;
      if (spDist <= maxSpatialJump && sizeRatio <= 0.72 && sigDist <= 0.25) {
        const cost = (spDist / normScale) * 0.85 + spDist * 1.1 + sigDist * 0.8 + sizeRatio * 0.2;
        pairs.push({ faceIdx: i, trackIdx: j, cost });
      }
    }
  }

  pairs.sort((a, b) => a.cost - b.cost);
  const assignedFaces = new Set<number>();
  const usedTracks = new Set<number>();
  const faceTrackIds: string[] = new Array(faces.length).fill('');

  for (const p of pairs) {
    if (assignedFaces.has(p.faceIdx) || usedTracks.has(p.trackIdx)) continue;
    faceTrackIds[p.faceIdx] = activePrev[p.trackIdx].trackId;
    assignedFaces.add(p.faceIdx);
    usedTracks.add(p.trackIdx);
  }

  for (let i = 0; i < faces.length; i++) {
    if (!faceTrackIds[i]) {
      faceTrackIds[i] = nextTrackIdFn();
    }
  }

  return { faceTrackIds, bounds, sigs };
}

/**
 * Ghép đôi toàn cục 1-1 nghiêm ngặt giữa các khuôn mặt phát hiện được và danh sách StudentProfile.
 * Sử dụng thuật toán nhánh-cận tìm ghép cặp tối ưu (không trùng lặp) cho tối đa 10 mặt cùng lúc
 * để các học sinh ngồi gần nhau trong cảnh 4–8 người không bị nhảy hay trùng tên.
 */
export function assignFacesOneToOne(params: {
  faces: LandmarkPoint[][];
  faceTrackIds: string[];
  bounds: { cx: number; cy: number; size: number }[];
  sigs: (number[] | null)[];
  students: StudentProfile[];
  manualOverridesByTrack?: Record<string, string>;
  prevTracks?: PersistentSpatialTrack[];
  allowAutoId?: boolean;
}): TrackedFaceAssignment[] {
  const {
    faces,
    faceTrackIds,
    bounds,
    sigs,
    students,
    manualOverridesByTrack = {},
    prevTracks = [],
    allowAutoId = true,
  } = params;

  const trackById = new Map<string, PersistentSpatialTrack>();
  prevTracks.forEach((t) => trackById.set(t.trackId, t));

  const results: TrackedFaceAssignment[] = faces.map((_, idx) => ({
    faceIndex: idx,
    trackId: faceTrackIds[idx],
    student: null,
    identitySource: 'unknown',
    sig: sigs[idx],
    cx: bounds[idx].cx,
    cy: bounds[idx].cy,
    size: bounds[idx].size,
    confidenceDist: Infinity,
  }));

  const assignedFaces = new Set<number>();
  const usedStudentIds = new Set<string>();

  // Mục 4.1: Áp dụng ghim thủ công theo từng Track (1-1)
  for (let i = 0; i < faces.length; i++) {
    const overrideId = manualOverridesByTrack[faceTrackIds[i]];
    if (!overrideId || usedStudentIds.has(overrideId)) continue;
    const found = students.find((s) => s.id === overrideId);
    if (found) {
      results[i].student = found;
      results[i].identitySource = 'manual';
      results[i].confidenceDist = 0;
      assignedFaces.add(i);
      usedStudentIds.add(found.id);
    }
  }

  if (allowAutoId) {
    // Mục 4.2: Ghép cặp hai phía tối ưu toàn cục không lặp (có điểm quán tính khóa track để chống nhấp nháy)
    const remainingFaces: number[] = [];
    const faceOptions = new Map<
      number,
      { student: StudentProfile; rawDist: number; utility: number }[]
    >();

    for (let i = 0; i < faces.length; i++) {
      if (assignedFaces.has(i)) continue;
      const sig = sigs[i];
      if (!sig) continue;
      const prevTrack = trackById.get(faceTrackIds[i]);
      const opts: { student: StudentProfile; rawDist: number; utility: number }[] = [];

      for (const s of students) {
        if (usedStudentIds.has(s.id)) continue;
        const rawDist = studentDistanceToSig(sig, s);
        if (!Number.isFinite(rawDist)) continue;

        const isLockedSame = prevTrack?.studentId === s.id;
        const inertiaBonus = isLockedSame
          ? Math.min(0.048, 0.018 + (prevTrack.lockStreak || 0) * 0.004)
          : 0;
        const maxAcceptable = isLockedSame ? 0.195 : 0.158;
        if (rawDist <= maxAcceptable) {
          // Giá trị utility cao hơn đồng nghĩa khớp sinh trắc học sát hơn + thưởng quán tính khóa track
          const utility = Math.max(0.001, 0.35 - (rawDist - inertiaBonus));
          opts.push({ student: s, rawDist, utility });
        }
      }

      if (opts.length > 0) {
        opts.sort((a, b) => b.utility - a.utility);
        faceOptions.set(i, opts.slice(0, 6));
        remainingFaces.push(i);
      }
    }

    if (remainingFaces.length > 0 && remainingFaces.length <= 10) {
      // Tìm kiếm nhánh-cận chính xác cho cảnh 1–10 khuôn mặt đồng thời
      let bestTotalUtility = -1;
      let bestCount = 0;
      let bestChoice = new Map<number, { student: StudentProfile; rawDist: number }>();
      const curUsed = new Set<string>();
      const curChoice = new Map<number, { student: StudentProfile; rawDist: number }>();

      const suffixMaxUtil = new Array<number>(remainingFaces.length + 1).fill(0);
      for (let k = remainingFaces.length - 1; k >= 0; k--) {
        const topOpt = faceOptions.get(remainingFaces[k])?.[0];
        suffixMaxUtil[k] = suffixMaxUtil[k + 1] + (topOpt ? topOpt.utility : 0);
      }

      const dfs = (pos: number, count: number, totalUtil: number) => {
        if (pos === remainingFaces.length) {
          if (count > bestCount || (count === bestCount && totalUtil > bestTotalUtility)) {
            bestCount = count;
            bestTotalUtility = totalUtil;
            bestChoice = new Map(curChoice);
          }
          return;
        }
        const remMaxCount = count + (remainingFaces.length - pos);
        if (remMaxCount < bestCount) return;
        if (remMaxCount === bestCount && totalUtil + suffixMaxUtil[pos] <= bestTotalUtility) return;

        const faceIdx = remainingFaces[pos];
        const opts = faceOptions.get(faceIdx) || [];
        for (const opt of opts) {
          if (curUsed.has(opt.student.id)) continue;
          curUsed.add(opt.student.id);
          curChoice.set(faceIdx, { student: opt.student, rawDist: opt.rawDist });
          dfs(pos + 1, count + 1, totalUtil + opt.utility);
          curChoice.delete(faceIdx);
          curUsed.delete(opt.student.id);
        }
        // Cho phép bỏ qua khuôn mặt này chưa gán nếu phương án đó giúp tổng ghép đôi toàn cục tốt hơn
        dfs(pos + 1, count, totalUtil);
      };

      dfs(0, 0, 0);
      for (const [faceIdx, chosen] of bestChoice.entries()) {
        results[faceIdx].student = chosen.student;
        results[faceIdx].identitySource = 'face';
        results[faceIdx].confidenceDist = chosen.rawDist;
        assignedFaces.add(faceIdx);
        usedStudentIds.add(chosen.student.id);
      }
    } else if (remainingFaces.length > 10) {
      const flatCandidates: {
        faceIdx: number;
        student: StudentProfile;
        rawDist: number;
        utility: number;
      }[] = [];
      for (const faceIdx of remainingFaces) {
        for (const opt of faceOptions.get(faceIdx) || []) {
          flatCandidates.push({ faceIdx, ...opt });
        }
      }
      flatCandidates.sort((a, b) => b.utility - a.utility);
      for (const c of flatCandidates) {
        if (assignedFaces.has(c.faceIdx) || usedStudentIds.has(c.student.id)) continue;
        results[c.faceIdx].student = c.student;
        results[c.faceIdx].identitySource = 'face';
        results[c.faceIdx].confidenceDist = c.rawDist;
        assignedFaces.add(c.faceIdx);
        usedStudentIds.add(c.student.id);
      }
    }

    // Mục 4.3: Duy trì khóa danh tính theo thời gian khi học sinh quay đầu nhẹ / chớp mắt / bị che khuất thoáng qua
    for (let i = 0; i < faces.length; i++) {
      if (assignedFaces.has(i)) continue;
      const prevTrack = trackById.get(faceTrackIds[i]);
      if (!prevTrack || !prevTrack.studentId || prevTrack.lockStreak < 2) continue;
      if (usedStudentIds.has(prevTrack.studentId)) continue;

      const st = students.find((s) => s.id === prevTrack.studentId);
      if (!st) continue;

      const sig = sigs[i];
      const spDist = Math.hypot(prevTrack.cx - bounds[i].cx, prevTrack.cy - bounds[i].cy);
      const sigDist = sig && st.faceSignatures.length ? studentDistanceToSig(sig, st) : 0.14;
      const maxJump = Math.max(0.10, prevTrack.size * 1.15);

      if (spDist <= maxJump && sigDist <= 0.24) {
        results[i].student = st;
        results[i].identitySource = 'face';
        results[i].confidenceDist = sigDist;
        assignedFaces.add(i);
        usedStudentIds.add(st.id);
      }
    }
  }

  return results;
}

/**
 * Kiểm tra mẫu chữ ký khuôn mặt có trùng với bất kỳ StudentProfile nào đã lưu (chặn đăng ký trùng người).
 */
export function findAnyMatchingStudent(
  sig: number[],
  students: StudentProfile[],
  threshold = 0.175
): { student: StudentProfile; dist: number } | null {
  let best: { student: StudentProfile; dist: number } | null = null;
  for (const s of students) {
    if (!s.faceSignatures.length) continue;
    const d = studentDistanceToSig(sig, s);
    if (d <= threshold && (!best || d < best.dist)) {
      best = { student: s, dist: d };
    }
  }
  return best;
}

/**
 * Kiểm tra mẫu khớp mới có mang lại sự đa dạng góc nghiêng/ánh sáng hữu ích để bồi đắp hồ sơ không (tối đa 14 mẫu).
 */
export function shouldEnrichStudentSignature(sig: number[], student: StudentProfile): boolean {
  if (!student.consent.granted) return false;
  if (student.faceSignatures.length >= 14) return false;
  if (student.faceSignatures.length === 0) return true;
  const minD = Math.min(...student.faceSignatures.map((s) => computeSignatureDistance(sig, s)));
  return minD >= 0.032 && minD <= 0.135;
}

// ============================================================================
// PHẦN 5: ĐÁNH GIÁ GIỮ TRẠNG THÁI NGÁP / NHẮM MẮT / CÚI ĐẦU / QUAY MẶT & SEI
// ============================================================================

export interface YawnTrackerState {
  openedAtMs: number | null;
  lastWideAtMs: number;
  latched: boolean;
  cooldownUntilMs: number;
  yawnCount: number;
}

export interface YawnEvaluationResult {
  yawnTriggered: boolean;
  yawnHoldMs: number;
  isYawningNow: boolean;
  jawOpenScore: number;
}

export const YAWN_HOLD_TARGET_MS = 7000; // Ngáp liên tục 7 giây = 1 lần ngáp gây mất tập trung

/**
 * Bộ phát hiện ngáp giữ trạng thái liên tục (~7s mở miệng rộng = ghi nhận 1 lần ngáp).
 */
export function evaluateYawnHold(params: {
  tracker: YawnTrackerState;
  mar: number;
  jawOpenBlendshape: number | null;
  now: number;
}): YawnEvaluationResult {
  const { tracker, mar, jawOpenBlendshape, now } = params;
  const jawOpenScore =
    jawOpenBlendshape !== null
      ? Number(jawOpenBlendshape.toFixed(3))
      : Number(Math.max(0, Math.min(1, (mar - 0.15) / 0.48)).toFixed(3));

  const isWideOpen = mar >= 0.41 || (mar >= 0.34 && jawOpenScore >= 0.44);
  const isClosed = mar < 0.29 && jawOpenScore < 0.25;

  if (now < tracker.cooldownUntilMs) {
    if (isClosed) {
      tracker.openedAtMs = null;
      tracker.latched = false;
    }
    return {
      yawnTriggered: false,
      yawnHoldMs: 0,
      isYawningNow: false,
      jawOpenScore,
    };
  }

  let yawnTriggered = false;
  let yawnHoldMs = 0;

  if (isWideOpen) {
    if (tracker.openedAtMs === null) {
      tracker.openedAtMs = now;
    }
    tracker.lastWideAtMs = now;
    yawnHoldMs = Math.min(YAWN_HOLD_TARGET_MS, Math.round(now - tracker.openedAtMs));

    if (yawnHoldMs >= YAWN_HOLD_TARGET_MS && !tracker.latched) {
      tracker.latched = true;
      tracker.yawnCount += 1;
      yawnTriggered = true;
    }
  } else if (isClosed) {
    if (tracker.latched) {
      tracker.cooldownUntilMs = now + 1800;
    }
    tracker.openedAtMs = null;
    tracker.latched = false;
    yawnHoldMs = 0;
  } else if (tracker.openedAtMs !== null) {
    if (now - tracker.lastWideAtMs > 140) {
      if (tracker.latched) {
        tracker.cooldownUntilMs = now + 1800;
      }
      tracker.openedAtMs = null;
      tracker.latched = false;
      yawnHoldMs = 0;
    } else {
      yawnHoldMs = Math.min(YAWN_HOLD_TARGET_MS, Math.round(now - tracker.openedAtMs));
    }
  }

  return {
    yawnTriggered,
    yawnHoldMs,
    isYawningNow: tracker.latched || yawnHoldMs >= 260,
    jawOpenScore,
  };
}

export interface EyeClosedTrackerState {
  closedSinceMs: number | null;
  latched: boolean;
  cooldownUntilMs: number;
}

export const EYE_CLOSED_HOLD_TARGET_MS = 120000; // Nhắm mắt liên tục 2 phút = ngủ gật

/** Theo dõi thời gian nhắm mắt liên tục để phát hiện ngủ gật */
export function evaluateEyeClosure(params: {
  tracker: EyeClosedTrackerState;
  ear: number;
  earThreshold: number;
  now: number;
}): { drowsyTriggered: boolean; closedHoldMs: number } {
  const { tracker, ear, earThreshold, now } = params;
  const isClosed = ear < earThreshold;

  if (now < tracker.cooldownUntilMs) {
    if (!isClosed) {
      tracker.closedSinceMs = null;
      tracker.latched = false;
    }
    return { drowsyTriggered: false, closedHoldMs: 0 };
  }

  let drowsyTriggered = false;
  let closedHoldMs = 0;

  if (isClosed) {
    if (tracker.closedSinceMs === null) {
      tracker.closedSinceMs = now;
    }
    closedHoldMs = Math.min(EYE_CLOSED_HOLD_TARGET_MS, Math.round(now - tracker.closedSinceMs));

    if (closedHoldMs >= EYE_CLOSED_HOLD_TARGET_MS && !tracker.latched) {
      tracker.latched = true;
      drowsyTriggered = true;
      tracker.cooldownUntilMs = now + 5000;
    }
  } else {
    tracker.closedSinceMs = null;
    tracker.latched = false;
    closedHoldMs = 0;
  }

  return { drowsyTriggered, closedHoldMs };
}

export interface HeadDownTrackerState {
  bowedSinceMs: number | null;
  lastBowedAtMs: number;
  latched: boolean;
  cooldownUntilMs: number;
}

export function evaluateHeadDown(params: {
  tracker: HeadDownTrackerState;
  pitchDeg: number;
  pitchThreshold: number;
  context: ClassContextId;
  now: number;
}): { headDownTriggered: boolean; headDownHoldMs: number; isHeadDownNow: boolean } {
  const { tracker, pitchDeg, pitchThreshold, context, now } = params;
  const isHeadDown = pitchDeg >= pitchThreshold;

  const isAllowedContext = context === 'exercise' || context === 'note_taking' || context === 'group_work';
  if (isAllowedContext) {
    tracker.bowedSinceMs = null;
    tracker.latched = false;
    return {
      headDownTriggered: false,
      headDownHoldMs: 0,
      isHeadDownNow: isHeadDown,
    };
  }

  if (now < tracker.cooldownUntilMs) {
    if (!isHeadDown && now - tracker.lastBowedAtMs > 250) {
      tracker.bowedSinceMs = null;
      tracker.latched = false;
    }
    return {
      headDownTriggered: false,
      headDownHoldMs: 0,
      isHeadDownNow: isHeadDown,
    };
  }

  let headDownTriggered = false;
  let headDownHoldMs = 0;

  if (isHeadDown) {
    if (tracker.bowedSinceMs === null) {
      tracker.bowedSinceMs = now;
    }
    tracker.lastBowedAtMs = now;
    headDownHoldMs = Math.min(HEAD_DOWN_HOLD_TARGET_MS, Math.round(now - tracker.bowedSinceMs));

    if (now - tracker.bowedSinceMs >= HEAD_DOWN_HOLD_TARGET_MS && !tracker.latched) {
      tracker.latched = true;
      headDownTriggered = true;
      tracker.cooldownUntilMs = now + 5000;
    }
  } else if (tracker.bowedSinceMs !== null) {
    if (now - tracker.lastBowedAtMs > 250) {
      tracker.bowedSinceMs = null;
      tracker.latched = false;
      headDownHoldMs = 0;
    } else {
      headDownHoldMs = Math.min(HEAD_DOWN_HOLD_TARGET_MS, Math.round(now - tracker.bowedSinceMs));
    }
  }

  return {
    headDownTriggered,
    headDownHoldMs,
    isHeadDownNow: isHeadDown,
  };
}

export const LOOK_AWAY_HOLD_TARGET_MS = 45000; // Quay mặt liên tục 45 giây = mất tập trung
export interface LookAwayTrackerState {
  turnedSinceMs: number | null;
  lastTurnedAtMs: number;
  latched: boolean;
  cooldownUntilMs: number;
}

/** Theo dõi thời gian quay mặt đi hướng khác vượt ngưỡng */
export function evaluateLookAway(params: {
  tracker: LookAwayTrackerState;
  isTurned: boolean;
  now: number;
}): { lookAwayTriggered: boolean; lookAwayHoldMs: number; isTurnedNow: boolean } {
  const { tracker, isTurned, now } = params;
  if (now < tracker.cooldownUntilMs) {
    if (!isTurned && now - tracker.lastTurnedAtMs > 250) {
      tracker.turnedSinceMs = null;
      tracker.latched = false;
    }
    return { lookAwayTriggered: false, lookAwayHoldMs: 0, isTurnedNow: isTurned };
  }

  let lookAwayTriggered = false;
  let lookAwayHoldMs = 0;

  if (isTurned) {
    if (tracker.turnedSinceMs === null) {
      tracker.turnedSinceMs = now;
    }
    tracker.lastTurnedAtMs = now;
    lookAwayHoldMs = Math.min(LOOK_AWAY_HOLD_TARGET_MS, Math.round(now - tracker.turnedSinceMs));

    if (now - tracker.turnedSinceMs >= LOOK_AWAY_HOLD_TARGET_MS && !tracker.latched) {
      tracker.latched = true;
      lookAwayTriggered = true;
      tracker.cooldownUntilMs = now + 4000;
    }
  } else if (tracker.turnedSinceMs !== null) {
    if (now - tracker.lastTurnedAtMs > 250) {
      tracker.turnedSinceMs = null;
      tracker.latched = false;
      lookAwayHoldMs = 0;
    } else {
      lookAwayHoldMs = Math.min(LOOK_AWAY_HOLD_TARGET_MS, Math.round(now - tracker.turnedSinceMs));
    }
  }

  return { lookAwayTriggered, lookAwayHoldMs, isTurnedNow: isTurned };
}

export const BLINK_CHECK_WINDOW_MS = 3000; // Cửa sổ quan sát 3 giây kiểm tra bất thường tần suất chớp mắt / PERCLOS
export interface BlinkIrregularityTrackerState {
  unusualSinceMs: number | null;
  lastUnusualAtMs: number;
  latched: boolean;
  cooldownUntilMs: number;
}

export function evaluateBlinkIrregularity(params: {
  tracker: BlinkIrregularityTrackerState;
  isIrregular: boolean;
  now: number;
}): { irregularityTriggered: boolean; irregularHoldMs: number } {
  const { tracker, isIrregular, now } = params;
  if (now < tracker.cooldownUntilMs) {
    if (!isIrregular && now - tracker.lastUnusualAtMs > 300) {
      tracker.unusualSinceMs = null;
      tracker.latched = false;
    }
    return { irregularityTriggered: false, irregularHoldMs: 0 };
  }

  let irregularityTriggered = false;
  let irregularHoldMs = 0;

  if (isIrregular) {
    if (tracker.unusualSinceMs === null) {
      tracker.unusualSinceMs = now;
    }
    tracker.lastUnusualAtMs = now;
    irregularHoldMs = Math.min(BLINK_CHECK_WINDOW_MS, Math.round(now - tracker.unusualSinceMs));

    if (now - tracker.unusualSinceMs >= BLINK_CHECK_WINDOW_MS && !tracker.latched) {
      tracker.latched = true;
      irregularityTriggered = true;
      tracker.cooldownUntilMs = now + 5000;
    }
  } else if (tracker.unusualSinceMs !== null) {
    if (now - tracker.lastUnusualAtMs > 300) {
      tracker.unusualSinceMs = null;
      tracker.latched = false;
      irregularHoldMs = 0;
    } else {
      irregularHoldMs = Math.min(BLINK_CHECK_WINDOW_MS, Math.round(now - tracker.unusualSinceMs));
    }
  }

  return { irregularityTriggered, irregularHoldMs };
}

/** Tổng hợp các chỉ số sinh trắc học, cảnh báo hành vi và tính điểm tập trung SEI cho từng khuôn mặt */
export function scoreFaceMetrics(params: {
  faceIndex: number;
  trackId: string;
  pts: LandmarkPoint[];
  frameW: number;
  student: StudentProfile | null;
  identitySource: 'face' | 'manual' | 'unknown';
  sensitivity: number;
  context: ClassContextId;
  calibrationFrames: number;
  blinkCount: number;
  bpm: number;
  perclos: number;
  brightness: number;
  sharpness: number;
  distractionStreak?: number;
  sessionDistractions?: number;
  jawOpenScore?: number;
  yawnHoldMs?: number;
  yawnCount?: number;
  yawnActive?: boolean;
  headDownHoldMs?: number;
  headDownActive?: boolean;
  lookAwayHoldMs?: number;
  lookAwayActive?: boolean;
  yawDegOverride?: number;
  pitchDegOverride?: number;
  studyObjectsInFrame?: string[];
}): LiveFaceMetrics {
  const {
    faceIndex,
    trackId,
    pts,
    frameW,
    student,
    identitySource,
    sensitivity,
    context,
    calibrationFrames,
    blinkCount,
    bpm,
    perclos,
    brightness,
    sharpness,
    distractionStreak = 0,
    sessionDistractions = 0,
    jawOpenScore = 0,
    yawnHoldMs = 0,
    yawnCount = 0,
    yawnActive = false,
    headDownHoldMs = 0,
    headDownActive = false,
    lookAwayHoldMs = 0,
    lookAwayActive = false,
    yawDegOverride,
    pitchDegOverride,
    studyObjectsInFrame = [],
  } = params;

  const earLeft = computeEar(pts, LEFT_EYE);
  const earRight = computeEar(pts, RIGHT_EYE);
  const earAvg = Number(((earLeft + earRight) / 2).toFixed(3));
  const mar = Number(computeMar(pts).toFixed(3));
  const rawPose = computeHeadPose(pts);
  const yaw = yawDegOverride !== undefined ? Number(yawDegOverride.toFixed(1)) : rawPose.yaw;
  const pitch = pitchDegOverride !== undefined ? Number(pitchDegOverride.toFixed(1)) : rawPose.pitch;
  const roll = rawPose.roll;
  const { gazeH, gazeV } = computeGaze(pts);
  const distanceCm = computeDistanceCm(pts, frameW);

  const hasStudyFocusBoost = studyObjectsInFrame.length > 0;
  const baseline = student?.habitBaseline;
  const baseThr = resolveHeadPoseThresholds({ baseline, sensitivity, context });
  const yawLimit = Number((baseThr.yawLimit * (hasStudyFocusBoost ? 1.12 : 1)).toFixed(1));
  const lookUpPitchLimit = Number((baseThr.lookUpPitchLimit * (hasStudyFocusBoost ? 1.15 : 1)).toFixed(1));
  const gazeHLimit = (baseline?.thrGazeH ?? 0.25) * 1.15 * (hasStudyFocusBoost ? 1.35 : 1);
  const earMin = (baseline?.usualEar ?? 0.27) * 0.78;

  let penalty = 0;
  let alertCode: AlertType | null = null;
  let alertMessage: string | null = null;

  const isAllowedContext = context === 'exercise' || context === 'note_taking' || context === 'group_work';
  const effectiveHeadDownActive = !isAllowedContext && (headDownActive || headDownHoldMs >= HEAD_DOWN_HOLD_TARGET_MS);
  const isTurnedAwayAngle = Math.abs(yaw) > yawLimit || pitch < -lookUpPitchLimit;

  if (yawnActive || yawnHoldMs >= YAWN_HOLD_TARGET_MS) {
    penalty += 22;
    alertCode = 'YAWN';
    alertMessage = 'Ngáp rộng (>= 7 giây) — ghi nhận 1 lần mất tập trung.';
  } else if (effectiveHeadDownActive) {
    penalty += 26;
    alertCode = 'HEAD_DOWN';
    alertMessage = `Cúi đầu quá 3 phút (>= ${baseThr.headDownPitchLimit}°) — ghi nhận 1 lần mất tập trung.`;
  } else if (lookAwayActive || lookAwayHoldMs >= LOOK_AWAY_HOLD_TARGET_MS || isTurnedAwayAngle) {
    penalty += 24;
    alertCode = 'LOOK_AWAY';
    alertMessage =
      lookAwayHoldMs >= LOOK_AWAY_HOLD_TARGET_MS || lookAwayActive
        ? `Quay mặt đi hướng khác quá 45 giây (> ${yawLimit}°) — mất tập trung.`
        : `Đầu quay lệch rõ rệt (> ${yawLimit}° / ngửa > ${lookUpPitchLimit}°).`;
  } else if (earAvg < earMin) {
    penalty += 32;
    alertCode = 'DROWSY';
    alertMessage = 'Mí mắt hạ thấp — có dấu hiệu buồn ngủ.';
  } else if (perclos > (baseline?.thrPerclos ?? 0.14)) {
    penalty += 22;
    alertCode = 'PERCLOS_HIGH';
    alertMessage = 'Tỉ lệ khép mí (PERCLOS) cao — cần nghỉ mắt.';
  } else if (Math.abs(gazeH) > gazeHLimit) {
    penalty += 14;
    alertCode = 'VISUAL_DRIFT';
    alertMessage = 'Hướng nhìn lệch khỏi màn hình/bảng.';
  }

  const studyBonus = hasStudyFocusBoost && !alertCode ? 4 : 0;
  const sei = Math.max(12, Math.min(99, Math.round(94 - penalty - Math.abs(yaw) * 0.12 + studyBonus)));
  if (!alertCode && baseline?.ready && sei < baseline.ciLow - 6) {
    alertCode = 'LOW_VS_PERSONAL';
    alertMessage = `Thấp hơn thói quen cá nhân (mốc ${baseline.meanSei}).`;
  }

  const fatigueIndex = Math.min(100, Math.round(perclos * 210 + (mar > 0.4 ? 25 : 0)));
  const qualityOk = brightness >= 45 && brightness <= 230 && sharpness >= 12;
  const qualityNote =
    brightness < 45
      ? 'Thiếu sáng (nên bật G)'
      : brightness > 230
        ? 'Cháy sáng'
        : sharpness < 12
          ? 'Ảnh hơi nhòe'
          : 'Tốt';

  return {
    faceIndex,
    trackId,
    studentId: student?.id ?? null,
    studentName: student?.name ?? `Đang quét người mới`,
    identitySource,
    calibrated: calibrationFrames >= 30,
    calibrationFrames: Math.min(30, calibrationFrames),
    calibrationTarget: 30,
    sei,
    earLeft: Number(earLeft.toFixed(3)),
    earRight: Number(earRight.toFixed(3)),
    earAvg,
    mar,
    jawOpenScore,
    yawnHoldMs,
    yawnCount,
    blinkCount,
    bpm,
    yawDeg: yaw,
    pitchDeg: pitch,
    rollDeg: roll,
    gazeH,
    gazeV,
    distanceCm,
    perclos: Number(perclos.toFixed(3)),
    fatigueIndex,
    brightness: Math.round(brightness),
    sharpness: Math.round(sharpness),
    qualityOk,
    qualityNote,
    alertCode,
    alertMessage,
    personalSeiMean: baseline?.ready ? baseline.meanSei : null,
    contextPenalty: context === 'lecture' && pitch > baseThr.headDownPitchLimit * 0.75 ? 8 : 0,
    distractionStreak,
    sessionDistractions,
    headDownHoldMs,
    lookAwayHoldMs,
  };
}

// ============================================================================
// PHẦN 6: VẼ LỚP PHỦ CANVAS (VẬT THỂ, KHUNG MẶT, LƯỚI ĐIỂM) & MÔ PHỎNG
// ============================================================================

/** Vẽ khung vật thể, nhãn phân loại ngữ cảnh, lưới điểm mốc khuôn mặt và bảng chỉ số trực tiếp lên Canvas */
export function drawFaceOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  faces: LandmarkPoint[][],
  metricsList: LiveFaceMetrics[],
  detectedObjects: LiveDetectedObject[],
  opts: {
    showBox: boolean;
    showPersonBox: boolean;
    showObjects: boolean;
    showNumbersOnFrame: boolean;
    activeFaceIdx: number;
    mirrored: boolean;
    smoothedBounds?: { minX: number; minY: number; maxX: number; maxY: number }[];
  }
): void {
  ctx.clearRect(0, 0, width, height);

  // Mục 6.1: Vẽ lớp vật thể phát hiện được (học tập = xanh ngọc, trang trí/gia dụng = xanh lơ, chưa đủ chứng cứ = chàm, gây nhiễu = hổ phách/đỏ)
  if (opts.showObjects && detectedObjects.length > 0) {
    detectedObjects.forEach((obj) => {
      const bx = obj.bbox.x * width;
      const by = obj.bbox.y * height;
      const bw = obj.bbox.width * width;
      const bh = obj.bbox.height * height;

      const isTriggered = Boolean(obj.triggeredDistraction);
      const isUncertainDevice =
        !obj.isDistractor &&
        (obj.category === 'unknown electronic device' ||
          obj.fineGrainedClass === 'UNKNOWN_ELECTRONIC_DEVICE' ||
          obj.classificationStatus === 'INSUFFICIENT_EVIDENCE');
      const isNeutralSafe =
        !obj.isDistractor &&
        !isUncertainDevice &&
        (obj.objectRole === 'decor' ||
          obj.objectRole === 'household' ||
          obj.usageStatus === 'unused_background');

      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = !obj.isDistractor
        ? isUncertainDevice
          ? 'rgba(99, 102, 241, 0.88)'
          : isNeutralSafe
            ? 'rgba(14, 165, 233, 0.86)'
            : 'rgba(16, 185, 129, 0.92)'
        : isTriggered || obj.isPhone
          ? 'rgba(225, 29, 72, 0.95)'
          : 'rgba(217, 119, 6, 0.94)';
      ctx.lineWidth = obj.isDistractor ? (isTriggered ? 3 : 2.5) : 2;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 8);
      ctx.stroke();
      ctx.restore();

      const pct = Math.round(obj.confidence * 100);
      const targetMs = obj.holdTargetMs || DISTRACTOR_OBJECT_HOLD_TARGET_MS;
      const holdSec = ((obj.holdMs || 0) / 1000).toFixed(1);
      const targetSec = (targetMs / 1000).toFixed(1);
      const zoneTag =
        obj.interactionZone === 'hand'
          ? 'Trên tay'
          : obj.interactionZone === 'face'
            ? 'Vùng mặt'
            : obj.interactionZone === 'desk'
              ? 'Trên bàn'
              : '';
      const safeTag = isUncertainDevice
        ? 'Chưa đủ chứng cứ · Không cảnh báo'
        : obj.objectRole === 'decor'
          ? 'Trang trí · An toàn'
          : obj.objectRole === 'household'
            ? 'Gia dụng · An toàn'
            : obj.usageStatus === 'unused_background'
              ? 'Nền · Chưa dùng'
              : zoneTag
                ? `Học tập · ${zoneTag}`
                : 'Học tập · Tập trung';

      const label = !obj.isDistractor
        ? `${isUncertainDevice ? '🔍' : isNeutralSafe ? '🏠' : '✓'} ${obj.labelVi} ${pct}% (${safeTag})`
        : isTriggered
          ? `⚠ ${obj.labelVi} · MẤT TẬP TRUNG (+1)`
          : obj.holdMs && obj.holdMs > 0
            ? `⚠ ${obj.labelVi}${zoneTag ? ` · ${zoneTag}` : ''} · ${holdSec}s/${targetSec}s`
            : `⚠ ${obj.labelVi} ${pct}%${zoneTag ? ` · ${zoneTag}` : ''}`;

      ctx.save();
      if (opts.mirrored) {
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
      }
      ctx.font = '600 11px "DM Sans", sans-serif';
      const tw = ctx.measureText(label).width;
      const lx = opts.mirrored
        ? Math.max(6, Math.min(width - tw - 18, width - (bx + bw)))
        : Math.max(6, Math.min(width - tw - 18, bx));
      const ly = Math.max(6, by - 22);
      ctx.fillStyle = !obj.isDistractor
        ? isUncertainDevice
          ? 'rgba(79, 70, 229, 0.90)'
          : isNeutralSafe
            ? 'rgba(2, 132, 199, 0.88)'
            : 'rgba(5, 150, 105, 0.90)'
        : isTriggered || obj.isPhone
          ? 'rgba(190, 18, 60, 0.94)'
          : 'rgba(180, 83, 9, 0.92)';
      ctx.beginPath();
      ctx.roundRect(lx, ly, tw + 12, 20, 6);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, lx + 6, ly + 14);
      ctx.restore();
    });
  }

  // Mục 6.2: Hiển thị thanh tóm tắt nhanh vật dụng học tập / đồ nền an toàn / vật mất tập trung ở góc trên phải
  const activeStudyTools = detectedObjects.filter(
    (o) =>
      !o.isDistractor &&
      o.category !== 'person' &&
      o.category !== 'unknown electronic device' &&
      o.fineGrainedClass !== 'UNKNOWN_ELECTRONIC_DEVICE' &&
      o.objectRole !== 'decor' &&
      o.objectRole !== 'household' &&
      o.usageStatus !== 'unused_background'
  );
  const activeNeutralSafe = detectedObjects.filter(
    (o) =>
      !o.isDistractor &&
      (o.objectRole === 'decor' ||
        o.objectRole === 'household' ||
        o.usageStatus === 'unused_background')
  );
  const activeDistractors = detectedObjects.filter((o) => o.isDistractor);
  if ((activeStudyTools.length > 0 || activeNeutralSafe.length > 0) && activeDistractors.length === 0) {
    const studyNames = Array.from(new Set(activeStudyTools.map((s) => s.labelVi)))
      .slice(0, 3)
      .join(', ');
    const neutralNames = Array.from(new Set(activeNeutralSafe.map((s) => s.labelVi)))
      .slice(0, 2)
      .join(', ');
    const safeLabel =
      activeStudyTools.length > 0
        ? `✓ Học tập · Tập trung (${studyNames})`
        : `🏠 Nền an toàn: ${neutralNames}`;
    ctx.save();
    if (opts.mirrored) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.font = '700 11.5px "DM Sans", sans-serif';
    const tw = Math.min(width - 28, ctx.measureText(safeLabel).width);
    const bx = Math.max(10, width - tw - 24);
    ctx.fillStyle = activeStudyTools.length > 0 ? 'rgba(5, 150, 105, 0.90)' : 'rgba(2, 132, 199, 0.88)';
    ctx.beginPath();
    ctx.roundRect(bx, 10, tw + 14, 24, 7);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(safeLabel, bx + 7, 26, tw);
    ctx.restore();
  }
  if (activeDistractors.length > 0) {
    const namesText = activeDistractors
      .slice(0, 3)
      .map((o) => {
        if (o.triggeredDistraction) return `${o.labelVi} (MẤT TẬP TRUNG)`;
        const sec = ((o.holdMs || 0) / 1000).toFixed(1);
        return `${o.labelVi} (${sec}s/2.0s)`;
      })
      .join(' · ');
    const bannerLabel = `⚠ Vật gây mất tập trung: ${namesText}`;
    ctx.save();
    if (opts.mirrored) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.font = '700 11.5px "DM Sans", sans-serif';
    const tw = Math.min(width - 28, ctx.measureText(bannerLabel).width);
    const bx = Math.max(10, width - tw - 24);
    const hasTriggered = activeDistractors.some((d) => d.triggeredDistraction);
    ctx.fillStyle = hasTriggered ? 'rgba(190, 18, 60, 0.9)' : 'rgba(180, 83, 9, 0.88)';
    ctx.beginPath();
    ctx.roundRect(bx, 10, tw + 14, 24, 7);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(bannerLabel, bx + 7, 26, tw);
    ctx.restore();
  }

  // Mục 6.3: Vẽ lưới 468 điểm mốc khuôn mặt + nhãn danh tính không chồng lấn (tối ưu cho 4–8 khuôn mặt)
  const placedLabelRects: { x: number; y: number; w: number; h: number }[] = [];
  const meshStep = faces.length >= 4 ? 3 : 2;

  faces.forEach((pts, idx) => {
    const m = metricsList[idx];
    const isMeasured = idx === opts.activeFaceIdx;

    if (pts.length >= 455) {
      const ovalPts = FACE_OVAL.slice(0, -1)
        .map((pIdx) => pts[pIdx])
        .filter((p): p is LandmarkPoint => Boolean(p));
      if (ovalPts.length >= 12) {
        const last = ovalPts[ovalPts.length - 1];
        const first = ovalPts[0];
        ctx.save();
        ctx.beginPath();
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.strokeStyle = isMeasured ? 'rgba(52, 211, 153, 0.95)' : 'rgba(99, 102, 241, 0.90)';
        ctx.lineWidth = isMeasured ? 2.5 : faces.length >= 5 ? 1.6 : 2;
        ctx.moveTo(((last.x + first.x) * 0.5) * width, ((last.y + first.y) * 0.5) * height);
        for (let i = 0; i < ovalPts.length; i += 1) {
          const curr = ovalPts[i];
          const next = ovalPts[(i + 1) % ovalPts.length];
          const midX = ((curr.x + next.x) * 0.5) * width;
          const midY = ((curr.y + next.y) * 0.5) * height;
          ctx.quadraticCurveTo(curr.x * width, curr.y * height, midX, midY);
        }
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.fillStyle = 'rgba(96, 165, 250, 0.85)';
    ctx.beginPath();
    const dotR = faces.length >= 5 ? 1.4 : 1.8;
    for (let i = 0; i < Math.min(468, pts.length); i += meshStep) {
      const x = pts[i].x * width;
      const y = pts[i].y * height;
      ctx.moveTo(x + dotR, y);
      ctx.arc(x, y, dotR, 0, Math.PI * 2);
    }
    ctx.fill();

    ctx.save();
    ctx.fillStyle = 'rgba(74, 222, 128, 1)';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = faces.length >= 5 ? 1.1 : 1.5;
    if (faces.length <= 4) {
      ctx.shadowColor = 'rgba(34, 197, 94, 0.9)';
      ctx.shadowBlur = 8;
    }
    ctx.beginPath();
    const eyeR = faces.length >= 5 ? 3.2 : 4.5;
    const mouthR = faces.length >= 5 ? 2.9 : 4;
    for (let i = 0; i < EYE_RING_INDICES.length; i++) {
      const p = pts[EYE_RING_INDICES[i]];
      if (!p) continue;
      ctx.moveTo(p.x * width + eyeR, p.y * height);
      ctx.arc(p.x * width, p.y * height, eyeR, 0, Math.PI * 2);
    }
    for (let i = 0; i < MOUTH_RING_INDICES.length; i++) {
      const p = pts[MOUTH_RING_INDICES[i]];
      if (!p) continue;
      ctx.moveTo(p.x * width + mouthR, p.y * height);
      ctx.arc(p.x * width, p.y * height, mouthR, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    const overrideB = opts.smoothedBounds?.[idx];
    let minX = overrideB?.minX ?? 1;
    let minY = overrideB?.minY ?? 1;
    let maxX = overrideB?.maxX ?? 0;
    let maxY = overrideB?.maxY ?? 0;
    if (!overrideB) {
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
    }
    const bx = minX * width;
    const by = minY * height;
    const bw = (maxX - minX) * width;
    const bh = (maxY - minY) * height;

    if (opts.showBox) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 8);
      ctx.stroke();
      ctx.restore();
    }

    if (opts.showPersonBox) {
      const px = Math.max(4, bx - bw * 0.35);
      const py = Math.max(4, by - bh * 0.15);
      const pw = Math.min(width - px - 4, bw * 1.7);
      const ph = Math.min(height - py - 4, bh * 2.1);
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.8)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(px, py, pw, ph, 10);
      ctx.stroke();
      ctx.restore();
    }

    if (m) {
      ctx.save();
      if (opts.mirrored) {
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
      }
      const yawnTag =
        m.yawnHoldMs >= 160 && m.yawnHoldMs < YAWN_HOLD_TARGET_MS
          ? ` · Ngáp ${(m.yawnHoldMs / 1000).toFixed(1)}s`
          : m.alertCode === 'YAWN'
            ? ' · NGÁP!'
            : '';
      const headDownTag =
        (m.headDownHoldMs || 0) >= 800 && (m.headDownHoldMs || 0) < HEAD_DOWN_HOLD_TARGET_MS
          ? ` · Cúi đầu ${Math.round((m.headDownHoldMs || 0) / 1000)}s/180s`
          : m.alertCode === 'HEAD_DOWN'
            ? ' · CÚI ĐẦU >3 PHÚT!'
            : '';
      const lookAwayTag =
        (m.lookAwayHoldMs || 0) >= 800 && (m.lookAwayHoldMs || 0) < LOOK_AWAY_HOLD_TARGET_MS
          ? ` · Quay mặt ${Math.round((m.lookAwayHoldMs || 0) / 1000)}s/45s`
          : '';
      const ticTag = m.ticStatus?.alertActive ? ' · CÓ DẤU HIỆU TIC' : '';
      const label = `${m.studentName} · SEI ${m.sei} (${m.distractionStreak}/5)${yawnTag}${headDownTag}${lookAwayTag}${ticTag}`;
      ctx.font = faces.length >= 5 ? '600 11px "DM Sans", sans-serif' : '600 12px "DM Sans", sans-serif';
      const tw = ctx.measureText(label).width;
      const boxW = tw + 14;
      const boxH = 22;
      const labelX = opts.mirrored
        ? Math.max(6, Math.min(width - boxW - 6, width - (bx + bw)))
        : Math.max(6, Math.min(width - boxW - 6, bx));

      // Bộ tìm vị trí nhãn không đè lên nhau cho nhiều khuôn mặt (trên trán -> dưới cằm -> lệch tầng)
      const candidateYs = [
        Math.max(6, by - 26),
        Math.min(height - boxH - 42, by + bh + 6),
        Math.max(6, by - 52),
        Math.min(height - boxH - 42, by + bh + 32),
        Math.max(6, by - 78),
      ];
      let chosenY = candidateYs[0];
      for (const cy of candidateYs) {
        const collides = placedLabelRects.some(
          (r) =>
            labelX < r.x + r.w + 4 &&
            labelX + boxW + 4 > r.x &&
            cy < r.y + r.h + 4 &&
            cy + boxH + 4 > r.y
        );
        if (!collides) {
          chosenY = cy;
          break;
        }
      }
      placedLabelRects.push({ x: labelX, y: chosenY, w: boxW, h: boxH });

      ctx.fillStyle = m.ticStatus?.alertActive
        ? 'rgba(113, 63, 18, 0.92)'
        : isMeasured
          ? 'rgba(15, 23, 42, 0.90)'
          : 'rgba(15, 23, 42, 0.80)';
      ctx.beginPath();
      ctx.roundRect(labelX, chosenY, boxW, boxH, 6);
      ctx.fill();
      ctx.fillStyle = m.ticStatus?.alertActive ? '#fde047' : m.alertCode ? '#fbbf24' : '#34d399';
      ctx.fillText(label, labelX + 7, chosenY + 15);
      ctx.restore();
    }
  });

  if (opts.showNumbersOnFrame && metricsList[opts.activeFaceIdx]) {
    const m = metricsList[opts.activeFaceIdx];
    ctx.save();
    if (opts.mirrored) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    const distractorSummary =
      activeDistractors.length > 0
        ? activeDistractors.map((d) => d.labelVi).join(', ')
        : 'Không';
    const lines = [
      `${m.studentName} (${m.distractionStreak}/5) · Ngáp: ${m.yawnCount}`,
      `SEI: ${m.sei}/100  EAR: ${m.earAvg}  MAR: ${m.mar}`,
      `Yaw: ${m.yawDeg}°  Pitch: ${m.pitchDeg}°  Dist: ${m.distanceCm}cm`,
      `BPM: ${m.bpm}  PERCLOS: ${(m.perclos * 100).toFixed(0)}%  Vật mất TT: ${distractorSummary}`,
      m.alertMessage ? `⚠ ${m.alertMessage}` : 'Trạng thái: Tập trung ổn định',
    ];
    ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
    ctx.beginPath();
    ctx.roundRect(10, 10, Math.min(width - 20, 340), lines.length * 19 + 14, 10);
    ctx.fill();
    ctx.font = '500 12px "JetBrains Mono", monospace';
    lines.forEach((line, i) => {
      ctx.fillStyle = i === 4 && m.alertMessage ? '#fbbf24' : '#f8fafc';
      ctx.fillText(line, 18, 27 + i * 19);
    });
    ctx.restore();
  }
}

/** Sinh dữ liệu lưới khuôn mặt giả lập theo thời gian thực dùng cho chế độ Demo */
export function generateSimulatedFace(
  tSec: number,
  faceIndex: number,
  _student: StudentProfile | null,
  forceHeadDown = false
): LandmarkPoint[] {
  const simLayout: { cx: number; cy: number; scale: number }[] = [
    { cx: 0.5, cy: 0.48, scale: 1.0 },
    { cx: 0.22, cy: 0.48, scale: 0.94 },
    { cx: 0.78, cy: 0.48, scale: 0.94 },
    { cx: 0.36, cy: 0.28, scale: 0.78 },
    { cx: 0.64, cy: 0.28, scale: 0.78 },
    { cx: 0.16, cy: 0.28, scale: 0.76 },
    { cx: 0.84, cy: 0.28, scale: 0.76 },
    { cx: 0.5, cy: 0.26, scale: 0.75 },
  ];
  const slot = simLayout[faceIndex % simLayout.length];
  const cx = slot.cx;
  const cy = slot.cy;
  const sc = slot.scale;
  // Tạo tỷ lệ xương mặt khác nhau cho mỗi khuôn mặt giả lập để mỗi người có đặc trưng riêng biệt
  const rx = (0.105 + (faceIndex % 4) * 0.012) * sc;
  const ry = (0.165 + (faceIndex % 2 === 0 ? 0.018 : -0.012)) * sc;
  const eyeSpread = (0.040 + (faceIndex % 4) * 0.006) * sc;
  const noseOffset = (0.007 + (faceIndex % 5) * 0.009) * sc;
  const swayX = Math.sin(tSec * 0.9 + faceIndex * 2) * 0.012;
  const swayY = Math.cos(tSec * 0.7 + faceIndex) * 0.008;
  const blink = Math.sin(tSec * 2.2 + faceIndex * 1.3) > 0.92;
  // Giả lập chu kỳ ngáp ngắn định kỳ để kiểm tra bộ đếm ngáp
  const yawnPhase = (tSec + faceIndex * 4.3) % 14;
  const yawn = yawnPhase >= 5.0 && yawnPhase <= 6.1;

  const pts: LandmarkPoint[] = new Array(478).fill(null).map(() => ({
    x: cx + swayX,
    y: cy + swayY,
    z: 0,
  }));

  FACE_OVAL.forEach((idx, i) => {
    const angle = (i / (FACE_OVAL.length - 1)) * Math.PI * 2 - Math.PI / 2;
    pts[idx] = {
      x: cx + swayX + Math.cos(angle) * rx,
      y: cy + swayY + Math.sin(angle) * ry,
      z: 0,
    };
  });

  const isForcedHeadDown = forceHeadDown && faceIndex === 0;
  pts[10] = { x: cx + swayX, y: cy + swayY - ry, z: isForcedHeadDown ? -0.095 : 0.01 };
  pts[152] = { x: cx + swayX, y: cy + swayY + ry, z: isForcedHeadDown ? 0.115 : 0.02 };
  const simLookTurn = faceIndex % 2 === 1 && Math.sin(tSec * 0.65) > 0.72;
  pts[234] = { x: cx + swayX - rx, y: cy + swayY, z: simLookTurn ? -0.015 : 0.04 };
  pts[454] = { x: cx + swayX + rx, y: cy + swayY, z: simLookTurn ? 0.095 : 0.04 };
  pts[50] = { x: cx + swayX - rx * 0.65, y: cy + swayY + 0.02, z: -0.02 };
  pts[280] = { x: cx + swayX + rx * 0.65, y: cy + swayY + 0.02, z: -0.02 };
  pts[93] = { x: cx + swayX - rx * 0.85, y: cy + swayY + 0.05, z: 0.02 };
  pts[323] = { x: cx + swayX + rx * 0.85, y: cy + swayY + 0.05, z: 0.02 };
  pts[172] = { x: cx + swayX - rx * 0.62, y: cy + swayY + 0.10, z: 0.02 };
  pts[397] = { x: cx + swayX + rx * 0.62, y: cy + swayY + 0.10, z: 0.02 };

  pts[168] = { x: cx + swayX, y: cy + swayY - 0.045, z: -0.03 };
  pts[6] = { x: cx + swayX, y: cy + swayY - 0.02, z: -0.04 };
  const headDownShift = isForcedHeadDown ? 0.125 : 0;
  pts[1] = {
    x: cx + swayX + (simLookTurn ? 0.068 : 0),
    y: cy + swayY + noseOffset + headDownShift,
    z: -0.06,
  };
  pts[2] = { x: cx + swayX, y: cy + swayY + noseOffset + 0.02, z: -0.04 };
  pts[98] = { x: cx + swayX - 0.016 - faceIndex * 0.003, y: cy + swayY + noseOffset + 0.015, z: -0.02 };
  pts[327] = { x: cx + swayX + 0.016 + faceIndex * 0.003, y: cy + swayY + noseOffset + 0.015, z: -0.02 };

  pts[70] = { x: cx + swayX - eyeSpread - 0.02, y: cy + swayY - 0.065, z: -0.01 };
  pts[300] = { x: cx + swayX + eyeSpread + 0.02, y: cy + swayY - 0.065, z: -0.01 };
  pts[105] = { x: cx + swayX - eyeSpread, y: cy + swayY - 0.072 - faceIndex * 0.005, z: -0.01 };
  pts[334] = { x: cx + swayX + eyeSpread, y: cy + swayY - 0.072 - faceIndex * 0.005, z: -0.01 };

  const eyeOpen = blink ? 0.004 : 0.016;
  const setEye = (ex: number, ey: number, ids: number[], eyeZ = -0.01) => {
    pts[ids[0]] = { x: ex - 0.022, y: ey, z: eyeZ };
    pts[ids[3]] = { x: ex + 0.022, y: ey, z: eyeZ };
    pts[ids[1]] = { x: ex - 0.007, y: ey - eyeOpen, z: eyeZ };
    pts[ids[2]] = { x: ex + 0.007, y: ey - eyeOpen, z: eyeZ };
    pts[ids[4]] = { x: ex + 0.007, y: ey + eyeOpen, z: eyeZ };
    pts[ids[5]] = { x: ex - 0.007, y: ey + eyeOpen, z: eyeZ };
  };
  setEye(cx + swayX - eyeSpread, cy + swayY - 0.035, LEFT_EYE, simLookTurn ? -0.045 : -0.01);
  setEye(cx + swayX + eyeSpread, cy + swayY - 0.035, RIGHT_EYE, simLookTurn ? 0.025 : -0.01);

  pts[159] = pts[LEFT_EYE[1]];
  pts[145] = pts[LEFT_EYE[5]];
  pts[386] = pts[RIGHT_EYE[1]];
  pts[468] = { x: cx + swayX - eyeSpread, y: cy + swayY - 0.035, z: -0.01 };

  const mouthHalf = 0.028 + faceIndex * 0.005;
  pts[61] = { x: cx + swayX - mouthHalf, y: cy + swayY + 0.085, z: -0.01 };
  pts[291] = { x: cx + swayX + mouthHalf, y: cy + swayY + 0.085, z: -0.01 };
  pts[78] = { x: cx + swayX - mouthHalf, y: cy + swayY + 0.085, z: -0.01 };
  pts[308] = { x: cx + swayX + mouthHalf, y: cy + swayY + 0.085, z: -0.01 };
  pts[13] = { x: cx + swayX, y: cy + swayY + 0.08, z: -0.01 };
  pts[14] = { x: cx + swayX, y: cy + swayY + (yawn ? 0.125 : 0.088), z: -0.01 };

  return pts;
}
