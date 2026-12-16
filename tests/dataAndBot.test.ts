// ============================================================================
// KIỂM THỬ DỮ LIỆU CSV, ĐƯỜNG CƠ SỞ CÁ NHÂN & BOT PHÂN TÍCH NGẦM
// Gồm các phần:
//   PHẦN 1: Dữ liệu giả lập Storage dùng cho kiểm thử
//   PHẦN 2: Kiểm thử phân tích CSV (RFC-4180) & chống chèn công thức Excel
//   PHẦN 3: Kiểm thử mở khóa baseline thói quen cá nhân & lệnh Chatbox Bot
// ============================================================================

import { describe, expect, it } from 'vitest';
import { escapeCsvCell, parseCsvRows } from '../src/lib/csvUtils';
import {
  applySessionToStudent,
  createNewStudent,
  isValidPhoneNumberInput,
  sanitizePhoneNumber,
  studentsToCsv,
} from '../src/lib/storageClient';
import {
  buildStorageContextSummary,
  processBackgroundBotCommand,
} from '../src/lib/backgroundBot';
import type { MeasurementSession, StorageSnapshot } from '../src/types';

// ----------------------------------------------------------------------------
// PHẦN 1: DỮ LIỆU GIẢ LẬP STORAGE DÙNG CHO KIỂM THỬ
// ----------------------------------------------------------------------------
/** Tạo snapshot kho lưu trữ mẫu chứa 1 học sinh và 1 phiên đo hợp lệ */
function makeMockStorage(): StorageSnapshot {
  const st = createNewStudent('Trần Minh Khôi', {
    id: 'HS_KHOI',
    className: '10A1',
  });
  return {
    students: [st],
    sessions: [
      {
        id: 'SES_1',
        studentId: st.id,
        studentName: st.name,
        className: '10A1',
        startedAt: '2026-12-09T08:00:00.000Z',
        endedAt: '2026-12-09T08:15:00.000Z',
        durationMin: 15,
        validMin: 15,
        avgSei: 88,
        minSei: 74,
        maxSei: 96,
        avgEar: 0.28,
        avgMar: 0.14,
        avgBpm: 16,
        perclos: 0.05,
        avgDistanceCm: 56,
        distractionsInSession: 1,
        alertsTriggered: 0,
        context: 'lecture',
        identitySource: 'face',
        series: [{ minute: 1, sei: 88 }],
        notes: 'Ổn định',
      },
    ],
    alerts: [],
    analyses: [],
    objects: [],
    activity: [],
    settings: {
      className: '10A1',
      schoolYear: '2026-2027',
      tier: 'ultra',
      lang: 'vi',
      theme: 'light',
      soundEnabled: true,
      autoBackup: true,
      retentionDays: 90,
      thresholds: { minRepeats: 5, personalRepeats: 3, cooldownSec: 45 },
      camera: {
        delegate: 'GPU',
        resolution: 'auto',
        maxFaces: 8,
        scanRate: 8,
        sensitivity: 1,
        autoId: true,
        autoEnrollNew: true,
        recPeers: true,
      },
    },
    classContext: 'lecture',
    updatedAt: '2026-12-09T08:15:00.000Z',
  };
}

// ----------------------------------------------------------------------------
// PHẦN 2 & 3: KIỂM THỬ CSV, BASELINE CÁ NHÂN & LỆNH BOT CỤC BỘ
// ----------------------------------------------------------------------------
describe('Trình đọc/ghi CSV RFC-4180, mở khóa baseline & tóm tắt Bot Storage', () => {
  // PHẦN 2: Kiểm thử xử lý dấu phẩy, ngoặc kép, BOM và khử công thức độc hại trong CSV
  it('đọc chuẩn trường có dấu phẩy/BOM và vô hiệu hóa công thức bảng tính', () => {
    const csv = '\uFEFFid,name,note\r\n"HS_1","Nguyễn, Văn ""An""",good\r\n"HS_2","=SUM(A1:A2)",ok\r\n';
    const rows = parseCsvRows(csv);
    expect(rows).toEqual([
      ['id', 'name', 'note'],
      ['HS_1', 'Nguyễn, Văn "An"', 'good'],
      ['HS_2', '=SUM(A1:A2)', 'ok'],
    ]);

    expect(escapeCsvCell('=CMD()')).toBe('"\'=CMD()"');
    expect(escapeCsvCell('Bình "An"')).toBe('"Bình ""An"""');
  });

  // PHẦN 3: Kiểm thử mở khóa baseline sau >= 5 phiên & >= 10 phút hợp lệ
  it('mở khóa đường cơ sở cá nhân khi đạt đủ >=5 phiên và >=10 phút hợp lệ', () => {
    let st = createNewStudent('Lê Bảo Ngọc', { id: 'HS_NGOC' });
    const session: MeasurementSession = {
      id: 'SES_X',
      studentId: st.id,
      studentName: st.name,
      className: '10A1',
      startedAt: '2026-12-09T08:00:00.000Z',
      endedAt: '2026-12-09T08:03:00.000Z',
      durationMin: 3,
      validMin: 3,
      avgSei: 84,
      minSei: 75,
      maxSei: 92,
      avgEar: 0.27,
      avgMar: 0.15,
      avgBpm: 16,
      perclos: 0.06,
      avgDistanceCm: 55,
      distractionsInSession: 0,
      alertsTriggered: 0,
      context: 'lecture',
      identitySource: 'face',
      series: [],
      notes: '',
    };

    for (let i = 0; i < 4; i += 1) {
      st = applySessionToStudent(st, session);
    }
    expect(st.habitBaseline.ready).toBe(false);

    st = applySessionToStudent(st, session);
    expect(st.stats.sessions).toBe(5);
    expect(st.stats.validMinutes).toBe(15);
    expect(st.habitBaseline.ready).toBe(true);
  });

  // Mục 3.2: Kiểm thử tạo tóm tắt Storage và xử lý lệnh vẽ biểu đồ offline
  it('tạo tóm tắt Storage hợp lệ và xử lý lệnh vẽ biểu đồ offline', () => {
    const storage = makeMockStorage();
    const summary = buildStorageContextSummary(storage);
    expect(summary).toContain('Trần Minh Khôi');
    expect(summary).toContain('10A1');

    const res = processBackgroundBotCommand({
      query: 'Vẽ biểu đồ quá trình tập trung của Trần Minh Khôi',
      storage,
      selectedTargetId: 'HS_KHOI',
    });
    expect(res.replyText).toContain('Trần Minh Khôi');
    expect(res.chartPoints?.length).toBeGreaterThan(0);
  });

  // Mục 3.3: Kiểm thử chuẩn hóa, kiểm tra định dạng và lưu số điện thoại cá nhân trên Storage
  it('chuẩn hóa, kiểm tra định dạng và lưu số điện thoại cá nhân trong hồ sơ Storage & CSV', () => {
    expect(isValidPhoneNumberInput('0901 234 567')).toBe(true);
    expect(isValidPhoneNumberInput('+84 (028) 3812-3456')).toBe(true);
    expect(isValidPhoneNumberInput('')).toBe(true);
    expect(isValidPhoneNumberInput('0901abc')).toBe(false);
    expect(isValidPhoneNumberInput('1234567890123456789012345')).toBe(false);

    expect(sanitizePhoneNumber('  +84 901-234-567  ')).toBe('+84 901-234-567');

    const st = createNewStudent('Phạm Gia Hân', {
      id: 'HS_HAN',
      phoneNumber: '0912 345 678',
      className: '10A2',
    });
    expect(st.phoneNumber).toBe('0912 345 678');

    const csv = studentsToCsv([st]);
    expect(csv).toContain('phone_number');
    expect(csv).toContain('0912 345 678');
  });
});
