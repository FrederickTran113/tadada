// ============================================================================
// KIỂM THỬ NHẬN DIỆN 9 DẤU HIỆU BỆNH TIC Ở KHUÔN MẶT & CỬA SỔ 4–5 PHÚT
// Gồm các phần:
//   PHẦN 1: Hàm dựng ảnh chụp Blendshape chuẩn & bơm xung cử động ngắn
//   PHẦN 2: Kiểm thử từng dấu hiệu trong 9 biểu hiện khuôn mặt từ tài liệu
//   PHẦN 3: Kiểm thử chống báo giả (chớp mắt đơn lẻ, ngáp dài, mắt híp tự nhiên)
//   PHẦN 4: Kiểm thử cửa sổ 4 đến 5 phút kích hoạt thông báo màu vàng
// ============================================================================

import { describe, expect, it } from 'vitest';
import {
  TIC_OBSERVATION_MIN_MS,
  createTicTracker,
  evaluateFacialTicFrame,
  extractFacialBlendshapeSnapshot,
  type FacialBlendshapeSnapshot,
  type TicTrackerState,
} from '../src/lib/ticDetector';
import { generateSimulatedFace } from '../src/lib/visionEngine';
import {
  TIC_EMERGENCY_CALL_E164,
  TIC_EMERGENCY_CALL_NUMBER,
  buildSmsActionUri,
  buildTelActionUri,
  buildTicSmsBody,
  escapeXmlText,
  extractDialablePhone,
  normalizePhoneToE164,
} from '../src/lib/ticPhoneUtils';

// ----------------------------------------------------------------------------
// PHẦN 1: HÀM DỰNG BLENDSHAPE & BƠM XUNG CỬ ĐỘNG NGẮN
// ----------------------------------------------------------------------------

function zeroBlendshapes(overrides: Partial<FacialBlendshapeSnapshot> = {}): FacialBlendshapeSnapshot {
  const base = extractFacialBlendshapeSnapshot([{ categoryName: 'jawOpen', score: 0 }])!;
  return { ...base, ...overrides };
}

function stepBurst(
  tracker: TicTrackerState,
  tStart: number,
  spikeOverrides: Partial<FacialBlendshapeSnapshot>,
  restOverrides: Partial<FacialBlendshapeSnapshot> = {},
  extraOpts: {
    gazeH?: number;
    gazeV?: number;
    isSustainedYawning?: boolean;
    isSustainedEyeClosed?: boolean;
  } = {}
) {
  const pts = generateSimulatedFace(tStart / 1000, 0, null, false);
  // Khung hình nghỉ ban đầu
  evaluateFacialTicFrame({
    tracker,
    pts,
    blendshapes: zeroBlendshapes(restOverrides),
    earAvg: 0.28,
    mar: 0.14,
    gazeH: 0,
    gazeV: 0,
    now: tStart,
  });
  // Khung hình bùng phát cử động (~200ms)
  evaluateFacialTicFrame({
    tracker,
    pts,
    blendshapes: zeroBlendshapes({ ...restOverrides, ...spikeOverrides }),
    earAvg: 0.28,
    mar: 0.14,
    gazeH: extraOpts.gazeH ?? 0,
    gazeV: extraOpts.gazeV ?? 0,
    isSustainedYawning: extraOpts.isSustainedYawning,
    isSustainedEyeClosed: extraOpts.isSustainedEyeClosed,
    now: tStart + 180,
  });
  // Khung hình hạ xuống trở về nghỉ (~320ms)
  return evaluateFacialTicFrame({
    tracker,
    pts,
    blendshapes: zeroBlendshapes(restOverrides),
    earAvg: 0.28,
    mar: 0.14,
    gazeH: 0,
    gazeV: 0,
    isSustainedYawning: extraOpts.isSustainedYawning,
    isSustainedEyeClosed: extraOpts.isSustainedEyeClosed,
    now: tStart + 340,
  });
}

// ----------------------------------------------------------------------------
// PHẦN 2: KIỂM THỬ NHẬN DIỆN ĐỦ 9 DẤU HIỆU TIC TỪ TÀI LIỆU
// ----------------------------------------------------------------------------

describe('Facial Tic Detection — 9 PDF Signs', () => {
  it('detects all 9 facial tic signs via transient movement impulses', () => {
    const tracker = createTicTracker();
    const pts = generateSimulatedFace(1, 0, null, false);
    // Làm ấm đường cơ sở nghỉ
    for (let t = 0; t <= 400; t += 100) {
      evaluateFacialTicFrame({
        tracker,
        pts,
        blendshapes: zeroBlendshapes(),
        earAvg: 0.28,
        mar: 0.14,
        gazeH: 0,
        gazeV: 0,
        now: t,
      });
    }

    // 1. Chớp mắt / nháy mắt lặp lại (cụm 3 lần nháy nhanh)
    for (const blinkT of [1000, 1400, 1800]) {
      evaluateFacialTicFrame({
        tracker,
        pts,
        blendshapes: zeroBlendshapes({ eyeBlinkLeft: 0.9, eyeBlinkRight: 0.9 }),
        earAvg: 0.14,
        mar: 0.14,
        gazeH: 0,
        gazeV: 0,
        now: blinkT,
      });
      evaluateFacialTicFrame({
        tracker,
        pts,
        blendshapes: zeroBlendshapes({ eyeBlinkLeft: 0.05, eyeBlinkRight: 0.05 }),
        earAvg: 0.28,
        mar: 0.14,
        gazeH: 0,
        gazeV: 0,
        now: blinkT + 120,
      });
    }
    expect(tracker.bursts.some((b) => b.sign === 'rapid_blink')).toBe(true);

    // 2. Nheo hoặc nhắm chặt mắt
    stepBurst(tracker, 3000, { eyeSquintLeft: 0.8, eyeSquintRight: 0.8 });
    expect(tracker.bursts.some((b) => b.sign === 'eye_squeeze')).toBe(true);

    // 3. Đảo mắt đột ngột
    evaluateFacialTicFrame({
      tracker,
      pts,
      blendshapes: zeroBlendshapes({ eyeLookUpLeft: 0.8, eyeLookUpRight: 0.8 }),
      earAvg: 0.28,
      mar: 0.14,
      gazeH: 0.25,
      gazeV: 0.25,
      now: 5000,
    });
    evaluateFacialTicFrame({
      tracker,
      pts,
      blendshapes: zeroBlendshapes({ eyeLookOutLeft: 0.78, eyeLookInRight: 0.78 }),
      earAvg: 0.28,
      mar: 0.14,
      gazeH: -0.24,
      gazeV: 0,
      now: 5300,
    });
    expect(tracker.bursts.some((b) => b.sign === 'eye_roll')).toBe(true);

    // 4. Nhăn mũi
    stepBurst(tracker, 7000, { noseSneerLeft: 0.75, noseSneerRight: 0.75 });
    expect(tracker.bursts.some((b) => b.sign === 'nose_scrunch')).toBe(true);

    // 5. Nhăn mặt
    stepBurst(tracker, 9000, {
      browDownLeft: 0.78,
      browDownRight: 0.78,
      cheekSquintLeft: 0.65,
      cheekSquintRight: 0.65,
    });
    expect(tracker.bursts.some((b) => b.sign === 'facial_grimace')).toBe(true);

    // 6. Mím, chu hoặc kéo môi
    stepBurst(tracker, 11000, { mouthPucker: 0.8, mouthPressLeft: 0.65 });
    expect(tracker.bursts.some((b) => b.sign === 'lip_tic')).toBe(true);

    // 7. Há miệng hoặc cử động hàm thoáng qua
    stepBurst(tracker, 13000, { jawOpen: 0.62, jawRight: 0.45 });
    expect(tracker.bursts.some((b) => b.sign === 'jaw_tic')).toBe(true);

    // 8. Phồng má hoặc co cơ má
    stepBurst(tracker, 15000, { cheekPuff: 0.72 });
    expect(tracker.bursts.some((b) => b.sign === 'cheek_tic')).toBe(true);

    // 9. Thè lưỡi hoặc cử động lưỡi
    const res = stepBurst(tracker, 17000, { tongueOut: 0.68 });
    expect(tracker.bursts.some((b) => b.sign === 'tongue_tic')).toBe(true);
    expect(res.windowSigns.length).toBe(9);
    // Chưa đủ 4 phút nên tuyệt đối chưa bật thông báo vàng
    expect(res.justTriggeredAlert).toBe(false);
    expect(res.alertActive).toBe(false);
  });
});

// ----------------------------------------------------------------------------
// PHẦN 3: CHỐNG BÁO GIẢ (CHỚP MẮT ĐƠN LẺ, NGÁP DÀI, CẤU TRÚC MẶT TỰ NHIÊN)
// ----------------------------------------------------------------------------

describe('Facial Tic Detection — Anti-False-Positive Guards', () => {
  it('ignores single isolated blink, sustained yawn, and steady natural eye squint', () => {
    const tracker = createTicTracker();
    const pts = generateSimulatedFace(1, 0, null, false);

    // Mắt híp nhẹ tự nhiên cố định suốt 10 giây (baseline adapts) -> không tính Tic
    for (let t = 0; t <= 10_000; t += 250) {
      evaluateFacialTicFrame({
        tracker,
        pts,
        blendshapes: zeroBlendshapes({ eyeSquintLeft: 0.45, eyeSquintRight: 0.45 }),
        earAvg: 0.21,
        mar: 0.14,
        gazeH: 0,
        gazeV: 0,
        now: t,
      });
    }

    // 1 cái chớp mắt đơn lẻ không đủ để ghi nhận đợt Tic
    evaluateFacialTicFrame({
      tracker,
      pts,
      blendshapes: zeroBlendshapes({ eyeBlinkLeft: 0.9, eyeBlinkRight: 0.9 }),
      earAvg: 0.14,
      mar: 0.14,
      gazeH: 0,
      gazeV: 0,
      now: 12_000,
    });
    evaluateFacialTicFrame({
      tracker,
      pts,
      blendshapes: zeroBlendshapes(),
      earAvg: 0.28,
      mar: 0.14,
      gazeH: 0,
      gazeV: 0,
      now: 12_180,
    });

    // Ngáp kéo dài (đã đánh dấu isSustainedYawning = true) -> không tính jaw_tic
    stepBurst(
      tracker,
      15_000,
      { jawOpen: 0.85 },
      {},
      { isSustainedYawning: true }
    );

    expect(tracker.bursts.length).toBe(0);
  });
});

// ----------------------------------------------------------------------------
// PHẦN 4: CỬA SỔ QUAN SÁT 4–5 PHÚT KÍCH HOẠT THÔNG BÁO MÀU VÀNG
// ----------------------------------------------------------------------------

describe('Facial Tic Detection — 4 to 5 Minute Yellow Notification Window', () => {
  it('stays quiet before 4 minutes and fires yellow notification between 4 and 5 minutes', () => {
    const tracker = createTicTracker();
    const pts = generateSimulatedFace(1, 0, null, false);

    // Khởi tạo baseline nghỉ ở t = 0
    for (let t = 0; t <= 300; t += 100) {
      evaluateFacialTicFrame({
        tracker,
        pts,
        blendshapes: zeroBlendshapes(),
        earAvg: 0.28,
        mar: 0.14,
        gazeH: 0,
        gazeV: 0,
        now: t,
      });
    }

    // Các đợt cử động ở phút thứ 0, 1, 2, 3 (chưa chạm mốc 4 phút = 240.000 ms)
    const pre4MinMarks = [2_000, 40_000, 95_000, 150_000, 210_000];
    for (const mark of pre4MinMarks) {
      const r = stepBurst(tracker, mark, { noseSneerLeft: 0.75, noseSneerRight: 0.75, cheekPuff: 0.65 });
      expect(r.justTriggeredAlert).toBe(false);
      expect(r.alertActive).toBe(false);
    }

    // Đợt thứ 6 xảy ra ở mốc 4 phút 12 giây (252.000 ms, nằm trong khoảng 4–5 phút)
    const triggerRes = stepBurst(tracker, TIC_OBSERVATION_MIN_MS + 12_000, {
      noseSneerLeft: 0.78,
      noseSneerRight: 0.78,
    });

    expect(triggerRes.burstCount).toBeGreaterThanOrEqual(6);
    expect(triggerRes.windowElapsedMs).toBeGreaterThanOrEqual(TIC_OBSERVATION_MIN_MS);
    expect(triggerRes.justTriggeredAlert).toBe(true);
    expect(triggerRes.alertActive).toBe(true);
    expect(triggerRes.yellowAlertMessageVi).toContain('Có dấu hiệu bệnh tic');
  });
});

// ----------------------------------------------------------------------------
// PHẦN 5: CHUẨN HÓA SỐ ĐIỆN THOẠI, TẠO URI SMS CÁ NHÂN & GỌI KHẨN CẤP 0913850939
// ----------------------------------------------------------------------------

describe('Tic Alert SMS & Call 0913850939 Helpers', () => {
  it('normalizes Vietnamese and international phone numbers to E.164 cleanly', () => {
    expect(TIC_EMERGENCY_CALL_NUMBER).toBe('0913850939');
    expect(TIC_EMERGENCY_CALL_E164).toBe('+84913850939');
    expect(normalizePhoneToE164('0913 850 939')).toBe('+84913850939');
    expect(normalizePhoneToE164('0987-654-321')).toBe('+84987654321');
    expect(normalizePhoneToE164('+1 (415) 555-1234')).toBe('+14155551234');
    expect(normalizePhoneToE164('abc-invalid')).toBeNull();
    expect(extractDialablePhone(' 0912.345.678 ')).toBe('0912345678');
  });

  it('builds sms: URI for individual student phone and tel:0913850939 URI for emergency call', () => {
    const body = buildTicSmsBody('Nguyễn An', 'Có dấu hiệu bệnh tic (4–5 phút).');
    expect(body).toContain('Nguyễn An');
    expect(body).toContain('0913850939');

    const smsUri = buildSmsActionUri('0987 654 321', body);
    expect(smsUri).not.toBeNull();
    expect(smsUri?.startsWith('sms:0987654321?body=')).toBe(true);

    expect(buildSmsActionUri('', body)).toBeNull();
    expect(buildTelActionUri()).toBe('tel:0913850939');
  });

  it('escapes XML special characters safely before embedding into TwiML voice call', () => {
    expect(escapeXmlText('<Say>&"An"\'</Say>')).toBe(
      '&lt;Say&gt;&amp;&quot;An&quot;&apos;&lt;/Say&gt;'
    );
  });
});

