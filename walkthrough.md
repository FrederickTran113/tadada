# FocusChange AI — Walkthrough & Security Verification

## Summary of Elite Upgrade
- **Security Hardening**: Added server-side Firebase Bearer ID token verification (`jose` remote JWKS against project `phat-context-ckx2q`), strict SSRF hostname allowlisting & private IP blocking on `/api/check-public-link`, per-IP sliding-window rate limiters, security headers, and a `4 MB` JSON body limit.
- **Database, Offline Resilience & Sync UX**: Enabled Firestore `persistentLocalCache` + `persistentMultipleTabManager` with live `OnlineSyncBadge` & toast feedback, plus bounded `limit(...)` subscriptions across collections.
- **AI & Modular Architecture**: Unified MediaPipe model loaders in `src/lib/aiModelRegistry.ts`, centralized hand/face ROI gating in `src/lib/roiHelpers.ts`, added EMA `adaptiveFrameBudget.ts` pacing, extracted `StudentsView` & `CameraTelemetryPanel`, and wired Gemini 2.5/4 context-grounded Q&A via `/api/bot/chat`.
- **Correctness, Benchmark & Automated Tests**: Replaced synthetic benchmark delays with real Canvas edge/pixel throughput tests, switched CSV import/export to RFC-4180 + spreadsheet formula neutralization, recycled alert `AudioContext` nodes, revoked image Blob URLs on unmount, aligned UI labels to calibrated thresholds (`7s` yawn, `2 min` eye closure, `3 min` head down, `45s` look away, `2s` distractor hold), and added 16 automated Vitest unit tests.

---

## Security Summary

| Control Area | Verification Method & File | Outcome |
|---|---|---|
| API Authentication (`POST /api/bot/chat`, `POST /api/bot/evaluate-object-context`) | Verified JWKS signature, issuer, audience, and UID in `server/security.ts` + `server.ts` | Unauthenticated requests consistently rejected with `HTTP 401` |
| SSRF Mitigation (`GET /api/check-public-link`) | `validatePublicCheckUrl` & `isPrivateOrReservedIp` in `server/security.ts` | Loopback, RFC1918, cloud metadata IPs, and non-allowlisted hosts blocked (`HTTP 400`) |
| Rate Limiting & Payload Cap | Sliding-window `createRateLimiter` + `express.json({ limit: '4mb' })` + `X-Content-Type-Options: nosniff` | Protected all API endpoints against burst abuse and oversized payloads |
| Firestore Security Rules | Static analysis via `eslint firestore.rules` (`@firebase/eslint-plugin-security-rules`) | Passed with zero rule warnings or permissive read/write issues |
| CSV Export & Upload Handling | `escapeCsvCell` / `parseCsvRows` in `src/lib/csvUtils.ts` + upload error banners | Formula characters prefixed cleanly; malformed CSVs report errors to users |
| Dependency Audit | `bun audit` | 0 direct app vulnerabilities; 5 transitive findings reside inside upstream `firebase` (`@grpc/grpc-js`, `websocket-driver`) and `eslint` (`minimatch`) packages not invoked by runtime server routes |

---

## PoC Verification

All checks were executed against the compiled application and restarted Express dev server at `http://localhost:3000`:

1. **Automated Unit Test Suite (`npm test` -> Vitest v5.1.2)**:
   - `tests/visionBiometrics.test.ts`: 6/6 passed (One-Euro micro-jitter damping, 7s yawn, 2m eye closure, 3m head-down + `note_taking` exemption, 45s look-away, 1-to-1 face lock).
   - `tests/objectVision.test.ts`: 4/4 passed (hand/face ROI filter vs background clutter, Rubik's cube toy classification, handheld calculator vs smartphone separation, pen/pencil protection + temporal voting).
   - `tests/dataAndBot.test.ts`: 3/3 passed (RFC-4180 CSV quotes/BOM/formula escaping, 5-session baseline lock, Storage summary & chart routing).
   - `tests/serverSecurity.test.ts`: 3/3 passed (SSRF allowlist, Bearer JWT format guard, rate limiter).
2. **Type Check, Build & Firestore Rules Lint**:
   - `tsc --noEmit` (`lint_applet`): Passed (0 errors).
   - `vite build` (`compile_applet`): Succeeded.
   - `eslint firestore.rules` (`npm run lint:rules`): Passed (0 errors).
3. **Live Server Endpoint Smoke Checks**:
   - `GET /api/health` -> `HTTP 200` (`{"ok":true,...}`).
   - `GET /api/check-public-link?url=http://127.0.0.1:3000` -> `HTTP 400` (`Từ chối kiểm tra địa chỉ nội bộ hoặc IP trực tiếp.`).
   - `GET /api/check-public-link?url=http://169.254.169.254/latest/meta-data` -> `HTTP 400`.
   - `POST /api/bot/chat` (no token) -> `HTTP 401`.
   - `POST /api/bot/evaluate-object-context` (no token) -> `HTTP 401`.
