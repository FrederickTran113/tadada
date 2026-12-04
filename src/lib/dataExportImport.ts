import type { StorageSnapshot, StudentProfile, MeasurementSession, AlertRecord } from '../types';

/**
 * Helper to export data to a CSV file with UTF-8 BOM so Excel opens Vietnamese characters correctly.
 */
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

/**
 * Export Students to CSV
 */
export function exportStudentsCsv(students: StudentProfile[]) {
  const headers = ['ID', 'Ho ten', 'Nam sinh', 'Gioi tinh', 'Lop', 'So phien do', 'SEI trung binh', 'Tong xao nhang', 'So canh bao'];
  const rows = students.map((s) => [
    s.id,
    `"${s.name.replace(/"/g, '""')}"`,
    s.birthYear,
    s.gender,
    `"${s.className.replace(/"/g, '""')}"`,
    s.stats.sessions,
    s.stats.avgSei,
    s.stats.totalDistractions,
    s.stats.alertCount,
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  downloadCsvFile(`Danh_sach_hoc_sinh_${new Date().toISOString().slice(0, 10)}.csv`, csv);
}

/**
 * Export Sessions to CSV
 */
export function exportSessionsCsv(sessions: MeasurementSession[]) {
  const headers = ['ID Phien', 'ID Hoc sinh', 'Ten hoc sinh', 'Lop', 'Bat dau', 'Ket thuc', 'SEI trung binh', 'Xao nhang trong phien', 'Canh bao'];
  const rows = sessions.map((sess) => [
    sess.id,
    sess.studentId,
    `"${sess.studentName.replace(/"/g, '""')}"`,
    `"${sess.className.replace(/"/g, '""')}"`,
    sess.startedAt,
    sess.endedAt || '',
    sess.avgSei,
    sess.distractionsInSession,
    sess.alertsTriggered,
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  downloadCsvFile(`Lich_su_phien_do_${new Date().toISOString().slice(0, 10)}.csv`, csv);
}

/**
 * Export Alerts to CSV
 */
export function exportAlertsCsv(alerts: AlertRecord[]) {
  const headers = ['ID Canh bao', 'ID Hoc sinh', 'Ten hoc sinh', 'Loai', 'Muc do', 'Noi dung', 'Thoi gian', 'Da xem'];
  const rows = alerts.map((a) => [
    a.id,
    a.studentId,
    `"${a.studentName.replace(/"/g, '""')}"`,
    a.type,
    a.level,
    `"${a.message.replace(/"/g, '""')}"`,
    a.timestamp,
    a.seen ? 'Co' : 'Khong',
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  downloadCsvFile(`Danh_sach_canh_bao_${new Date().toISOString().slice(0, 10)}.csv`, csv);
}

/**
 * Export Full Storage to JSON or CSV backup
 */
export function exportFullStorageJson(storage: StorageSnapshot) {
  const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(storage, null, 2));
  const downloadAnchor = document.createElement('a');
  downloadAnchor.setAttribute('href', dataStr);
  downloadAnchor.setAttribute('download', `FocusChangeAI_Backup_${new Date().toISOString().slice(0, 10)}.json`);
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
}

/**
 * Parse uploaded file (CSV or JSON) and merge into current storage
 */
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

  // Handle CSV import
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error('File CSV không có dữ liệu hợp lệ');
  }

  const headerLine = lines[0].toLowerCase();
  if (headerLine.includes('ho ten') || headerLine.includes('name')) {
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.replace(/^"|"$/g, '').trim());
      if (cols.length >= 2 && cols[1]) {
        const name = cols[1];
        const exists = next.students.find((s) => s.name.toLowerCase() === name.toLowerCase());
        if (!exists) {
          next.students.push({
            id: `ST_${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
            name,
            birthYear: parseInt(cols[2]) || 2012,
            gender: (cols[3] as any) || 'Nam',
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
              thrLookYaw: 22,
              thrLookPitch: 20,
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
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.replace(/^"|"$/g, '').trim());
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
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.replace(/^"|"$/g, '').trim());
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
