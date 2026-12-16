/**
 * ============================================================================
 * TỆP: src/lib/dataExportImport.ts
 * VAI TRÒ: Xuất dữ liệu học sinh, phiên đo, cảnh báo ra CSV/JSON và nhập gộp dữ liệu
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Tải xuống tệp CSV chuẩn UTF-8 BOM & xuất từng bảng dữ liệu
 *   - PHẦN 2: Sao lưu toàn bộ kho lưu trữ dưới dạng tệp JSON
 *   - PHẦN 3: Đọc tệp CSV/JSON tải lên và gộp an toàn vào snapshot hiện tại
 * ============================================================================
 */

import type { StorageSnapshot, StudentProfile, MeasurementSession, AlertRecord } from '../types';
import { escapeCsvCell, parseCsvRows } from './csvUtils';
import { sanitizePhoneNumber } from './storageClient';

// ============================================================================
// PHẦN 1: TẢI XUỐNG TỆP CSV CHUẨN UTF-8 BOM & XUẤT TỪNG BẢNG DỮ LIỆU
// ============================================================================

/** Kích hoạt tải xuống tệp CSV kèm UTF-8 BOM để Excel hiển thị đúng tiếng Việt có dấu */
export function downloadCsvFile(filename: string, csvContent: string) {
  const bom = '\uFEFF';
  const blob = new Blob([bom + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/** Xuất danh sách hồ sơ học sinh ra tệp CSV */
export function exportStudentsCsv(students: StudentProfile[]) {
  const headers = ['ID', 'Ho ten', 'Nam sinh', 'Gioi tinh', 'Lop', 'So phien do', 'SEI trung binh', 'Tong xao nhang', 'So canh bao', 'So dien thoai'];
  const rows = students.map((s) => [
    escapeCsvCell(s.id),
    escapeCsvCell(s.name),
    s.birthYear,
    escapeCsvCell(s.gender),
    escapeCsvCell(s.className),
    s.stats.sessions,
    s.stats.avgSei,
    s.stats.totalDistractions,
    s.stats.alertCount,
    escapeCsvCell(sanitizePhoneNumber(s.phoneNumber)),
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  downloadCsvFile(`Danh_sach_hoc_sinh_${new Date().toISOString().slice(0, 10)}.csv`, csv);
}

/** Xuất lịch sử các phiên đo tập trung ra tệp CSV */
export function exportSessionsCsv(sessions: MeasurementSession[]) {
  const headers = ['ID Phien', 'ID Hoc sinh', 'Ten hoc sinh', 'Lop', 'Bat dau', 'Ket thuc', 'SEI trung binh', 'Xao nhang trong phien', 'Canh bao'];
  const rows = sessions.map((sess) => [
    escapeCsvCell(sess.id),
    escapeCsvCell(sess.studentId),
    escapeCsvCell(sess.studentName),
    escapeCsvCell(sess.className),
    escapeCsvCell(sess.startedAt),
    escapeCsvCell(sess.endedAt || ''),
    sess.avgSei,
    sess.distractionsInSession,
    sess.alertsTriggered,
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  downloadCsvFile(`Lich_su_phien_do_${new Date().toISOString().slice(0, 10)}.csv`, csv);
}

/** Xuất nhật ký cảnh báo hành vi ra tệp CSV */
export function exportAlertsCsv(alerts: AlertRecord[]) {
  const headers = ['ID Canh bao', 'ID Hoc sinh', 'Ten hoc sinh', 'Loai', 'Muc do', 'Noi dung', 'Thoi gian', 'Da xem'];
  const rows = alerts.map((a) => [
    escapeCsvCell(a.id),
    escapeCsvCell(a.studentId),
    escapeCsvCell(a.studentName),
    escapeCsvCell(a.type),
    a.level,
    escapeCsvCell(a.message),
    escapeCsvCell(a.timestamp),
    a.seen ? 'Co' : 'Khong',
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  downloadCsvFile(`Danh_sach_canh_bao_${new Date().toISOString().slice(0, 10)}.csv`, csv);
}

// ============================================================================
// PHẦN 2: SAO LƯU TOÀN BỘ KHO LƯU TRỮ DƯỚI DẠNG TỆP JSON
// ============================================================================

/** Đóng gói và tải xuống toàn bộ snapshot lưu trữ dưới dạng JSON */
export function exportFullStorageJson(storage: StorageSnapshot) {
  const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(storage, null, 2));
  const downloadAnchor = document.createElement('a');
  downloadAnchor.setAttribute('href', dataStr);
  downloadAnchor.setAttribute('download', `FocusChangeAI_Backup_${new Date().toISOString().slice(0, 10)}.json`);
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
}

// ============================================================================
// PHẦN 3: ĐỌC TỆP CSV/JSON TẢI LÊN VÀ GỘP AN TOÀN VÀO SNAPSHOT HIỆN TẠI
// ============================================================================

/** Phân tích tệp CSV hoặc JSON người dùng tải lên và hợp nhất vào kho dữ liệu hiện có */
export async function parseAndMergeUploadedFile(file: File, currentStorage: StorageSnapshot): Promise<StorageSnapshot> {
  const text = await file.text();
  const next: StorageSnapshot = JSON.parse(JSON.stringify(currentStorage));

  if (file.name.endsWith('.json')) {
    try {
      const parsed = JSON.parse(text) as Partial<StorageSnapshot>;
      if (parsed.students && Array.isArray(parsed.students)) {
        const existingIds = new Set(next.students.map((s) => s.id));
        for (const st of parsed.students) {
          if (!existingIds.has(st.id)) {
            next.students.push(st);
          } else {
            const idx = next.students.findIndex((s) => s.id === st.id);
            if (idx >= 0) {
              next.students[idx] = { ...next.students[idx], ...st };
            }
          }
        }
      }
      if (parsed.sessions && Array.isArray(parsed.sessions)) {
        const sessIds = new Set(next.sessions.map((s) => s.id));
        for (const s of parsed.sessions) {
          if (!sessIds.has(s.id)) next.sessions.push(s);
        }
      }
      if (parsed.alerts && Array.isArray(parsed.alerts)) {
        const alertIds = new Set(next.alerts.map((a) => a.id));
        for (const a of parsed.alerts) {
          if (!alertIds.has(a.id)) next.alerts.push(a);
        }
      }
      return next;
    } catch (e) {
      console.error('Failed to parse JSON backup', e);
      throw new Error('File JSON không hợp lệ');
    }
  }

  // Xử lý nhập dữ liệu từ file CSV chuẩn RFC-4180
  const rows = parseCsvRows(text);
  if (rows.length < 2) {
    throw new Error('File CSV không có dữ liệu hợp lệ');
  }

  const headerLine = rows[0].join(',').toLowerCase();
  if (headerLine.includes('ho ten') || headerLine.includes('name')) {
    for (let i = 1; i < rows.length; i++) {
      const cols = rows[i];
      if (cols.length >= 2 && cols[1]) {
        const name = cols[1];
        const exists = next.students.find((s) => s.name.toLowerCase() === name.toLowerCase());
        if (!exists) {
          next.students.push({
            id: `ST_${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
            name,
            phoneNumber: sanitizePhoneNumber(cols[9]),
            birthYear: parseInt(cols[2]) || 2012,
            gender: cols[3] === 'Nam' || cols[3] === 'Nữ' ? cols[3] : 'Khác',
            className: cols[4] || 'Lớp 6A',
            consent: { granted: true, note: 'Imported from CSV', updatedAt: new Date().toISOString() },
            faceSignatures: [],
            habitBaseline: {
              ready: false,
              meanSei: 75,
              ciLow: 65,
              ciHigh: 85,
              usualEar: 0.28,
              usualMar: 0.15,
              usualBpm: 15,
              thrGazeH: 0.25,
              thrGazeV: 0.25,
              thrLookYaw: 35,
              thrLookPitch: 35,
              thrPerclos: 0.15,
              preferredDistanceCm: 50,
              habitNotes: ['Nhập từ file CSV'],
              handwrittenNotes: [],
              customTags: [],
              updatedAt: new Date().toISOString(),
            },
            stats: {
              sessions: parseInt(cols[5]) || 0,
              validMinutes: 10,
              avgSei: parseFloat(cols[6]) || 75,
              lowestSei: 60,
              lastMeasuredAt: new Date().toISOString(),
              ticDaysObserved: 0,
              ticPatternDays: 0,
              distractionStreak: 0,
              totalDistractions: parseInt(cols[7]) || 0,
              alertCount: parseInt(cols[8]) || 0,
            },
          });
        }
      }
    }
  } else if (headerLine.includes('phien') || headerLine.includes('session')) {
    for (let i = 1; i < rows.length; i++) {
      const cols = rows[i];
      if (cols.length >= 3) {
        const sid = cols[0] || `SESS_${Math.random().toString(36).slice(2, 8)}`;
        if (!next.sessions.find((s) => s.id === sid)) {
          next.sessions.push({
            id: sid,
            studentId: cols[1] || 'ST_DEFAULT',
            studentName: cols[2] || 'Học sinh',
            className: cols[3] || 'Lớp',
            startedAt: cols[4] || new Date().toISOString(),
            endedAt: cols[5] || new Date().toISOString(),
            durationMin: 10,
            validMin: 10,
            avgSei: parseFloat(cols[6]) || 75,
            minSei: 60,
            maxSei: 90,
            avgEar: 0.28,
            avgMar: 0.15,
            avgBpm: 15,
            perclos: 0.1,
            avgDistanceCm: 50,
            distractionsInSession: parseInt(cols[7]) || 0,
            alertsTriggered: parseInt(cols[8]) || 0,
            context: 'lecture',
            identitySource: 'manual',
            series: [],
            notes: '',
          });
        }
      }
    }
  } else {
    for (let i = 1; i < rows.length; i++) {
      const cols = rows[i];
      if (cols.length >= 4) {
        const alertId = `ALT_${Math.random().toString(36).slice(2, 8)}`;
        next.alerts.push({
          id: alertId,
          studentId: cols[1] || 'ST_DEFAULT',
          studentName: cols[2] || 'Học sinh',
          type: 'DROWSY',
          level: 2,
          episodeMilestone: 1,
          message: cols[5] || cols[3] || 'Cảnh báo từ file import',
          sei: 50,
          timestamp: new Date().toISOString(),
          seen: false,
        });
      }
    }
  }

  return next;
}
