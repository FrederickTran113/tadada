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

export interface TemporalObjectTrackerState {
  nextSeq: number;
  entries: Map<string, TrackedObjectEntry>;
}

export function createTemporalTrackerState(): TemporalObjectTrackerState {
  return {
    nextSeq: 1,
    entries: new Map<string, TrackedObjectEntry>(),
  };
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
  return inter / Math.max(1e-5, a.width * a.height + b.width * b.height - inter);
}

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

const HANDHELD_ELECTRONIC_SET = new Set([
  'cell phone',
  'calculator',
  'unknown electronic device',
  'remote',
]);

/**
 * Applies frame-to-frame spatial tracking + confidence-weighted multi-frame confirmation & voting
 * so transient 1-frame noise does not cause false alerts or flip SMARTPHONE <-> HANDHELD_CALCULATOR.
 */
export function applyTemporalObjectVoting(
  state: TemporalObjectTrackerState,
  candidates: LiveDetectedObject[],
  nowMs: number,
  lang: 'vi' | 'en' = 'vi'
): LiveDetectedObject[] {
  // Prune stale tracks older than 2.8 seconds
  for (const [id, entry] of state.entries.entries()) {
    if (nowMs - entry.lastSeenMs > 2800) {
      state.entries.delete(id);
    }
  }

  const claimedTrackIds = new Set<string>();
  const output: LiveDetectedObject[] = [];

  for (const cand of candidates) {
    // Match candidate to existing spatial track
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
      // Fast-track ONLY ultra-confident confirmed detections; weak/uncertain detections wait for >=2 frames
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

    // Keep sliding window of last 2.2s (up to 7 frames)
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

    // Confidence-weighted voting across sliding window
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

    // Hysteresis: do not flip away from an established CONFIRMED class on a single frame unless strong opposing votes accumulate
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

    // Require >= 2 corroborating frames (or prior confirmed emission) to eliminate 1-frame hallucinations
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
