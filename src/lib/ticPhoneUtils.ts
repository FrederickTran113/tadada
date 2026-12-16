/**
 * TỆP: src/lib/ticPhoneUtils.ts
 * VAI TRÒ: Các hàm thuần chuẩn hóa số điện thoại E.164, tạo liên kết sms:/tel:,
 *          tạo nội dung tin nhắn Tic và thoát ký tự XML TwiML an toàn (dùng chung cho Client & Server).
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Hằng số số điện thoại khẩn cấp 0913850939 & kiểu kết quả điều phối
 *   - PHẦN 2: Chuẩn hóa số điện thoại E.164, dựng URI sms:/tel: & thoát XML TwiML
 */

// ============================================================================
// PHẦN 1: HẰNG SỐ SỐ ĐIỆN THOẠI GỌI KHẨN CẤP & KIỂU TRẠNG THÁI THÔNG BÁO
// ============================================================================

/** Số điện thoại cố định được gọi đồng thời khi phát hiện cảnh báo dấu hiệu bệnh Tic */
export const TIC_EMERGENCY_CALL_NUMBER = '0913850939';
export const TIC_EMERGENCY_CALL_E164 = '+84913850939';

export type TicSmsDispatchState =
  | 'sending'
  | 'sent'
  | 'ready_device_sms'
  | 'missing_student_phone'
  | 'failed';

export type TicCallDispatchState =
  | 'dialing'
  | 'initiated'
  | 'ready_device_call'
  | 'failed';

export interface TicDispatchResult {
  gatewayConfigured: boolean;
  smsStatus: TicSmsDispatchState;
  callStatus: TicCallDispatchState;
  studentName: string;
  studentPhoneDisplay: string | null;
  callTargetDisplay: string;
  smsUri: string | null;
  telUri: string;
  statusSummaryVi: string;
  statusSummaryEn: string;
  errorDetail?: string;
}

// ============================================================================
// PHẦN 2: CHUẨN HÓA SỐ ĐIỆN THOẠI E.164, TẠO URI SMS/TEL & THOÁT KÝ TỰ XML
// ============================================================================

/** Làm sạch chuỗi số điện thoại để quay số hoặc nhắn tin (chỉ giữ số và dấu + đầu chuỗi) */
export function extractDialablePhone(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/[\s().-]/g, '');
  if (!trimmed) return null;
  if (!/^(\+?\d{7,15})$/.test(trimmed)) return null;
  return trimmed;
}

/** Chuyển số điện thoại cá nhân (Việt Nam 0xxx hoặc quốc tế +xxx) sang định dạng chuẩn E.164 */
export function normalizePhoneToE164(raw?: string | null): string | null {
  const dial = extractDialablePhone(raw);
  if (!dial) return null;
  if (dial.startsWith('+')) {
    return /^\+[1-9]\d{7,14}$/.test(dial) ? dial : null;
  }
  if (dial.startsWith('0') && /^0\d{8,10}$/.test(dial)) {
    return `+84${dial.slice(1)}`;
  }
  if (dial.startsWith('84') && /^84\d{8,11}$/.test(dial)) {
    return `+${dial}`;
  }
  return /^[1-9]\d{7,14}$/.test(dial) ? `+${dial}` : null;
}

/** Tạo URI mở ứng dụng tin nhắn SMS trên thiết bị kèm sẵn nội dung cảnh báo Tic */
export function buildSmsActionUri(phoneRaw?: string | null, bodyText?: string): string | null {
  const dial = extractDialablePhone(phoneRaw);
  if (!dial) return null;
  const cleanBody = String(bodyText || '').replace(/\s+/g, ' ').trim().slice(0, 320);
  return cleanBody ? `sms:${dial}?body=${encodeURIComponent(cleanBody)}` : `sms:${dial}`;
}

/** Tạo URI gọi điện thoại nhanh (`tel:0913850939`) */
export function buildTelActionUri(phoneRaw: string = TIC_EMERGENCY_CALL_NUMBER): string | null {
  const dial = extractDialablePhone(phoneRaw);
  if (!dial) return null;
  return `tel:${dial}`;
}

/** Thoát ký tự đặc biệt XML trước khi nhúng tên/nội dung vào TwiML giọng nói */
export function escapeXmlText(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Tạo nội dung SMS ngắn gọn tiếng Việt gửi về số điện thoại của người được theo dõi */
export function buildTicSmsBody(studentName: string, messageVi: string): string {
  const cleanName = (studentName || 'Học sinh').trim().slice(0, 64);
  const cleanMsg = (messageVi || 'Có dấu hiệu bệnh tic (quan sát 4-5 phút).').trim().slice(0, 220);
  return `[FocusChange AI] Cảnh báo theo dõi cho ${cleanName}: ${cleanMsg} (Liên hệ khẩn cấp: ${TIC_EMERGENCY_CALL_NUMBER})`;
}
