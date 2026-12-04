export type PhoneSurfaceSide = 'front' | 'back' | 'unknown';

export interface PhoneSurfaceAnalysis {
  isPhoneAspect: boolean;
  frontScore: number;
  backScore: number;
  surfaceSide: PhoneSurfaceSide;
  reason: string;
}

let probeCanvas: HTMLCanvasElement | null = null;

function getProbeCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (!probeCanvas) {
    probeCanvas = document.createElement('canvas');
  }
  return probeCanvas;
}

/**
 * Analyzes an ROI on a video frame or image canvas to distinguish:
 * 1) Phone Front Screen (dark slim bezel + coherent inner rectangular display luminance/UI blocks)
 * 2) Phone Back / Protective Case (upper-corner camera-lens cluster + dark lens cavities + flash ring/glint or center MagSafe ring)
 * Also guards against flat text-filled book pages and horizontal-zipper fabric pencil cases.
 */
export function analyzePhoneSurfaceSignals(
  source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement,
  normBox: { x: number; y: number; width: number; height: number }
): PhoneSurfaceAnalysis {
  const aspect = normBox.width / Math.max(0.01, normBox.height);
  const area = normBox.width * normBox.height;
  const isPortraitPhone = aspect >= 0.32 && aspect <= 0.88;
  const isLandscapePhone = aspect >= 1.18 && aspect <= 2.7;
  const isPhoneAspect = (isPortraitPhone || isLandscapePhone) && area >= 0.005 && area <= 0.42;

  const fallback: PhoneSurfaceAnalysis = {
    isPhoneAspect,
    frontScore: 0,
    backScore: 0,
    surfaceSide: 'unknown',
    reason: 'geometry-only',
  };

  if (!isPhoneAspect) return fallback;

  const srcW =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth || source.width
        : source.width;
  const srcH =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight || source.height
        : source.height;

  if (srcW < 16 || srcH < 16) return fallback;

  const canvas = getProbeCanvas();
  if (!canvas) return fallback;

  const S = 64;
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return fallback;

  const sx = Math.max(0, Math.floor(normBox.x * srcW));
  const sy = Math.max(0, Math.floor(normBox.y * srcH));
  const sw = Math.max(4, Math.min(srcW - sx, Math.ceil(normBox.width * srcW)));
  const sh = Math.max(4, Math.min(srcH - sy, Math.ceil(normBox.height * srcH)));

  try {
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, S, S);
  } catch {
    return fallback;
  }

  const pixels = ctx.getImageData(0, 0, S, S).data;
  const lum = new Float32Array(S * S);
  for (let i = 0; i < S * S; i += 1) {
    const o = i * 4;
    lum[i] = 0.299 * pixels[o] + 0.587 * pixels[o + 1] + 0.114 * pixels[o + 2];
  }

  // 1. Front Screen Score: slim dark bezel enclosing uniform illuminated screen OR crisp dark UI slab
  let borderSum = 0;
  let borderCount = 0;
  let innerSum = 0;
  let innerCount = 0;
  for (let y = 2; y < S - 2; y += 1) {
    for (let x = 2; x < S - 2; x += 1) {
      const v = lum[y * S + x];
      const inBezelBand = x < 8 || x >= S - 8 || y < 8 || y >= S - 8;
      if (inBezelBand) {
        borderSum += v;
        borderCount += 1;
      } else if (x >= 11 && x < S - 11 && y >= 11 && y < S - 11) {
        innerSum += v;
        innerCount += 1;
      }
    }
  }
  const borderMean = borderSum / Math.max(1, borderCount);
  const innerMean = innerSum / Math.max(1, innerCount);

  let innerVarSum = 0;
  let innerHighContrastEdges = 0;
  for (let y = 11; y < S - 11; y += 1) {
    for (let x = 11; x < S - 11; x += 1) {
      const v = lum[y * S + x];
      const d = v - innerMean;
      innerVarSum += d * d;
      const gx = Math.abs(lum[y * S + x + 1] - lum[y * S + x - 1]);
      const gy = Math.abs(lum[(y + 1) * S + x] - lum[(y - 1) * S + x]);
      if (gx + gy > 48) innerHighContrastEdges += 1;
    }
  }
  const innerStd = Math.sqrt(innerVarSum / Math.max(1, innerCount));

  // Glowing lit screen inside darker bezel OR dark glass screen with crisp glossy gradient
  let frontScore = 0;
  const screenOverBezel = innerMean - borderMean;
  if (screenOverBezel >= 22 && borderMean < 115) {
    frontScore += Math.min(0.55, (screenOverBezel - 15) / 65);
  } else if (borderMean < 68 && innerMean < 85 && innerStd < 28) {
    // Screen off / dark screen slab
    frontScore += 0.36;
  }
  if (innerStd >= 14 && innerStd <= 62 && borderMean < 100) {
    frontScore += 0.18;
  }

  // 2. Back Camera Island / Multi-Lens & Case Score
  // Scan all 4 corner quadrants (top-left, top-right, bottom-left, bottom-right) so upside-down or rotated phones work too!
  const quadrants = [
    { name: 'top-left', x0: 4, y0: 4, x1: 30, y1: 28 },
    { name: 'top-right', x0: 34, y0: 4, x1: 60, y1: 28 },
    { name: 'bottom-left', x0: 4, y0: 36, x1: 30, y1: 60 },
    { name: 'bottom-right', x0: 34, y0: 36, x1: 60, y1: 60 },
  ];

  let bestCornerClusterScore = 0;
  for (const q of quadrants) {
    let qSum = 0;
    let qCnt = 0;
    let darkLensPixels = 0;
    let brightGlintPixels = 0;
    let ringEdges = 0;

    for (let y = q.y0; y < q.y1; y += 1) {
      for (let x = q.x0; x < q.x1; x += 1) {
        const v = lum[y * S + x];
        qSum += v;
        qCnt += 1;
        if (v < 46) darkLensPixels += 1;
        if (v > 185) brightGlintPixels += 1;
        const grad =
          Math.abs(lum[y * S + x + 1] - lum[y * S + x - 1]) +
          Math.abs(lum[(y + 1) * S + x] - lum[(y - 1) * S + x]);
        if (grad > 55) ringEdges += 1;
      }
    }

    // Check contrast between this corner quadrant and rest of body (case background)
    const qMean = qSum / Math.max(1, qCnt);
    const darkRatio = darkLensPixels / Math.max(1, qCnt);
    const edgeRatio = ringEdges / Math.max(1, qCnt);
    const hasGlintOrFlash = brightGlintPixels >= 2 && brightGlintPixels <= Math.round(qCnt * 0.22);

    // Camera bump typically has concentrated dark lenses (8%..55%), high circular ring edge density, and optional flash/specular highlight
    let score = 0;
    if (darkRatio >= 0.07 && darkRatio <= 0.58 && edgeRatio >= 0.08 && edgeRatio <= 0.45) {
      score += 0.34;
    }
    if (Math.abs(qMean - innerMean) >= 14) {
      score += 0.16;
    }
    if (hasGlintOrFlash && darkRatio >= 0.06) {
      score += 0.18;
    }
    // Check circular pocket peaks (dark center surrounded by brighter ring at radius ~3px)
    let lensCenters = 0;
    for (let y = q.y0 + 3; y < q.y1 - 3; y += 2) {
      for (let x = q.x0 + 3; x < q.x1 - 3; x += 2) {
        const center = lum[y * S + x];
        if (center > 54) continue;
        const ring =
          (lum[(y - 3) * S + x] +
            lum[(y + 3) * S + x] +
            lum[y * S + (x - 3)] +
            lum[y * S + (x + 3)]) /
          4;
        if (ring - center >= 24) {
          lensCenters += 1;
        }
      }
    }
    if (lensCenters >= 1) {
      score += Math.min(0.28, 0.14 + lensCenters * 0.06);
    }

    if (score > bestCornerClusterScore) {
      bestCornerClusterScore = score;
    }
  }

  // Uniform back glass / matte case body outside the corner camera module boosts back-face confidence
  let lowerBodyVarSum = 0;
  let lowerBodySum = 0;
  let lowerBodyCnt = 0;
  for (let y = 30; y < S - 8; y += 1) {
    for (let x = 12; x < S - 12; x += 1) {
      lowerBodySum += lum[y * S + x];
      lowerBodyCnt += 1;
    }
  }
  const lowerBodyMean = lowerBodySum / Math.max(1, lowerBodyCnt);
  for (let y = 30; y < S - 8; y += 1) {
    for (let x = 12; x < S - 12; x += 1) {
      const d = lum[y * S + x] - lowerBodyMean;
      lowerBodyVarSum += d * d;
    }
  }
  const lowerBodyStd = Math.sqrt(lowerBodyVarSum / Math.max(1, lowerBodyCnt));
  const smoothCaseBonus = lowerBodyStd < 26 ? 0.14 : lowerBodyStd < 38 ? 0.06 : 0;

  let backScore = Math.min(0.95, bestCornerClusterScore + (bestCornerClusterScore >= 0.3 ? smoothCaseBonus : 0));

  // Penalize noisy paper pages (lots of uniform fine edges everywhere across the inner body)
  const edgeDensity = innerHighContrastEdges / Math.max(1, innerCount);
  if (edgeDensity > 0.34 && bestCornerClusterScore < 0.48) {
    backScore *= 0.6;
    frontScore *= 0.72;
  }

  frontScore = Number(Math.min(0.95, Math.max(0, frontScore)).toFixed(3));
  backScore = Number(Math.min(0.95, Math.max(0, backScore)).toFixed(3));

  let surfaceSide: PhoneSurfaceSide = 'unknown';
  if (backScore >= 0.42 && backScore >= frontScore + 0.06) {
    surfaceSide = 'back';
  } else if (frontScore >= 0.42 && frontScore >= backScore) {
    surfaceSide = 'front';
  }

  return {
    isPhoneAspect,
    frontScore,
    backScore,
    surfaceSide,
    reason:
      surfaceSide === 'back'
        ? 'corner-camera-cluster'
        : surfaceSide === 'front'
          ? 'bezel-screen-contrast'
          : 'geometry-only',
  };
}
