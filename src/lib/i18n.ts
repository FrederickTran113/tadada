/**
 * ============================================================================
 * TỆP: src/lib/i18n.ts
 * VAI TRÒ: Từ điển song ngữ (Tiếng Việt / Tiếng Anh) cho ngữ cảnh lớp học,
 *          nhãn cảnh báo hành vi, mức độ nhạy và gói tính năng
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Kiểu ngôn ngữ & từ điển ngữ cảnh lớp học
 *   - PHẦN 2: Từ điển nhãn cảnh báo mất tập trung, độ nhạy & gói sử dụng
 *   - PHẦN 3: Hàm trợ giúp chọn chuỗi hiển thị theo ngôn ngữ
 * ============================================================================
 */

// ============================================================================
// PHẦN 1: KIỂU NGÔN NGỮ & TỪ ĐIỂN NGỮ CẢNH LỚP HỌC
// ============================================================================

/** Mã ngôn ngữ hỗ trợ trên giao diện */
export type Lang = 'vi' | 'en';

/** Mô tả song ngữ các chế độ ngữ cảnh lớp học (nghe giảng, ghi bài, thảo luận...) */
export const CONTEXT_LABELS: Record<string, { vi: string; en: string; descVi: string; descEn: string }> = {
  lecture: {
    vi: 'Nghe giảng',
    en: 'Lecture',
    descVi: 'Ưu tiên hướng nhìn về bảng / màn hình chính.',
    descEn: 'Prioritises forward gaze toward the board or main screen.',
  },
  note_taking: {
    vi: 'Ghi bài / tự học',
    en: 'Note-taking / self-study',
    descVi: 'Cho phép cúi đầu vừa phải khi đọc hoặc viết vở.',
    descEn: 'Allows moderate downward pitch while reading or writing.',
  },
  group_work: {
    vi: 'Thảo luận nhóm',
    en: 'Group discussion',
    descVi: 'Mở rộng ngưỡng quay đầu sang hai bên khi trao đổi.',
    descEn: 'Relaxes lateral head-turn bounds during peer discussion.',
  },
  exercise: {
    vi: 'Làm bài tập',
    en: 'Exercise',
    descVi: 'Theo dõi độ bền chú ý và mệt mỏi khi làm bài độc lập.',
    descEn: 'Tracks sustained attention and fatigue during solo work.',
  },
  qa: {
    vi: 'Hỏi – đáp',
    en: 'Q&A',
    descVi: 'Theo dõi tương tác hướng về giáo viên hoặc bạn phát biểu.',
    descEn: 'Monitors engagement toward the teacher or speaking peer.',
  },
};

// ============================================================================
// PHẦN 2: TỪ ĐIỂN NHÃN CẢNH BÁO MẤT TẬP TRUNG, ĐỘ NHẠY & GÓI SỬ DỤNG
// ============================================================================

/** Nhãn hiển thị song ngữ cho từng mã cảnh báo hành vi */
export const ALERT_LABELS: Record<string, { vi: string; en: string }> = {
  DROWSY: { vi: 'Buồn ngủ / nhắm mắt lâu', en: 'Drowsiness / prolonged eye closure' },
  LOOK_AWAY: { vi: 'Nhìn đi chỗ khác', en: 'Looking away' },
  VISUAL_DRIFT: { vi: 'Lệch hướng nhìn', en: 'Gaze drift' },
  YAWN: { vi: 'Ngáp / mệt mỏi', en: 'Yawning / fatigue' },
  PERCLOS_HIGH: { vi: 'PERCLOS cao', en: 'High PERCLOS (eyelid closure)' },
  LOW_VS_PERSONAL: { vi: 'Thấp hơn thói quen cá nhân', en: 'Below personal baseline' },
  TIC_PATTERN: { vi: 'Có dấu hiệu bệnh tic (4–5 phút)', en: 'Possible tic signs (4–5 min)' },
  CONTEXT_DEVIATION: { vi: 'Lệch ngữ cảnh lớp', en: 'Context deviation' },
  PHONE_DETECTED: { vi: 'Phát hiện điện thoại trong khung hình', en: 'Cell phone detected in frame' },
  OBJECT_DISTRACTION: { vi: 'Vật dụng gây mất tập trung (>= 2 giây)', en: 'Distracting object in frame (>= 2s)' },
  HEAD_DOWN: { vi: 'Cúi đầu quá 3 phút', en: 'Head bowed > 3 minutes' },
};

/** Tên hiển thị 4 mức độ nhạy phát hiện cảnh báo */
export const SENSITIVITY_NAMES = {
  vi: ['Thấp', 'Vừa', 'Cao', 'Rất cao'],
  en: ['Low', 'Medium', 'High', 'Very high'],
} as const;

/** Tên hiển thị các bậc gói tính năng hệ thống */
export const TIER_NAMES: Record<string, string> = {
  basic: 'Basic',
  pro: 'Pro',
  promax: 'Pro Max',
  ultra: 'Ultra',
};

// ============================================================================
// PHẦN 3: HÀM TRỢ GIÚP CHỌN CHUỖI HIỂN THỊ THEO NGÔN NGỮ
// ============================================================================

/** Trả về chuỗi tiếng Anh hoặc tiếng Việt tương ứng với cấu hình ngôn ngữ hiện tại */
export function tr(lang: Lang, vi: string, en: string): string {
  return lang === 'en' ? en : vi;
}
