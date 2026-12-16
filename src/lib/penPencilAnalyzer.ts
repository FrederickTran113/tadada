/**
 * ============================================================================
 * TỆP: src/lib/penPencilAnalyzer.ts
 * VAI TRÒ: Bộ phân tích tín hiệu điểm ảnh chuyên sâu phân biệt Bút bi và Bút chì
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Kiểu dữ liệu kết quả & vùng đệm canvas dùng lại
 *   - PHẦN 2: Hàm phụ trợ nhận diện pixel da tay & chuyển đổi hệ màu HSV
 *   - PHẦN 3: Bộ quét đa góc tìm thân trụ cứng và phân loại chất liệu Bút bi / Bút chì
 * ============================================================================
 */

// ============================================================================
// PHẦN 1: KIỂU DỮ LIỆU KẾT QUẢ & VÙNG ĐỆM CANVAS DÙNG LẠI
// ============================================================================

/** Kết quả đánh giá cấu trúc thân trụ và bằng chứng phân biệt Bút bi / Bút chì */
export interface PenPencilAnalysis {
  detected: boolean;
  kind: 'pen' | 'pencil' | 'none';
  penScore: number;
  pencilScore: number;
  shaftScore: number;
  shaftSkinRatio: number;
  orientationDeg: number;
  aspectRatio: number;
  visualEvidence: string[];
}

let penProbeCanvas: HTMLCanvasElement | null = null;

/** Trả về canvas 64x64 dùng lại để trích xuất mẫu pixel vùng ROI */
function getPenProbeCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (!penProbeCanvas) {
    penProbeCanvas = document.createElement('canvas');
  }
  return penProbeCanvas;
}

// ============================================================================
// PHẦN 2: HÀM PHỤ TRỢ NHẬN DIỆN PIXEL DA TAY & CHUYỂN ĐỔI HỆ MÀU HSV
// ============================================================================

/** Kiểm tra pixel có thuộc vùng da người hay không (có loại trừ tông vàng vỏ bút chì #2) */
function isHumanSkinPixel(r: number, g: number, b: number): boolean {
  if (r <= 82 || g <= 36 || b <= 18) return false;
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  const delta = maxC - minC;
  if (delta < 12) return false;

  // Loại trừ tông vàng tươi / hổ phách của bút chì #2 (G bám sát R trong khi B rất thấp)
  const isYellowPencilTone = g >= r * 0.68 && b < g * 0.58 && delta >= 35;
  if (isYellowPencilTone) return false;

  return (
    r > g &&
    r > b &&
    r - minC >= 14 &&
    r - g >= 10 &&
    g >= b * 0.85
  );
}

/** Chuyển đổi giá trị màu RGB (0..255) sang không gian HSV (Hue độ, Saturation 0..1, Value 0..1) */
function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  const delta = maxC - minC;
  const v = maxC / 255;
  const s = maxC > 0 ? delta / maxC : 0;
  let h = 0;
  if (delta > 0) {
    if (maxC === r) h = ((g - b) / delta + (g < b ? 6 : 0)) * 60;
    else if (maxC === g) h = ((b - r) / delta + 2) * 60;
    else h = ((r - g) / delta + 4) * 60;
  }
  return { h, s, v };
}

// ============================================================================
// PHẦN 3: BỘ QUÉT ĐA GÓC TÌM THÂN TRỤ & PHÂN LOẠI BÚT BI / BÚT CHÌ
// ============================================================================

/**
 * Bộ phân tích cấu trúc hình học & pixel chi tiết cho bút trong vùng tay cầm hoặc vùng vật thể thon dài:
 * 1) Xác minh tồn tại thân trụ thẳng, hẹp, không phải da với hai biên song song đối xứng
 *    (loại bỏ cạnh bàn đơn lẻ, nếp gấp lòng bàn tay và ngón tay trần).
 * 2) Phân biệt Bút bi (vệt bóng phản xạ dọc thân, thân mực/nhựa/kim loại, cài áo/đầu nón kim loại)
 *    với Bút chì (thân gỗ/vàng/pastel nhám ít bóng, đầu gọt gỗ + ngòi chì hoặc tẩy hồng + vòng kim loại).
 */
export function analyzePenPencilSignals(
  source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement,
  normBox: { x: number; y: number; width: number; height: number }
): PenPencilAnalysis {
  const aspect = normBox.width / Math.max(0.01, normBox.height);
  const area = normBox.width * normBox.height;

  const empty: PenPencilAnalysis = {
    detected: false,
    kind: 'none',
    penScore: 0,
    pencilScore: 0,
    shaftScore: 0,
    shaftSkinRatio: 1,
    orientationDeg: 0,
    aspectRatio: aspect,
    visualEvidence: [],
  };

  if (area < 0.0012 || area > 0.36) return empty;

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

  if (srcW < 16 || srcH < 16) return empty;

  const canvas = getPenProbeCanvas();
  if (!canvas) return empty;

  const S = 64;
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return empty;

  const sx = Math.max(0, Math.floor(normBox.x * srcW));
  const sy = Math.max(0, Math.floor(normBox.y * srcH));
  const sw = Math.max(4, Math.min(srcW - sx, Math.ceil(normBox.width * srcW)));
  const sh = Math.max(4, Math.min(srcH - sy, Math.ceil(normBox.height * srcH)));

  try {
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, S, S);
  } catch {
    return empty;
  }

  // Mục 3.1: Rà quét vùng ROI về canvas 64x64 và tính bản đồ độ sáng + mặt nạ da tay
  const pixels = ctx.getImageData(0, 0, S, S).data;
  const lum = new Float32Array(S * S);
  const skinMask = new Uint8Array(S * S);
  for (let i = 0; i < S * S; i += 1) {
    const o = i * 4;
    const r = pixels[o];
    const g = pixels[o + 1];
    const b = pixels[o + 2];
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    if (isHumanSkinPixel(r, g, b)) {
      skinMask[i] = 1;
    }
  }

  const sampleRgbLum = (px: number, py: number) => {
    const ix = Math.max(0, Math.min(S - 1, Math.round(px)));
    const iy = Math.max(0, Math.min(S - 1, Math.round(py)));
    const idx = iy * S + ix;
    const o = idx * 4;
    return {
      r: pixels[o],
      g: pixels[o + 1],
      b: pixels[o + 2],
      l: lum[idx],
      skin: skinMask[idx] === 1,
    };
  };

  let bestScore = 0;
  let bestDeg = 0;
  let bestOffset = 0;
  let bestHalfWidth = 3;
  let bestSkinRatio = 1;

  const centerXY = (S - 1) * 0.5;
  const numLengthSamples = 26;
  const tHalfSpan = 24;

  // Mục 3.2: Quét 12 góc xoay (0°..165° bước 15°) tìm thân trụ cứng có hai biên đối xứng
  for (let deg = 0; deg < 180; deg += 15) {
    const rad = (deg * Math.PI) / 180;
    const cosT = Math.cos(rad);
    const sinT = Math.sin(rad);
    const nx = -sinT;
    const ny = cosT;

    for (let d = -20; d <= 20; d += 2) {
      for (const hw of [2.5, 4.0, 5.5]) {
        const outerDist = hw + 2.8;
        let twinContrastSum = 0;
        let hitCount = 0;
        let skinHits = 0;
        let validSamples = 0;
        let prevR = -1;
        let prevG = -1;
        let prevB = -1;
        let axialJumpSum = 0;
        let axialTransitions = 0;

        for (let si = 0; si < numLengthSamples; si += 1) {
          const t = -tHalfSpan + (si / (numLengthSamples - 1)) * (tHalfSpan * 2);
          const cx = centerXY + t * cosT + d * nx;
          const cy = centerXY + t * sinT + d * ny;
          if (cx < 4 || cx >= S - 4 || cy < 4 || cy >= S - 4) continue;

          const lx = cx - outerDist * nx;
          const ly = cy - outerDist * ny;
          const rx = cx + outerDist * nx;
          const ry = cy + outerDist * ny;
          if (lx < 1 || lx >= S - 1 || ly < 1 || ly >= S - 1 || rx < 1 || rx >= S - 1 || ry < 1 || ry >= S - 1) {
            continue;
          }

          validSamples += 1;
          const c = sampleRgbLum(cx, cy);
          const lOut = sampleRgbLum(lx, ly);
          const rOut = sampleRgbLum(rx, ry);

          if (c.skin) skinHits += 1;

          // Khoảng cách màu + độ sáng từ tâm thân trụ tới cả hai mép ngoài trái và phải
          const distL =
            Math.abs(c.l - lOut.l) * 0.65 +
            (Math.abs(c.r - lOut.r) + Math.abs(c.g - lOut.g) + Math.abs(c.b - lOut.b)) * 0.16;
          const distR =
            Math.abs(c.l - rOut.l) * 0.65 +
            (Math.abs(c.r - rOut.r) + Math.abs(c.g - rOut.g) + Math.abs(c.b - rOut.b)) * 0.16;

          // Yêu cầu cực tính sáng/tối đồng nhất ở cả 2 bên biên (loại cạnh bóng đổ hoặc mép bàn đơn)
          const diffLumL = c.l - lOut.l;
          const diffLumR = c.l - rOut.l;
          const sameLumSign = (diffLumL > 6 && diffLumR > 6) || (diffLumL < -6 && diffLumR < -6);
          const minSideDist = Math.min(distL, distR);

          if (minSideDist >= 11 && (sameLumSign || minSideDist >= 17) && !c.skin) {
            hitCount += 1;
            twinContrastSum += Math.min(48, minSideDist);
          }

          if (prevR >= 0 && !c.skin) {
            const axialDiff =
              (Math.abs(c.r - prevR) + Math.abs(c.g - prevG) + Math.abs(c.b - prevB)) / 3;
            axialJumpSum += axialDiff;
            axialTransitions += 1;
          }
          prevR = c.r;
          prevG = c.g;
          prevB = c.b;
        }

        if (validSamples < 14) continue;
        const hitRatio = hitCount / validSamples;
        const skinRatio = skinHits / validSamples;
        if (hitRatio < 0.50 || skinRatio > 0.34) continue;

        const avgTwinContrast = twinContrastSum / Math.max(1, hitCount);
        const avgAxialJump = axialTransitions > 0 ? axialJumpSum / axialTransitions : 40;
        const axialSmoothness = Math.max(0, Math.min(1, 1 - Math.max(0, avgAxialJump - 12) / 48));

        let score = 0;
        score += Math.min(0.42, (hitRatio - 0.35) * 0.72);
        score += Math.min(0.28, (avgTwinContrast - 9) / 72);
        score += axialSmoothness * 0.20;
        score += (1 - skinRatio) * 0.10;

        if (score > bestScore) {
          bestScore = score;
          bestDeg = deg;
          bestOffset = d;
          bestHalfWidth = hw;
          bestSkinRatio = skinRatio;
        }
      }
    }
  }

  const isSlenderBox = aspect >= 1.95 || aspect <= 0.51;
  if (bestScore < 0.38 && !isSlenderBox) {
    return empty;
  }

  // Mục 3.3: Trích xuất đặc trưng chất liệu và hai đầu bút dọc theo trục thắng cuộc
  const rad = (bestDeg * Math.PI) / 180;
  const cosT = Math.cos(rad);
  const sinT = Math.sin(rad);
  const nx = -sinT;
  const ny = cosT;

  let sampleTotal = 0;
  let glossyPeakCount = 0;
  let inkPlasticCount = 0;
  let yellowWoodCount = 0;
  let tanWoodTipCount = 0;
  let darkGraphiteTipCount = 0;
  let eraserPinkCount = 0;
  let metallicBandCount = 0;
  let clearCoreCount = 0;

  const endStats = [
    { start: 0, end: 5, tanWood: 0, darkCore: 0, pinkEraser: 0, metal: 0 },
    { start: 22, end: 27, tanWood: 0, darkCore: 0, pinkEraser: 0, metal: 0 },
  ];

  const shaftLums: number[] = [];
  for (let si = 0; si < 28; si += 1) {
    const t = -25 + (si / 27) * 50;
    const cx = centerXY + t * cosT + bestOffset * nx;
    const cy = centerXY + t * sinT + bestOffset * ny;
    if (cx < 2 || cx >= S - 2 || cy < 2 || cy >= S - 2) continue;

    // Lấy mẫu mặt cắt ngang (tâm + mép trên/dưới trong nửa bề rộng thân bút)
    const crossOffsets = [-bestHalfWidth * 0.55, 0, bestHalfWidth * 0.55];
    let minCrossLum = 255;
    let maxCrossLum = 0;
    let centerSample = sampleRgbLum(cx, cy);

    for (const co of crossOffsets) {
      const px = cx + co * nx;
      const py = cy + co * ny;
      const s = sampleRgbLum(px, py);
      if (s.l < minCrossLum) minCrossLum = s.l;
      if (s.l > maxCrossLum) maxCrossLum = s.l;
      if (co === 0) centerSample = s;
    }

    sampleTotal += 1;
    shaftLums.push(centerSample.l);
    const { h, s, v } = rgbToHsv(centerSample.r, centerSample.g, centerSample.b);
    const crossLumRange = maxCrossLum - minCrossLum;

    // Vệt phản xạ sáng bóng dọc thân (vỏ nhựa bóng hoặc kim loại của bút bi)
    if ((maxCrossLum >= 198 && crossLumRange >= 38) || (v >= 0.82 && crossLumRange >= 44)) {
      glossyPeakCount += 1;
    }

    // Vỏ bút bi trong suốt có ruột mực tối ở giữa (lõi tâm tối hơn rõ rệt so với hai thành trong suốt)
    if (centerSample.l < minCrossLum + 10 && maxCrossLum - centerSample.l >= 34 && maxCrossLum >= 145) {
      clearCoreCount += 1;
    }

    // Thân bút bi xanh dương / xanh đậm / đen bóng / bạc
    const isBlueOrNavyInk = h >= 184 && h <= 262 && s >= 0.22 && v >= 0.14;
    const isDarkGlossBarrel = v <= 0.26 && s <= 0.34 && crossLumRange >= 24;
    if (isBlueOrNavyInk || isDarkGlossBarrel) {
      inkPlasticCount += 1;
    }

    // Lớp sơn vàng / vàng mù tạt đặc trưng của bút chì truyền thống
    const isYellowPencil = h >= 28 && h <= 64 && s >= 0.30 && v >= 0.36;
    if (isYellowPencil) {
      yellowWoodCount += 1;
    }

    // Cổ gỗ gọt màu nâu nhạt ở đầu bút chì
    const isTanWood = h >= 20 && h <= 46 && s >= 0.16 && s <= 0.52 && v >= 0.44 && v <= 0.88;
    // Đầu gôm tẩy màu hồng / san hô ở đuôi bút chì
    const isPinkEraser = (h >= 325 || h <= 16) && s >= 0.16 && s <= 0.65 && v >= 0.50;
    // Đai kim loại nhôm bạc giữ tẩy hoặc cài bút mạ crôm
    const isMetalTrim = s <= 0.16 && v >= 0.48 && v <= 0.88;

    const isStartZone = si <= 6;
    const isEndZone = si >= 21;
    if (isStartZone || isEndZone) {
      const bucket = isStartZone ? endStats[0] : endStats[1];
      if (isTanWood) {
        tanWoodTipCount += 1;
        bucket.tanWood += 1;
      }
      if (centerSample.l <= 68) {
        darkGraphiteTipCount += 1;
        bucket.darkCore += 1;
      }
      if (isPinkEraser) {
        eraserPinkCount += 1;
        bucket.pinkEraser += 1;
      }
      if (isMetalTrim) {
        metallicBandCount += 1;
        bucket.metal += 1;
      }
    }
  }

  const denom = Math.max(1, sampleTotal);
  const glossyRatio = glossyPeakCount / denom;
  const inkPlasticRatio = inkPlasticCount / denom;
  const yellowWoodRatio = yellowWoodCount / denom;
  const clearCoreRatio = clearCoreCount / denom;

  const hasSharpenedWoodTip = endStats.some((e) => e.tanWood >= 1 && e.darkCore >= 1);
  const hasEraserFerruleTip = endStats.some((e) => e.pinkEraser >= 1 && e.metal >= 1);

  const shaftConfidence = Number(
    Math.min(0.96, Math.max(bestScore, isSlenderBox && bestSkinRatio < 0.35 ? 0.50 : 0)).toFixed(3)
  );

  let penScore = 0;
  let pencilScore = 0;
  const evidence: string[] = [];

  if (shaftConfidence >= 0.44) {
    evidence.push('slender_rigid_shaft');
    penScore += shaftConfidence * 0.48;
    pencilScore += shaftConfidence * 0.48;
  }

  // Mục 3.4: Tổng hợp điểm Bút bi dựa trên các bằng chứng phản xạ & ruột mực
  if (glossyRatio >= 0.08) {
    penScore += Math.min(0.24, 0.10 + glossyRatio * 0.42);
    evidence.push('glossy_specular_barrel');
  }
  if (inkPlasticRatio >= 0.18) {
    penScore += Math.min(0.20, 0.08 + inkPlasticRatio * 0.28);
    evidence.push('ballpoint_ink_barrel');
  }
  if (clearCoreRatio >= 0.12) {
    penScore += 0.16;
    evidence.push('clear_ink_core_tube');
  }
  if (metallicBandCount >= 2 && !hasEraserFerruleTip && !hasSharpenedWoodTip) {
    penScore += 0.10;
    evidence.push('metal_clip_or_cone_tip');
  }

  // Mục 3.5: Tổng hợp điểm Bút chì dựa trên màu gỗ, đầu chì, tẩy hồng và bề mặt nhám
  if (yellowWoodRatio >= 0.18) {
    pencilScore += Math.min(0.28, 0.14 + yellowWoodRatio * 0.32);
    evidence.push('yellow_pencil_barrel');
  }
  if (hasSharpenedWoodTip || (tanWoodTipCount >= 2 && darkGraphiteTipCount >= 1)) {
    pencilScore += 0.24;
    evidence.push('sharpened_wood_graphite_tip');
  }
  if (hasEraserFerruleTip || (eraserPinkCount >= 2 && metallicBandCount >= 1)) {
    pencilScore += 0.22;
    evidence.push('eraser_and_ferrule_cap');
  }
  if (glossyRatio <= 0.045 && shaftConfidence >= 0.50 && inkPlasticRatio < 0.15 && clearCoreRatio < 0.08) {
    pencilScore += 0.12;
    evidence.push('matte_barrel_finish');
  }

  penScore = Number(Math.min(0.96, Math.max(0, penScore)).toFixed(3));
  pencilScore = Number(Math.min(0.96, Math.max(0, pencilScore)).toFixed(3));

  const maxWritingScore = Math.max(penScore, pencilScore);
  const detected = shaftConfidence >= 0.46 && maxWritingScore >= 0.46 && bestSkinRatio <= 0.34;
  const kind: 'pen' | 'pencil' | 'none' = !detected
    ? 'none'
    : pencilScore >= penScore + 0.05
      ? 'pencil'
      : 'pen';

  return {
    detected,
    kind,
    penScore,
    pencilScore,
    shaftScore: shaftConfidence,
    shaftSkinRatio: Number(bestSkinRatio.toFixed(3)),
    orientationDeg: bestDeg,
    aspectRatio: Number(aspect.toFixed(3)),
    visualEvidence: evidence,
  };
}
