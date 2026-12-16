/**
 * ============================================================================
 * TỆP: src/lib/wordExport.ts
 * VAI TRÒ: Chuyển đổi báo cáo Markdown kỹ thuật, báo cáo phiên đo tập trung
 *          và lịch sử thay đổi dự án sang tệp Microsoft Word (.docx) để tải xuống
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Bộ làm sạch công thức LaTeX, phân tách định dạng chữ đậm/nghiêng/code & tải Blob
 *   - PHẦN 2: Chuyển đổi báo cáo kỹ thuật Markdown sang file Word
 *   - PHẦN 3: Xuất báo cáo tập trung / phiếu nhận xét thói quen & lịch sử dự án ra Word
 * ============================================================================
 */

import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import systemReportMd from '../../BAO_CAO_HE_THONG_FOCUSCHANGE_AI.md?raw';
import type {
  AlertRecord,
  DetectedObjectRecord,
  MeasurementSession,
  StudentProfile,
} from '../types';
import { getDistractorGroupVi } from './objectLabels';
import { buildChangelogDocument } from './changelogDocx';

// ============================================================================
// PHẦN 1: LÀM SẠCH CÔNG THỨC LATEX, PHÂN TÁCH ĐỊNH DẠNG CHỮ & TẢI BLOB
// ============================================================================

/** Quy đổi ký hiệu toán LaTeX trong Markdown sang ký tự Unicode dễ đọc trong Word */
function cleanMathText(raw: string): string {
  return raw
    .replace(/\$\$/g, '')
    .replace(/\$([^$]+)\$/g, '$1')
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '($1) / ($2)')
    .replace(/\\left\(/g, '(')
    .replace(/\\right\)/g, ')')
    .replace(/\\\|/g, '||')
    .replace(/\\cdot/g, '·')
    .replace(/\\times/g, '×')
    .replace(/\\quad/g, '   ')
    .replace(/\\sum/g, 'Σ')
    .replace(/\\approx/g, '≈')
    .replace(/\\pi/g, 'π')
    .replace(/\^\{\\circ\}/g, '°')
    .replace(/\\circ/g, '°')
    .replace(/\\ /g, ' ')
    .replace(/_\{([^}]*)\}/g, '_$1')
    .trim();
}

/** Tách chuỗi Markdown nội dòng (**đậm**, *nghiêng*, `code`) thành mảng TextRun của Word */
function parseInlineRuns(text: string, baseColor = '1E293B', baseSize = 21): TextRun[] {
  const cleaned = cleanMathText(text);
  const runs: TextRun[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(cleaned)) !== null) {
    if (match.index > lastIdx) {
      runs.push(
        new TextRun({
          text: cleaned.slice(lastIdx, match.index),
          font: 'Calibri',
          size: baseSize,
          color: baseColor,
        })
      );
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      runs.push(
        new TextRun({
          text: token.slice(2, -2),
          bold: true,
          font: 'Calibri',
          size: baseSize,
          color: '0F172A',
        })
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      runs.push(
        new TextRun({
          text: token.slice(1, -1),
          font: 'Consolas',
          size: Math.max(18, baseSize - 2),
          color: '0369A1',
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' },
        })
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      runs.push(
        new TextRun({
          text: token.slice(1, -1),
          italics: true,
          font: 'Calibri',
          size: baseSize,
          color: baseColor,
        })
      );
    }
    lastIdx = match.index + token.length;
  }

  if (lastIdx < cleaned.length) {
    runs.push(
      new TextRun({
        text: cleaned.slice(lastIdx),
        font: 'Calibri',
        size: baseSize,
        color: baseColor,
      })
    );
  }

  return runs.length
    ? runs
    : [new TextRun({ text: cleaned, font: 'Calibri', size: baseSize, color: baseColor })];
}

/** Tạo liên kết tải xuống tệp nhị phân Blob và tự thu hồi bộ nhớ sau 10 giây */
function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ============================================================================
// PHẦN 2: CHUYỂN ĐỔI BÁO CÁO KỸ THUẬT MARKDOWN SANG FILE WORD
// ============================================================================

/** Đọc tài liệu BAO_CAO_HE_THONG_FOCUSCHANGE_AI.md và xuất thành tệp .docx hoàn chỉnh */
export async function exportSystemReportToWord(): Promise<void> {
  const lines = systemReportMd.replace(/\r\n/g, '\n').split('\n');
  const children: (Paragraph | Table)[] = [];

  const cellBorder = {
    top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
    left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
    right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    if (trimmed === '---') {
      children.push(
        new Paragraph({
          spacing: { before: 120, after: 120 },
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 6, color: 'CBD5E1' },
          },
          children: [],
        })
      );
      i++;
      continue;
    }

    // Khối mã nguồn được bọc bởi dấu ```
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // bỏ qua dòng đóng ```
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F8FAFC' },
                  borders: {
                    top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                    bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                    left: { style: BorderStyle.SINGLE, size: 12, color: '3B82F6' },
                    right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                  },
                  margins: { top: 100, bottom: 100, left: 140, right: 120 },
                  children: codeLines.map(
                    (cl) =>
                      new Paragraph({
                        spacing: { after: 30 },
                        children: [
                          new TextRun({
                            text: cl || ' ',
                            font: 'Consolas',
                            size: 18,
                            color: '0F172A',
                          }),
                        ],
                      })
                  ),
                }),
              ],
            }),
          ],
        }),
        new Paragraph({ spacing: { after: 100 } })
      );
      continue;
    }

    // Bảng biểu Markdown | ... |
    if (trimmed.startsWith('|') && i + 1 < lines.length && /^\|[\s:-|]+\|$/.test(lines[i + 1].trim())) {
      const parseCells = (row: string) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());

      const headers = parseCells(lines[i]);
      i += 2; // skip header & separator
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        bodyRows.push(parseCells(lines[i]));
        i++;
      }

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: headers.map(
                (h) =>
                  new TableCell({
                    shading: { type: ShadingType.CLEAR, color: 'auto', fill: '1D4ED8' },
                    borders: cellBorder,
                    margins: { top: 80, bottom: 80, left: 100, right: 100 },
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: h.replace(/\*\*/g, '').replace(/`/g, ''),
                            bold: true,
                            font: 'Calibri',
                            size: 20,
                            color: 'FFFFFF',
                          }),
                        ],
                      }),
                    ],
                  })
              ),
            }),
            ...bodyRows.map(
              (row, rIdx) =>
                new TableRow({
                  children: headers.map((_, cIdx) => {
                    const cellText = row[cIdx] ?? '';
                    return new TableCell({
                      shading: {
                        type: ShadingType.CLEAR,
                        color: 'auto',
                        fill: rIdx % 2 === 1 ? 'F8FAFC' : 'FFFFFF',
                      },
                      borders: cellBorder,
                      margins: { top: 75, bottom: 75, left: 100, right: 100 },
                      children: [
                        new Paragraph({
                          children: parseInlineRuns(cellText, '1E293B', 19),
                        }),
                      ],
                    });
                  }),
                })
            ),
          ],
        }),
        new Paragraph({ spacing: { after: 120 } })
      );
      continue;
    }

    // Headings
    if (trimmed.startsWith('# ')) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.TITLE,
          spacing: { after: 140 },
          children: [
            new TextRun({
              text: trimmed.slice(2).trim(),
              bold: true,
              font: 'Calibri',
              size: 38,
              color: '1E3A8A',
            }),
          ],
        })
      );
      i++;
      continue;
    }
    if (trimmed.startsWith('## ')) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 220, after: 100 },
          children: [
            new TextRun({
              text: trimmed.slice(3).trim(),
              bold: true,
              font: 'Calibri',
              size: 28,
              color: '1D4ED8',
            }),
          ],
        })
      );
      i++;
      continue;
    }
    if (trimmed.startsWith('### ')) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 180, after: 80 },
          children: [
            new TextRun({
              text: trimmed.slice(4).trim(),
              bold: true,
              font: 'Calibri',
              size: 24,
              color: '0F172A',
            }),
          ],
        })
      );
      i++;
      continue;
    }
    if (trimmed.startsWith('#### ')) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_3,
          spacing: { before: 140, after: 60 },
          children: [
            new TextRun({
              text: trimmed.slice(5).trim(),
              bold: true,
              font: 'Calibri',
              size: 22,
              color: '1E293B',
            }),
          ],
        })
      );
      i++;
      continue;
    }

    // Formula display block $$...$$
    if (trimmed.startsWith('$$') && trimmed.endsWith('$$')) {
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 80, after: 80 },
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' },
          children: [
            new TextRun({
              text: cleanMathText(trimmed),
              bold: true,
              font: 'Cambria Math',
              size: 22,
              color: '0F172A',
            }),
          ],
        })
      );
      i++;
      continue;
    }

    // Bullet / numbered lists
    const leadingSpaces = line.length - line.trimStart().length;
    const indentLevel = Math.min(3, Math.floor(leadingSpaces / 2));
    if (trimmed.startsWith('- ') || /^\d+\.\s/.test(trimmed)) {
      const contentText = trimmed.startsWith('- ') ? `•  ${trimmed.slice(2)}` : trimmed;
      children.push(
        new Paragraph({
          indent: { left: 280 + indentLevel * 280 },
          spacing: { after: 60 },
          children: parseInlineRuns(contentText, '1E293B', 20),
        })
      );
      i++;
      continue;
    }

    // Normal paragraph
    children.push(
      new Paragraph({
        spacing: { after: 90 },
        children: parseInlineRuns(trimmed, '1E293B', 21),
      })
    );
    i++;
  }

  const doc = new Document({
    creator: 'FocusChange AI',
    title: 'Báo cáo Kỹ thuật & Hệ thống FocusChange AI',
    sections: [
      {
        properties: {
          page: { margin: { top: 1080, right: 1080, bottom: 1080, left: 1080 } },
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerBlobDownload(blob, 'BAO_CAO_HE_THONG_FOCUSCHANGE_AI.docx');
}

// ============================================================================
// PHẦN 3: XUẤT BÁO CÁO TẬP TRUNG / PHIẾU NHẬN XÉT & LỊCH SỬ DỰ ÁN RA WORD
// ============================================================================

/** Tạo và tải xuống báo cáo tổng hợp tập trung hoặc phiếu nhận xét thói quen cá nhân (.docx) */
export async function exportReportToWord(params: {
  lang: 'vi' | 'en';
  className: string;
  period: 'session' | 'day' | 'week' | 'parent';
  student: StudentProfile | null;
  sessions: MeasurementSession[];
  avgSei: number;
  totalValidMin: number;
  distractorObjects: DetectedObjectRecord[];
  distractorAlerts: AlertRecord[];
}): Promise<void> {
  const {
    lang,
    className,
    period,
    student,
    sessions,
    avgSei,
    totalValidMin,
    distractorObjects,
    distractorAlerts,
  } = params;

  const isEn = lang === 'en';
  const titleText =
    period === 'parent' && student
      ? `${isEn ? 'Habit Report:' : 'Phiếu nhận xét thói quen:'} ${student.name}`
      : isEn
        ? 'FocusChange AI — Engagement Summary Report'
        : 'FocusChange AI — Báo cáo tổng hợp mức độ tập trung';

  const makeHeaderCell = (text: string) =>
    new TableCell({
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: '1D4ED8' },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
        bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
        left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
        right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      },
      margins: { top: 80, bottom: 80, left: 100, right: 100 },
      children: [
        new Paragraph({
          children: [
            new TextRun({ text, bold: true, font: 'Calibri', size: 20, color: 'FFFFFF' }),
          ],
        }),
      ],
    });

  const makeBodyCell = (text: string, shade = false) =>
    new TableCell({
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: shade ? 'F8FAFC' : 'FFFFFF' },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
        bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
        left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
        right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      },
      margins: { top: 75, bottom: 75, left: 100, right: 100 },
      children: [
        new Paragraph({
          children: [new TextRun({ text, font: 'Calibri', size: 20, color: '1E293B' })],
        }),
      ],
    });

  const children: (Paragraph | Table)[] = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      spacing: { after: 100 },
      children: [
        new TextRun({
          text: titleText,
          bold: true,
          font: 'Calibri',
          size: 36,
          color: '1E3A8A',
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 200 },
      children: [
        new TextRun({
          text: `FocusChange AI · ${className} · ${new Date().toLocaleDateString(isEn ? 'en-US' : 'vi-VN')}`,
          font: 'Calibri',
          size: 20,
          color: '64748B',
        }),
      ],
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: [
            makeHeaderCell(isEn ? 'Recorded Sessions' : 'Số phiên ghi nhận'),
            makeHeaderCell(isEn ? 'Valid Minutes' : 'Tổng phút hợp lệ'),
            makeHeaderCell(isEn ? 'Average SEI' : 'SEI trung bình'),
          ],
        }),
        new TableRow({
          children: [
            makeBodyCell(String(sessions.length)),
            makeBodyCell(String(totalValidMin)),
            makeBodyCell(sessions.length ? `${avgSei}/100` : '--'),
          ],
        }),
      ],
    }),
    new Paragraph({ spacing: { after: 160 } }),
  ];

  if (period === 'parent' && student) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 120, after: 80 },
        children: [
          new TextRun({
            text: isEn ? 'Observations from Stored Habits' : 'Nhận xét dựa trên thói quen lưu trong Storage',
            bold: true,
            font: 'Calibri',
            size: 26,
            color: '0F172A',
          }),
        ],
      }),
      new Paragraph({
        spacing: { after: 100 },
        children: [
          new TextRun({
            text: isEn
              ? `${student.name} has a personal baseline of ${student.habitBaseline.meanSei}/100 (range ${student.habitBaseline.ciLow}-${student.habitBaseline.ciHigh}), average sitting distance ${student.habitBaseline.preferredDistanceCm} cm, blink rate ${student.habitBaseline.usualBpm} BPM, and ${student.stats.alertCount} 5-episode alerts.`
              : `${student.name} có mốc tập trung cá nhân ${student.habitBaseline.meanSei}/100 (khoảng ổn định ${student.habitBaseline.ciLow}–${student.habitBaseline.ciHigh}), khoảng cách ngồi trung bình ${student.habitBaseline.preferredDistanceCm} cm, nhịp chớp mắt ${student.habitBaseline.usualBpm} lần/phút và ${student.stats.alertCount} thông báo mốc 5 lần.`,
            font: 'Calibri',
            size: 22,
            color: '1E293B',
          }),
        ],
      })
    );

    if (student.habitBaseline.autoDescription) {
      children.push(
        new Paragraph({
          spacing: { after: 100 },
          children: [
            new TextRun({
              text: student.habitBaseline.autoDescription,
              font: 'Calibri',
              size: 21,
              italics: true,
              color: '334155',
            }),
          ],
        })
      );
    }

    for (const note of student.habitBaseline.habitNotes) {
      children.push(
        new Paragraph({
          indent: { left: 320 },
          spacing: { after: 50 },
          children: [new TextRun({ text: `• ${note}`, font: 'Calibri', size: 20, color: '334155' })],
        })
      );
    }
  }

  if (distractorObjects.length > 0) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 180, after: 80 },
        children: [
          new TextRun({
            text: isEn
              ? 'Logged Distractor Objects (>= 2s Rule)'
              : 'Vật thể gây mất tập trung đã ghi nhận (>= 2 giây)',
            bold: true,
            font: 'Calibri',
            size: 26,
            color: 'B91C1C',
          }),
        ],
      }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              makeHeaderCell(isEn ? 'Object' : 'Tên vật thể'),
              makeHeaderCell(isEn ? 'Category Group' : 'Phân nhóm'),
              makeHeaderCell(isEn ? 'Count' : 'Số lần'),
              makeHeaderCell(isEn ? 'Confidence' : 'Độ tin cậy'),
            ],
          }),
          ...distractorObjects.map(
            (obj, idx) =>
              new TableRow({
                children: [
                  makeBodyCell(obj.labelVi, idx % 2 === 1),
                  makeBodyCell(getDistractorGroupVi(obj.category, lang), idx % 2 === 1),
                  makeBodyCell(`${obj.detectionCount}x`, idx % 2 === 1),
                  makeBodyCell(`${Math.round((obj.maxConfidence || 0) * 100)}%`, idx % 2 === 1),
                ],
              })
          ),
        ],
      }),
      new Paragraph({ spacing: { after: 140 } })
    );
  }

  if (distractorAlerts.length > 0) {
    for (const al of distractorAlerts) {
      children.push(
        new Paragraph({
          indent: { left: 280 },
          spacing: { after: 40 },
          children: [
            new TextRun({
              text: `• ${al.studentName}: `,
              bold: true,
              font: 'Calibri',
              size: 20,
              color: '1E293B',
            }),
            new TextRun({ text: al.message, font: 'Calibri', size: 20, color: '334155' }),
          ],
        })
      );
    }
  }

  if (sessions.length > 0) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 200, after: 80 },
        children: [
          new TextRun({
            text: isEn ? 'Session Breakdown' : 'Bảng chi tiết các phiên đo',
            bold: true,
            font: 'Calibri',
            size: 26,
            color: '0F172A',
          }),
        ],
      }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              makeHeaderCell(isEn ? 'Profile' : 'Người được đo'),
              makeHeaderCell(isEn ? 'Time' : 'Thời gian'),
              makeHeaderCell(isEn ? 'Valid min' : 'Phút'),
              makeHeaderCell(isEn ? 'Avg SEI' : 'SEI TB'),
              makeHeaderCell('PERCLOS'),
              makeHeaderCell(isEn ? 'Notes' : 'Ghi chú'),
            ],
          }),
          ...sessions.slice(0, 60).map(
            (ses, idx) =>
              new TableRow({
                children: [
                  makeBodyCell(ses.studentName, idx % 2 === 1),
                  makeBodyCell(
                    new Date(ses.endedAt).toLocaleString([], {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    }),
                    idx % 2 === 1
                  ),
                  makeBodyCell(String(ses.validMin), idx % 2 === 1),
                  makeBodyCell(String(ses.avgSei), idx % 2 === 1),
                  makeBodyCell(`${(ses.perclos * 100).toFixed(1)}%`, idx % 2 === 1),
                  makeBodyCell(ses.notes || '--', idx % 2 === 1),
                ],
              })
          ),
        ],
      })
    );
  }

  children.push(
    new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: { before: 220 },
      children: [
        new TextRun({
          text: isEn
            ? 'Metrics are an aid to adjust study pacing and focus habits, never the sole basis for discipline.'
            : 'Số liệu chỉ để hỗ trợ điều chỉnh nhịp học và thói quen tập trung, không dùng làm căn cứ kỷ luật duy nhất.',
          italics: true,
          font: 'Calibri',
          size: 18,
          color: '64748B',
        }),
      ],
    })
  );

  const doc = new Document({
    creator: 'FocusChange AI',
    title: titleText,
    sections: [
      {
        properties: {
          page: { margin: { top: 1080, right: 1080, bottom: 1080, left: 1080 } },
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download =
    period === 'parent' && student
      ? `Bao_cao_${student.id}_${new Date().toISOString().slice(0, 10)}.docx`
      : `FocusChange_Bao_cao_${new Date().toISOString().slice(0, 10)}.docx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Tạo và tải xuống tệp Word tổng hợp lịch sử thay đổi dự án theo ngày tháng */
export async function exportChangelogToWord(): Promise<void> {
  const doc = buildChangelogDocument();
  const blob = await Packer.toBlob(doc);
  triggerBlobDownload(blob, 'LICH_SU_THAY_DOI_DU_AN.docx');
}
