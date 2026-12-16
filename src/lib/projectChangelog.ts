/**
 * ============================================================================
 * TỆP: src/lib/projectChangelog.ts
 * VAI TRÒ: Nguồn dữ liệu tập trung ghi lại các mốc ngày tháng thay đổi và
 *          cải tiến tính năng của dự án FocusChange AI
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Kiểu dữ liệu một mốc cập nhật & ngày cập nhật mới nhất
 *   - PHẦN 2: Danh sách chi tiết các mốc thay đổi theo trình tự thời gian
 * ============================================================================
 */

// ============================================================================
// PHẦN 1: KIỂU DỮ LIỆU MỘT MỐC CẬP NHẬT & NGÀY CẬP NHẬT MỚI NHẤT
// ============================================================================

/** Cấu trúc một mốc lịch sử cập nhật dự án */
export interface ProjectChangelogEntry {
  date: string;
  title: string;
  summary: string;
  highlights: string[];
}

/** Ngày cập nhật tổng hợp lịch sử gần nhất */
export const PROJECT_CHANGELOG_UPDATED_DATE = '13/12/2026';

// ============================================================================
// PHẦN 2: DANH SÁCH CHI TIẾT CÁC MỐC THAY ĐỔI THEO TRÌNH TỰ THỜI GIAN
// ============================================================================

/** Các mốc phát triển và nâng cấp chính của dự án dùng chung cho UI & xuất Word */
export const PROJECT_CHANGELOG_ENTRIES: ProjectChangelogEntry[] = [
  {
    date: '01/12/2026',
    title: 'Động cơ phân tích chạy ngầm & Biểu đồ SEI',
    summary: 'Tự động đánh giá thói quen học sinh, vẽ biểu đồ SEI kết hợp cột cảnh báo và ghi nhận xét vào Firestore Storage.',
    highlights: [
      'Xây dựng Background Bot chạy ngầm tự động tổng hợp dữ liệu từng học sinh và lưu nhận xét vào Storage.',
      'Bổ sung biểu đồ đường chỉ số tập trung SEI kết hợp cột cảnh báo mất tập trung theo thời gian.',
      'Tích hợp khung chatbox phân tích số liệu trực tiếp trong không gian Phân tích.',
    ],
  },
  {
    date: '04/12/2026',
    title: 'Quy tắc cúi đầu theo ngữ cảnh lớp học',
    summary: 'Phân biệt cúi đầu ghi chép hợp lệ với cúi đầu mất tập trung theo từng ngữ cảnh tiết học.',
    highlights: [
      'Cho phép cúi đầu an toàn khi làm bài tập, tự học/ghi chép hoặc làm việc nhóm.',
      'Đặt ngưỡng cúi đầu tối đa 3 phút (180 giây) đối với ngữ cảnh giảng bài và hỏi đáp.',
    ],
  },
  {
    date: '07/12/2026',
    title: 'Nhận diện Khối Rubik & Làm mượt khuôn mặt',
    summary: 'Bổ sung nhận diện đồ chơi Rubik (cảnh báo 2 giây), lọc vùng tay/mặt và làm mượt 478 điểm mốc.',
    highlights: [
      'Lọc vùng quét vật thể quanh tay và mặt để loại bỏ nhiễu đồ vật nền phòng.',
      'Thêm bộ nhận diện chuyên biệt Khối Rubik (Đồ chơi) với ngưỡng giữ cảnh báo 2 giây.',
      'Áp dụng bộ lọc One-Euro làm mượt đường bao khuôn mặt và tự điều chỉnh nhịp khung hình.',
    ],
  },
  {
    date: '09–10/12/2026',
    title: 'Bảo mật, Góc mặt 3D (~35°), Đa khuôn mặt & Vật thể 3 vùng',
    summary: 'Nâng cấp bảo mật API, tính lại góc cúi/quay mặt 3D, mở camera tức thì cho 4–8 mặt và sửa lỗi nhận nhầm vật thể.',
    highlights: [
      'Bảo mật & CSDL: Xác thực Firebase JWT trên server, chống SSRF, giới hạn tần suất request, bật Firestore cache offline đa tab và thêm kiểm thử Vitest.',
      'Góc cúi/quay mặt 3D: Tính Pitch/Yaw từ tọa độ 3D Z và tỷ lệ mũi–mắt–cằm, nâng ngưỡng lệch rõ rệt lên ~35° (cúi 3 phút, quay 45 giây).',
      'Camera & Đa khuôn mặt: Mở video tức thì, nạp sẵn mô hình AI chạy nền; tối ưu khóa danh tính 1-1 cho 4–8 khuôn mặt cùng lúc.',
      'Vật thể 3 vùng & Rubik: Xác thực đa khung hình trên Tay · Mặt · Bàn học; lọc sắc tố da người để sửa lỗi mặt bị nhận nhầm thành máy tính khoa học và tinh chỉnh lại nhận diện Rubik.',
    ],
  },
  {
    date: '13/12/2026',
    title: 'Tổng hợp lịch sử & Xuất file Word (.docx)',
    summary: 'Tổng hợp ngắn gọn toàn bộ các mốc thay đổi theo ngày tháng và xuất báo cáo chuẩn Microsoft Word.',
    highlights: [
      'Tổng hợp các mốc cập nhật của dự án FocusChange AI theo từng ngày tháng.',
      'Xuất tệp Word (.docx) kèm bảng tóm tắt và chi tiết từng giai đoạn.',
    ],
  },
];
