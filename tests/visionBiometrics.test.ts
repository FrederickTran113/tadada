// ============================================================================
// KIỂM THỬ SINH TRẮC HỌC KHUÔN MẶT & KHÓA DANH TÍNH 1-1
// Gồm các phần:
//   PHẦN 1: Hàm tạo bộ 478 điểm mốc khuôn mặt giả lập phục vụ kiểm thử
//   PHẦN 2: Kiểm thử làm mượt One-Euro & các ngưỡng ngáp, nhắm mắt, cúi/quay mặt
//   PHẦN 3: Kiểm thử tính góc đầu 3D Z (~35°), nâng cấp ngưỡng cũ & khóa 1-1 đa mặt
// ============================================================================

import { describe, expect, it } from 'vitest';
import {
  assignFacesOneToOne,
  computeHeadPose,
  createFaceOverlaySmootherState,
  DEFAULT_HEAD_DOWN_PITCH_DEG,
  DEFAULT_LOOK_AWAY_YAW_DEG,
  evaluateEyeClosure,
  evaluateHeadDown,
  evaluateLookAway,
  evaluateYawnHold,
  EYE_CLOSED_HOLD_TARGET_MS,
  extractFaceSignature,
  HEAD_DOWN_HOLD_TARGET_MS,
  LOOK_AWAY_HOLD_TARGET_MS,
  resolveHeadPoseThresholds,
  scoreFaceMetrics,
  smoothFacesForOverlay,
  YAWN_HOLD_TARGET_MS,
  type LandmarkPoint,
} from '../src/lib/visionEngine';
import { createNewStudent } from '../src/lib/storageClient';

// ----------------------------------------------------------------------------
// PHẦN 1: HÀM TẠO BỘ 478 ĐIỂM MỐC KHUÔN MẶT GIẢ LẬP
// ----------------------------------------------------------------------------
/** Sinh bộ 478 điểm mốc khuôn mặt chuẩn hóa theo vị trí lệch (offsetX, offsetY) và tỷ lệ kích thước */
function buildSyntheticFaceLandmarks(offsetX = 0, offsetY = 0, scale = 1): LandmarkPoint[] {
  const pts: LandmarkPoint[] = Array.from({ length: 478 }, () => ({
    x: 0.5 + offsetX,
    y: 0.5 + offsetY,
    z: 0,
  }));

  const set = (idx: number, x: number, y: number, z = 0) => {
    pts[idx] = { x: 0.5 + offsetX + x * scale, y: 0.5 + offsetY + y * scale, z };
  };

  // Thiết lập điểm mốc mắt, lông mày, mũi và viền mặt oval để đo EAR, hướng đầu, ánh nhìn & chữ ký 24 tỷ lệ
  set(33, -0.07, -0.03);
  set(133, -0.025, -0.03);
  set(160, -0.055, -0.042);
  set(158, -0.038, -0.042);
  set(153, -0.038, -0.018);
  set(144, -0.055, -0.018);
  set(159, -0.047, -0.043);
  set(145, -0.047, -0.017);

  set(362, 0.025, -0.03);
  set(263, 0.07, -0.03);
  set(385, 0.038, -0.042);
  set(387, 0.055, -0.042);
  set(373, 0.055, -0.018);
  set(380, 0.038, -0.018);
  set(468, -0.047, -0.03);

  set(70, -0.08, -0.07);
  set(105, -0.05, -0.08);
  set(300, 0.08, -0.07);
  set(334, 0.05, -0.08);
  set(168, 0, -0.035);
  set(6, 0, -0.01);
  set(1, 0, 0.02);
  set(2, 0, 0.045);
  set(98, -0.025, 0.035);
  set(327, 0.025, 0.035);
  set(10, 0, -0.14);
  set(152, 0, 0.14);
  set(234, -0.12, 0);
  set(454, 0.12, 0);
  set(50, -0.07, 0.025);
  set(280, 0.07, 0.025);
  set(93, -0.11, 0.04);
  set(323, 0.11, 0.04);
  set(172, -0.085, 0.09);
  set(397, 0.085, 0.09);
  set(61, -0.04, 0.07);
  set(291, 0.04, 0.07);
  set(78, -0.038, 0.07);
  set(308, 0.038, 0.07);
  set(13, 0, 0.065);
  set(14, 0, 0.078);

  return pts;
}

// ----------------------------------------------------------------------------
// PHẦN 2: KIỂM THỬ LÀM MƯỢT & CÁC NGƯỠNG THỜI GIAN CẢNH BÁO
// ----------------------------------------------------------------------------
describe('Kiểm thử ngưỡng sinh trắc học visionEngine & khóa danh tính 1-1', () => {
  // Mục 2.1: Bộ lọc One-Euro khử rung vi mô khi đầu đứng yên
  it('triệt tiêu rung vi mô mượt mà bằng bộ lọc One-Euro cho khung overlay', () => {
    const state = createFaceOverlaySmootherState();
    const baseFace = buildSyntheticFaceLandmarks(0, 0, 1);

    // Khung hình khởi tạo ban đầu
    const r0 = smoothFacesForOverlay({
      stateMap: state,
      faces: [baseFace],
      faceTrackIds: ['trk_1'],
      nowMs: 1000,
    });
    expect(r0.smoothedFaces).toHaveLength(1);

    // Nhiễu nhỏ (+0.0008 chuẩn hóa) phải bị hãm mạnh bởi vùng chết của bộ lọc One-Euro
    const jitterFace = baseFace.map((p) => ({ ...p, x: p.x + 0.0008, y: p.y - 0.0006 }));
    const r1 = smoothFacesForOverlay({
      stateMap: state,
      faces: [jitterFace],
      faceTrackIds: ['trk_1'],
      nowMs: 1033,
    });
    const rawShift = Math.abs(jitterFace[1].x - baseFace[1].x);
    const smoothedShift = Math.abs(r1.smoothedFaces[0][1].x - r0.smoothedFaces[0][1].x);
    expect(smoothedShift).toBeLessThan(rawShift * 0.25);
  });

  // Mục 2.2: Ngáp đủ ngưỡng 7 giây
  it('chỉ kích hoạt cảnh báo ngáp đúng tại mốc 7 giây', () => {
    const tracker = {
      openedAtMs: null,
      lastWideAtMs: 0,
      latched: false,
      cooldownUntilMs: 0,
      yawnCount: 0,
    };

    const start = evaluateYawnHold({ tracker, mar: 0.55, jawOpenBlendshape: 0.65, now: 1000 });
    expect(start.yawnTriggered).toBe(false);

    const mid = evaluateYawnHold({ tracker, mar: 0.55, jawOpenBlendshape: 0.65, now: 7500 });
    expect(mid.yawnTriggered).toBe(false);
    expect(mid.yawnHoldMs).toBe(6500);

    const trig = evaluateYawnHold({
      tracker,
      mar: 0.55,
      jawOpenBlendshape: 0.65,
      now: 1000 + YAWN_HOLD_TARGET_MS,
    });
    expect(trig.yawnTriggered).toBe(true);
    expect(tracker.yawnCount).toBe(1);
  });

  // Mục 2.3: Nhắm mắt liên tục 2 phút tính trạng thái buồn ngủ / ngủ gật
  it('kích hoạt trạng thái ngủ gật sau 2 phút nhắm mắt liên tục', () => {
    const tracker = { closedSinceMs: null, latched: false, cooldownUntilMs: 0 };
    evaluateEyeClosure({ tracker, ear: 0.14, earThreshold: 0.21, now: 5000 });
    const mid = evaluateEyeClosure({ tracker, ear: 0.14, earThreshold: 0.21, now: 65000 });
    expect(mid.drowsyTriggered).toBe(false);

    const end = evaluateEyeClosure({
      tracker,
      ear: 0.14,
      earThreshold: 0.21,
      now: 5000 + EYE_CLOSED_HOLD_TARGET_MS,
    });
    expect(end.drowsyTriggered).toBe(true);
  });

  // Mục 2.4: Cúi đầu 3 phút với ngưỡng góc >= 35° khi giảng bài và miễn trừ khi ghi chép
  it('kích hoạt cúi đầu sau 3 phút ở ngưỡng >= 35° khi giảng bài và miễn trừ khi ghi chép', () => {
    const tracker = { bowedSinceMs: null, lastBowedAtMs: 0, latched: false, cooldownUntilMs: 0 };

    // Góc 28° KHÔNG kích hoạt theo ngưỡng mới 35°
    const mildBow = evaluateHeadDown({
      tracker,
      pitchDeg: 28,
      pitchThreshold: DEFAULT_HEAD_DOWN_PITCH_DEG,
      context: 'lecture',
      now: 250000,
    });
    expect(mildBow.isHeadDownNow).toBe(false);
    expect(mildBow.headDownTriggered).toBe(false);

    // Góc 38° được miễn trừ trong ngữ cảnh tự học / ghi chép
    const exempted = evaluateHeadDown({
      tracker,
      pitchDeg: 38,
      pitchThreshold: DEFAULT_HEAD_DOWN_PITCH_DEG,
      context: 'note_taking',
      now: 260000,
    });
    expect(exempted.headDownTriggered).toBe(false);

    // Giữ cúi >= 38° liên tục 3 phút trong tiết giảng bài sẽ kích hoạt HEAD_DOWN
    evaluateHeadDown({
      tracker,
      pitchDeg: 38,
      pitchThreshold: DEFAULT_HEAD_DOWN_PITCH_DEG,
      context: 'lecture',
      now: 1000,
    });
    const trig = evaluateHeadDown({
      tracker,
      pitchDeg: 38,
      pitchThreshold: DEFAULT_HEAD_DOWN_PITCH_DEG,
      context: 'lecture',
      now: 1000 + HEAD_DOWN_HOLD_TARGET_MS,
    });
    expect(trig.headDownTriggered).toBe(true);
  });

  // Mục 2.5: Quay mặt liên tục 45 giây
  it('kích hoạt cảnh báo quay mặt đi nơi khác sau 45 giây liên tục', () => {
    const tracker = { turnedSinceMs: null, lastTurnedAtMs: 0, latched: false, cooldownUntilMs: 0 };
    evaluateLookAway({ tracker, isTurned: true, now: 2000 });
    const before = evaluateLookAway({ tracker, isTurned: true, now: 40000 });
    expect(before.lookAwayTriggered).toBe(false);

    const after = evaluateLookAway({
      tracker,
      isTurned: true,
      now: 2000 + LOOK_AWAY_HOLD_TARGET_MS,
    });
    expect(after.lookAwayTriggered).toBe(true);
  });

  // --------------------------------------------------------------------------
  // PHẦN 3: KIỂM THỬ TÍNH GÓC ĐẦU 3D, NÂNG NGƯỠNG CŨ & KHÓA 1-1 ĐA MẶT
  // --------------------------------------------------------------------------

  // Mục 3.1: Độ chính xác thuật toán tính Yaw/Pitch từ 3D Z và tỷ lệ mũi-mắt-cằm
  it('tính chính xác góc cúi và quay đầu bằng 3D Z + tỷ lệ mũi-mắt-cằm qua các tư thế', () => {
    const neutral = buildSyntheticFaceLandmarks();
    const neutralPose = computeHeadPose(neutral);
    expect(Math.abs(neutralPose.yaw)).toBeLessThan(5);
    expect(Math.abs(neutralPose.pitch)).toBeLessThan(8);

    // Tư thế cúi đầu rõ rệt (~40°+)
    const bowed = buildSyntheticFaceLandmarks();
    bowed[1] = { ...bowed[1], y: bowed[1].y + 0.085, z: -0.05 };
    bowed[10] = { ...bowed[10], z: -0.11 };
    bowed[152] = { ...bowed[152], z: 0.14 };
    const bowPose = computeHeadPose(bowed);
    expect(bowPose.pitch).toBeGreaterThanOrEqual(DEFAULT_HEAD_DOWN_PITCH_DEG);

    // Tư thế quay mặt sang phải rõ rệt (~40°+)
    const turnRight = buildSyntheticFaceLandmarks();
    turnRight[1] = { ...turnRight[1], x: turnRight[1].x + 0.072, z: -0.04 };
    turnRight[33] = { ...turnRight[33], z: -0.065 };
    turnRight[263] = { ...turnRight[263], z: 0.065 };
    turnRight[234] = { ...turnRight[234], z: -0.09 };
    turnRight[454] = { ...turnRight[454], z: 0.09 };
    const rightPose = computeHeadPose(turnRight);
    expect(rightPose.yaw).toBeGreaterThanOrEqual(DEFAULT_LOOK_AWAY_YAW_DEG);

    // Tư thế quay mặt sang trái đối xứng
    const turnLeft = buildSyntheticFaceLandmarks();
    turnLeft[1] = { ...turnLeft[1], x: turnLeft[1].x - 0.072, z: -0.04 };
    turnLeft[33] = { ...turnLeft[33], z: 0.065 };
    turnLeft[263] = { ...turnLeft[263], z: -0.065 };
    turnLeft[234] = { ...turnLeft[234], z: 0.09 };
    turnLeft[454] = { ...turnLeft[454], z: -0.09 };
    const leftPose = computeHeadPose(turnLeft);
    expect(leftPose.yaw).toBeLessThanOrEqual(-DEFAULT_LOOK_AWAY_YAW_DEG);
  });

  // Mục 3.2: Nâng cấp baseline cũ (~24°/19°) lên tối thiểu 35° để tránh báo nhầm
  it('nâng cấp ngưỡng cũ ~24°/19° lên >=35° và không báo nhầm LOOK_AWAY ở góc 24°', () => {
    const legacyStudent = createNewStudent('Trần Thị B', { id: 'HS_B' });
    legacyStudent.habitBaseline.thrLookYaw = 24;
    legacyStudent.habitBaseline.thrLookPitch = 19;

    const resolved = resolveHeadPoseThresholds({
      baseline: legacyStudent.habitBaseline,
      sensitivity: 1,
      context: 'lecture',
    });
    expect(resolved.yawLimit).toBeGreaterThanOrEqual(35);
    expect(resolved.headDownPitchLimit).toBeGreaterThanOrEqual(35);

    const pts = buildSyntheticFaceLandmarks();
    const mildTurnMetrics = scoreFaceMetrics({
      faceIndex: 0,
      trackId: 'trk_test',
      pts,
      frameW: 640,
      student: legacyStudent,
      identitySource: 'face',
      sensitivity: 1,
      context: 'lecture',
      calibrationFrames: 30,
      blinkCount: 2,
      bpm: 16,
      perclos: 0.04,
      brightness: 130,
      sharpness: 32,
      yawDegOverride: 24,
      pitchDegOverride: 26,
    });
    expect(mildTurnMetrics.alertCode).toBeNull();

    const clearTurnMetrics = scoreFaceMetrics({
      faceIndex: 0,
      trackId: 'trk_test',
      pts,
      frameW: 640,
      student: legacyStudent,
      identitySource: 'face',
      sensitivity: 1,
      context: 'lecture',
      calibrationFrames: 30,
      blinkCount: 2,
      bpm: 16,
      perclos: 0.04,
      brightness: 130,
      sharpness: 32,
      yawDegOverride: 40,
      pitchDegOverride: 10,
    });
    expect(clearTurnMetrics.alertCode).toBe('LOOK_AWAY');
  });

  // Mục 3.3: Khóa 1-1 chống gán trùng hồ sơ giữa hai khuôn mặt
  it('ép buộc gán 1-1 để hai khuôn mặt không bao giờ dùng chung một hồ sơ', () => {
    const faceA = buildSyntheticFaceLandmarks(-0.18, 0, 1);
    const faceB = buildSyntheticFaceLandmarks(0.18, 0, 1);
    const sigA = extractFaceSignature(faceA)!;
    expect(sigA).not.toBeNull();

    const studentA = createNewStudent('Nguyễn Văn A', { id: 'HS_A', faceSignatures: [sigA] });
    const assigned = assignFacesOneToOne({
      faces: [faceA, faceB],
      faceTrackIds: ['t1', 't2'],
      bounds: [
        { cx: 0.32, cy: 0.5, size: 0.24 },
        { cx: 0.68, cy: 0.5, size: 0.24 },
      ],
      sigs: [sigA, sigA],
      students: [studentA],
    });

    const mappedIds = assigned.map((r) => r.student?.id).filter(Boolean);
    expect(mappedIds).toHaveLength(1);
  });

  // Mục 3.4: Giữ ổn định danh tính 1-1 cho 6 khuôn mặt đồng thời kể cả khi thứ tự mảng đảo lộn
  it('giữ vững danh tính 1-1 cho 6 khuôn mặt đồng thời ngay cả khi thứ tự landmark đảo ngược', () => {
    const offsets = [
      { x: -0.30, y: -0.15 },
      { x: -0.10, y: -0.15 },
      { x: 0.10, y: -0.15 },
      { x: 0.30, y: -0.15 },
      { x: -0.20, y: 0.18 },
      { x: 0.20, y: 0.18 },
    ];
    const syntheticFaces = offsets.map((o, i) => {
      const f = buildSyntheticFaceLandmarks(o.x, o.y, 0.72 + i * 0.03);
      // Tạo sai khác nhẹ về bề rộng quai hàm để phân biệt từng cá nhân
      f[234] = { ...f[234], x: f[234].x - i * 0.004 };
      f[454] = { ...f[454], x: f[454].x + i * 0.004 };
      return f;
    });

    const sigs = syntheticFaces.map((f) => extractFaceSignature(f)!);
    const students = syntheticFaces.map((_, i) =>
      createNewStudent(`HS_${i + 1}`, { id: `S_${i + 1}`, faceSignatures: [sigs[i]] })
    );

    // Đảo ngược thứ tự mảng kết quả giống như biến động thực tế từ MediaPipe
    const revFaces = [...syntheticFaces].reverse();
    const revOffsets = [...offsets].reverse();
    const revSigs = [...sigs].reverse();
    const revTracks = revFaces.map((_, i) => `trk_rev_${i}`);
    const revBounds = revOffsets.map((o) => ({ cx: 0.5 + o.x, cy: 0.5 + o.y, size: 0.18 }));

    const assigned = assignFacesOneToOne({
      faces: revFaces,
      faceTrackIds: revTracks,
      bounds: revBounds,
      sigs: revSigs,
      students,
    });

    const mappedIds = assigned.map((a) => a.student?.id);
    expect(mappedIds).toEqual(['S_6', 'S_5', 'S_4', 'S_3', 'S_2', 'S_1']);
  });
});

