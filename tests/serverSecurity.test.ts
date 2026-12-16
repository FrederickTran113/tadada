// ============================================================================
// KIỂM THỬ BẢO MẬT MÁY CHỦ (SERVER SECURITY TESTS)
// Gồm các phần:
//   PHẦN 1: Kiểm thử chống SSRF cho endpoint kiểm tra Public Link
//   PHẦN 2: Kiểm thử tách Bearer JWT token từ header Authorization
//   PHẦN 3: Kiểm thử giới hạn tần suất request theo cửa sổ trượt
// ============================================================================

import { describe, expect, it } from 'vitest';
import {
  createRateLimiter,
  extractBearerToken,
  isPrivateOrReservedIp,
  validatePublicCheckUrl,
} from '../server/security';

describe('Kiểm tra lớp bảo mật máy chủ (SSRF, tách Bearer token, giới hạn tần suất)', () => {
  // PHẦN 1: Kiểm thử chặn IP nội bộ, loopback, metadata và tên miền lạ
  it('chặn IP nội bộ/loopback/metadata và tên miền ngoài không hợp lệ khi kiểm tra Public Link', () => {
    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true);
    expect(isPrivateOrReservedIp('192.168.1.10')).toBe(true);
    expect(isPrivateOrReservedIp('10.0.0.5')).toBe(true);
    expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false);

    expect(validatePublicCheckUrl('http://127.0.0.1:3000').valid).toBe(false);
    expect(validatePublicCheckUrl('http://169.254.169.254/latest/meta-data').valid).toBe(false);
    expect(validatePublicCheckUrl('http://localhost:3000').valid).toBe(false);
    expect(validatePublicCheckUrl('https://evil.example.com/phish').valid).toBe(false);

    const allowedRunApp = validatePublicCheckUrl(
      'https://ais-pre-sample-123.asia-east1.run.app/test',
      { requestHost: 'ais-dev-sample.asia-east1.run.app' }
    );
    expect(allowedRunApp.valid).toBe(true);
  });

  // PHẦN 2: Kiểm thử bóc tách chuỗi JWT Bearer chuẩn xác
  it('bóc tách đúng định dạng JWT Bearer token từ header', () => {
    expect(extractBearerToken(undefined)).toBeNull();
    expect(extractBearerToken('Bearer invalidtoken')).toBeNull();
    expect(extractBearerToken('Bearer aaa.bbb.ccc')).toBe('aaa.bbb.ccc');
  });

  // PHẦN 3: Kiểm thử giới hạn request độc lập theo từng khóa
  it('áp dụng đúng ngưỡng giới hạn request cho từng IP/khóa độc lập', () => {
    const limiter = createRateLimiter(2, 1000);
    expect(limiter.consume('ip-1').allowed).toBe(true);
    expect(limiter.consume('ip-1').allowed).toBe(true);
    expect(limiter.consume('ip-1').allowed).toBe(false);
    expect(limiter.consume('ip-2').allowed).toBe(true);
  });
});
