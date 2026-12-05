import type {
  AlertType,
  ClassContextId,
  LiveDetectedObject,
  LiveFaceMetrics,
  StudentProfile,
} from '../types';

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
export const HEAD_DOWN_HOLD_TARGET_MS = 180000; // 3 minutes continuous head down during lecture/qa = distraction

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

export function computeEar(pts: LandmarkPoint[], indices: number[]): number {
  if (pts.length < 400) return 0.28;
  const [p1, p2, p3, p4, p5, p6] = indices.map((i) => pts[i]);
  const v1 = dist(p2, p6);
  const v2 = dist(p3, p5);
  const h = dist(p1, p4) || 1e-4;
  return (v1 + v2) / (2 * h);
}

export function computeMar(pts: LandmarkPoint[]): number {
  if (pts.length < 400) return 0.14;
  const top = pts[13];
  const bottom = pts[14];
  const left = pts[78];
  const right = pts[308];
  const h = dist(left, right) || 1e-4;
  return dist(top, bottom) / h;
}

export function computeHeadPose(pts: LandmarkPoint[]): { yaw: number; pitch: number; roll: number } {
  if (pts.length < 460) return { yaw: 0, pitch: 0, roll: 0 };
  const nose = pts[1];
  const leftCheek = pts[234];
  const rightCheek = pts[454];
  const forehead = pts[10];
  const chin = pts[152];
  const leftEye = pts[33];
  const rightEye = pts[263];

  const faceMidX = (leftCheek.x + rightCheek.x) / 2;
  const faceW = Math.abs(rightCheek.x - leftCheek.x) || 0.2;
  const yaw = ((nose.x - faceMidX) / (faceW * 0.5)) * 42;

  const faceMidY = (forehead.y + chin.y) / 2;
  const faceH = Math.abs(chin.y - forehead.y) || 0.25;
  const pitch = ((nose.y - faceMidY) / (faceH * 0.5) - 0.08) * 38;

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
 * Expression-invariant 24-ratio 3D structural facial signature (avoids blink/mouth noise).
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
 * Assign persistent spatial Track IDs across frames so MediaPipe array reordering
 * never swaps identities, manual overrides, or per-person counters.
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

  const activePrev = prevTracks.filter((t) => now - t.lastSeenAt < 3200);
  const pairs: { faceIdx: number; trackIdx: number; cost: number }[] = [];

  for (let i = 0; i < faces.length; i++) {
    const b = bounds[i];
    const sig = sigs[i];
    for (let j = 0; j < activePrev.length; j++) {
      const tr = activePrev[j];
      const spDist = Math.hypot(tr.cx - b.cx, tr.cy - b.cy);
      const sizeRatio = Math.abs(tr.size - b.size) / Math.max(tr.size, b.size, 0.05);
      const sigDist = sig && tr.lastSig ? computeSignatureDistance(sig, tr.lastSig) : 0.1;
      if (spDist <= 0.19 && sizeRatio <= 0.65 && sigDist <= 0.24) {
        const cost = spDist * 1.4 + sigDist * 0.45 + sizeRatio * 0.15;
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
 * Strict 1-to-1 global assignment between detected faces and stored StudentProfiles.
 * Guarantees two faces in the same frame NEVER map to the same profile and never swap/duplicate.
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

  // 1. Explicit manual track pinning (1-to-1)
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
    // 2. Global pairwise best-match assignment without replacement (track inertia bonus prevents flicker)
    const candidates: {
      faceIdx: number;
      student: StudentProfile;
      rawDist: number;
      adjScore: number;
    }[] = [];

    for (let i = 0; i < faces.length; i++) {
      if (assignedFaces.has(i)) continue;
      const sig = sigs[i];
      if (!sig) continue;
      const prevTrack = trackById.get(faceTrackIds[i]);

      for (const s of students) {
        if (usedStudentIds.has(s.id)) continue;
        const rawDist = studentDistanceToSig(sig, s);
        if (!Number.isFinite(rawDist)) continue;

        const isLockedSame = prevTrack?.studentId === s.id;
        const inertiaBonus = isLockedSame ? Math.min(0.042, 0.016 + (prevTrack.lockStreak || 0) * 0.004) : 0;
        const adjScore = rawDist - inertiaBonus;

        // Allow slightly wider threshold if already locked onto this exact spatial track
        const maxAcceptable = isLockedSame ? 0.195 : 0.155;
        if (rawDist <= maxAcceptable) {
          candidates.push({ faceIdx: i, student: s, rawDist, adjScore });
        }
      }
    }

    candidates.sort((a, b) => a.adjScore - b.adjScore);

    for (const c of candidates) {
      if (assignedFaces.has(c.faceIdx) || usedStudentIds.has(c.student.id)) continue;
      results[c.faceIdx].student = c.student;
      results[c.faceIdx].identitySource = 'face';
      results[c.faceIdx].confidenceDist = c.rawDist;
      assignedFaces.add(c.faceIdx);
      usedStudentIds.add(c.student.id);
    }

    // 3. Strong temporal track lock continuity during brief head turns / blink / partial occlusion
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

      if (spDist <= 0.11 && sigDist <= 0.24) {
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
 * Checks if a face signature matches ANY existing StudentProfile (used to block duplicate registration).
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
 * Checks whether a confirmed match adds meaningful angular/lighting diversity to enrich a profile (max 14).
 */
export function shouldEnrichStudentSignature(sig: number[], student: StudentProfile): boolean {
  if (!student.consent.granted) return false;
  if (student.faceSignatures.length >= 14) return false;
  if (student.faceSignatures.length === 0) return true;
  const minD = Math.min(...student.faceSignatures.map((s) => computeSignatureDistance(sig, s)));
  return minD >= 0.032 && minD <= 0.135;
}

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

export const YAWN_HOLD_TARGET_MS = 7000; // 7 seconds continuous wide mouth open = yawn

/**
 * High-sensitivity yawn detector (~7s continuous wide mouth open = 1 discrete yawn distraction).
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

export const EYE_CLOSED_HOLD_TARGET_MS = 120000; // 2 minutes continuous eye closure = sleeping status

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

export const LOOK_AWAY_HOLD_TARGET_MS = 45000; // 45 seconds continuous head turn = look away distraction
export interface LookAwayTrackerState {
  turnedSinceMs: number | null;
  lastTurnedAtMs: number;
  latched: boolean;
  cooldownUntilMs: number;
}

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

export const BLINK_CHECK_WINDOW_MS = 3000; // 3 seconds observation window for blink frequency / PERCLOS irregularity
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
    studyObjectsInFrame = [],
  } = params;

  const earLeft = computeEar(pts, LEFT_EYE);
  const earRight = computeEar(pts, RIGHT_EYE);
  const earAvg = Number(((earLeft + earRight) / 2).toFixed(3));
  const mar = Number(computeMar(pts).toFixed(3));
  const { yaw, pitch, roll } = computeHeadPose(pts);
  const { gazeH, gazeV } = computeGaze(pts);
  const distanceCm = computeDistanceCm(pts, frameW);

  const hasStudyFocusBoost = studyObjectsInFrame.length > 0;
  const sensMult = [1.05, 0.84, 0.68, 0.54][sensitivity] ?? 0.84;
  const baseline = student?.habitBaseline;
  const yawLimit =
    (baseline?.thrLookYaw ?? 22) *
    (context === 'group_work' ? 1.55 : 1) *
    (hasStudyFocusBoost ? 1.2 : 1) *
    sensMult;
  const pitchLimit =
    (baseline?.thrLookPitch ?? 18) *
    (context === 'note_taking' ? 1.4 : 1) *
    (hasStudyFocusBoost ? 1.35 : 1) *
    sensMult;
  const gazeHLimit = (baseline?.thrGazeH ?? 0.25) * 1.15 * (hasStudyFocusBoost ? 1.35 : 1);
  const earMin = (baseline?.usualEar ?? 0.27) * 0.78;

  let penalty = 0;
  let alertCode: AlertType | null = null;
  let alertMessage: string | null = null;

  const isAllowedContext = context === 'exercise' || context === 'note_taking' || context === 'group_work';
  const effectiveHeadDownActive = !isAllowedContext && (headDownActive || headDownHoldMs >= HEAD_DOWN_HOLD_TARGET_MS);

  if (yawnActive || yawnHoldMs >= YAWN_HOLD_TARGET_MS) {
    penalty += 22;
    alertCode = 'YAWN';
    alertMessage = 'Ngáp rộng (>= 0.5s) — ghi nhận 1 lần mất tập trung.';
  } else if (effectiveHeadDownActive) {
    penalty += 26;
    alertCode = 'HEAD_DOWN';
    alertMessage = 'Cúi đầu quá 3 phút (khi giảng bài/hỏi đáp) — ghi nhận 1 lần mất tập trung.';
  } else if (earAvg < earMin) {
    penalty += 32;
    alertCode = 'DROWSY';
    alertMessage = 'Mí mắt hạ thấp — có dấu hiệu buồn ngủ.';
  } else if (perclos > (baseline?.thrPerclos ?? 0.14)) {
    penalty += 22;
    alertCode = 'PERCLOS_HIGH';
    alertMessage = 'Tỉ lệ khép mí (PERCLOS) cao — cần nghỉ mắt.';
  } else if (Math.abs(yaw) > yawLimit || pitch < -pitchLimit * 0.9) {
    penalty += 24;
    alertCode = 'LOOK_AWAY';
    alertMessage = 'Đầu quay lệch khỏi vùng học tập.';
  } else if (Math.abs(gazeH) > gazeHLimit) {
    penalty += 14;
    alertCode = 'VISUAL_DRIFT';
    alertMessage = 'Hướng nhìn lệch khỏi màn hình/bảng.';
  }

  const studyBonus = hasStudyFocusBoost && !alertCode ? 4 : 0;
  const sei = Math.max(12, Math.min(99, Math.round(94 - penalty - Math.abs(yaw) * 0.18 + studyBonus)));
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
    contextPenalty: context === 'lecture' && Math.abs(pitch) > 22 ? 8 : 0,
    distractionStreak,
    sessionDistractions,
    headDownHoldMs,
  };
}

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
  }
): void {
  ctx.clearRect(0, 0, width, height);

  // 1. Draw YOLO / Hybrid detected objects layer (study = emerald, decor/household/unused = slate-cyan, distractor = amber/rose)
  if (opts.showObjects && detectedObjects.length > 0) {
    detectedObjects.forEach((obj) => {
      const bx = obj.bbox.x * width;
      const by = obj.bbox.y * height;
      const bw = obj.bbox.width * width;
      const bh = obj.bbox.height * height;

      const isTriggered = Boolean(obj.triggeredDistraction);
      const isNeutralSafe =
        !obj.isDistractor &&
        (obj.objectRole === 'decor' ||
          obj.objectRole === 'household' ||
          obj.usageStatus === 'unused_background');

      ctx.strokeStyle = !obj.isDistractor
        ? isNeutralSafe
          ? 'rgba(14, 165, 233, 0.86)'
          : 'rgba(16, 185, 129, 0.92)'
        : isTriggered || obj.isPhone
          ? 'rgba(225, 29, 72, 0.95)'
          : 'rgba(217, 119, 6, 0.94)';
      ctx.lineWidth = obj.isDistractor ? (isTriggered ? 3 : 2.5) : 2;
      ctx.strokeRect(bx, by, bw, bh);

      const pct = Math.round(obj.confidence * 100);
      const targetMs = obj.holdTargetMs || DISTRACTOR_OBJECT_HOLD_TARGET_MS;
      const holdSec = ((obj.holdMs || 0) / 1000).toFixed(1);
      const targetSec = (targetMs / 1000).toFixed(1);
      const safeTag =
        obj.objectRole === 'decor'
          ? 'Trang trí · An toàn'
          : obj.objectRole === 'household'
            ? 'Gia dụng · An toàn'
            : obj.usageStatus === 'unused_background'
              ? 'Nền · Chưa dùng'
              : 'Học tập · Tập trung';

      const label = !obj.isDistractor
        ? `${isNeutralSafe ? '🏠' : '✓'} ${obj.labelVi} ${pct}% (${safeTag})`
        : isTriggered
          ? `⚠ ${obj.labelVi} · MẤT TẬP TRUNG (+1)`
          : obj.holdMs && obj.holdMs > 0
            ? `⚠ ${obj.labelVi} · ${holdSec}s/${targetSec}s`
            : `⚠ ${obj.labelVi} ${pct}%`;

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
        ? isNeutralSafe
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

  // Show active safe study items vs decor/household vs active distractor object name(s) directly on screen
  const activeStudyTools = detectedObjects.filter(
    (o) =>
      !o.isDistractor &&
      o.category !== 'person' &&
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

  // 2. Draw Face Landmarks + strict 1-to-1 identity badges
  faces.forEach((pts, idx) => {
    const m = metricsList[idx];
    const isMeasured = idx === opts.activeFaceIdx;

    if (pts.length >= 455) {
      ctx.beginPath();
      ctx.strokeStyle = isMeasured ? 'rgba(52, 211, 153, 0.95)' : 'rgba(99, 102, 241, 0.90)';
      ctx.lineWidth = isMeasured ? 2.5 : 2;
      FACE_OVAL.forEach((pIdx, step) => {
        const p = pts[pIdx];
        if (!p) return;
        const x = p.x * width;
        const y = p.y * height;
        if (step === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(96, 165, 250, 0.85)';
    ctx.beginPath();
    for (let i = 0; i < Math.min(468, pts.length); i += 2) {
      const x = pts[i].x * width;
      const y = pts[i].y * height;
      ctx.moveTo(x + 1.8, y);
      ctx.arc(x, y, 1.8, 0, Math.PI * 2);
    }
    ctx.fill();

    ctx.save();
    ctx.fillStyle = 'rgba(74, 222, 128, 1)';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.shadowColor = 'rgba(34, 197, 94, 0.9)';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    for (let i = 0; i < EYE_RING_INDICES.length; i++) {
      const p = pts[EYE_RING_INDICES[i]];
      if (!p) continue;
      ctx.moveTo(p.x * width + 4.5, p.y * height);
      ctx.arc(p.x * width, p.y * height, 4.5, 0, Math.PI * 2);
    }
    for (let i = 0; i < MOUTH_RING_INDICES.length; i++) {
      const p = pts[MOUTH_RING_INDICES[i]];
      if (!p) continue;
      ctx.moveTo(p.x * width + 4, p.y * height);
      ctx.arc(p.x * width, p.y * height, 4, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.stroke();
    ctx.restore();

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
    const bx = minX * width;
    const by = minY * height;
    const bw = (maxX - minX) * width;
    const bh = (maxY - minY) * height;

    if (opts.showBox) {
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.9)';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx, by, bw, bh);
    }

    if (opts.showPersonBox) {
      const px = Math.max(4, bx - bw * 0.35);
      const py = Math.max(4, by - bh * 0.15);
      const pw = Math.min(width - px - 4, bw * 1.7);
      const ph = Math.min(height - py - 4, bh * 2.1);
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.8)';
      ctx.lineWidth = 2;
      ctx.strokeRect(px, py, pw, ph);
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
      const label = `${m.studentName} · SEI ${m.sei} (${m.distractionStreak}/5)${yawnTag}${headDownTag}`;
      ctx.font = '600 12px "DM Sans", sans-serif';
      const tw = ctx.measureText(label).width;
      const labelX = opts.mirrored
        ? Math.max(6, Math.min(width - tw - 20, width - (bx + bw)))
        : Math.max(6, Math.min(width - tw - 20, bx));
      const labelY = Math.max(6, by - 26);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
      ctx.beginPath();
      ctx.roundRect(labelX, labelY, tw + 14, 22, 6);
      ctx.fill();
      ctx.fillStyle = m.alertCode ? '#fbbf24' : '#34d399';
      ctx.fillText(label, labelX + 7, labelY + 15);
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

export function generateSimulatedFace(
  tSec: number,
  faceIndex: number,
  _student: StudentProfile | null,
  forceHeadDown = false
): LandmarkPoint[] {
  const cx = faceIndex === 0 ? 0.5 : faceIndex === 1 ? 0.24 : 0.76;
  const cy = 0.48;
  // Distinct facial bone proportions per simulated face so each has a unique embedding
  const rx = 0.115 + faceIndex * 0.018;
  const ry = 0.175 + (faceIndex % 2 === 0 ? 0.022 : -0.014);
  const eyeSpread = 0.042 + faceIndex * 0.008;
  const noseOffset = 0.008 + faceIndex * 0.012;
  const swayX = Math.sin(tSec * 0.9 + faceIndex * 2) * 0.012;
  const swayY = Math.cos(tSec * 0.7 + faceIndex) * 0.008;
  const blink = Math.sin(tSec * 2.2 + faceIndex * 1.3) > 0.92;
  // Simulate an occasional ~1.1s yawn cycle to test the 0.6s yawn threshold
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

  pts[10] = { x: cx + swayX, y: cy + swayY - ry, z: 0.01 };
  pts[152] = { x: cx + swayX, y: cy + swayY + ry, z: 0.02 };
  pts[234] = { x: cx + swayX - rx, y: cy + swayY, z: 0.04 };
  pts[454] = { x: cx + swayX + rx, y: cy + swayY, z: 0.04 };
  pts[50] = { x: cx + swayX - rx * 0.65, y: cy + swayY + 0.02, z: -0.02 };
  pts[280] = { x: cx + swayX + rx * 0.65, y: cy + swayY + 0.02, z: -0.02 };
  pts[93] = { x: cx + swayX - rx * 0.85, y: cy + swayY + 0.05, z: 0.02 };
  pts[323] = { x: cx + swayX + rx * 0.85, y: cy + swayY + 0.05, z: 0.02 };
  pts[172] = { x: cx + swayX - rx * 0.62, y: cy + swayY + 0.10, z: 0.02 };
  pts[397] = { x: cx + swayX + rx * 0.62, y: cy + swayY + 0.10, z: 0.02 };

  pts[168] = { x: cx + swayX, y: cy + swayY - 0.045, z: -0.03 };
  pts[6] = { x: cx + swayX, y: cy + swayY - 0.02, z: -0.04 };
  const headDownShift = forceHeadDown && faceIndex === 0 ? 0.105 : 0;
  pts[1] = {
    x: cx + swayX + (faceIndex % 2 === 1 && Math.sin(tSec * 0.65) > 0.72 ? 0.055 : 0),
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
  const setEye = (ex: number, ey: number, ids: number[]) => {
    pts[ids[0]] = { x: ex - 0.022, y: ey, z: -0.01 };
    pts[ids[3]] = { x: ex + 0.022, y: ey, z: -0.01 };
    pts[ids[1]] = { x: ex - 0.007, y: ey - eyeOpen, z: -0.01 };
    pts[ids[2]] = { x: ex + 0.007, y: ey - eyeOpen, z: -0.01 };
    pts[ids[4]] = { x: ex + 0.007, y: ey + eyeOpen, z: -0.01 };
    pts[ids[5]] = { x: ex - 0.007, y: ey + eyeOpen, z: -0.01 };
  };
  setEye(cx + swayX - eyeSpread, cy + swayY - 0.035, LEFT_EYE);
  setEye(cx + swayX + eyeSpread, cy + swayY - 0.035, RIGHT_EYE);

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
