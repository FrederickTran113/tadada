/**
 * ============================================================================
 * TỆP: src/lib/objectRecognition.ts
 * VAI TRÒ: Bộ nhận diện vật thể lai đa tầng trên ảnh tĩnh tải lên (COCO + ImageNet + ROI tay)
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Nạp ảnh, chuẩn hóa kích thước & khởi chạy 3 mô hình thị giác
 *   - PHẦN 2: Vòng quét COCO toàn khung & quét phóng to mặt bàn (Zoom pass)
 *   - PHẦN 3: Quét sâu vùng tay cầm, cổ tay và góc toàn cảnh + đánh giá ngữ cảnh AI
 * ============================================================================
 */

import type { BotDetectedItem } from '../types';
import {
  getImageClassifierSafe,
  getImageHandLandmarkerSafe,
  getImageObjectDetector,
} from './aiModelRegistry';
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
import { analyzePenPencilSignals } from './penPencilAnalyzer';
import {
  boxIoU,
  computeHandGripRegions,
  isBoxNearHandGrip,
  isBoxNearWrist,
  toSafeRoi,
} from './roiHelpers';

// ============================================================================
// PHẦN 1: NẠP ẢNH, CHUẨN HÓA KÍCH THƯỚC & KHỞI CHẠY 3 MÔ HÌNH THỊ GIÁC
// ============================================================================

/** Nhận diện và phân tích ngữ cảnh sử dụng vật thể từ file ảnh người dùng tải lên */
export async function recognizeObjectsInImageFile(
  file: File,
  lang: 'vi' | 'en' = 'vi'
): Promise<{ previewUrl: string; items: BotDetectedItem[]; inferenceMs: number }> {
  const tStart = performance.now();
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
    getImageHandLandmarkerSafe(),
  ]);

  const handRes = handLandmarker ? handLandmarker.detect(canvas) : null;
  const handBoxes = computeHandGripRegions(handRes?.landmarks || []);

  // ============================================================================
  // PHẦN 2: VÒNG QUÉT COCO TOÀN KHUNG & QUÉT PHÓNG TO MẶT BÀN (ZOOM PASS)
  // ============================================================================

  // Vòng 1A: Quét COCO toàn khung hình chính + chuẩn bị vùng crop bàn học để bắt vật nhỏ (USB, tẩy, đồ gọt, tai nghe, đồ chơi nhỏ)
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

  // Vòng 1B: Quét phóng to khu vực mặt bàn (vùng giữa/dưới 68% x 66%) để tăng độ nét cho dụng cụ nhỏ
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
    // Bỏ qua nếu bước quét phóng to gặp lỗi
  }

  // Xác định vùng đầu/mặt gần đúng từ khung 'person' của COCO (42% phần trên khung người)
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

    const nearHand = isBoxNearHandGrip(normBox, handBoxes);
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
          regionOfInterest: toSafeRoi(normBox, 0.04),
        });
        imageNetCats = clsRes.classifications?.[0]?.categories;
      } catch {
        // Giữ phân loại dự phòng từ COCO nếu cắt ROI thất bại
      }
    }

    const phoneSurface = topCat !== 'person' ? analyzePhoneSurfaceSignals(canvas, normBox) : undefined;
    const penPencilAnalysis = topCat !== 'person' ? analyzePenPencilSignals(canvas, normBox) : undefined;

    const resolved = resolveHybridObjectCategory({
      cocoCategories: det.categories,
      normBox,
      imageNetCategories: imageNetCats,
      nearHandPinch: nearHand,
      phoneSurface,
      penPencilAnalysis,
    });
    if (!resolved) continue;

    const category = normalizeObjectCategory(resolved.category);
    const isStudy = isStudyAllowedObject(category);
    const isPhone = category === 'cell phone';
    const isUnknown = category === 'unknown electronic device';
    if (isPhone && resolved.score < 0.2) continue;
    if (!isStudy && !isPhone && !isUnknown && resolved.score < 0.2) continue;
    if ((isStudy || isUnknown) && resolved.score < 0.13) continue;

    const labelVi =
      category === 'cell phone' && resolved.surfaceSide
        ? formatPhoneLabelWithSide(resolved.surfaceSide, lang)
        : resolved.labelViOverride || translateObjectLabelVi(category);

    rawItems.push({
      category,
      labelVi: labelVi.slice(0, 64),
      groupVi: '',
      confidence: Number(resolved.score.toFixed(3)),
      detectionConfidence: resolved.detectionConfidence,
      classificationConfidence: resolved.classificationConfidence,
      fineGrainedClass: resolved.fineGrainedClass,
      classificationStatus: resolved.classificationStatus,
      visualEvidence: resolved.visualEvidence,
      isDistractor: false,
      surfaceSide: resolved.surfaceSide,
      bbox: normBox,
      nearHand,
      nearWrist,
      nearHead,
    });
  }

  // ============================================================================
  // PHẦN 3: QUÉT SÂU VÙNG TAY CẦM, CỔ TAY, TOÀN CẢNH & ĐÁNH GIÁ NGỮ CẢNH AI
  // ============================================================================

  // Mục 3.1: Quét vùng kẹp đầu ngón tay + bàn tay + cổ tay (bắt bút, máy tính cầm tay, USB, tai nghe, đồng hồ thông minh, điện thoại)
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
            classifier.classify(canvas, { regionOfInterest: toSafeRoi(sb.box, 0.03) })
              .classifications?.[0]?.categories || [];

          const studyHit = extractStudyItemFromImageNet(cats, 0.10);
          const isHardStationery = studyHit && STUDY_TOOL_CATEGORIES.has(studyHit.category);
          const maxPhoneSurface = Math.max(surface.backScore, surface.frontScore);

          // Kiểm tra khối Rubik (Đồ chơi) trong vùng tay cầm
          if (
            !sb.isWristProbe &&
            surface.rubikScore >= 0.62 &&
            surface.rubikScore >= Math.max(surface.calculatorScore, maxPhoneSurface)
          ) {
            const alreadyRubik = rawItems.some(
              (r) => r.category === 'rubik cube' && r.bbox && boxIoU(r.bbox, sb.box) > 0.18
            );
            if (!alreadyRubik) {
              rawItems.push({
                category: 'rubik cube',
                labelVi: translateObjectLabelVi('rubik cube'),
                groupVi: '',
                confidence: Number(Math.min(0.95, 0.54 + surface.rubikScore * 0.4).toFixed(3)),
                detectionConfidence: Number(surface.rubikScore.toFixed(3)),
                classificationConfidence: Number(Math.min(0.95, 0.55 + surface.rubikScore * 0.4).toFixed(3)),
                fineGrainedClass: 'OTHER_OBJECT',
                classificationStatus: 'CONFIRMED',
                visualEvidence: surface.visualEvidence.slice(0, 6),
                isDistractor: true,
                bbox: sb.box,
                nearHand: true,
                nearWrist: false,
                nearHead: personHeadBoxes.some((hb) => boxIoU(sb.box, hb) > 0.08),
              });
              break;
            }
          }

          // Ưu tiên bằng chứng bề mặt Máy tính cầm tay trước khi xét điện thoại
          if (
            !sb.isWristProbe &&
            !isHardStationery &&
            surface.calculatorScore >= 0.44 &&
            surface.calculatorScore >= maxPhoneSurface - 0.04
          ) {
            const alreadyCalc = rawItems.some(
              (r) => r.category === 'calculator' && r.bbox && boxIoU(r.bbox, sb.box) > 0.18
            );
            if (!alreadyCalc) {
              rawItems.push({
                category: 'calculator',
                labelVi: translateObjectLabelVi('calculator'),
                groupVi: '',
                confidence: Number(Math.min(0.94, 0.56 + surface.calculatorScore * 0.36).toFixed(3)),
                detectionConfidence: Number(surface.calculatorScore.toFixed(3)),
                classificationConfidence: Number(Math.min(0.95, 0.55 + surface.calculatorScore * 0.4).toFixed(3)),
                fineGrainedClass: 'HANDHELD_CALCULATOR',
                classificationStatus: 'CONFIRMED',
                visualEvidence: surface.visualEvidence.slice(0, 6),
                isDistractor: false,
                bbox: sb.box,
                nearHand: true,
                nearWrist: false,
                nearHead: personHeadBoxes.some((hb) => boxIoU(sb.box, hb) > 0.08),
              });
              break;
            }
          }

          if (
            !sb.isWristProbe &&
            !isHardStationery &&
            surface.calculatorScore < 0.42 &&
            maxPhoneSurface >= surface.calculatorScore + 0.08 &&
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
                confidence: Number(Math.min(0.94, 0.58 + maxPhoneSurface * 0.34).toFixed(3)),
                detectionConfidence: Number(maxPhoneSurface.toFixed(3)),
                classificationConfidence: Number(Math.min(0.95, 0.56 + maxPhoneSurface * 0.38).toFixed(3)),
                fineGrainedClass: 'SMARTPHONE',
                classificationStatus: 'CONFIRMED',
                visualEvidence: surface.visualEvidence.slice(0, 6),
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
            const overrideToCalc =
              uni.category === 'cell phone' &&
              surface.calculatorScore >= 0.46 &&
              surface.calculatorScore >= maxPhoneSurface;
            const finalCat = overrideToCalc ? 'calculator' : uni.category;
            const alreadyCovers = rawItems.some(
              (r) => r.category === finalCat && r.bbox && boxIoU(r.bbox, sb.box) > 0.2
            );
            if (!alreadyCovers) {
              rawItems.push({
                category: finalCat,
                labelVi: overrideToCalc
                  ? translateObjectLabelVi('calculator')
                  : (uni.labelVi || translateObjectLabelVi(finalCat)).slice(0, 64),
                groupVi: '',
                confidence: Number(Math.min(0.95, uni.score * 1.4 + 0.36).toFixed(3)),
                detectionConfidence: Number(uni.score.toFixed(3)),
                classificationConfidence: Number(Math.min(0.95, uni.score * 1.4 + 0.36).toFixed(3)),
                fineGrainedClass:
                  finalCat === 'calculator'
                    ? 'HANDHELD_CALCULATOR'
                    : finalCat === 'cell phone'
                      ? 'SMARTPHONE'
                      : 'OTHER_OBJECT',
                classificationStatus: 'CONFIRMED',
                visualEvidence: surface.visualEvidence.slice(0, 6),
                isDistractor: overrideToCalc ? false : !uni.isStudy,
                surfaceSide: finalCat === 'cell phone' ? surface.surfaceSide : undefined,
                bbox: sb.box,
                nearHand: !sb.isWristProbe,
                nearWrist: Boolean(sb.isWristProbe),
                nearHead: personHeadBoxes.some((hb) => boxIoU(sb.box, hb) > 0.08),
              });
            }
          }
        } catch {
          // Bỏ qua lỗi khi rà quét ROI bàn tay
        }
      }
    }
  }

  // Mục 3.2: Quét dự phòng toàn khung và các góc phần tư nếu COCO bỏ sót toàn bộ vật thể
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
        const maxPhoneSurface = Math.max(surface.backScore, surface.frontScore);

        if (
          surface.rubikScore >= 0.64 &&
          surface.rubikScore >= Math.max(surface.calculatorScore, maxPhoneSurface)
        ) {
          rawItems.push({
            category: 'rubik cube',
            labelVi: translateObjectLabelVi('rubik cube'),
            groupVi: '',
            confidence: Number(Math.min(0.94, 0.54 + surface.rubikScore * 0.4).toFixed(3)),
            detectionConfidence: Number(surface.rubikScore.toFixed(3)),
            classificationConfidence: Number(Math.min(0.94, 0.55 + surface.rubikScore * 0.4).toFixed(3)),
            fineGrainedClass: 'OTHER_OBJECT',
            classificationStatus: 'CONFIRMED',
            visualEvidence: surface.visualEvidence.slice(0, 6),
            isDistractor: true,
            bbox: probe.bbox,
            nearHand: false,
            nearWrist: false,
            nearHead: false,
          });
          break;
        }

        if (
          !isHardStationery &&
          surface.calculatorScore >= 0.45 &&
          surface.calculatorScore >= maxPhoneSurface
        ) {
          rawItems.push({
            category: 'calculator',
            labelVi: translateObjectLabelVi('calculator'),
            groupVi: '',
            confidence: Number(Math.min(0.93, 0.55 + surface.calculatorScore * 0.36).toFixed(3)),
            detectionConfidence: Number(surface.calculatorScore.toFixed(3)),
            classificationConfidence: Number(Math.min(0.94, 0.55 + surface.calculatorScore * 0.38).toFixed(3)),
            fineGrainedClass: 'HANDHELD_CALCULATOR',
            classificationStatus: 'CONFIRMED',
            visualEvidence: surface.visualEvidence.slice(0, 6),
            isDistractor: false,
            bbox: probe.bbox,
            nearHand: false,
            nearWrist: false,
            nearHead: false,
          });
          break;
        }

        if (
          !isHardStationery &&
          surface.calculatorScore < 0.42 &&
          surface.isPhoneAspect &&
          surface.backScore >= 0.58 &&
          surface.backScore >= surface.calculatorScore + 0.08
        ) {
          rawItems.push({
            category: 'cell phone',
            labelVi: formatPhoneLabelWithSide('back', lang),
            groupVi: '',
            confidence: Number(Math.min(0.92, 0.55 + surface.backScore * 0.34).toFixed(3)),
            detectionConfidence: Number(surface.backScore.toFixed(3)),
            classificationConfidence: Number(Math.min(0.94, 0.55 + surface.backScore * 0.36).toFixed(3)),
            fineGrainedClass: 'SMARTPHONE',
            classificationStatus: 'CONFIRMED',
            visualEvidence: surface.visualEvidence.slice(0, 6),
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
          const overrideToCalc =
            uni.category === 'cell phone' &&
            surface.calculatorScore >= 0.46 &&
            surface.calculatorScore >= maxPhoneSurface;
          const finalCat = overrideToCalc ? 'calculator' : uni.category;
          rawItems.push({
            category: finalCat,
            labelVi: overrideToCalc
              ? translateObjectLabelVi('calculator')
              : (uni.labelVi || translateObjectLabelVi(finalCat)).slice(0, 64),
            groupVi: '',
            confidence: Number(Math.min(0.95, uni.score * 1.4 + 0.36).toFixed(3)),
            detectionConfidence: Number(uni.score.toFixed(3)),
            classificationConfidence: Number(Math.min(0.95, uni.score * 1.4 + 0.36).toFixed(3)),
            fineGrainedClass:
              finalCat === 'calculator'
                ? 'HANDHELD_CALCULATOR'
                : finalCat === 'cell phone'
                  ? 'SMARTPHONE'
                  : 'OTHER_OBJECT',
            classificationStatus: 'CONFIRMED',
            visualEvidence: surface.visualEvidence.slice(0, 6),
            isDistractor: overrideToCalc ? false : !uni.isStudy,
            surfaceSide: finalCat === 'cell phone' ? surface.surfaceSide : undefined,
            bbox: probe.bbox,
            nearHand: false,
            nearWrist: false,
            nearHead: false,
          });
          break;
        }
      } catch {
        // Bỏ qua vùng quét nếu phân loại lỗi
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

  // Mục 3.3: Kiểm tra sự hiện diện của dụng cụ học tập trong ảnh để suy luận ngữ cảnh cho Laptop / Máy tính bảng
  const hasStudyToolsInScene = finalRaw.some(
    (item) => getObjectRole(item.category) === 'study' && item.category !== 'person'
  );

  // Chạy bộ đánh giá ngữ cảnh AI cục bộ cho từng vật thể đã phát hiện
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
      fineGrainedClass: item.fineGrainedClass,
      classificationStatus: item.classificationStatus,
      visualEvidence: item.visualEvidence,
      lang,
    });

    return {
      category: item.category,
      labelVi: item.labelVi,
      groupVi: evaluation.groupVi,
      confidence: item.confidence,
      detectionConfidence: item.detectionConfidence,
      classificationConfidence: item.classificationConfidence,
      fineGrainedClass: item.fineGrainedClass,
      classificationStatus: item.classificationStatus,
      visualEvidence: item.visualEvidence,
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
    inferenceMs: Math.max(1, Math.round(performance.now() - tStart)),
  };
}
