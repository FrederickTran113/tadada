/**
 * ============================================================================
 * TỆP: src/lib/changelogDocx.ts
 * VAI TRÒ: Dựng cấu trúc tài liệu Microsoft Word (.docx) tổng hợp lịch sử
 *          thay đổi dự án theo ngày tháng (dùng chung cho trình duyệt & máy chủ)
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Hàm khởi tạo bảng tóm tắt & các đoạn chi tiết mốc cập nhật
 *   - PHẦN 2: Đóng gói thành đối tượng Document chuẩn khổ trang Word
 * ============================================================================
 */

import {
  BorderStyle,
  Document,
  HeadingLevel,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import {
  PROJECT_CHANGELOG_ENTRIES,
  PROJECT_CHANGELOG_UPDATED_DATE,
} from './projectChangelog.ts';

// ============================================================================
// PHẦN 1: HÀM KHỞI TẠO BẢNG TÓM TẮT & CÁC ĐOẠN CHI TIẾT MỐC CẬP NHẬT
// ============================================================================

/** Tạo đối tượng tài liệu Word (.docx) chứa bảng tóm tắt và chi tiết từng ngày thay đổi */
export function buildChangelogDocument(): Document {
  const cellBorder = {
    top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
    left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
    right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  };

  const makeHeaderCell = (text: string, widthPct?: number) =>
    new TableCell({
      ...(widthPct ? { width: { size: widthPct, type: WidthType.PERCENTAGE } } : {}),
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: '1D4ED8' },
      borders: cellBorder,
      margins: { top: 90, bottom: 90, left: 110, right: 110 },
      children: [
        new Paragraph({
          children: [
            new TextRun({ text, bold: true, font: 'Calibri', size: 20, color: 'FFFFFF' }),
          ],
        }),
      ],
    });

  const makeBodyCell = (text: string, shade = false, bold = false, widthPct?: number) =>
    new TableCell({
      ...(widthPct ? { width: { size: widthPct, type: WidthType.PERCENTAGE } } : {}),
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: shade ? 'F8FAFC' : 'FFFFFF' },
      borders: cellBorder,
      margins: { top: 80, bottom: 80, left: 110, right: 110 },
      children: [
        new Paragraph({
          children: [
            new TextRun({
              text,
              bold,
              font: 'Calibri',
              size: 20,
              color: bold ? '0F172A' : '1E293B',
            }),
          ],
        }),
      ],
    });

  const children: (Paragraph | Table)[] = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      spacing: { after: 80 },
      children: [
        new TextRun({
          text: 'LỊCH SỬ THAY ĐỔI DỰ ÁN FOCUSCHANGE AI',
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
          text: `Tổng hợp ngắn gọn theo ngày tháng · Cập nhật đến ${PROJECT_CHANGELOG_UPDATED_DATE}`,
          font: 'Calibri',
          size: 20,
          color: '64748B',
        }),
      ],
    }),
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 80, after: 100 },
      children: [
        new TextRun({
          text: '1. Bảng tóm tắt theo ngày tháng',
          bold: true,
          font: 'Calibri',
          size: 26,
          color: '1D4ED8',
        }),
      ],
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: [
            makeHeaderCell('Ngày tháng', 18),
            makeHeaderCell('Hạng mục chính', 30),
            makeHeaderCell('Tóm tắt thay đổi ngắn gọn', 52),
          ],
        }),
        ...PROJECT_CHANGELOG_ENTRIES.map(
          (entry, idx) =>
            new TableRow({
              children: [
                makeBodyCell(entry.date, idx % 2 === 1, true, 18),
                makeBodyCell(entry.title, idx % 2 === 1, true, 30),
                makeBodyCell(entry.summary, idx % 2 === 1, false, 52),
              ],
            })
        ),
      ],
    }),
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 240, after: 100 },
      children: [
        new TextRun({
          text: '2. Chi tiết ngắn gọn từng mốc cập nhật',
          bold: true,
          font: 'Calibri',
          size: 26,
          color: '1D4ED8',
        }),
      ],
    }),
  ];

  for (const entry of PROJECT_CHANGELOG_ENTRIES) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 140, after: 60 },
        children: [
          new TextRun({
            text: `${entry.date} — ${entry.title}`,
            bold: true,
            font: 'Calibri',
            size: 23,
            color: '0F172A',
          }),
        ],
      })
    );
    for (const item of entry.highlights) {
      children.push(
        new Paragraph({
          indent: { left: 280 },
          spacing: { after: 55 },
          children: [
            new TextRun({
              text: `•  ${item}`,
              font: 'Calibri',
              size: 20,
              color: '1E293B',
            }),
          ],
        })
      );
    }
  }

  // ============================================================================
  // PHẦN 2: ĐÓNG GÓI THÀNH ĐỐI TƯỢNG DOCUMENT CHUẨN KHỔ TRANG WORD
  // ============================================================================

  return new Document({
    creator: 'FocusChange AI',
    title: 'Lịch sử thay đổi dự án FocusChange AI',
    sections: [
      {
        properties: {
          page: { margin: { top: 1080, right: 1080, bottom: 1080, left: 1080 } },
        },
        children,
      },
    ],
  });
}
