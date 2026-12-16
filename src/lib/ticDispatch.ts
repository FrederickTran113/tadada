/**
 * TỆP: src/lib/ticDispatch.ts
 * VAI TRÒ: Điều phối phía trình duyệt gọi API `/api/alerts/tic-notify` để gửi SMS tới SĐT cá nhân
 *          và gọi về số 0913850939 khi có cảnh báo dấu hiệu bệnh Tic.
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Tái xuất các hàm và hằng số thuần từ ticPhoneUtils
 *   - PHẦN 2: Hàm gửi yêu cầu thông báo SMS & cuộc gọi tới Backend kèm Firebase Bearer Token
 */

import { auth } from './firebaseClient';
import {
  TIC_EMERGENCY_CALL_NUMBER,
  buildSmsActionUri,
  buildTelActionUri,
  buildTicSmsBody,
  extractDialablePhone,
  type TicDispatchResult,
} from './ticPhoneUtils';

export * from './ticPhoneUtils';

// ============================================================================
// PHẦN 2: HÀM GỌI API MÁY CHỦ GỬI SMS CÁ NHÂN & GỌI TỚI 0913850939
// ============================================================================

/**
 * Gửi yêu cầu tới `/api/alerts/tic-notify` để tự động gửi SMS tới số điện thoại cá nhân
 * và đặt cuộc gọi tới số `0913850939` (nếu Twilio được cấu hình trên server),
 * đồng thời luôn trả về liên kết `sms:` và `tel:0913850939` sẵn sàng cho thiết bị.
 */
export async function dispatchTicSmsAndCall(params: {
  studentId?: string | null;
  studentName: string;
  studentPhone?: string | null;
  messageVi: string;
}): Promise<TicDispatchResult> {
  const studentName = (params.studentName || 'Học sinh').trim().slice(0, 64);
  const studentPhoneDisplay = extractDialablePhone(params.studentPhone);
  const smsBody = buildTicSmsBody(studentName, params.messageVi);
  const smsUri = buildSmsActionUri(studentPhoneDisplay, smsBody);
  const telUri = buildTelActionUri(TIC_EMERGENCY_CALL_NUMBER) || `tel:${TIC_EMERGENCY_CALL_NUMBER}`;

  const fallbackLocalResult = (reason?: string): TicDispatchResult => ({
    gatewayConfigured: false,
    smsStatus: studentPhoneDisplay ? 'ready_device_sms' : 'missing_student_phone',
    callStatus: 'ready_device_call',
    studentName,
    studentPhoneDisplay,
    callTargetDisplay: TIC_EMERGENCY_CALL_NUMBER,
    smsUri,
    telUri,
    statusSummaryVi: studentPhoneDisplay
      ? `Sẵn sàng nhắn SMS tới ${studentPhoneDisplay} & gọi ${TIC_EMERGENCY_CALL_NUMBER}${reason ? ` (${reason})` : ''}.`
      : `Chưa có SĐT cá nhân trong Storage (vẫn gọi được ${TIC_EMERGENCY_CALL_NUMBER}).`,
    statusSummaryEn: studentPhoneDisplay
      ? `Ready to SMS ${studentPhoneDisplay} & call ${TIC_EMERGENCY_CALL_NUMBER}.`
      : `No saved personal phone in Storage (call to ${TIC_EMERGENCY_CALL_NUMBER} ready).`,
    errorDetail: reason,
  });

  try {
    const idToken = await auth.currentUser?.getIdToken().catch(() => null);
    if (!idToken) {
      return fallbackLocalResult('chế độ ngoại tuyến / chưa xác thực máy chủ');
    }

    const res = await fetch('/api/alerts/tic-notify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        studentId: params.studentId || '',
        studentName,
        studentPhone: studentPhoneDisplay || '',
        messageVi: params.messageVi.slice(0, 300),
      }),
    });

    const data = (await res.json().catch(() => null)) as Partial<TicDispatchResult> & {
      ok?: boolean;
      error?: string;
    } | null;

    if (!res.ok || !data?.ok) {
      return fallbackLocalResult(data?.error || `HTTP ${res.status}`);
    }

    return {
      gatewayConfigured: Boolean(data.gatewayConfigured),
      smsStatus: data.smsStatus || (studentPhoneDisplay ? 'ready_device_sms' : 'missing_student_phone'),
      callStatus: data.callStatus || 'ready_device_call',
      studentName,
      studentPhoneDisplay: data.studentPhoneDisplay ?? studentPhoneDisplay,
      callTargetDisplay: data.callTargetDisplay || TIC_EMERGENCY_CALL_NUMBER,
      smsUri: data.smsUri ?? smsUri,
      telUri: data.telUri || telUri,
      statusSummaryVi: data.statusSummaryVi || fallbackLocalResult().statusSummaryVi,
      statusSummaryEn: data.statusSummaryEn || fallbackLocalResult().statusSummaryEn,
      errorDetail: data.errorDetail,
    };
  } catch (err) {
    return fallbackLocalResult(err instanceof Error ? err.message : 'network');
  }
}
