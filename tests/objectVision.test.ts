// ============================================================================
// KIỂM THỬ NHẬN DIỆN VẬT THỂ 3 VÙNG & PHÂN LOẠI LAI (OBJECT VISION TESTS)
// Gồm các phần:
//   PHẦN 1: Kiểm thử cổng vùng tương tác (Tay, Mặt, Bàn học)
//   PHẦN 2: Kiểm thử phân loại Rubik, Máy tính cầm tay và Bút/Thước
//   PHẦN 3: Kiểm thử xác thực đa khung hình & Chống nhận nhầm mặt thành máy tính
// ============================================================================

import { describe, expect, it } from 'vitest';
import {
  classifyObjectInteractionZone,
  computeDeskZones,
  computeFaceZones,
  computeHandGripRegions,
  isBoxDominatedByFace,
  isBoxOnStudentHandOrFace,
} from '../src/lib/roiHelpers';
import { resolveHybridObjectCategory } from '../src/lib/objectLabels';
import { evaluateObjectContextWithBot } from '../src/lib/backgroundBot';
import {
  applyTemporalObjectVoting,
  createTemporalTrackerState,
} from '../src/lib/temporalObjectTracker';

describe('Cổng ROI vật thể & phân loại lai đa tín hiệu', () => {
  // PHẦN 1: Kiểm thử vùng tay/mặt và loại nhiễu nền tường
  it('chấp nhận vật thể trên tay hoặc vùng mặt và loại bỏ nhiễu treo tường', () => {
    const fakeHand = Array.from({ length: 21 }, (_, idx) => ({
      x: 0.35 + (idx % 5) * 0.015,
      y: 0.62 + Math.floor(idx / 5) * 0.015,
    }));
    const handBoxes = computeHandGripRegions([fakeHand]);

    const fakeFace = Array.from({ length: 15 }, (_, idx) => ({
      x: 0.45 + (idx % 3) * 0.04,
      y: 0.28 + Math.floor(idx / 3) * 0.04,
    }));
    const faceZones = computeFaceZones([fakeFace]);

    const phoneInHand = { x: 0.33, y: 0.60, width: 0.12, height: 0.14 };
    const posterOnWall = { x: 0.05, y: 0.08, width: 0.14, height: 0.18 };

    expect(isBoxOnStudentHandOrFace(phoneInHand, handBoxes, faceZones)).toBe(true);
    expect(isBoxOnStudentHandOrFace(posterOnWall, handBoxes, faceZones)).toBe(false);
  });

  // PHẦN 2: Kiểm thử phân biệt Khối Rubik, Máy tính cầm tay & Điện thoại
  it('nhận diện Khối Rubik là Đồ chơi gây xao nhãng qua bề mặt màu & ImageNet', () => {
    const resolved = resolveHybridObjectCategory({
      cocoCategories: [{ categoryName: 'sports ball', score: 0.56 }],
      normBox: { x: 0.4, y: 0.55, width: 0.14, height: 0.14 },
      imageNetCategories: [{ categoryName: 'rubik', score: 0.25 }],
      nearHandPinch: true,
      phoneSurface: {
        isPhoneAspect: false,
        isRubikAspect: true,
        isCalculatorAspect: false,
        backScore: 0.1,
        frontScore: 0.1,
        calculatorScore: 0.08,
        rubikScore: 0.68,
        surfaceSide: 'unknown',
        visualEvidence: ['rubik_6_color_sticker_tiles', 'cube_3x3_grid_lines'],
        reason: 'Multi-hue cube surface',
      },
    });

    expect(resolved?.category).toBe('rubik cube');
    expect(resolved?.labelViOverride).toContain('Rubik');

    const botVerdict = evaluateObjectContextWithBot({
      category: 'rubik cube',
      confidence: 0.88,
      nearHandPinch: true,
      lang: 'vi',
    });
    expect(botVerdict.isDistractor).toBe(true);
    expect(botVerdict.isBeingUsed).toBe(true);
  });

  it('tách biệt Máy tính cầm tay (học tập an toàn) khỏi Điện thoại thông minh', () => {
    const calcResolved = resolveHybridObjectCategory({
      cocoCategories: [{ categoryName: 'cell phone', score: 0.48 }],
      normBox: { x: 0.42, y: 0.58, width: 0.11, height: 0.17 },
      nearHandPinch: true,
      phoneSurface: {
        isPhoneAspect: false,
        isRubikAspect: false,
        isCalculatorAspect: true,
        backScore: 0.14,
        frontScore: 0.18,
        calculatorScore: 0.62,
        rubikScore: 0.04,
        surfaceSide: 'unknown',
        visualEvidence: ['physical_keypad_button_grid', 'compact_lcd_strip'],
        reason: 'Physical calculator keypad detected',
      },
    });

    expect(calcResolved?.category).toBe('calculator');
    expect(calcResolved?.fineGrainedClass).toBe('HANDHELD_CALCULATOR');

    const botSafe = evaluateObjectContextWithBot({
      category: 'calculator',
      confidence: 0.9,
      nearHandPinch: true,
      fineGrainedClass: 'HANDHELD_CALCULATOR',
      visualEvidence: ['physical_keypad_button_grid'],
    });
    expect(botSafe.isDistractor).toBe(false);
    expect(botSafe.primaryGroup).toBe('study_tool');
  });

  it('ngăn bút trên tay bị nhận nhầm thành điện thoại và giữ ổn định nhãn qua nhiều khung hình', () => {
    const penResolved = resolveHybridObjectCategory({
      cocoCategories: [{ categoryName: 'remote', score: 0.34 }],
      normBox: { x: 0.45, y: 0.62, width: 0.04, height: 0.24 },
      nearHandPinch: true,
      penPencilAnalysis: {
        detected: true,
        kind: 'pen',
        penScore: 0.72,
        pencilScore: 0.18,
        shaftScore: 0.81,
        shaftSkinRatio: 0.04,
        orientationDeg: 78,
        aspectRatio: 6.0,
        visualEvidence: ['slender_cylindrical_shaft', 'metallic_clip_specular'],
      },
    });
    expect(penResolved?.category).toBe('pen');

    const tracker = createTemporalTrackerState();
    const t1 = applyTemporalObjectVoting(
      tracker,
      [
        {
          key: 'calculator',
          category: 'calculator',
          labelVi: 'Máy tính cầm tay',
          confidence: 0.89,
          fineGrainedClass: 'HANDHELD_CALCULATOR',
          classificationStatus: 'CONFIRMED',
          isPhone: false,
          isDistractor: false,
          bbox: { x: 0.4, y: 0.5, width: 0.12, height: 0.18 },
        },
      ],
      1000
    );
    expect(t1[0].category).toBe('calculator');

    // Một khung hình nhiễu độ tin cậy thấp nhảy sang điện thoại phải bị bộ lọc thời gian triệt tiêu
    const t2 = applyTemporalObjectVoting(
      tracker,
      [
        {
          key: 'cell_phone',
          category: 'cell phone',
          labelVi: 'Điện thoại',
          confidence: 0.38,
          fineGrainedClass: 'SMARTPHONE',
          classificationStatus: 'UNCERTAIN',
          isPhone: true,
          isDistractor: true,
          bbox: { x: 0.405, y: 0.505, width: 0.12, height: 0.18 },
        },
      ],
      1200
    );
    expect(t2[0].category).toBe('calculator');
  });

  // PHẦN 3: Kiểm thử vùng bàn học, xác thực đa khung hình & chặn mặt người
  it('nhận diện đồ vật trên vùng bàn học suy luận và loại bỏ nhiễu trần/tường', () => {
    const fakeFace = Array.from({ length: 15 }, (_, idx) => ({
      x: 0.44 + (idx % 3) * 0.04,
      y: 0.22 + Math.floor(idx / 3) * 0.04,
    }));
    const faceZones = computeFaceZones([fakeFace]);
    const deskZones = computeDeskZones(faceZones);

    const bookOnDesk = { x: 0.38, y: 0.68, width: 0.18, height: 0.14 };
    const ceilingClock = { x: 0.45, y: 0.06, width: 0.08, height: 0.08 };
    const hugeBackgroundWall = { x: 0.05, y: 0.10, width: 0.80, height: 0.72 };

    expect(classifyObjectInteractionZone(bookOnDesk, [], faceZones, deskZones)).toBe('desk');
    expect(classifyObjectInteractionZone(ceilingClock, [], faceZones, deskZones)).toBeNull();
    expect(classifyObjectInteractionZone(hugeBackgroundWall, [], faceZones, deskZones)).toBeNull();
  });

  it('chặn nhiễu 1 khung hình và chỉ phát nhãn sau khi xác thực đa khung hình kèm làm mượt EMA', () => {
    const tracker = createTemporalTrackerState();

    // Khung hình 1: tín hiệu đơn lẻ chưa chắc chắn (conf 0.52) được giữ lại chờ xác nhận ở khung 2
    const frame1 = applyTemporalObjectVoting(
      tracker,
      [
        {
          key: 'book',
          category: 'book',
          labelVi: 'Sách / Vở',
          confidence: 0.52,
          classificationStatus: 'UNCERTAIN',
          isPhone: false,
          isDistractor: false,
          interactionZone: 'desk',
          bbox: { x: 0.34, y: 0.66, width: 0.16, height: 0.14 },
        },
      ],
      2000
    );
    expect(frame1).toHaveLength(0);

    // Khung hình 2: xác nhận đủ số khung và làm mượt tọa độ khung bao bằng EMA
    const frame2 = applyTemporalObjectVoting(
      tracker,
      [
        {
          key: 'book',
          category: 'book',
          labelVi: 'Sách / Vở',
          confidence: 0.56,
          classificationStatus: 'UNCERTAIN',
          isPhone: false,
          isDistractor: false,
          interactionZone: 'desk',
          bbox: { x: 0.38, y: 0.68, width: 0.16, height: 0.14 },
        },
      ],
      2160
    );
    expect(frame2).toHaveLength(1);
    expect(frame2[0].category).toBe('book');
    expect(frame2[0].interactionZone).toBe('desk');
    expect(frame2[0].confirmFrames).toBeGreaterThanOrEqual(2);
    expect(frame2[0].bbox.x).toBeGreaterThan(0.34);
    expect(frame2[0].bbox.x).toBeLessThan(0.38);
  });

  it('chặn nhận nhầm khuôn mặt người thành máy tính khoa học nhờ bộ lọc da & chiếm mặt', () => {
    const fakeFace = Array.from({ length: 15 }, (_, idx) => ({
      x: 0.42 + (idx % 3) * 0.04,
      y: 0.24 + Math.floor(idx / 3) * 0.04,
    }));
    const faceZones = computeFaceZones([fakeFace]);

    // Khung bao phủ đúng khuôn mặt học sinh phải bị đánh dấu chiếm mặt
    const faceSizedBox = { x: 0.40, y: 0.21, width: 0.14, height: 0.16 };
    const objectNextToHand = { x: 0.25, y: 0.60, width: 0.12, height: 0.16 };
    expect(isBoxDominatedByFace(faceSizedBox, faceZones)).toBe(true);
    expect(isBoxDominatedByFace(objectNextToHand, faceZones)).toBe(false);

    // Điểm nhiễu ImageNet 'scientific calculator' (0.09) trên vùng da mặt tuyệt đối không được ra 'calculator'
    const skinFaceResult = resolveHybridObjectCategory({
      cocoCategories: [{ categoryName: 'remote', score: 0.24 }],
      normBox: faceSizedBox,
      imageNetCategories: [{ categoryName: 'scientific calculator', score: 0.09 }],
      nearHandPinch: false,
      phoneSurface: {
        isPhoneAspect: true,
        isRubikAspect: true,
        isCalculatorAspect: true,
        backScore: 0.08,
        frontScore: 0.09,
        calculatorScore: 0.11,
        rubikScore: 0.05,
        skinRatio: 0.64,
        surfaceSide: 'unknown',
        visualEvidence: ['insufficient_surface_detail'],
        reason: 'skin-dominated-face',
      },
    });
    expect(skinFaceResult?.category).not.toBe('calculator');
  });
});


