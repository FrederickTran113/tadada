export type Lang = 'vi' | 'en';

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

export const ALERT_LABELS: Record<string, { vi: string; en: string }> = {
  DROWSY: { vi: 'Buồn ngủ / nhắm mắt lâu', en: 'Drowsiness / prolonged eye closure' },
  LOOK_AWAY: { vi: 'Nhìn đi chỗ khác', en: 'Looking away' },
  VISUAL_DRIFT: { vi: 'Lệch hướng nhìn', en: 'Gaze drift' },
  YAWN: { vi: 'Ngáp / mệt mỏi', en: 'Yawning / fatigue' },
  PERCLOS_HIGH: { vi: 'PERCLOS cao', en: 'High PERCLOS (eyelid closure)' },
  LOW_VS_PERSONAL: { vi: 'Thấp hơn thói quen cá nhân', en: 'Below personal baseline' },
  TIC_PATTERN: { vi: 'Dấu hiệu giật lặp lại', en: 'Repeated jerking pattern' },
  CONTEXT_DEVIATION: { vi: 'Lệch ngữ cảnh lớp', en: 'Context deviation' },
  PHONE_DETECTED: { vi: 'Phát hiện điện thoại trong khung hình', en: 'Cell phone detected in frame' },
  OBJECT_DISTRACTION: { vi: 'Vật dụng gây mất tập trung (>= 2 giây)', en: 'Distracting object in frame (>= 2s)' },
  HEAD_DOWN: { vi: 'Cúi đầu quá 10 giây', en: 'Head bowed > 10 seconds' },
};

export const SENSITIVITY_NAMES = {
  vi: ['Thấp', 'Vừa', 'Cao', 'Rất cao'],
  en: ['Low', 'Medium', 'High', 'Very high'],
} as const;

export const TIER_NAMES: Record<string, string> = {
  basic: 'Basic',
  pro: 'Pro',
  promax: 'Pro Max',
  ultra: 'Ultra',
};

export function tr(lang: Lang, vi: string, en: string): string {
  return lang === 'en' ? en : vi;
}
