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

describe('Object detection ROI gate & hybrid classification', () => {
  it('allows objects on student hand grip or face zone while rejecting background wall clutter', () => {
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

  it('classifies Rubik cube as Toy distractor via surface/ImageNet clues', () => {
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

  it('separates handheld calculator (study safe) from smartphone (distractor)', () => {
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

  it('prevents pen/pencil in hand from being mislabeled as phone and stabilizes temporal voting', () => {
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

    // Single noisy low-confidence frame flipping to cell phone should be smoothed away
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

  it('recognizes objects on inferred desk study zone while filtering ceiling/wall noise', () => {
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

  it('suppresses 1-frame weak object noise and emits after multi-frame confirmation with EMA box smoothing', () => {
    const tracker = createTemporalTrackerState();

    // Frame 1: uncertain single frame (conf 0.52) is held back until confirmed on frame 2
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

    // Frame 2: second vote confirms the desk book with smoothed coordinates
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

  it('rejects human faces from being detected as scientific calculators via skin & face-dominance guards', () => {
    const fakeFace = Array.from({ length: 15 }, (_, idx) => ({
      x: 0.42 + (idx % 3) * 0.04,
      y: 0.24 + Math.floor(idx / 3) * 0.04,
    }));
    const faceZones = computeFaceZones([fakeFace]);

    // A detection covering the student's face box must be flagged as dominated by face
    const faceSizedBox = { x: 0.40, y: 0.21, width: 0.14, height: 0.16 };
    const objectNextToHand = { x: 0.25, y: 0.60, width: 0.12, height: 0.16 };
    expect(isBoxDominatedByFace(faceSizedBox, faceZones)).toBe(true);
    expect(isBoxDominatedByFace(objectNextToHand, faceZones)).toBe(false);

    // Noisy COCO + noisy ImageNet 'scientific calculator' (0.09) on skin-heavy face ROI must NOT yield 'calculator'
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


