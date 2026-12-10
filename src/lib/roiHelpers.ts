import type { LandmarkPoint } from './visionEngine';

export interface NormalizedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HandGripRegion {
  box: NormalizedBox;
  pinchPoints: { x: number; y: number }[];
  wristPoint?: { x: number; y: number };
  pinchBox: NormalizedBox;
  wristBox?: NormalizedBox;
}

export interface FaceZoneBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DeskStudyZone {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type InteractionZoneKind = 'hand' | 'face' | 'desk';

export function boxIoU(a: NormalizedBox, b: NormalizedBox): number {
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

export function toSafeRoi(box: NormalizedBox, pad = 0.05) {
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

export function computeHandGripRegions(landmarksList: { x: number; y: number }[][]): HandGripRegion[] {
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

export function isBoxNearHandGrip(box: NormalizedBox, handBoxes: HandGripRegion[]): boolean {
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

export function isBoxNearWrist(box: NormalizedBox, handBoxes: HandGripRegion[]): boolean {
  for (const h of handBoxes) {
    const w = h.wristPoint;
    if (!w) continue;
    if (
      w.x >= box.x - 0.07 &&
      w.x <= box.x + box.width + 0.07 &&
      w.y >= box.y - 0.07 &&
      w.y <= box.y + box.height + 0.07
    ) {
      return true;
    }
  }
  return false;
}

export function computeFaceZones(faces: LandmarkPoint[][]): FaceZoneBox[] {
  return faces
    .filter((pts) => pts.length >= 10)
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
      const fw = Math.max(0.06, maxX - minX);
      const fh = Math.max(0.08, maxY - minY);
      const x = Math.max(0, minX - fw * 0.28);
      const y = Math.max(0, minY - fh * 0.24);
      const right = Math.min(1, maxX + fw * 0.28);
      const bottom = Math.min(1, maxY + fh * 0.22);
      return {
        x,
        y,
        width: Math.max(0.08, right - x),
        height: Math.max(0.1, bottom - y),
      };
    });
}

/**
 * Infers each student's study desk surface directly below/in front of their face zone,
 * keeping background walls & upper ceiling clutter excluded while capturing desk items.
 */
export function computeDeskZones(faceZones: FaceZoneBox[]): DeskStudyZone[] {
  if (!faceZones.length) {
    // Fallback lower-center desk band if student bowed completely out of frame temporarily
    return [{ x: 0.08, y: 0.50, width: 0.84, height: 0.49 }];
  }
  return faceZones.map((fz) => {
    const cx = fz.x + fz.width * 0.5;
    const spanW = Math.max(0.28, fz.width * 2.2);
    const left = Math.max(0.02, cx - spanW * 0.5);
    const right = Math.min(0.98, cx + spanW * 0.5);
    const top = Math.max(0.32, Math.min(0.84, fz.y + fz.height * 0.68));
    const bottom = 0.99;
    return {
      x: left,
      y: top,
      width: Math.max(0.18, right - left),
      height: Math.max(0.12, bottom - top),
    };
  });
}

export function isBoxNearFaceZone(box: NormalizedBox, faceZones: FaceZoneBox[]): boolean {
  const boxArea = box.width * box.height;
  if (boxArea > 0.36 || box.width > 0.65 || box.height > 0.65) return false;
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.5;
  for (const fz of faceZones) {
    if (cx >= fz.x && cx <= fz.x + fz.width && cy >= fz.y && cy <= fz.y + fz.height) {
      return true;
    }
    const x1 = Math.max(box.x, fz.x);
    const y1 = Math.max(box.y, fz.y);
    const x2 = Math.min(box.x + box.width, fz.x + fz.width);
    const y2 = Math.min(box.y + box.height, fz.y + fz.height);
    const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    if (inter <= 0) continue;
    const union = Math.max(1e-5, boxArea + fz.width * fz.height - inter);
    if (inter / Math.max(1e-5, boxArea) >= 0.25 || inter / union >= 0.08) {
      return true;
    }
  }
  return false;
}

export function isBoxOnDeskZone(box: NormalizedBox, deskZones: DeskStudyZone[]): boolean {
  const boxArea = box.width * box.height;
  if (boxArea > 0.36 || box.width > 0.68 || box.height > 0.68) return false;
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.5;
  if (cy < 0.30) return false;
  for (const dz of deskZones) {
    if (cx >= dz.x && cx <= dz.x + dz.width && cy >= dz.y && cy <= dz.y + dz.height) {
      return true;
    }
    const x1 = Math.max(box.x, dz.x);
    const y1 = Math.max(box.y, dz.y);
    const x2 = Math.min(box.x + box.width, dz.x + dz.width);
    const y2 = Math.min(box.y + box.height, dz.y + dz.height);
    const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    if (inter > 0 && inter / Math.max(1e-5, boxArea) >= 0.35) {
      return true;
    }
  }
  return false;
}

export function classifyObjectInteractionZone(
  box: NormalizedBox,
  handBoxes: HandGripRegion[],
  faceZones: FaceZoneBox[],
  deskZones: DeskStudyZone[]
): InteractionZoneKind | null {
  if (box.width * box.height > 0.42) return null;
  if (isBoxNearHandGrip(box, handBoxes) || isBoxNearWrist(box, handBoxes)) return 'hand';
  if (isBoxNearFaceZone(box, faceZones)) return 'face';
  if (isBoxOnDeskZone(box, deskZones)) return 'desk';
  return null;
}

/**
 * Returns true when a candidate box substantially encompasses a detected student face itself
 * rather than a smaller object merely held near the mouth/ear/chin.
 */
export function isBoxDominatedByFace(
  box: NormalizedBox,
  faceZones: FaceZoneBox[]
): boolean {
  const boxArea = Math.max(1e-5, box.width * box.height);
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.5;
  for (const fz of faceZones) {
    const faceArea = Math.max(1e-5, fz.width * fz.height);
    const x1 = Math.max(box.x, fz.x);
    const y1 = Math.max(box.y, fz.y);
    const x2 = Math.min(box.x + box.width, fz.x + fz.width);
    const y2 = Math.min(box.y + box.height, fz.y + fz.height);
    const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    if (inter <= 0) continue;
    const coverBox = inter / boxArea;
    const coverFace = inter / faceArea;
    const centerInCoreFace =
      cx >= fz.x + fz.width * 0.16 &&
      cx <= fz.x + fz.width * 0.84 &&
      cy >= fz.y + fz.height * 0.14 &&
      cy <= fz.y + fz.height * 0.86;
    if (coverBox >= 0.46 && coverFace >= 0.40) return true;
    if (centerInCoreFace && coverFace >= 0.45 && boxArea <= faceArea * 2.1) return true;
  }
  return false;
}

export function isBoxOnStudentHandOrFace(
  box: NormalizedBox,
  handBoxes: HandGripRegion[],
  faceZones: FaceZoneBox[]
): boolean {
  if (box.width * box.height > 0.45) return false;
  return (
    isBoxNearHandGrip(box, handBoxes) ||
    isBoxNearWrist(box, handBoxes) ||
    isBoxNearFaceZone(box, faceZones)
  );
}
