/**
 * ============================================================================
 * TỆP: src/lib/phoneSurfaceAnalyzer.ts
 * VAI TRÒ: Bộ phân tích cấu trúc bề mặt ROI phân biệt Điện thoại (mặt trước/sau),
 *          Máy tính cầm tay và Khối Rubik 3x3
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Kiểu dữ liệu bề mặt & hàm phụ trợ kiểm tra pixel da người
 *   - PHẦN 2: Phân tích lưới màu Rubik & lưới phím bấm Máy tính cầm tay
 *   - PHẦN 3: Phân tích màn hình mặt trước & cụm camera mặt sau Điện thoại
 * ============================================================================
 */

// ============================================================================
// PHẦN 1: KIỂU DỮ LIỆU BỀ MẶT & HÀM PHỤ TRỢ KIỂM TRA PIXEL DA NGƯỜI
// ============================================================================

/** Phía bề mặt của điện thoại khi nhận diện được */
export type PhoneSurfaceSide = 'front' | 'back' | 'unknown';

/** Kết quả chấm điểm bề mặt vật thể trong vùng ROI */
export interface PhoneSurfaceAnalysis {
  isPhoneAspect: boolean;
  isRubikAspect: boolean;
  isCalculatorAspect: boolean;
  frontScore: number;
  backScore: number;
  calculatorScore: number;
  rubikScore: number;
  skinRatio?: number;
  surfaceSide: PhoneSurfaceSide;
  visualEvidence: string[];
  reason: string;
}

/** Kiểm tra pixel có mang sắc tố da người (dùng để chống nhận diện nhầm mặt/tay thành máy tính/điện thoại) */
export function isSurfaceSkinPixel(r: number, g: number, b: number): boolean {
  if (r <= 68 || g <= 32 || b <= 16) return false;
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  if (maxC - minC < 12) return false;
  return r > g && r > b && r - g >= 8 && g >= b * 0.82;
}

let probeCanvas: HTMLCanvasElement | null = null;

/** Trả về canvas 64x64 dùng lại để trích mẫu bề mặt ROI */
function getProbeCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (!probeCanvas) {
    probeCanvas = document.createElement('canvas');
  }
  return probeCanvas;
}

// ============================================================================
// PHẦN 2: PHÂN TÍCH LƯỚI MÀU RUBIK & LƯỚI PHÍM BẤM MÁY TÍNH CẦM TAY
// ============================================================================

/**
 * Phân tích một vùng ROI trên khung hình video hoặc ảnh để phân biệt bằng chứng thị giác:
 * 1) Mặt trước Điện thoại (màn hình cảm ứng lớn + viền tối mỏng + giao diện mượt)
 * 2) Mặt sau / Ốp lưng Điện thoại (cụm camera góc + hốc ống kính tối + đèn flash + lưng máy mịn)
 * 3) Máy tính cầm tay (lưới phím vật lý lặp theo hàng/cột + ô LCD nhỏ gọn phía trên)
 * 4) Khối Rubik (các cụm màu sticker chuẩn phân bố theo lưới 3x3 và rãnh đen)
 */
export function analyzePhoneSurfaceSignals(
  source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement,
  normBox: { x: number; y: number; width: number; height: number }
): PhoneSurfaceAnalysis {
  const aspect = normBox.width / Math.max(0.01, normBox.height);
  const area = normBox.width * normBox.height;
  const isPortraitPhone = aspect >= 0.30 && aspect <= 0.88;
  const isLandscapePhone = aspect >= 1.18 && aspect <= 2.7;
  const isPhoneAspect = (isPortraitPhone || isLandscapePhone) && area >= 0.005 && area <= 0.45;
  const isRubikAspect = aspect >= 0.56 && aspect <= 1.72 && area >= 0.0035 && area <= 0.36;
  const isCalculatorAspect = aspect >= 0.28 && aspect <= 2.60 && area >= 0.0035 && area <= 0.48;

  const fallback: PhoneSurfaceAnalysis = {
    isPhoneAspect,
    isRubikAspect,
    isCalculatorAspect,
    frontScore: 0,
    backScore: 0,
    calculatorScore: 0,
    rubikScore: 0,
    skinRatio: 0,
    surfaceSide: 'unknown',
    visualEvidence: ['insufficient_surface_detail'],
    reason: 'geometry-only',
  };

  if (!isPhoneAspect && !isRubikAspect && !isCalculatorAspect) return fallback;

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
  const skinMask = new Uint8Array(S * S);
  let innerSkinPx = 0;
  let innerCenterSkinPx = 0;
  let outerSkinChecked = 0;
  let centerSkinChecked = 0;
  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      const i = y * S + x;
      const o = i * 4;
      const r = pixels[o];
      const g = pixels[o + 1];
      const b = pixels[o + 2];
      lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
      const isSkin = isSurfaceSkinPixel(r, g, b);
      if (isSkin) skinMask[i] = 1;
      if (x >= 8 && x <= 55 && y >= 8 && y <= 55) {
        outerSkinChecked += 1;
        if (isSkin) innerSkinPx += 1;
      }
      if (x >= 14 && x <= 49 && y >= 14 && y <= 49) {
        centerSkinChecked += 1;
        if (isSkin) innerCenterSkinPx += 1;
      }
    }
  }
  const overallSkinRatio = innerSkinPx / Math.max(1, outerSkinChecked);
  const centerSkinRatio = innerCenterSkinPx / Math.max(1, centerSkinChecked);
  const skinRatio = Number(Math.max(overallSkinRatio, centerSkinRatio * 0.96).toFixed(3));

  // Mục 2.1: Nhận diện lưới màu & cụm ô sticker khối Rubik (áp dụng cho khung hình vuông/gần vuông)
  let rubikScore = 0;
  const rubikEvidence: string[] = [];
  if (isRubikAspect) {
    // Phân nhóm các pixel vùng trong [8..55] vào 7 nhóm màu Rubik/rãnh đen:
    // 0: Đỏ, 1: Cam, 2: Vàng, 3: Xanh lá, 4: Xanh dương, 5: Trắng, 6: Rãnh đen, -1: Khác/da tay
    const bucketGrid = new Int8Array(S * S).fill(-1);
    const globalCounts = new Int32Array(7);
    let innerPixels = 0;

    for (let y = 8; y <= 55; y += 1) {
      for (let x = 8; x <= 55; x += 1) {
        const idx = y * S + x;
        const o = idx * 4;
        const r = pixels[o];
        const g = pixels[o + 1];
        const b = pixels[o + 2];
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const delta = maxC - minC;
        const val = maxC / 255;
        const sat = maxC > 0 ? delta / maxC : 0;

        let bucket = -1;
        if (val <= 0.21) {
          bucket = 6; // Black plastic frame / groove
        } else if (sat <= 0.22 && val >= 0.64) {
          bucket = 5; // Crisp white sticker
        } else if (sat >= 0.34 && val >= 0.22 && delta >= 28) {
          let hue = 0;
          if (maxC === r) {
            hue = ((g - b) / delta + (g < b ? 6 : 0)) * 60;
          } else if (maxC === g) {
            hue = ((b - r) / delta + 2) * 60;
          } else {
            hue = ((r - g) / delta + 4) * 60;
          }
          if ((hue < 13 || hue >= 338) && sat >= 0.42) {
            bucket = 0; // Đỏ
          } else if (hue >= 13 && hue < 34 && sat >= 0.50 && val >= 0.34) {
            bucket = 1; // Cam đậm (ngưỡng S cao để tránh trùng da người nhạt)
          } else if (hue >= 34 && hue < 72 && sat >= 0.42 && val >= 0.36) {
            bucket = 2; // Vàng
          } else if (hue >= 72 && hue < 168 && sat >= 0.32) {
            bucket = 3; // Xanh lá
          } else if (hue >= 168 && hue < 258 && sat >= 0.34) {
            bucket = 4; // Xanh dương
          }
        }
        bucketGrid[idx] = bucket;
        if (bucket >= 0) globalCounts[bucket] += 1;
        innerPixels += 1;
      }
    }

    // Chia lưới [8..55] thành 6x6 ô (mỗi ô 8x8 px) để xác minh các miếng sticker đồng nhất
    let solidTileCount = 0;
    let solidWhiteTiles = 0;
    const solidVividHues = new Set<number>();
    for (let cy = 0; cy < 6; cy += 1) {
      for (let cx = 0; cx < 6; cx += 1) {
        const cellCounts = new Int32Array(7);
        for (let dy = 0; dy < 8; dy += 1) {
          const y = 8 + cy * 8 + dy;
          for (let dx = 0; dx < 8; dx += 1) {
            const x = 8 + cx * 8 + dx;
            const b = bucketGrid[y * S + x];
            if (b >= 0 && b <= 5) cellCounts[b] += 1;
          }
        }
        let bestBucket = -1;
        let bestCnt = 0;
        for (let b = 0; b <= 5; b += 1) {
          if (cellCounts[b] > bestCnt) {
            bestCnt = cellCounts[b];
            bestBucket = b;
          }
        }
        // Yêu cầu ít nhất 42% (27/64 px) cùng màu sticker trong một ô
        if (bestBucket >= 0 && bestCnt >= 27) {
          solidTileCount += 1;
          if (bestBucket <= 4) solidVividHues.add(bestBucket);
          else if (bestBucket === 5) solidWhiteTiles += 1;
        }
      }
    }

    // Đo độ chuyển màu sắc nét theo trục dọc/ngang (biên các ô 3x3 và rãnh nhựa đen)
    const rowColorJump = new Float32Array(48);
    const colColorJump = new Float32Array(48);
    let strongColorEdges = 0;
    for (let y = 8; y <= 55; y += 1) {
      for (let x = 8; x <= 55; x += 1) {
        const idx = y * S + x;
        const o = idx * 4;
        const oR = (idx + 1) * 4;
        const oD = ((y + 1) * S + x) * 4;
        const diffX =
          Math.abs(pixels[oR] - pixels[o]) +
          Math.abs(pixels[oR + 1] - pixels[o + 1]) +
          Math.abs(pixels[oR + 2] - pixels[o + 2]);
        const diffY =
          Math.abs(pixels[oD] - pixels[o]) +
          Math.abs(pixels[oD + 1] - pixels[o + 1]) +
          Math.abs(pixels[oD + 2] - pixels[o + 2]);
        rowColorJump[y - 8] += diffY;
        colColorJump[x - 8] += diffX;
        if (diffX >= 105 || diffY >= 105) {
          strongColorEdges += 1;
        }
      }
    }

    const countColorPeaks = (arr: Float32Array): number => {
      let sum = 0;
      for (let i = 0; i < arr.length; i += 1) sum += arr[i];
      const avg = sum / Math.max(1, arr.length);
      let peaks = 0;
      for (let i = 2; i < arr.length - 2; i += 1) {
        if (arr[i] > arr[i - 1] && arr[i] >= arr[i + 1] && arr[i] > avg * 1.18) {
          peaks += 1;
          i += 2;
        }
      }
      return peaks;
    };

    const rowColorPeaks = countColorPeaks(rowColorJump);
    const colColorPeaks = countColorPeaks(colColorJump);
    const vividPixelTotal =
      globalCounts[0] + globalCounts[1] + globalCounts[2] + globalCounts[3] + globalCounts[4];
    const vividRatio = vividPixelTotal / Math.max(1, innerPixels);
    const blackGrooveRatio = globalCounts[6] / Math.max(1, innerPixels);
    const colorEdgeRatio = strongColorEdges / Math.max(1, innerPixels);

    // Yêu cầu có bằng chứng màu phi-da-người (xanh lá/xanh dương/vàng hoặc từ 3 màu khối trở lên) để tay không bao giờ bị báo nhầm Rubik
    const hasNonSkinSolidHue =
      solidVividHues.has(2) || solidVividHues.has(3) || solidVividHues.has(4);
    const hasMultiHueProof =
      solidVividHues.size >= 3 ||
      (solidVividHues.size >= 2 && (hasNonSkinSolidHue || solidWhiteTiles >= 2));

    if (hasMultiHueProof && vividRatio >= 0.12 && solidTileCount >= 4 && skinRatio < 0.35) {
      if (solidVividHues.size >= 4) rubikScore += 0.46;
      else if (solidVividHues.size === 3) rubikScore += 0.38;
      else rubikScore += 0.28;

      if (hasNonSkinSolidHue) rubikScore += 0.12;
      if (solidTileCount >= 6) {
        rubikScore += Math.min(0.26, 0.12 + (solidTileCount - 5) * 0.02);
        rubikEvidence.push('rubik_sticker_tiles');
      }
      if (rowColorPeaks >= 2 && colColorPeaks >= 2) {
        rubikScore += 0.18;
        rubikEvidence.push('rubik_3x3_color_grid');
      } else if (colorEdgeRatio >= 0.08) {
        rubikScore += 0.10;
      }
      if (blackGrooveRatio >= 0.03 && blackGrooveRatio <= 0.48) {
        rubikScore += 0.08;
      }
      if (solidWhiteTiles >= 2) {
        rubikScore += 0.06;
      }
      rubikEvidence.unshift('rubik_multi_hue_clusters');
    }
    rubikScore = Number(Math.min(0.96, Math.max(0, rubikScore)).toFixed(3));
  }

  // Mục 2.2: Bộ phân tích bàn phím máy tính cầm tay đa hướng & cửa sổ LCD gọn
  // Đánh giá lưới phím vật lý lặp đều (cả hai cực: phím sáng trên nền tối HOẶC phím tối trên nền sáng),
  // dao động hàng/cột nút bấm, phím chức năng nổi bật (AC/DEL/SHIFT/ON) và màn hình LCD nhỏ
  // trên đủ mọi góc cầm dọc, ngang, lộn ngược và cận cảnh bàn tay.
  let calculatorScore = 0;
  let bestKeypadEdgeRatio = 0;
  const calcEvidence: string[] = [];

  if (isCalculatorAspect) {
    const countOscillationPeaks = (arr: number[], minProminence: number): number => {
      if (arr.length < 5) return 0;
      const avg = arr.reduce((a, b) => a + b, 0) / arr.length;
      let peaks = 0;
      for (let i = 1; i < arr.length - 1; i += 1) {
        if (arr[i] > arr[i - 1] && arr[i] >= arr[i + 1] && arr[i] - avg >= minProminence) {
          peaks += 1;
          i += 1;
        }
      }
      return peaks;
    };

    // Phát hiện các phím chức năng màu nhấn nhỏ (đỏ/cam/xanh/hồng như AC, DEL, SHIFT, ALPHA)
    let accentKeyPixels = 0;
    let neutralBodyOrKeyPixels = 0;
    const totalCheckPx = 48 * 48;
    for (let y = 8; y <= 55; y += 1) {
      for (let x = 8; x <= 55; x += 1) {
        const o = (y * S + x) * 4;
        const r = pixels[o];
        const g = pixels[o + 1];
        const b = pixels[o + 2];
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
        if (sat >= 0.42 && maxC >= 70) {
          accentKeyPixels += 1;
        } else if (sat <= 0.24) {
          neutralBodyOrKeyPixels += 1;
        }
      }
    }
    const accentRatio = accentKeyPixels / totalCheckPx;
    const neutralRatio = neutralBodyOrKeyPixels / totalCheckPx;
    const hasAccentFunctionKeys = accentRatio >= 0.015 && accentRatio <= 0.24 && neutralRatio >= 0.48;

    interface CalcSplitRegion {
      kx0: number;
      ky0: number;
      kx1: number;
      ky1: number;
      lx0?: number;
      ly0?: number;
      lx1?: number;
      ly1?: number;
    }

    const splits: CalcSplitRegion[] = [
      // Máy tính cầm tay dựng thẳng chuẩn (LCD trên + bàn phím dưới)
      { kx0: 8, ky0: 25, kx1: 55, ky1: 57, lx0: 9, ly0: 7, lx1: 54, ly1: 23 },
      // Máy tính cầm ngược đầu
      { kx0: 8, ky0: 7, kx1: 55, ky1: 39, lx0: 9, ly0: 41, lx1: 54, ly1: 57 },
      // Cầm ngang / nghiêng LCD trái + bàn phím phải
      { kx0: 25, ky0: 8, kx1: 57, ky1: 55, lx0: 7, ly0: 9, lx1: 23, ly1: 54 },
      // Cầm ngang / nghiêng LCD phải + bàn phím trái
      { kx0: 7, ky0: 8, kx1: 39, ky1: 55, lx0: 41, ly0: 9, lx1: 57, ly1: 54 },
      // Ảnh cắt cận cảnh bàn phím chiếm trọn vùng ROI
      { kx0: 8, ky0: 8, kx1: 55, ky1: 55 },
    ];

    for (const sp of splits) {
      const kw = sp.kx1 - sp.kx0 + 1;
      const kh = sp.ky1 - sp.ky0 + 1;
      const rowEnergy: number[] = [];
      const colEnergy: number[] = [];
      let keypadGridEdges = 0;
      let keypadTotal = 0;
      let keypadSum = 0;

      for (let y = sp.ky0; y <= sp.ky1; y += 1) {
        let rGrad = 0;
        for (let x = sp.kx0; x <= sp.kx1; x += 1) {
          const v = lum[y * S + x];
          keypadSum += v;
          keypadTotal += 1;
          const gx = Math.abs(lum[y * S + x + 1] - lum[y * S + x - 1]);
          const gy = Math.abs(lum[(y + 1) * S + x] - lum[(y - 1) * S + x]);
          rGrad += gx + gy;
          if (gx + gy > 36) keypadGridEdges += 1;
        }
        rowEnergy.push(rGrad / Math.max(1, kw));
      }

      const keypadMean = keypadSum / Math.max(1, keypadTotal);
      let keypadVarSum = 0;
      for (let y = sp.ky0; y <= sp.ky1; y += 1) {
        for (let x = sp.kx0; x <= sp.kx1; x += 1) {
          const d = lum[y * S + x] - keypadMean;
          keypadVarSum += d * d;
        }
      }
      const keypadStd = Math.sqrt(keypadVarSum / Math.max(1, keypadTotal));
      const keypadEdgeRatio = keypadGridEdges / Math.max(1, keypadTotal);

      for (let x = sp.kx0; x <= sp.kx1; x += 1) {
        let cGrad = 0;
        for (let y = sp.ky0; y <= sp.ky1; y += 1) {
          const gx = Math.abs(lum[y * S + x + 1] - lum[y * S + x - 1]);
          const gy = Math.abs(lum[(y + 1) * S + x] - lum[(y - 1) * S + x]);
          cGrad += gx + gy;
        }
        colEnergy.push(cGrad / Math.max(1, kh));
      }

      const rowPeaks = countOscillationPeaks(rowEnergy, 4.0);
      const colPeaks = countOscillationPeaks(colEnergy, 4.0);

      // Kiểm tra các nút phím rời rạc hai cực tính (phím sáng trên thân tối HOẶC phím tối trên thân sáng)
      let brightKeycaps = 0;
      let darkKeycaps = 0;
      for (let y = sp.ky0 + 2; y <= sp.ky1 - 2; y += 4) {
        for (let x = sp.kx0 + 2; x <= sp.kx1 - 2; x += 4) {
          const center = lum[y * S + x];
          const surround =
            (lum[(y - 2) * S + x] +
              lum[(y + 2) * S + x] +
              lum[y * S + (x - 2)] +
              lum[y * S + (x + 2)]) /
            4;
          const diff = center - surround;
          if (diff >= 12) brightKeycaps += 1;
          else if (diff <= -12) darkKeycaps += 1;
        }
      }
      const dominantKeycaps = Math.max(brightKeycaps, darkKeycaps);
      const totalKeycaps = brightKeycaps + darkKeycaps;
      const polarityPurity = totalKeycaps > 0 ? dominantKeycaps / totalKeycaps : 0;

      let score = 0;
      const ev: string[] = [];

      if (keypadEdgeRatio >= 0.20 && keypadStd >= 17) {
        score += 0.20;
      }
      if (rowPeaks >= 3 && colPeaks >= 3) {
        score += 0.25;
        ev.push('button_row_column_layout');
      } else if (rowPeaks >= 2 && colPeaks >= 2 && dominantKeycaps >= 9) {
        score += 0.14;
        ev.push('button_row_column_layout');
      }

      if (dominantKeycaps >= 8 && polarityPurity >= 0.65) {
        score += Math.min(0.26, 0.12 + (dominantKeycaps - 7) * 0.015);
        ev.push('physical_keypad_grid');
      }

      // Kiểm tra vùng LCD gọn tương ứng (loại trừ hoàn toàn trán/da mặt vì có tỷ lệ da cao)
      if (
        sp.lx0 !== undefined &&
        sp.ly0 !== undefined &&
        sp.lx1 !== undefined &&
        sp.ly1 !== undefined
      ) {
        let lcdSum = 0;
        let lcdCnt = 0;
        let lcdEdgeSum = 0;
        let lcdSkinCnt = 0;
        for (let y = sp.ly0; y <= sp.ly1; y += 1) {
          for (let x = sp.lx0; x <= sp.lx1; x += 1) {
            lcdSum += lum[y * S + x];
            lcdCnt += 1;
            if (skinMask[y * S + x]) lcdSkinCnt += 1;
            const gx = Math.abs(lum[y * S + x + 1] - lum[y * S + x - 1]);
            const gy = Math.abs(lum[(y + 1) * S + x] - lum[(y - 1) * S + x]);
            if (gx + gy > 36) lcdEdgeSum += 1;
          }
        }
        const lcdMean = lcdSum / Math.max(1, lcdCnt);
        const lcdSkinRatio = lcdSkinCnt / Math.max(1, lcdCnt);
        let lcdVarSum = 0;
        for (let y = sp.ly0; y <= sp.ly1; y += 1) {
          for (let x = sp.lx0; x <= sp.lx1; x += 1) {
            const d = lum[y * S + x] - lcdMean;
            lcdVarSum += d * d;
          }
        }
        const lcdStd = Math.sqrt(lcdVarSum / Math.max(1, lcdCnt));
        const lcdEdgeRatio = lcdEdgeSum / Math.max(1, lcdCnt);
        const hasCompactLcd =
          lcdSkinRatio < 0.24 &&
          lcdStd >= 5 &&
          lcdStd <= 48 &&
          lcdEdgeRatio < keypadEdgeRatio * 0.95 &&
          Math.abs(lcdMean - keypadMean) >= 8;
        if (hasCompactLcd && keypadEdgeRatio >= 0.18 && dominantKeycaps >= 6) {
          score += 0.21;
          ev.push('compact_top_lcd');
        }
      }

      if (hasAccentFunctionKeys && dominantKeycaps >= 7 && rubikScore < 0.45) {
        score += 0.08;
        ev.push('accent_function_keys');
      }

      if (score > calculatorScore) {
        calculatorScore = score;
        bestKeypadEdgeRatio = keypadEdgeRatio;
        calcEvidence.length = 0;
        calcEvidence.push(...ev);
      }
    }

    // Loại trừ vùng khuôn mặt / lòng bàn tay: máy tính cầm tay là nhựa tối/bạc trung tính, không phải da người
    if (centerSkinRatio >= 0.42 || overallSkinRatio >= 0.46) {
      calculatorScore *= 0.15;
    } else if (centerSkinRatio >= 0.30 || neutralRatio < 0.28) {
      calculatorScore *= 0.45;
    }

    if (rubikScore >= 0.56) {
      calculatorScore *= 0.35;
    }
    calculatorScore = Number(Math.min(0.96, Math.max(0, calculatorScore)).toFixed(3));
  }

  if (!isPhoneAspect) {
    const winRubik = rubikScore >= 0.54 && rubikScore >= calculatorScore;
    const winCalc = calculatorScore >= 0.46 && calculatorScore > rubikScore;
    return {
      isPhoneAspect: false,
      isRubikAspect,
      isCalculatorAspect,
      frontScore: 0,
      backScore: 0,
      calculatorScore,
      rubikScore,
      skinRatio,
      surfaceSide: 'unknown',
      visualEvidence: winRubik
        ? rubikEvidence
        : winCalc
          ? calcEvidence.length
            ? calcEvidence
            : ['physical_keypad_grid']
          : ['insufficient_surface_detail'],
      reason: winRubik
        ? 'rubik-multi-hue-grid'
        : winCalc
          ? 'physical-keypad-and-lcd'
          : 'non-phone-aspect',
    };
  }

  // ============================================================================
  // PHẦN 3: PHÂN TÍCH MÀN HÌNH MẶT TRƯỚC & CỤM CAMERA MẶT SAU ĐIỆN THOẠI
  // ============================================================================

  // Mục 3.1: Thống kê độ tương phản vùng màn hình trung tâm so với viền ngoài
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

  // Mục 3.2: Chấm điểm màn hình mặt trước điện thoại (giảm điểm nếu cấu trúc bàn phím vật lý chiếm ưu thế)
  let frontScore = 0;
  const frontEvidence: string[] = [];
  const screenOverBezel = innerMean - borderMean;
  if (screenOverBezel >= 22 && borderMean < 115) {
    frontScore += Math.min(0.55, (screenOverBezel - 15) / 65);
    frontEvidence.push('large_touchscreen');
  } else if (borderMean < 68 && innerMean < 85 && innerStd < 28) {
    frontScore += 0.36;
    frontEvidence.push('dark_glass_display');
  }
  if (innerStd >= 14 && innerStd <= 58 && borderMean < 100 && bestKeypadEdgeRatio < 0.24) {
    frontScore += 0.18;
    frontEvidence.push('slim_bezel_ui');
  }
  if (calculatorScore >= 0.46) {
    frontScore *= 0.42;
  }

  // Mục 3.3: Chấm điểm cụm camera góc / đèn flash & thân lưng máy mặt sau
  const quadrants = [
    { name: 'top-left', x0: 4, y0: 4, x1: 30, y1: 28 },
    { name: 'top-right', x0: 34, y0: 4, x1: 60, y1: 28 },
    { name: 'bottom-left', x0: 4, y0: 36, x1: 30, y1: 60 },
    { name: 'bottom-right', x0: 34, y0: 36, x1: 60, y1: 60 },
  ];

  let bestCornerClusterScore = 0;
  let hasBackFlashGlint = false;
  let hasBackLensCluster = false;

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

    const qMean = qSum / Math.max(1, qCnt);
    const darkRatio = darkLensPixels / Math.max(1, qCnt);
    const edgeRatio = ringEdges / Math.max(1, qCnt);
    const hasGlintOrFlash = brightGlintPixels >= 2 && brightGlintPixels <= Math.round(qCnt * 0.22);

    let score = 0;
    if (darkRatio >= 0.07 && darkRatio <= 0.58 && edgeRatio >= 0.08 && edgeRatio <= 0.45) {
      score += 0.34;
    }
    if (Math.abs(qMean - innerMean) >= 14) {
      score += 0.16;
    }
    if (hasGlintOrFlash && darkRatio >= 0.06) {
      score += 0.18;
      hasBackFlashGlint = true;
    }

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
      hasBackLensCluster = true;
    }

    if (score > bestCornerClusterScore) {
      bestCornerClusterScore = score;
    }
  }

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
  const smoothCaseBonus = lowerBodyStd < 26 ? 0.16 : lowerBodyStd < 36 ? 0.07 : 0;

  let backScore = Math.min(0.95, bestCornerClusterScore + (bestCornerClusterScore >= 0.3 ? smoothCaseBonus : 0));
  if (calculatorScore >= 0.50 && lowerBodyStd >= 24) {
    backScore *= 0.45;
  }

  const backEvidence: string[] = [];
  if (hasBackLensCluster) backEvidence.push('rear_camera_cluster');
  if (hasBackFlashGlint) backEvidence.push('rear_flash_glint');
  if (smoothCaseBonus > 0) backEvidence.push('smooth_phone_body');

  // Mục 3.4: Giảm điểm đối với trang giấy chữ nhiễu (nhiều nét cạnh mảnh phân bố đều khắp bề mặt)
  const edgeDensity = innerHighContrastEdges / Math.max(1, innerCount);
  if (edgeDensity > 0.36 && bestCornerClusterScore < 0.48 && calculatorScore < 0.48) {
    backScore *= 0.6;
    frontScore *= 0.72;
  }

  if (centerSkinRatio >= 0.45 || overallSkinRatio >= 0.50) {
    frontScore = Number((frontScore * 0.25).toFixed(3));
    backScore = Number((backScore * 0.25).toFixed(3));
    rubikScore = Number((rubikScore * 0.30).toFixed(3));
  } else {
    frontScore = Number(Math.min(0.95, Math.max(0, frontScore)).toFixed(3));
    backScore = Number(Math.min(0.95, Math.max(0, backScore)).toFixed(3));
  }

  if (rubikScore >= 0.56) {
    calculatorScore = Number((calculatorScore * 0.35).toFixed(3));
    frontScore = Number((frontScore * 0.35).toFixed(3));
    backScore = Number((backScore * 0.35).toFixed(3));
  }

  let surfaceSide: PhoneSurfaceSide = 'unknown';
  if (calculatorScore < 0.50 && rubikScore < 0.56 && centerSkinRatio < 0.45) {
    if (backScore >= 0.42 && backScore >= frontScore + 0.06) {
      surfaceSide = 'back';
    } else if (frontScore >= 0.42 && frontScore >= backScore) {
      surfaceSide = 'front';
    }
  }

  const visualEvidence: string[] = [];
  if (rubikScore >= 0.54 && rubikScore >= Math.max(calculatorScore, frontScore, backScore)) {
    visualEvidence.push(...rubikEvidence);
  } else if (calculatorScore >= Math.max(frontScore, backScore) && calculatorScore >= 0.44) {
    visualEvidence.push(...calcEvidence);
  } else if (surfaceSide === 'back') {
    visualEvidence.push(...backEvidence);
  } else if (surfaceSide === 'front') {
    visualEvidence.push(...frontEvidence);
  }
  if (visualEvidence.length === 0) {
    visualEvidence.push('insufficient_surface_detail');
  }

  return {
    isPhoneAspect,
    isRubikAspect,
    isCalculatorAspect,
    frontScore,
    backScore,
    calculatorScore,
    rubikScore,
    skinRatio,
    surfaceSide,
    visualEvidence,
    reason:
      rubikScore >= 0.54 && rubikScore >= Math.max(calculatorScore, frontScore, backScore)
        ? 'rubik-multi-hue-grid'
        : calculatorScore >= 0.46 && calculatorScore >= Math.max(frontScore, backScore)
          ? 'physical-keypad-and-lcd'
          : surfaceSide === 'back'
            ? 'corner-camera-cluster'
            : surfaceSide === 'front'
              ? 'bezel-screen-contrast'
              : 'insufficient-evidence',
  };
}
