import net from 'node:net';
import { createRemoteJWKSet, jwtVerify } from 'jose';

const FIREBASE_JWKS_URL = new URL(
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
);
const remoteJwks = createRemoteJWKSet(FIREBASE_JWKS_URL);

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  name: string;
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.trim().match(/^Bearer\s+([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/i);
  return match ? match[1] : null;
}

export async function verifyFirebaseBearerToken(
  authHeader: string | undefined,
  projectId: string
): Promise<VerifiedFirebaseUser> {
  const token = extractBearerToken(authHeader);
  if (!token) {
    throw new Error('Missing or malformed Authorization Bearer token.');
  }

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

export function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = ipRaw.replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map((p) => Number(p));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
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

  const allowedExactHosts = new Set<string>();
  const addHost = (candidate: string | undefined) => {
    if (!candidate || candidate === 'MY_APP_URL') return;
    try {
      const h = candidate.includes('://') ? new URL(candidate).hostname.toLowerCase() : candidate.split(':')[0].toLowerCase();
      if (h) allowedExactHosts.add(h);
    } catch {
      // Ignore malformed env host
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

export interface RateLimiter {
  consume: (key: string) => { allowed: boolean; remaining: number; resetMs: number };
}

export function createRateLimiter(maxRequests: number, windowMs: number): RateLimiter {
  const buckets = new Map<string, number[]>();
  let lastPruneAt = Date.now();

  return {
    consume(key: string) {
      const now = Date.now();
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
