// ============================================================================
// BỘ THEO DÕI & XÁC THỰC VẬT THỂ ĐA KHUNG HÌNH (TEMPORAL OBJECT TRACKER)
// Gồm các phần:
//   PHẦN 1: Kiểu dữ liệu mẫu bầu chọn & trạng thái theo dõi không gian
//   PHẦN 2: Các hàm phụ trợ đo IoU, khoảng cách tâm & làm mượt khung bao EMA
//   PHẦN 3: Thuật toán bỏ phiếu đa khung hình chống nhiễu & chống đảo nhãn
// ============================================================================

import type {
  DeviceClassificationStatus,
  FineGrainedDeviceClass,
  LiveDetectedObject,
} from '../types';
import {
  formatPhoneLabelWithSide,
  isDistractorObject,
  isPhoneObject,
  toObjectStorageKey,
  translateObjectLabelVi,
} from './objectLabels';

// ----------------------------------------------------------------------------
// PHẦN 1: KIỂU DỮ LIỆU MẪU BẦU CHỌN & TRẠNG THÁI THEO DÕI KHÔNG GIAN
// ----------------------------------------------------------------------------

interface VoteSample {
  timestampMs: number;
  category: string;
  fineGrainedClass: FineGrainedDeviceClass;
  classificationStatus: DeviceClassificationStatus;
  confidence: number;
  surfaceSide?: 'front' | 'back' | 'unknown';
  interactionZone?: 'hand' | 'face' | 'desk';
  visualEvidence: string[];
  labelVi: string;
}

/** Bản ghi theo dõi liên tục một vật thể qua nhiều khung hình */
export interface TrackedObjectEntry {
  trackingId: string;
  bbox: { x: number; y: number; width: number; height: number };
  lastSeenMs: number;
  votes: VoteSample[];
  stableCategory: string;
  stableLabelVi: string;
  stableFineGrainedClass: FineGrainedDeviceClass;
  stableStatus: DeviceClassificationStatus;
  stableConfidence: number;
  stableSurfaceSide?: 'front' | 'back' | 'unknown';
  stableZone?: 'hand' | 'face' | 'desk';
  stableEvidence: string[];
  confirmedEmitted: boolean;
}

/** Bộ nhớ trạng thái theo dõi vật thể qua thời gian */
export interface TemporalObjectTrackerState {
  nextSeq: number;
  entries: Map<string, TrackedObjectEntry>;
}

/** Khởi tạo bộ theo dõi vật thể đa khung hình rỗng */
export function createTemporalTrackerState(): TemporalObjectTrackerState {
  return {
    nextSeq: 1,
    entries: new Map<string, TrackedObjectEntry>(),
  };
}

// ----------------------------------------------------------------------------
// PHẦN 2: HÀM PHỤ TRỢ HÌNH HỌC & LÀM MƯỢT KHUNG BAO EMA
// ----------------------------------------------------------------------------

/** Tính độ chồng lấn IoU giữa hai khung hình chữ nhật */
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
  return inter / Math.max(1e-5, a.width * a.height + b.width * b.height - inter);
}

/** Tính khoảng cách Euclid giữa tâm hai khung bao */
function centerDistance(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): number {
  const acx = a.x + a.width / 2;
  const acy = a.y + a.height / 2;
  const bcx = b.x + b.width / 2;
  const bcy = b.y + b.height / 2;
  return Math.hypot(acx - bcx, acy - bcy);
}

/** Làm mượt vị trí và kích thước khung bao bằng trung bình trượt EMA */
function smoothBbox(
  prev: { x: number; y: number; width: number; height: number },
  curr: { x: number; y: number; width: number; height: number },
  alpha = 0.45
): { x: number; y: number; width: number; height: number } {
  const keep = 1 - alpha;
  return {
    x: Number((prev.x * keep + curr.x * alpha).toFixed(4)),
    y: Number((prev.y * keep + curr.y * alpha).toFixed(4)),
    width: Number((prev.width * keep + curr.width * alpha).toFixed(4)),
    height: Number((prev.height * keep + curr.height * alpha).toFixed(4)),
  };
}

// Tập thiết bị điện tử cầm tay có thể ghép chuỗi chéo trong cùng một track khi góc nhìn thay đổi
const HANDHELD_ELECTRONIC_SET = new Set([
  'cell phone',
  'calculator',
  'unknown electronic device',
  'remote',
]);

// ----------------------------------------------------------------------------
// PHẦN 3: THUẬT TOÁN BỎ PHIẾU ĐA KHUNG HÌNH & CHỐNG ĐẢO NHÃN (HYSTERESIS)
// ----------------------------------------------------------------------------

/**
 * Thực hiện ghép cặp không gian liên khung hình và bỏ phiếu theo trọng số độ tin cậy,
 * giúp loại bỏ nhiễu 1 khung hình và ngăn nhấp nháy giữa Điện thoại <-> Máy tính cầm tay.
 */
export function applyTemporalObjectVoting(
  state: TemporalObjectTrackerState,
  candidates: LiveDetectedObject[],
  nowMs: number,
  lang: 'vi' | 'en' = 'vi'
): LiveDetectedObject[] {
  // Mục 3.1: Dọn bỏ các track vật thể đã rời khung hình quá 2.8 giây
  for (const [id, entry] of state.entries.entries()) {
    if (nowMs - entry.lastSeenMs > 2800) {
      state.entries.delete(id);
    }
  }

  const claimedTrackIds = new Set<string>();
  const output: LiveDetectedObject[] = [];

  for (const cand of candidates) {
    // Mục 3.2: Ghép ứng viên hiện tại với track không gian đang có
    let bestEntry: TrackedObjectEntry | null = null;
    let bestMatchScore = 0;

    for (const entry of state.entries.values()) {
      if (claimedTrackIds.has(entry.trackingId)) continue;
      const iou = boxIoU(entry.bbox, cand.bbox);
      const dist = centerDistance(entry.bbox, cand.bbox);
      const bothHandheld =
        HANDHELD_ELECTRONIC_SET.has(entry.stableCategory) &&
        HANDHELD_ELECTRONIC_SET.has(cand.category);
      const sameCategory = entry.stableCategory === cand.category;

      if (!bothHandheld && !sameCategory && iou < 0.36) continue;

      const score = iou * 1.4 + (dist < 0.16 ? (0.16 - dist) * 2.5 : 0) + (sameCategory ? 0.18 : 0);
      if ((iou >= 0.18 || dist <= 0.14) && score > bestMatchScore) {
        bestMatchScore = score;
        bestEntry = entry;
      }
    }

    const fgClass: FineGrainedDeviceClass =
      cand.fineGrainedClass ||
      (cand.category === 'cell phone'
        ? 'SMARTPHONE'
        : cand.category === 'calculator'
          ? 'HANDHELD_CALCULATOR'
          : cand.category === 'unknown electronic device'
            ? 'UNKNOWN_ELECTRONIC_DEVICE'
            : 'OTHER_OBJECT');

    const clsStatus: DeviceClassificationStatus =
      cand.classificationStatus ||
      (fgClass === 'UNKNOWN_ELECTRONIC_DEVICE' ? 'INSUFFICIENT_EVIDENCE' : 'CONFIRMED');

    const clsConf = cand.classificationConfidence ?? cand.confidence;
    const detConf = cand.detectionConfidence ?? cand.confidence;
    const evidence = cand.visualEvidence?.length ? cand.visualEvidence : ['shape_detection'];

    if (!bestEntry) {
      const trackingId = `trk_obj_${state.nextSeq++}`;
      claimedTrackIds.add(trackingId);
      // Chỉ cho xuất ngay ở khung đầu nếu phân loại đã CONFIRMED với độ tin cậy rất cao; trường hợp yếu phải đợi >= 2 khung
      const passesFirstFrameFastTrack =
        clsStatus === 'CONFIRMED' && clsConf >= 0.78 && detConf >= 0.62;

      const newEntry: TrackedObjectEntry = {
        trackingId,
        bbox: cand.bbox,
        lastSeenMs: nowMs,
        votes: [
          {
            timestampMs: nowMs,
            category: cand.category,
            fineGrainedClass: fgClass,
            classificationStatus: clsStatus,
            confidence: clsConf,
            surfaceSide: cand.surfaceSide,
            interactionZone: cand.interactionZone,
            visualEvidence: evidence,
            labelVi: cand.labelVi,
          },
        ],
        stableCategory: cand.category,
        stableLabelVi: cand.labelVi,
        stableFineGrainedClass: fgClass,
        stableStatus: clsStatus,
        stableConfidence: clsConf,
        stableSurfaceSide: cand.surfaceSide,
        stableZone: cand.interactionZone,
        stableEvidence: evidence,
        confirmedEmitted: passesFirstFrameFastTrack,
      };
      state.entries.set(trackingId, newEntry);

      if (passesFirstFrameFastTrack) {
        output.push({
          ...cand,
          trackingId,
          confirmFrames: 1,
          detectionConfidence: detConf,
          classificationConfidence: clsConf,
          fineGrainedClass: fgClass,
          classificationStatus: clsStatus,
          visualEvidence: evidence,
        });
      }
      continue;
    }

    claimedTrackIds.add(bestEntry.trackingId);
    bestEntry.bbox = smoothBbox(bestEntry.bbox, cand.bbox, 0.45);
    bestEntry.lastSeenMs = nowMs;

    // Mục 3.3: Lưu cửa sổ trượt 2.2 giây gần nhất (tối đa 7 phiếu bầu) và làm mượt khung bao
    bestEntry.votes = bestEntry.votes
      .filter((v) => nowMs - v.timestampMs <= 2200)
      .slice(-6);
    bestEntry.votes.push({
      timestampMs: nowMs,
      category: cand.category,
      fineGrainedClass: fgClass,
      classificationStatus: clsStatus,
      confidence: clsConf,
      surfaceSide: cand.surfaceSide,
      interactionZone: cand.interactionZone,
      visualEvidence: evidence,
      labelVi: cand.labelVi,
    });

    // Tổng hợp điểm bầu chọn có trọng số theo độ chắc chắn của phân loại
    const weightByCategory = new Map<
      string,
      {
        weight: number;
        count: number;
        bestSample: VoteSample;
        sideScores: Record<'front' | 'back' | 'unknown', number>;
      }
    >();

    for (const v of bestEntry.votes) {
      const rec = weightByCategory.get(v.category) || {
        weight: 0,
        count: 0,
        bestSample: v,
        sideScores: { front: 0, back: 0, unknown: 0 },
      };
      const statusWeight =
        v.classificationStatus === 'CONFIRMED'
          ? 1.15
          : v.classificationStatus === 'UNCERTAIN'
            ? 0.72
            : 0.45;
      const w = v.confidence * statusWeight;
      rec.weight += w;
      rec.count += 1;
      if (v.surfaceSide) {
        rec.sideScores[v.surfaceSide] += w;
      }
      if (v.confidence >= rec.bestSample.confidence) {
        rec.bestSample = v;
      }
      weightByCategory.set(v.category, rec);
    }

    let leaderCat = bestEntry.stableCategory;
    let leaderWeight = -1;
    let leaderCount = 0;
    let leaderSample = bestEntry.votes[bestEntry.votes.length - 1];
    let leaderSide: 'front' | 'back' | 'unknown' | undefined = bestEntry.stableSurfaceSide;

    for (const [cat, info] of weightByCategory.entries()) {
      if (info.weight > leaderWeight) {
        leaderCat = cat;
        leaderWeight = info.weight;
        leaderCount = info.count;
        leaderSample = info.bestSample;
        if (cat === 'cell phone') {
          leaderSide =
            info.sideScores.back > info.sideScores.front && info.sideScores.back > 0
              ? 'back'
              : info.sideScores.front > 0
                ? 'front'
                : 'unknown';
        } else {
          leaderSide = undefined;
        }
      }
    }

    // Mục 3.4: Độ trễ chuyển nhãn (Hysteresis) chống lật nhãn bất thường chỉ vì 1 khung nhiễu
    const prevRec = weightByCategory.get(bestEntry.stableCategory);
    const prevWeight = prevRec ? prevRec.weight : 0;
    const shouldSwitch =
      leaderCat === bestEntry.stableCategory ||
      bestEntry.stableCategory === 'unknown electronic device' ||
      (leaderCount >= 2 && leaderWeight >= prevWeight * 1.18);

    const finalCat = shouldSwitch ? leaderCat : bestEntry.stableCategory;
    const finalSample = shouldSwitch ? leaderSample : prevRec?.bestSample || leaderSample;
    const finalSide = finalCat === 'cell phone' ? leaderSide || finalSample.surfaceSide : undefined;
    const finalLabelVi =
      finalCat === 'cell phone'
        ? formatPhoneLabelWithSide(finalSide, lang)
        : finalSample.labelVi || translateObjectLabelVi(finalCat);

    const mergedEvidence = Array.from(
      new Set([...(finalSample.visualEvidence || []), ...(cand.visualEvidence || [])])
    ).slice(0, 5);

    bestEntry.stableCategory = finalCat;
    bestEntry.stableLabelVi = finalLabelVi;
    bestEntry.stableFineGrainedClass = finalSample.fineGrainedClass;
    bestEntry.stableStatus = finalSample.classificationStatus;
    bestEntry.stableConfidence = Number(
      Math.min(0.97, Math.max(finalSample.confidence, leaderWeight / Math.max(1, leaderCount))).toFixed(3)
    );
    bestEntry.stableSurfaceSide = finalSide;
    bestEntry.stableZone = cand.interactionZone || bestEntry.stableZone;
    bestEntry.stableEvidence = mergedEvidence;

    // Yêu cầu tối thiểu >= 2 khung hình xác thực liên tiếp trước khi phát ra kết quả
    if (bestEntry.votes.length >= 2) {
      bestEntry.confirmedEmitted = true;
    }
    if (!bestEntry.confirmedEmitted) {
      continue;
    }

    output.push({
      ...cand,
      key: toObjectStorageKey(finalCat),
      trackingId: bestEntry.trackingId,
      confirmFrames: bestEntry.votes.length,
      interactionZone: bestEntry.stableZone,
      bbox: bestEntry.bbox,
      category: finalCat,
      labelVi: finalLabelVi.slice(0, 64),
      confidence: bestEntry.stableConfidence,
      detectionConfidence: detConf,
      classificationConfidence: bestEntry.stableConfidence,
      fineGrainedClass: bestEntry.stableFineGrainedClass,
      classificationStatus: bestEntry.stableStatus,
      visualEvidence: mergedEvidence,
      isPhone: isPhoneObject(finalCat),
      surfaceSide: finalSide,
      isDistractor:
        finalCat === 'unknown electronic device' ? false : isDistractorObject(finalCat),
    });
  }

  return output;
}
