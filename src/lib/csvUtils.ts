/**
 * ============================================================================
 * TỆP: src/lib/csvUtils.ts
 * VAI TRÒ: Bộ đọc và xuất CSV chuẩn RFC-4180 an toàn trước lỗi dấu phẩy/xuống dòng
 *          và chống tấn công chèn công thức bảng tính (Formula Injection)
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Phân tích chuỗi CSV thành mảng 2 chiều (hỗ trợ UTF-8 BOM & dấu ngoặc kép)
 *   - PHẦN 2: Thoát ký tự đặc biệt & vô hiệu hóa công thức khi xuất ô CSV
 * ============================================================================
 */

// ============================================================================
// PHẦN 1: PHÂN TÍCH CHUỖI CSV THÀNH MẢNG 2 CHIỀU
// ============================================================================

/** Tách nội dung file CSV thành từng dòng và từng cột theo chuẩn RFC-4180 */
export function parseCsvRows(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') {
        i += 1;
      }
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((c) => c.length > 0)) {
    rows.push(row);
  }

  return rows;
}

// ============================================================================
// PHẦN 2: THOÁT KÝ TỰ ĐẶC BIỆT & VÔ HIỆU HÓA CÔNG THỨC KHI XUẤT Ô CSV
// ============================================================================

/** Bọc giá trị ô trong dấu ngoặc kép và chặn ký tự khởi đầu công thức (=, +, -, @, tab, cr) */
export function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  // Ngăn chặn chèn công thức nguy hiểm khi mở bằng Excel / Google Sheets
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}
