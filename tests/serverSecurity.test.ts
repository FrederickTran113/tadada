import { describe, expect, it } from 'vitest';
import {
  createRateLimiter,
  extractBearerToken,
  isPrivateOrReservedIp,
  validatePublicCheckUrl,
} from '../server/security';

describe('Server security guards (SSRF, Bearer auth parser, rate limiter)', () => {
  it('blocks private/loopback/metadata IPs and arbitrary external domains on public-link check', () => {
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

  it('extracts well-formed JWT Bearer tokens strictly', () => {
    expect(extractBearerToken(undefined)).toBeNull();
    expect(extractBearerToken('Bearer invalidtoken')).toBeNull();
    expect(extractBearerToken('Bearer aaa.bbb.ccc')).toBe('aaa.bbb.ccc');
  });

  it('enforces per-key sliding-window rate limits cleanly', () => {
    const limiter = createRateLimiter(2, 1000);
    expect(limiter.consume('ip-1').allowed).toBe(true);
    expect(limiter.consume('ip-1').allowed).toBe(true);
    expect(limiter.consume('ip-1').allowed).toBe(false);
    expect(limiter.consume('ip-2').allowed).toBe(true);
  });
});
