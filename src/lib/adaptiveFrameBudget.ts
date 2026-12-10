/**
 * Adaptive Frame Budget Manager
 * Monitors per-frame FaceLandmarker + auxiliary task duration via EMA
 * and dynamically paces HandLandmarker & ObjectDetector intervals so the
 * 478-landmark One-Euro mesh overlay stays fluid across 4–8 faces and varied hardware.
 */
export interface AdaptiveBudgetState {
  emaFrameMs: number;
  handIntervalMs: number;
  objectIntervalMs: number;
  tier: 'optimal' | 'balanced' | 'conserve';
}

export function createAdaptiveBudgetState(
  baseHandMs = 155,
  baseObjectMs = 140
): AdaptiveBudgetState {
  return {
    emaFrameMs: 18,
    handIntervalMs: baseHandMs,
    objectIntervalMs: baseObjectMs,
    tier: 'optimal',
  };
}

export function updateAdaptiveBudget(
  state: AdaptiveBudgetState,
  frameElapsedMs: number,
  baseHandMs = 155,
  baseObjectMs = 140,
  faceCount = 1
): AdaptiveBudgetState {
  const clamped = Math.max(4, Math.min(250, frameElapsedMs));
  const ema = state.emaFrameMs * 0.84 + clamped * 0.16;
  state.emaFrameMs = ema;

  const crowdPadMs = faceCount >= 5 ? 55 : faceCount >= 3 ? 25 : 0;

  if (ema > 52) {
    state.tier = 'conserve';
    state.handIntervalMs = Math.max(baseHandMs + crowdPadMs, 260);
    state.objectIntervalMs = Math.max(baseObjectMs + crowdPadMs, 280);
  } else if (ema > 32 || faceCount >= 4) {
    state.tier = 'balanced';
    state.handIntervalMs = Math.max(baseHandMs + crowdPadMs, 195);
    state.objectIntervalMs = Math.max(baseObjectMs + crowdPadMs, 190);
  } else {
    state.tier = 'optimal';
    state.handIntervalMs = baseHandMs;
    state.objectIntervalMs = baseObjectMs;
  }

  return state;
}
