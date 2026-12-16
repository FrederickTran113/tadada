// ============================================================================
// BỘ ĐIỀU TIẾT NGÂN SÁCH KHUNG HÌNH THÍCH ỨNG (ADAPTIVE FRAME BUDGET)
// Nhiệm vụ: Theo dõi thời gian xử lý mỗi khung hình qua trung bình trượt EMA
// và tự điều chỉnh chu kỳ chạy HandLandmarker / ObjectDetector để giữ lớp vẽ
// 478 điểm mặt One-Euro luôn mượt mà với 4–8 khuôn mặt trên mọi phần cứng.
// ============================================================================

// ----------------------------------------------------------------------------
// PHẦN 1: KIỂU TRẠNG THÁI & KHỞI TẠO NGÂN SÁCH KHUNG HÌNH
// ----------------------------------------------------------------------------

/** Trạng thái ngân sách khung hình hiện tại gồm thời gian EMA và khoảng nghỉ AI phụ */
export interface AdaptiveBudgetState {
  emaFrameMs: number;
  handIntervalMs: number;
  objectIntervalMs: number;
  tier: 'optimal' | 'balanced' | 'conserve';
}

/** Khởi tạo trạng thái điều tiết nhịp xử lý mặc định ở mức tối ưu */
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

// ----------------------------------------------------------------------------
// PHẦN 2: CẬP NHẬT NHỊP CHẠY BÀN TAY & VẬT THỂ THEO TẢI THỰC TẾ
// ----------------------------------------------------------------------------

/** Cập nhật thời gian xử lý EMA và chọn mức tiết kiệm tải tương ứng số khuôn mặt */
export function updateAdaptiveBudget(
  state: AdaptiveBudgetState,
  frameElapsedMs: number,
  baseHandMs = 155,
  baseObjectMs = 140,
  faceCount = 1
): AdaptiveBudgetState {
  // Giới hạn giá trị đo để tránh một khung hình giật đột biến làm sai lệch EMA
  const clamped = Math.max(4, Math.min(250, frameElapsedMs));
  const ema = state.emaFrameMs * 0.84 + clamped * 0.16;
  state.emaFrameMs = ema;

  // Cộng thêm khoảng giãn nhịp khi số khuôn mặt đồng thời từ 3 hoặc 5 người trở lên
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
