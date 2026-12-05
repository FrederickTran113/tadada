import {
  FilesetResolver,
  HandLandmarker,
  ImageClassifier,
  ObjectDetector,
} from '@mediapipe/tasks-vision';
import type { BotDetectedItem } from '../types';
import { evaluateObjectContextWithBot } from './backgroundBot';
import {
  PEN_OR_PHONE_CONFUSABLE_COCO_CATEGORIES,
  STUDY_TOOL_CATEGORIES,
  extractStudyItemFromImageNet,
  extractUniversalImageNetObject,
  formatPhoneLabelWithSide,
  getObjectRole,
  isStudyAllowedObject,
  normalizeObjectCategory,
  resolveHybridObjectCategory,
  translateObjectLabelVi,
} from './objectLabels';
import { analyzePhoneSurfaceSignals } from './phoneSurfaceAnalyzer';

let imageDetectorPromise: Promise<ObjectDetector> | null = null;
let imageClassifierPromise: Promise<ImageClassifier | null> | null = null;
let imageHandLandmarkerPromise: Promise<HandLandmarker | null> | null = null;

async function getImageObjectDetector(): Promise<ObjectDetector> {
  if (imageDetectorPromise) return imageDetectorPromise;

  imageDetectorPromise = (async () => {
    const fileset = await FilesetResolver.forVisionTasks('/wasm');
    const modelCandidates = [
      'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite2/float16/latest/efficientdet_lite2.tflite',
      'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/latest/efficientdet_lite0.tflite',
    ];

    for (const modelAssetPath of modelCandidates) {
      for (const delegate of ['GPU', 'CPU'] as const) {
        try {
          return await ObjectDetector.createFromOptions(fileset, {
            baseOptions: { modelAssetPath, delegate },
            runningMode: 'IMAGE',
            scoreThreshold: 0.11,
            maxResults: 30,
          });
        } catch {
          // Try next delegate or lighter model
        }
      }
    }
    throw new Error('Không thể nạp mô hình nhận diện đồ vật.');
  })();

  try {
    return await imageDetectorPromise;
  } catch (err) {
    imageDetectorPromise = null;
    throw err;
  }
}

async function getImageClassifierSafe(): Promise<ImageClassifier | null> {
  if (imageClassifierPromise) return imageClassifierPromise;

  imageClassifierPromise = (async () => {
    try {
      const fileset = await FilesetResolver.forVisionTasks('/wasm');
      const urls = [
        'https://storage.googleapis.com/mediapipe-models/image_classifier/efficientnet_lite2/float32/1/efficientnet_lite2.tflite',
        'https://storage.googleapis.com/mediapipe-models/image_classifier/efficientnet_lite0/float32/1/efficientnet_lite0.tflite',
      ];
      for (const modelAssetPath of urls) {
        for (const delegate of ['GPU', 'CPU'] as const) {
          try {
            return await ImageClassifier.createFromOptions(fileset, {
              baseOptions: { modelAssetPath, delegate },
              runningMode: 'IMAGE',
              maxResults: 6,
            });
          } catch {
            // Try next fallback
          }
        }
      }
      return null;
    } catch {
      return null;
    }
  })();

  return imageClassifierPromise;
}

async function getHandLandmarkerSafe(): Promise<HandLandmarker | null> {
  if (imageHandLandmarkerPromise) return imageHandLandmarkerPromise;

  imageHandLandmarkerPromise = (async () => {
    try {
      const fileset = await FilesetResolver.forVisionTasks('/wasm');
      for (const delegate of ['GPU', 'CPU'] as const) {
        try {
          return await HandLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath:
                'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
              delegate,
            },
            runningMode: 'IMAGE',
            numHands: 2,
            minHandDetectionConfidence: 0.32,
            minHandPresenceConfidence: 0.32,
          });
        } catch {
          // Try CPU fallback
        }
      }
      return null;
    } catch {
      return null;
    }
  })();

  return imageHandLandmarkerPromise;
}

function boxIoU(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  if (inter <= 0) return 0;
  const areaA = a.width * a.height;
  const areaB = b.width * b.height;
  return inter / Math.max(1e-5, areaA + areaB - inter);
}

function toPaddedRoi(box: { x: number; y: number; width: number; height: number }, pad = 0.05) {
  const minSpan = 0.12;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const halfW = Math.max(minSpan / 2, box.width / 2 + pad);
  const halfH = Math.max(minSpan / 2, box.height / 2 + pad);
  const left = Math.max(0, Math.min(0.88, cx - halfW));
  const top = Math.max(0, Math.min(0.88, cy - halfH));
  const right = Math.min(1, Math.max(left + 0.08, cx + halfW));
  const bottom = Math.min(1, Math.max(top + 0.08, cy + halfH));
  return { left, top, right, bottom };
}

interface HandGripInfo {
  box: { x: number; y: number; width: number; height: number };
  pinchPoints: { x: number; y: number }[];
  wristPoint?: { x: number; y: number };
  pinchBox: { x: number; y: number; width: number; height: number };
  wristBox?: { x: number; y: number; width: number; height: number };
}

function computeHandGripBoxes(landmarksList: { x: number; y: number }[][]): HandGripInfo[] {
  return landmarksList
    .filter((pts) => pts.length >= 21)
    .map((pts) => {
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
      const w = Math.max(0.07, maxX - minX);
      const h = Math.max(0.07, maxY - minY);
      const padX = w * 0.42;
      const padY = h * 0.42;
      const x = Math.max(0, minX - padX);
      const y = Math.max(0, minY - padY);

      const thumb = pts[4];
      const indexTip = pts[8];
      const px = (thumb.x + indexTip.x) / 2;
      const py = (thumb.y + indexTip.y) / 2;
      const pinchSpan = Math.max(0.11, Math.hypot(thumb.x - indexTip.x, thumb.y - indexTip.y) * 2.2);
      const pLeft = Math.max(0, px - pinchSpan / 2);
      const pTop = Math.max(0, py - pinchSpan / 2);

      const wrist = pts[0];
      const wristSpan = 0.12;
      const wristBox = wrist
        ? {
            x: Math.max(0, wrist.x - wristSpan / 2),
            y: Math.max(0, wrist.y - wristSpan / 2),
            width: Math.min(1 - Math.max(0, wrist.x - wristSpan / 2), wristSpan),
            height: Math.min(1 - Math.max(0, wrist.y - wristSpan / 2), wristSpan),
          }
        : undefined;

      return {
        box: {
          x,
          y,
          width: Math.min(1 - x, w + padX * 2),
          height: Math.min(1 - y, h + padY * 2),
        },
        pinchPoints: [pts[4], pts[8], pts[12]].filter(Boolean),
        wristPoint: wrist,
        pinchBox: {
          x: pLeft,
          y: pTop,
          width: Math.min(1 - pLeft, pinchSpan),
          height: Math.min(1 - pTop, pinchSpan),
        },
        wristBox,
      };
    });
}

function isBoxNearHandPinch(
  box: { x: number; y: number; width: number; height: number },
  handBoxes: HandGripInfo[]
): boolean {
  for (const h of handBoxes) {
    if (boxIoU(box, h.box) > 0.08) return true;
    for (const pt of h.pinchPoints) {
      if (
        pt.x >= box.x - 0.07 &&
        pt.x <= box.x + box.width + 0.07 &&
        pt.y >= box.y - 0.07 &&
        pt.y <= box.y + box.height + 0.07
      ) {
        return true;
      }
    }
  }
  return false;
}

function isBoxNearWrist(
  box: { x: number; y: number; width: number; height: number },
  handBoxes: HandGripInfo[]
): boolean {
  for (const h of handBoxes) {
    if (!h.wristPoint) continue;
    if (
      h.wristPoint.x >= box.x - 0.07 &&
      h.wristPoint.x <= box.x + box.width + 0.07 &&
      h.wristPoint.y >= box.y - 0.07 &&
      h.wristPoint.y <= box.y + box.height + 0.07
    ) {
      return true;
    }
  }
  return false;
}

export async function recognizeObjectsInImageFile(
  file: File,
  lang: 'vi' | 'en' = 'vi'
): Promise<{ previewUrl: string; items: BotDetectedItem[] }> {
  if (!file.type.startsWith('image/')) {
    throw new Error(
      lang === 'en' ? 'Please choose a valid image file.' : 'Vui lòng chọn tệp ảnh hợp lệ (PNG, JPG, WebP).'
    );
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không thể đọc file ảnh.'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onerror = () => reject(new Error('Không thể giải mã ảnh đã chọn.'));
    el.onload = () => resolve(el);
    el.src = rawDataUrl;
  });

  const maxDim = 960;
  const scale = Math.min(1, maxDim / Math.max(1, img.width), maxDim / Math.max(1, img.height));
  const targetW = Math.max(1, Math.round(img.width * scale));
  const targetH = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(img, 0, 0, targetW, targetH);
  const previewUrl = canvas.toDataURL('image/jpeg', 0.86);

  const [detector, classifier, handLandmarker] = await Promise.all([
    getImageObjectDetector(),
    getImageClassifierSafe(),
    getHandLandmarkerSafe(),
  ]);

  const handRes = handLandmarker ? handLandmarker.detect(canvas) : null;
  const handBoxes = computeHandGripBoxes(handRes?.landmarks || []);

  // Primary full-frame COCO detections + Zoomed lower/center desk tile pass to catch tiny items (USB, eraser, sharpener, earbuds, fidget, candy)
  const res = detector.detect(canvas);
  const allDetections: {
    normBox: { x: number; y: number; width: number; height: number };
    categories: { categoryName?: string; score?: number }[];
  }[] = [];

  for (const det of res.detections || []) {
    const box = det.boundingBox;
    if (!box || !det.categories?.length) continue;
    allDetections.push({
      normBox: {
        x: Math.max(0, Math.min(1, box.originX / targetW)),
        y: Math.max(0, Math.min(1, box.originY / targetH)),
        width: Math.max(0.012, Math.min(1, box.width / targetW)),
        height: Math.max(0.012, Math.min(1, box.height / targetH)),
      },
      categories: det.categories,
    });
  }

  // Zoomed desk pass (center/lower 68% x 66% crop scaled up cleanly)
  const cropRect = { x: 0.16, y: 0.28, w: 0.68, h: 0.66 };
  try {
    const zoomCanvas = document.createElement('canvas');
    zoomCanvas.width = 640;
    zoomCanvas.height = Math.max(360, Math.round((640 * targetH * cropRect.h) / Math.max(1, targetW * cropRect.w)));
    const zctx = zoomCanvas.getContext('2d');
    if (zctx) {
      zctx.drawImage(
        canvas,
        Math.round(targetW * cropRect.x),
        Math.round(targetH * cropRect.y),
        Math.round(targetW * cropRect.w),
        Math.round(targetH * cropRect.h),
        0,
        0,
        zoomCanvas.width,
        zoomCanvas.height
      );
      const zoomRes = detector.detect(zoomCanvas);
      for (const zdet of zoomRes.detections || []) {
        const zbox = zdet.boundingBox;
        if (!zbox || !zdet.categories?.length) continue;
        const topScore = Number(zdet.categories[0]?.score || 0);
        if (topScore < 0.14) continue;
        const mappedBox = {
          x: Math.max(0, Math.min(1, cropRect.x + (zbox.originX / zoomCanvas.width) * cropRect.w)),
          y: Math.max(0, Math.min(1, cropRect.y + (zbox.originY / zoomCanvas.height) * cropRect.h)),
          width: Math.max(0.012, Math.min(1, (zbox.width / zoomCanvas.width) * cropRect.w)),
          height: Math.max(0.012, Math.min(1, (zbox.height / zoomCanvas.height) * cropRect.h)),
        };
        const alreadyCovered = allDetections.some((existing) => boxIoU(existing.normBox, mappedBox) >= 0.45);
        if (!alreadyCovered) {
          allDetections.push({ normBox: mappedBox, categories: zdet.categories });
        }
      }
    }
  } catch {
    // Optional zoom pass fallback
  }

  // Locate person head/face zone heuristic from COCO 'person' detection (top 36% of person bbox)
  const personHeadBoxes = allDetections
    .filter((d) => normalizeObjectCategory(d.categories[0]?.categoryName || '') === 'person')
    .map((d) => ({
      x: d.normBox.x + d.normBox.width * 0.15,
      y: d.normBox.y,
      width: d.normBox.width * 0.7,
      height: d.normBox.height * 0.42,
    }));

  const rawItems: (BotDetectedItem & { nearHand: boolean; nearWrist: boolean; nearHead: boolean })[] = [];

  for (const det of allDetections) {
    const normBox = det.normBox;
    const topCat = normalizeObjectCategory(det.categories[0]?.categoryName || 'object');
    const topScore = Number(det.categories[0]?.score || 0);
    if (topScore < 0.11) continue;

    const nearHand = isBoxNearHandPinch(normBox, handBoxes);
    const nearWrist = isBoxNearWrist(normBox, handBoxes);
    const nearHead = personHeadBoxes.some((hb) => boxIoU(normBox, hb) > 0.08);

    let imageNetCats: { categoryName?: string; score?: number }[] | undefined;
    if (
      classifier &&
      topCat !== 'person' &&
      (PEN_OR_PHONE_CONFUSABLE_COCO_CATEGORIES.has(topCat) ||
        topScore < 0.55 ||
        normBox.width * normBox.height < 0.04)
    ) {
      try {
        const clsRes = classifier.classify(canvas, {
          regionOfInterest: toPaddedRoi(normBox, 0.04),
        });
        imageNetCats = clsRes.classifications?.[0]?.categories;
      } catch {
        // Keep COCO fallback if ROI crop fails
      }
    }

    const phoneSurface = topCat !== 'person' ? analyzePhoneSurfaceSignals(canvas, normBox) : undefined;

    const resolved = resolveHybridObjectCategory({
      cocoCategories: det.categories,
      normBox,
      imageNetCategories: imageNetCats,
      nearHandPinch: nearHand,
      phoneSurface,
    });
    if (!resolved) continue;

    const category = normalizeObjectCategory(resolved.category);
    const isStudy = isStudyAllowedObject(category);
    const isPhone = category === 'cell phone';
    if (isPhone && resolved.score < 0.2) continue;
    if (!isStudy && !isPhone && resolved.score < 0.2) continue;
    if (isStudy && resolved.score < 0.13) continue;

    const labelVi =
      category === 'cell phone' && resolved.surfaceSide
        ? formatPhoneLabelWithSide(resolved.surfaceSide, lang)
        : resolved.labelViOverride || translateObjectLabelVi(category);

    rawItems.push({
      category,
      labelVi: labelVi.slice(0, 64),
      groupVi: '',
      confidence: Number(resolved.score.toFixed(3)),
      isDistractor: false,
      surfaceSide: resolved.surfaceSide,
      bbox: normBox,
      nearHand,
      nearWrist,
      nearHead,
    });
  }

  // Stage 2: Fingertip Pinch + Wrist + Hand ROI scans (catches small stationery, USBs, earbuds, smartwatches, fidgets, rear/front phones)
  if (handBoxes.length > 0 && classifier) {
    for (const h of handBoxes) {
      const scanBoxes: { box: { x: number; y: number; width: number; height: number }; isWristProbe?: boolean }[] = [
        { box: h.pinchBox },
        { box: h.box },
      ];
      if (h.wristBox) {
        scanBoxes.push({ box: h.wristBox, isWristProbe: true });
      }

      for (const sb of scanBoxes) {
        try {
          const surface = analyzePhoneSurfaceSignals(canvas, sb.box);
          const cats =
            classifier.classify(canvas, { regionOfInterest: toPaddedRoi(sb.box, 0.03) })
              .classifications?.[0]?.categories || [];

          const studyHit = extractStudyItemFromImageNet(cats, 0.10);
          const isHardStationery = studyHit && STUDY_TOOL_CATEGORIES.has(studyHit.category);

          if (
            !sb.isWristProbe &&
            !isHardStationery &&
            ((surface.backScore >= 0.5 && surface.backScore >= surface.frontScore) || surface.frontScore >= 0.52)
          ) {
            const side = surface.backScore >= surface.frontScore ? 'back' : 'front';
            const alreadyPhone = rawItems.some(
              (r) => r.category === 'cell phone' && r.bbox && boxIoU(r.bbox, sb.box) > 0.18
            );
            if (!alreadyPhone) {
              rawItems.push({
                category: 'cell phone',
                labelVi: formatPhoneLabelWithSide(side, lang),
                groupVi: '',
                confidence: Number(
                  Math.min(0.94, 0.58 + Math.max(surface.backScore, surface.frontScore) * 0.34).toFixed(3)
                ),
                isDistractor: true,
                surfaceSide: side,
                bbox: sb.box,
                nearHand: true,
                nearWrist: false,
                nearHead: personHeadBoxes.some((hb) => boxIoU(sb.box, hb) > 0.08),
              });
              break;
            }
          }

          const uni = extractUniversalImageNetObject(cats, 0.10, sb.isWristProbe ? 0.24 : 0.19, sb.box);
          if (uni && uni.category !== 'person') {
            if (sb.isWristProbe && !['smartwatch', 'watch'].includes(uni.category)) {
              continue;
            }
            const alreadyCovers = rawItems.some(
              (r) => r.category === uni.category && r.bbox && boxIoU(r.bbox, sb.box) > 0.2
            );
            if (!alreadyCovers) {
              rawItems.push({
                category: uni.category,
                labelVi: (uni.labelVi || translateObjectLabelVi(uni.category)).slice(0, 64),
                groupVi: '',
                confidence: Number(Math.min(0.95, uni.score * 1.4 + 0.36).toFixed(3)),
                isDistractor: !uni.isStudy,
                bbox: sb.box,
                nearHand: !sb.isWristProbe,
                nearWrist: Boolean(sb.isWristProbe),
                nearHead: personHeadBoxes.some((hb) => boxIoU(sb.box, hb) > 0.08),
              });
            }
          }
        } catch {
          // Ignore hand ROI probe error
        }
      }
    }
  }

  // Stage 3: Full-frame + Quadrants + Upper Decor Wall scan (detects potted plants, paintings, lamps, desk items if COCO missed)
  const nonPersonItems = rawItems.filter((r) => r.category !== 'person');
  if (classifier && nonPersonItems.length === 0) {
    const probeRois: {
      roi?: { left: number; top: number; right: number; bottom: number };
      bbox: { x: number; y: number; width: number; height: number };
    }[] = [
      { bbox: { x: 0.08, y: 0.08, width: 0.84, height: 0.84 } },
      {
        roi: { left: 0.18, top: 0.22, right: 0.82, bottom: 0.84 },
        bbox: { x: 0.18, y: 0.22, width: 0.64, height: 0.62 },
      },
      {
        roi: { left: 0.06, top: 0.36, right: 0.52, bottom: 0.94 },
        bbox: { x: 0.06, y: 0.36, width: 0.46, height: 0.58 },
      },
      {
        roi: { left: 0.48, top: 0.36, right: 0.94, bottom: 0.94 },
        bbox: { x: 0.48, y: 0.36, width: 0.46, height: 0.58 },
      },
    ];

    for (const probe of probeRois) {
      try {
        const clsRes = probe.roi
          ? classifier.classify(canvas, { regionOfInterest: probe.roi })
          : classifier.classify(canvas);
        const cats = clsRes.classifications?.[0]?.categories || [];
        const surface = analyzePhoneSurfaceSignals(canvas, probe.bbox);
        const studyHit = extractStudyItemFromImageNet(cats, 0.10);
        const isHardStationery = studyHit && STUDY_TOOL_CATEGORIES.has(studyHit.category);

        if (!isHardStationery && surface.isPhoneAspect && surface.backScore >= 0.58) {
          rawItems.push({
            category: 'cell phone',
            labelVi: formatPhoneLabelWithSide('back', lang),
            groupVi: '',
            confidence: Number(Math.min(0.92, 0.55 + surface.backScore * 0.34).toFixed(3)),
            isDistractor: true,
            surfaceSide: 'back',
            bbox: probe.bbox,
            nearHand: false,
            nearWrist: false,
            nearHead: false,
          });
          break;
        }

        const uni = extractUniversalImageNetObject(cats, 0.11, 0.20, probe.bbox);
        if (uni && uni.category !== 'person') {
          rawItems.push({
            category: uni.category,
            labelVi: (uni.labelVi || translateObjectLabelVi(uni.category)).slice(0, 64),
            groupVi: '',
            confidence: Number(Math.min(0.95, uni.score * 1.4 + 0.36).toFixed(3)),
            isDistractor: !uni.isStudy,
            surfaceSide: uni.category === 'cell phone' ? surface.surfaceSide : undefined,
            bbox: probe.bbox,
            nearHand: false,
            nearWrist: false,
            nearHead: false,
          });
          break;
        }
      } catch {
        // Skip failed probe
      }
    }
  }

  rawItems.sort((a, b) => b.confidence - a.confidence);
  const deduped: typeof rawItems = [];
  for (const item of rawItems) {
    const duplicate = deduped.some((kept) => {
      if (!kept.bbox || !item.bbox) return false;
      const iou = boxIoU(kept.bbox, item.bbox);
      return iou >= 0.54 || (kept.category === item.category && iou >= 0.30);
    });
    if (!duplicate) deduped.push(item);
  }

  const nonPerson = deduped.filter((d) => d.category !== 'person');
  const finalRaw = nonPerson.length > 0 ? nonPerson : deduped;

  // Check whether genuine study tools exist in the same photo (crucial for laptop/tablet context evaluation)
  const hasStudyToolsInScene = finalRaw.some(
    (item) => getObjectRole(item.category) === 'study' && item.category !== 'person'
  );

  // Run Chatbox AI Contextual Evaluator on every detected object
  const evaluatedItems: BotDetectedItem[] = finalRaw.slice(0, 14).map((item) => {
    const evaluation = evaluateObjectContextWithBot({
      category: item.category,
      labelVi: item.labelVi,
      confidence: item.confidence,
      bbox: item.bbox,
      nearHandPinch: item.nearHand,
      nearWrist: item.nearWrist,
      nearFaceOrMouth: item.nearHead,
      gazeDirectedAtObject: item.nearHead || item.nearHand,
      hasStudyToolsNearby: hasStudyToolsInScene,
      studentHeadDownOrFocused: hasStudyToolsInScene && !item.nearHead,
      lang,
    });

    return {
      category: item.category,
      labelVi: item.labelVi,
      groupVi: evaluation.groupVi,
      confidence: item.confidence,
      isDistractor: evaluation.isDistractor,
      primaryGroup: evaluation.primaryGroup,
      objectRole: evaluation.objectRole,
      usageStatus: evaluation.usageStatus,
      usageVerdictVi: evaluation.usageVerdictVi,
      isBeingUsed: evaluation.isBeingUsed,
      evaluatedBy: 'local_context',
      surfaceSide: item.surfaceSide,
      bbox: item.bbox,
    };
  });

  return {
    previewUrl,
    items: evaluatedItems,
  };
}
