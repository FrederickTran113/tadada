// ============================================================================
// BẢO MẬT MÁY CHỦ (SERVER SECURITY GUARDS)
// Gồm các phần:
//   PHẦN 1: Xác thực Firebase Bearer JWT qua JWKS
//   PHẦN 2: Kiểm tra IP nội bộ & Chống tấn công SSRF cho Public Link
//   PHẦN 3: Bộ giới hạn tần suất request theo cửa sổ trượt (Rate Limiter)
// ============================================================================

import net from 'node:net';
import { createRemoteJWKSet, jwtVerify } from 'jose';

// ----------------------------------------------------------------------------
// PHẦN 1: XÁC THỰC FIREBASE BEARER JWT QUA JWKS
// ----------------------------------------------------------------------------

// Mục 1.1: Khởi tạo tập khóa công khai JWKS của Google Secure Token
const FIREBASE_JWKS_URL = new URL(
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
);
const remoteJwks = createRemoteJWKSet(FIREBASE_JWKS_URL);

/** Thông tin người dùng đã được xác thực từ Firebase ID Token */
export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  name: string;
}

/** Tách chuỗi JWT từ header Authorization dạng "Bearer <token>" */
export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.trim().match(/^Bearer\s+([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/i);
  return match ? match[1] : null;
}

/** Xác thực chữ ký JWT, issuer, audience và trạng thái xác minh email của Firebase ID Token */
export async function verifyFirebaseBearerToken(
  authHeader: string | undefined,
  projectId: string
): Promise<VerifiedFirebaseUser> {
  const token = extractBearerToken(authHeader);
  if (!token) {
    throw new Error('Missing or malformed Authorization Bearer token.');
  }

  // Đối chiếu chữ ký token với JWKS của Firebase theo đúng projectId
  const issuer = `https://securetoken.google.com/${projectId}`;
  const { payload } = await jwtVerify(token, remoteJwks, {
    issuer,
    audience: projectId,
    clockTolerance: 30,
  });

  const uid = typeof payload.user_id === 'string'
    ? payload.user_id
    : typeof payload.sub === 'string'
      ? payload.sub
      : '';

  if (!uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
    throw new Error('Invalid Firebase UID in token.');
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';

  if (email && payload.email_verified === false) {
    throw new Error('Verified Google email is required.');
  }

  return { uid, email, name };
}

// ----------------------------------------------------------------------------
// PHẦN 2: KIỂM TRA IP NỘI BỘ & CHỐNG TẤN CÔNG SSRF CHO PUBLIC LINK
// ----------------------------------------------------------------------------

// Mục 2.1: Nhận diện dải IP nội bộ / loopback / metadata đám mây
/** Kiểm tra một địa chỉ IPv4 hoặc IPv6 có thuộc mạng nội bộ hay dải dành riêng không */
export function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = ipRaw.replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map((p) => Number(p));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    // Chặn dải 0.x, 10.x, 127.x (loopback), 169.254.x (cloud metadata), 172.16-31.x, 192.168.x, CGNAT & multicast
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) return true;
    if (ip.startsWith('::ffff:')) {
      const mappedV4 = ip.slice('::ffff:'.length);
      return isPrivateOrReservedIp(mappedV4);
    }
    return false;
  }

  return false;
}

// Mục 2.2: Kiểm tra danh sách tên miền hợp lệ cho đường dẫn Public
/** Xác thực URL trước khi máy chủ thực hiện probe để ngăn lỗ hổng SSRF */
export function validatePublicCheckUrl(
  rawUrl: string,
  opts?: {
    requestHost?: string;
    appUrl?: string;
    sharedAppUrl?: string;
  }
): { valid: true; normalizedOrigin: string } | { valid: false; reason: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || trimmed.length > 512) {
    return { valid: false, reason: 'URL trống hoặc vượt quá độ dài cho phép.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Định dạng URL không hợp lệ.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, reason: 'Chỉ hỗ trợ giao thức HTTP/HTTPS.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'URL không được chứa thông tin xác thực.' };
  }

  // Từ chối localhost, tên miền nội bộ và truy cập trực tiếp bằng địa chỉ IP
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    net.isIP(host.replace(/^\[|\]$/g, '')) !== 0 ||
    isPrivateOrReservedIp(host)
  ) {
    return { valid: false, reason: 'Từ chối kiểm tra địa chỉ nội bộ hoặc IP trực tiếp.' };
  }

  // Xây dựng tập tên miền cho phép từ biến môi trường và host hiện tại của request
  const allowedExactHosts = new Set<string>();
  const addHost = (candidate: string | undefined) => {
    if (!candidate || candidate === 'MY_APP_URL') return;
    try {
      const h = candidate.includes('://') ? new URL(candidate).hostname.toLowerCase() : candidate.split(':')[0].toLowerCase();
      if (h) allowedExactHosts.add(h);
    } catch {
      // Bỏ qua chuỗi host cấu hình không hợp lệ
    }
  };

  addHost(opts?.appUrl);
  addHost(opts?.sharedAppUrl);
  addHost(opts?.requestHost);

  const isTrustedSuffix =
    host.endsWith('.run.app') ||
    host.endsWith('.web.app') ||
    host.endsWith('.firebaseapp.com');

  if (!allowedExactHosts.has(host) && !isTrustedSuffix) {
    return {
      valid: false,
      reason: 'Chỉ hỗ trợ kiểm tra tên miền ứng dụng công khai hợp lệ.',
    };
  }

  if (parsed.protocol !== 'https:' && !allowedExactHosts.has(host)) {
    return { valid: false, reason: 'Tên miền bên ngoài bắt buộc dùng HTTPS.' };
  }

  return { valid: true, normalizedOrigin: parsed.origin };
}

// ----------------------------------------------------------------------------
// PHẦN 3: BỘ GIỚI HẠN TẦN SUẤT REQUEST THEO CỬA SỔ TRƯỢT (RATE LIMITER)
// ----------------------------------------------------------------------------

/** Giao diện bộ đếm giới hạn số request theo khóa IP hoặc UID */
export interface RateLimiter {
  consume: (key: string) => { allowed: boolean; remaining: number; resetMs: number };
}

/** Tạo bộ giới hạn tần suất request theo thuật toán sliding window trong bộ nhớ */
export function createRateLimiter(maxRequests: number, windowMs: number): RateLimiter {
  const buckets = new Map<string, number[]>();
  let lastPruneAt = Date.now();

  return {
    consume(key: string) {
      const now = Date.now();
      // Định kỳ dọn dẹp các khóa đã hết hạn để tránh rò rỉ bộ nhớ
      if (now - lastPruneAt > windowMs) {
        lastPruneAt = now;
        for (const [k, stamps] of buckets.entries()) {
          const fresh = stamps.filter((t) => now - t < windowMs);
          if (fresh.length === 0) buckets.delete(k);
          else buckets.set(k, fresh);
        }
      }

      const prev = (buckets.get(key) || []).filter((t) => now - t < windowMs);
      if (prev.length >= maxRequests) {
        const oldest = prev[0] || now;
        return {
          allowed: false,
          remaining: 0,
          resetMs: Math.max(250, windowMs - (now - oldest)),
        };
      }

      prev.push(now);
      buckets.set(key, prev);
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - prev.length),
        resetMs: windowMs,
      };
    },
  };
}
