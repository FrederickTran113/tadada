import { describe, expect, it } from 'vitest';
import { escapeCsvCell, parseCsvRows } from '../src/lib/csvUtils';
import { applySessionToStudent, createNewStudent } from '../src/lib/storageClient';
import {
  buildStorageContextSummary,
  processBackgroundBotCommand,
} from '../src/lib/backgroundBot';
import type { MeasurementSession, StorageSnapshot } from '../src/types';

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

describe('RFC-4180 CSV parser, baseline progression & Bot Storage summary', () => {
  it('parses quoted fields with commas/BOM and neutralizes spreadsheet formula injection', () => {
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

  it('unlocks personal habit baseline after >=5 sessions and >=10 valid minutes', () => {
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

  it('builds valid Storage summary and processes interactive chart command offline', () => {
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
});
