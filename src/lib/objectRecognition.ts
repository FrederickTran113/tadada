import {
  FilesetResolver,
  HandLandmarker,
  ImageClassifier,
  ObjectDetector,
} from '@mediapipe/tasks-vision';
import type { BotDetectedItem } from '../types';
import {
  PEN_OR_PHONE_CONFUSABLE_COCO_CATEGORIES,
  extractStudyItemFromImageNet,
  extractUniversalImageNetObject,
  formatPhoneLabelWithSide,
  getDistractorGroupVi,
  isDistractorObject,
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
            scoreThreshold: 0.14,
            maxResults: 25,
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
            minHandDetectionConfidence: 0.35,
            minHandPresenceConfidence: 0.35,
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

function toPaddedRoi(box: { x: number; y: number; width: number; height: number }, pad = 0.06) {
  const minSpan = 0.14;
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

function computeHandGripBoxes(
  landmarksList: { x: number; y: number }[][]
): { box: { x: number; y: number; width: number; height: number }; pinchPoints: { x: number; y: number }[] }[] {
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
      const w = Math.max(0.08, maxX - minX);
      const h = Math.max(0.08, maxY - minY);
      const padX = w * 0.45;
      const padY = h * 0.45;
      const x = Math.max(0, minX - padX);
      const y = Math.max(0, minY - padY);
      return {
        box: {
          x,
          y,
          width: Math.min(1 - x, w + padX * 2),
          height: Math.min(1 - y, h + padY * 2),
        },
        pinchPoints: [pts[4], pts[8], pts[12]].filter(Boolean),
      };
    });
}

function isBoxNearHandPinch(
  box: { x: number; y: number; width: number; height: number },
  handBoxes: ReturnType<typeof computeHandGripBoxes>
): boolean {
  for (const h of handBoxes) {
    if (boxIoU(box, h.box) > 0.08) return true;
    for (const pt of h.pinchPoints) {
      if (
        pt.x >= box.x - 0.08 &&
        pt.x <= box.x + box.width + 0.08 &&
        pt.y >= box.y - 0.08 &&
        pt.y <= box.y + box.height + 0.08
      ) {
        return true;
      }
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

  const res = detector.detect(canvas);
  const rawItems: BotDetectedItem[] = [];

  for (const det of res.detections || []) {
    const box = det.boundingBox;
    if (!box || !det.categories?.length) continue;
    const normBox = {
      x: Math.max(0, Math.min(1, box.originX / targetW)),
      y: Math.max(0, Math.min(1, box.originY / targetH)),
      width: Math.max(0.02, Math.min(1, box.width / targetW)),
      height: Math.max(0.02, Math.min(1, box.height / targetH)),
    };

    const topCat = normalizeObjectCategory(det.categories[0]?.categoryName || 'object');
    const topScore = Number(det.categories[0]?.score || 0);
    if (topScore < 0.14) continue;

    let imageNetCats: { categoryName?: string; score?: number }[] | undefined;
    if (
      classifier &&
      topCat !== 'person' &&
      (PEN_OR_PHONE_CONFUSABLE_COCO_CATEGORIES.has(topCat) || topScore < 0.5)
    ) {
      try {
        const clsRes = classifier.classify(canvas, {
          regionOfInterest: toPaddedRoi(normBox),
        });
        imageNetCats = clsRes.classifications?.[0]?.categories;
      } catch {
        // Keep COCO fallback if ROI crop fails
      }
    }

    const phoneSurface =
      topCat !== 'person' ? analyzePhoneSurfaceSignals(canvas, normBox) : undefined;

    const resolved = resolveHybridObjectCategory({
      cocoCategories: det.categories,
      normBox,
      imageNetCategories: imageNetCats,
      nearHandPinch: isBoxNearHandPinch(normBox, handBoxes),
      phoneSurface,
    });
    if (!resolved) continue;

    const category = normalizeObjectCategory(resolved.category);
    const isStudy = isStudyAllowedObject(category);
    const isPhone = category === 'cell phone';
    if (isPhone && resolved.score < 0.22) continue;
    if (!isStudy && !isPhone && resolved.score < 0.24) continue;
    if (isStudy && resolved.score < 0.16) continue;

    const labelVi =
      category === 'cell phone' && resolved.surfaceSide
        ? formatPhoneLabelWithSide(resolved.surfaceSide, lang)
        : resolved.labelViOverride || translateObjectLabelVi(category);

    rawItems.push({
      category,
      labelVi: labelVi.slice(0, 64),
      groupVi: getDistractorGroupVi(category, lang),
      confidence: Number(resolved.score.toFixed(3)),
      isDistractor: isDistractorObject(category),
      surfaceSide: resolved.surfaceSide,
      bbox: normBox,
    });
  }

  // Stage 2: Direct Hand ROI scan (catches stationery, front/back phones held in hand, or any handheld everyday object)
  if (handBoxes.length > 0) {
    for (const h of handBoxes) {
      try {
        const phoneSurface = analyzePhoneSurfaceSignals(canvas, h.box);
        const cats = classifier
          ? classifier.classify(canvas, { regionOfInterest: toPaddedRoi(h.box, 0.04) })
              .classifications?.[0]?.categories || []
          : [];

        const studyHit = extractStudyItemFromImageNet(cats, 0.11);
        const isHardStationery =
          studyHit &&
          ['pen', 'pencil', 'pencil case', 'pencil sharpener', 'eraser', 'ruler', 'notebook', 'binder', 'book', 'calculator'].includes(
            studyHit.category
          );

        if (
          !isHardStationery &&
          ((phoneSurface.backScore >= 0.50 && phoneSurface.backScore >= phoneSurface.frontScore) ||
            phoneSurface.frontScore >= 0.52)
        ) {
          const side = phoneSurface.backScore >= phoneSurface.frontScore ? 'back' : 'front';
          const alreadyPhone = rawItems.some(
            (r) => r.category === 'cell phone' && r.bbox && boxIoU(r.bbox, h.box) > 0.18
          );
          if (!alreadyPhone) {
            rawItems.push({
              category: 'cell phone',
              labelVi: formatPhoneLabelWithSide(side, lang),
              groupVi: getDistractorGroupVi('cell phone', lang),
              confidence: Number(
                Math.min(0.94, 0.58 + Math.max(phoneSurface.backScore, phoneSurface.frontScore) * 0.34).toFixed(3)
              ),
              isDistractor: true,
              surfaceSide: side,
              bbox: h.box,
            });
            continue;
          }
        }

        const uni = extractUniversalImageNetObject(cats, 0.11, 0.22);
        if (uni && uni.category !== 'person') {
          const alreadyCovers = rawItems.some(
            (r) => r.category === uni.category && r.bbox && boxIoU(r.bbox, h.box) > 0.2
          );
          if (!alreadyCovers) {
            rawItems.push({
              category: uni.category,
              labelVi: (uni.labelVi || translateObjectLabelVi(uni.category)).slice(0, 64),
              groupVi: getDistractorGroupVi(uni.category, lang),
              confidence: Number(Math.min(0.95, uni.score * 1.4 + 0.36).toFixed(3)),
              isDistractor: !uni.isStudy,
              bbox: h.box,
            });
          }
        }
      } catch {
        // Ignore hand ROI classification errors
      }
    }
  }

  // Stage 3: Full-frame + Center + Quadrant scan so ANY everyday object or rear phone on a desk is always detected
  const nonPersonItems = rawItems.filter((r) => r.category !== 'person');
  if (classifier && nonPersonItems.length === 0) {
    const probeRois: {
      roi?: { left: number; top: number; right: number; bottom: number };
      bbox: { x: number; y: number; width: number; height: number };
    }[] = [
      { bbox: { x: 0.08, y: 0.08, width: 0.84, height: 0.84 } },
      {
        roi: { left: 0.18, top: 0.18, right: 0.82, bottom: 0.82 },
        bbox: { x: 0.18, y: 0.18, width: 0.64, height: 0.64 },
      },
      {
        roi: { left: 0.06, top: 0.38, right: 0.52, bottom: 0.94 },
        bbox: { x: 0.06, y: 0.38, width: 0.46, height: 0.56 },
      },
      {
        roi: { left: 0.48, top: 0.38, right: 0.94, bottom: 0.94 },
        bbox: { x: 0.48, y: 0.38, width: 0.46, height: 0.56 },
      },
    ];

    for (const probe of probeRois) {
      try {
        const clsRes = probe.roi
          ? classifier.classify(canvas, { regionOfInterest: probe.roi })
          : classifier.classify(canvas);
        const cats = clsRes.classifications?.[0]?.categories || [];
        const surface = analyzePhoneSurfaceSignals(canvas, probe.bbox);
        const studyHit = extractStudyItemFromImageNet(cats, 0.11);
        const isHardStationery =
          studyHit &&
          ['pen', 'pencil', 'pencil case', 'pencil sharpener', 'eraser', 'ruler', 'notebook', 'binder', 'book', 'calculator'].includes(
            studyHit.category
          );

        if (!isHardStationery && surface.isPhoneAspect && surface.backScore >= 0.58) {
          rawItems.push({
            category: 'cell phone',
            labelVi: formatPhoneLabelWithSide('back', lang),
            groupVi: getDistractorGroupVi('cell phone', lang),
            confidence: Number(Math.min(0.92, 0.55 + surface.backScore * 0.34).toFixed(3)),
            isDistractor: true,
            surfaceSide: 'back',
            bbox: probe.bbox,
          });
          break;
        }

        const uni = extractUniversalImageNetObject(cats, 0.12, 0.22);
        if (uni && uni.category !== 'person') {
          rawItems.push({
            category: uni.category,
            labelVi: (uni.labelVi || translateObjectLabelVi(uni.category)).slice(0, 64),
            groupVi: getDistractorGroupVi(uni.category, lang),
            confidence: Number(Math.min(0.95, uni.score * 1.4 + 0.36).toFixed(3)),
            isDistractor: !uni.isStudy,
            surfaceSide: uni.category === 'cell phone' ? surface.surfaceSide : undefined,
            bbox: probe.bbox,
          });
          break;
        }
      } catch {
        // Skip failed probe
      }
    }
  }

  rawItems.sort((a, b) => b.confidence - a.confidence);
  const deduped: BotDetectedItem[] = [];
  for (const item of rawItems) {
    const duplicate = deduped.some((kept) => {
      if (!kept.bbox || !item.bbox) return false;
      const iou = boxIoU(kept.bbox, item.bbox);
      return iou >= 0.56 || (kept.category === item.category && iou >= 0.32);
    });
    if (!duplicate) deduped.push(item);
  }

  const nonPerson = deduped.filter((d) => d.category !== 'person');
  const finalItems = nonPerson.length > 0 ? nonPerson : deduped;

  return {
    previewUrl,
    items: finalItems.slice(0, 12),
  };
}
