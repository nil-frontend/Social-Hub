# Security Architecture & Hardening Controls

This document details all trust boundaries, cryptographic controls, SSRF/XSS mitigations, rate limiting policies, and operational security requirements verified in Social-Hub.

---

## 1. Trust Boundaries & Access Control
- **Fail-Closed Edge Middleware ([middleware.ts](../src/middleware.ts)):** Protects `/dashboard`, `/channels`, `/upload`, `/calendar`, `/analytics`, `/history`, `/feedback`, `/settings`, `/admin`, and `/account-status` using segment-boundary path matching (`pathname === prefix || pathname.startsWith(prefix + "/")`). Fails closed to `/login` if Supabase env vars are missing or `auth.getUser()` throws, bounces unverified/pending/suspended/expired accounts to `/account-status` (where `<DangerZoneCard>` enables self-serve deletion and pending OAuth accounts can confirm DPDP consent), blocks non-admins from `/admin`, and constructs redirects using `resolveTrustedRequestOrigin` ([origin.ts](../src/lib/security/origin.ts)) while preserving cleared stale auth cookies ([auth-cookies.ts](../src/lib/supabase/auth-cookies.ts)). Also guarded by fail-closed checks in [workspace-shell.tsx](../src/components/layout/workspace-shell.tsx) and role demotion/promotion auditing via `updateUserRoleAction` ([admin.ts](../src/app/actions/admin.ts)).
- **Every API Route & Server Action Authenticated + Approval/Date Gated:** Every user-facing Route Handler (`assertApprovedApiUser()`) and Server Action (`requireApprovedUser()` / `requireAdminUser()` via [access-control.ts](../src/lib/security/access-control.ts)) enforces verified email, `approval_status = 'approved'`, and `[access_starts_at, access_expires_at]` UTC date bounds, while background workers under `/api/workers/*` authenticate strictly via constant-time `crypto.timingSafeEqual` checks against `CRON_SECRET` ([cron-auth.ts](../src/lib/workers/cron-auth.ts)) and skip suspended/expired users in SQL (`is_user_access_allowed()`).
- **Origin & Open Redirect Hardening ([origin.ts](../src/lib/security/origin.ts)):**
  - `sanitizeInternalRedirectPath()` rejects `//` (including normalized protocol-relative paths), `/\`, `\`, control characters, and external origins.
  - `resolveTrustedRequestOrigin()` enforces `NEXT_PUBLIC_APP_URL` in production and ignores `X-Forwarded-Host` loopback spoofing (`localhost`, `127.0.0.1`, `[::1]`) in production.

---

## 2. Database Security, RLS & Secret Isolation
- **Row Level Security + Table/Column Grants:** Enforced in [full_production_schema.sql](./database/full_production_schema.sql).
- `anon` and `authenticated` roles have **zero direct access** (`REVOKE ALL`) to `gemini_api_key_encrypted`, `encrypted_access_token`, `encrypted_refresh_token`, `rate_limit_buckets`, `admin_audit_logs`, and admin/approval/consent columns (`role`, `approval_status`, `email_confirmed_at`, `access_starts_at`, `access_expires_at`, `restriction_reason`, `approved_by`, `approved_at`, `dpdp_consent_at`, `dpdp_consent_version`) for `UPDATE` operations (`approved_by` is also excluded from `SELECT`).
- Workspace RLS policies (`social_accounts`, `video_drafts`, `publish_tasks`, `instagram_tester_requests`, `facebook_tester_requests`, `error_reports`, and `scheduled-videos` storage objects) call `SECURITY INVOKER` `public.current_user_access_allowed()` so direct Supabase REST queries fail closed whenever an account is unverified, pending, suspended, rejected, or outside its active date window. `instagram_tester_requests` `INSERT` is restricted to `user_id, instagram_username, submitted_input` with `status = 'pending_admin'`; `facebook_tester_requests` `INSERT` is restricted to `user_id, facebook_profile_id, submitted_input` with `status = 'pending_admin'`, hides `reviewed_by` from `SELECT`, caps `admin_note` at 300 chars, rejects 26+ digit numeric strings, and enforces a max of 5 active requests per user via advisory-locked `BEFORE INSERT` trigger `trg_facebook_tester_request_cap`. `DELETE` on both tester tables is allowed only on `'pending_admin'` rows owned by the caller. `error_reports` restricts client writes to `user_id = auth.uid()` and `status = 'open'`, while error diagnostics stored on `publish_tasks.error_details` and `error_reports.diagnostic_payload` are filtered through [`sanitizeErrorDetails`](../src/lib/utils/error-sanitizer.ts) to strip tokens, secrets, cookies, and `Bearer` headers.
- Server-only helpers ([user-api-key.ts](../src/lib/ai/user-api-key.ts), [meta/token-manager.ts](../src/lib/meta/token-manager.ts), [youtube/token-manager.ts](../src/lib/youtube/token-manager.ts), [settings.ts](../src/app/actions/settings.ts), and OAuth callbacks) access encrypted columns exclusively via `createAdminClient()` after validating `user.id` and filtering `.eq("user_id", user.id)` + expected platform.
- Trigger `trg_publish_tasks_tenant_integrity` verifies FK tenant ownership, user-prefixed `storage_path`, HTTPS `hosted_video_url`, `http(s)` `platform_video_url`, and client-side lifecycle guards (preventing reopening terminal tasks, resetting `retry_count`, or backdating schedules). Bulk deletion (`deleteBatchAction` in [batch-scheduled.ts](../src/app/actions/batch-scheduled.ts)) additionally enforces non-live scheduled-only eligibility (`liveTaskCount === 0`, `inFlightTaskCount === 0`, `scheduledTaskCount > 0`), typed `"delete"` confirmation, native-only future-published cancellation (`youtube`/`facebook`), and concurrent worker-claim status guards (`.in("status", ["scheduled", "pending", "published"])`).

---

## 3. Cryptography & OAuth CSRF State Binding
- **AES-256-GCM at Rest ([crypto.ts](../src/lib/crypto.ts)):**
  - Enforces 12-byte random IVs and explicit 16-byte authentication tags (`{ authTagLength: 16 }`), rejecting truncated or malformed tokens.
  - Derives 256-bit key from `TOKEN_ENCRYPTION_KEY` (primary), with automatic backward-compatible fallback decryption via `SUPABASE_SERVICE_ROLE_KEY` during key rotation. Fails closed in production if neither is configured.
- **HMAC User-Bound OAuth State & Password Recovery Proof ([oauth-state.ts](../src/lib/security/oauth-state.ts)):**
  - OAuth CSRF: Generates `${nonce}.${HMAC_SHA256(secret, userId:nonce)}` stored in an `HttpOnly`, `SameSite=Lax`, `Secure` (production) cookie with `Cache-Control: no-store`. Callbacks verify both constant-time cookie equality and `user.id` HMAC match, clearing the cookie on every error and success path.
  - Password Recovery Proof (`sh_pw_recovery`): Issued strictly by `/auth/callback` when Supabase Auth confirms a genuine recovery exchange (JWT `amr: "recovery"` or `verifyOtp` with `type=recovery`). Encodes `${expiresAtMs}.${nonce}.${HMAC_SHA256(secret, "pw_recovery:" + userId + ":" + expiresAtMs + ":" + nonce)}` (`maxAge: 600`s) and is verified, consumed once (`pw_recovery_used` fail-closed bucket), and deleted (`maxAge: 0`) by `completePasswordReset` on `/reset-password`, followed by `supabase.auth.signOut({ scope: "others" })` session revocation. Also issued via `DPDP_CONSENT_COOKIE_NAME` (`sh_dpdp_consent`) during Google Sign-Up so `/auth/callback` records `dpdp_consent_at` & `dpdp_consent_version`.
  - Unauthenticated Forgot Password requests (`requestPasswordReset` in [auth.ts](../src/app/actions/auth.ts)) enforce dual IP + email fail-closed rate limits and return a uniform neutral response preventing email enumeration.
  - Meta Graph API credentials & OAuth tokens in [meta/oauth.ts](../src/lib/meta/oauth.ts) are sent in `POST` form bodies or `Authorization: Bearer` headers rather than URL query parameters.

---

## 4. SSRF, DNS Rebinding, Path Traversal & Fail-Closed Cleanup
- **URL Validation ([validate-url/route.ts](../src/app/api/storage/validate-url/route.ts), [url-safety.ts](../src/lib/security/url-safety.ts), [hosted-url.ts](../src/lib/storage/hosted-url.ts)):**
  - Enforces `https://`, rejects credentials and non-443 ports, and rejects integer/hex/octal IPs and all private, loopback, CGNAT, link-local, multicast, and IPv6 transition ranges (`::127.0.0.1`, `::ffff:0:127.0.0.1`, `64:ff9b::`, `2002::`, `2001::`, `100::/64`, `fec0::/10`, `fc00::/7`, `fe80::/10`).
  - Resolves DNS via `assertHostnameResolvesPublicly()` and uses Node `https.request` with custom `lookup` **pinned** to the validated IP (eliminating DNS rebinding TOCTOU), manual redirects (max 3 hops, re-checking each hop), `12s` timeout, and immediate stream teardown (`res.destroy()`).
  - `/api/meta/instagram/schedule` and `/api/workers/instagram/initiate` also re-validate `hostedVideoUrl` via DNS public-IP checks before persistence or Meta dispatch.
- **Storage Isolation & Bounded Uploads:** `validateSafeStoragePath()` enforces `{userId}/{folder}/{file}` syntax; `/api/storage/scheduled-upload/sign` caps users at 25 active queued storage tasks plus 25 user Storage objects (`scheduled-videos`); `readBoundedFormData()` ([multipart.ts](../src/lib/security/multipart.ts)) streams and caps multipart request bodies before buffering `FormData` in upload/thumbnail proxies; and [workers/storage/cleanup/route.ts](../src/app/api/workers/storage/cleanup/route.ts) + [`cleanupStorageIfUnused`](../src/lib/workers/cron-auth.ts) paginate all `publish_tasks` and recursive Storage trees while failing closed on DB/Storage query errors instead of deleting active files.

---

## 5. Distributed Postgres Rate Limiting ([rate-limit.ts](../src/lib/rate-limit.ts))

Client IP extraction prioritizes platform-verified headers (`x-vercel-forwarded-for`, `cf-connecting-ip`, `x-real-ip`) and takes the rightmost `x-forwarded-for` entry. Auth and key-verification buckets fail closed on RPC unavailability.

| Policy | Scope | Limit | Window | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `AUTH_SIGN_IN` | `auth:signin` | 10 | 60s | Fail-closed (`ip:email`) |
| `AUTH_SIGN_IN_EMAIL` | `auth:signin_email` | 15 | 300s | Fail-closed (`email` only) |
| `AUTH_SIGN_UP` | `auth:signup` | 5 | 300s | Fail-closed (`ip`, also guards `ip:pw_reset`) |
| `AUTH_RESET_EMAIL` | `auth:reset` | 3 | 900s | Fail-closed (`email` normalized across login & settings) |
| `PASSWORD_UPDATE` | `auth:password` | 5 | 300s | Fail-closed (`user`) |
| `AI_KEY_VERIFY` | `ai:key_verify` | 5 | 300s | Fail-closed (`user`) |
| `OAUTH_CONNECT` | `oauth:connect` | 15 | 300s | Connect endpoints |
| `OAUTH_CALLBACK` | `oauth:callback` | 20 | 300s | Callback endpoints |
| `AI_GENERATE` | `ai:generate` | 20 | 60s | Fail-closed; all 4 AI actions |
| `AI_SHARED_DAILY` | `ai:shared_daily` | 60 | 86400s | Fail-closed daily cap when using shared `GEMINI_API_KEY` |
| `URL_VALIDATE` | `storage:validate_url` | 20 | 60s | Hosted URL probe |
| `STORAGE_SIGN` | `storage:sign` | 25 | 300s | Fail-closed + max 25 queued tasks & Storage files |
| `UPLOAD_INIT` | `upload:init` | 25 | 300s | YT/FB/IG upload init & finish |
| `UPLOAD_PROXY` | `upload:proxy` | 120 | 60s | Chunks, status, verify, thumbnail, playlist add |
| `DRAFT_MUTATION` | `drafts:mutate` | 40 | 60s | Drafts, tasks, calendar, channels |
| `TESTER_REQUEST_SUBMIT` | `tester:submit` | 10 | 600s | Fail-closed (`user`) Facebook tester profile ID submissions |
| `ANALYTICS_READ` | `analytics:read` | 20 | 60s | Cross-platform analytics |
| `YOUTUBE_PLAYLISTS_READ` | `yt:playlists` | 60 | 60s | YouTube channel playlists lookup |
| `AVATAR_REFRESH` | `channels:avatar_refresh` | 30 | 60s | Channel avatar self-healing proxy |
| `ERROR_REPORT_SUBMIT` | `feedback:submit` | 10 | 600s | Fail-closed (`user`) Bug Report & Feature Request submissions |
| `ACCOUNT_DELETE` | `account:delete` | 3 | 300s | Fail-closed (`user`) Danger Zone deletion |
| `MCP_AUTH_FAIL` | `mcp:auth_fail` | 15 | 300s | Fail-closed (`ip_hash`) MCP brute-force lockout |
| `MCP_TOKEN_MUTATION` | `mcp:token_mutate` | 10 | 300s | Fail-closed (`user`) PAT creation & OAuth consent |
| `MCP_READ` | `mcp:read` | 60 | 60s | Fail-closed (`token:user`) MCP read tools & resources |
| `MCP_AI` | `mcp:ai` | 10 | 60s | Fail-closed (`token:user`) MCP Gemini generation |
| `MCP_WRITE` | `mcp:write` | 20 | 60s | Fail-closed (`token:user`) drafts & feedback tools |
| `MCP_PUBLISH` | `mcp:publish` | 10 | 60s | Fail-closed (`token:user`) URL schedule/edit/upload-sign |
| `MCP_DELETE` | `mcp:delete` | 5 | 300s | Fail-closed (`token:user`) cancel/delete (`dryRun: true` default) |
| `MCP_OAUTH_REGISTER` | `mcp:oauth_register` | 10 | 3600s | Fail-closed (`ip_hash`) dynamic OAuth client registration |
| `MCP_OAUTH_TOKEN` | `mcp:oauth_token` | 20 | 300s | Fail-closed (`ip_hash`) OAuth 2.1 PKCE token exchange |

---

## 5.5 Remote MCP Server & OAuth 2.1 Hardening
- **Hashed Tokens & Live Access Gate:** Personal tokens (`sh_mcp_<43 base64url>`) and OAuth authorization codes (`sh_code_<43 base64url>`) are stored strictly as **SHA-256** hex digests. `verify_mcp_api_token()` is `service_role`-only and verifies non-revoked, non-expired (`<= 365d`), and live `is_user_access_allowed(user_id)`.
- **OAuth 2.1 + Mandatory PKCE (`S256`):** `mcp_oauth_clients` and `mcp_oauth_codes` have RLS enabled and zero client grants. Rejects `plain` challenges, wildcards, fragments, credentials, and non-loopback `http://` redirect URIs. `POST /api/oauth/mcp/token` consumes codes atomically (`used_at IS NULL`) and verifies `code_verifier` with `crypto.timingSafeEqual`.
- **Transport, Origin & Destructive Guardrails:** Rejects query-string tokens (`?token=`), enforces strict `Origin` checks against `resolveTrustedRequestOrigin`, caps bodies at `256 KiB`, exposes `MCP_ENABLED=false` kill-switch, frames user/external strings with `_securityNote`, keeps `mcp:delete` off by default, defaults `reschedule_batch_timeline` / `cancel_scheduled_drop` / `delete_scheduled_batch` to `dryRun: true`, and requires non-live scheduled-only + `confirmText: "delete"` on batch deletion. See [MCP_INTEGRATION.md](./MCP_INTEGRATION.md).

---

## 6. XSS, CSP & Response Headers ([next.config.ts](../next.config.ts))
- All user/external URLs rendered into `<a href>` or saved via Server Actions are filtered through `sanitizeSafeHttpUrl()` (`http:`/`https:` only).
- URL query errors are decoded safely via `safeDecodeURIComponent()`.
- `next.config.ts` emits `Content-Security-Policy` (`object-src 'none'`, `frame-ancestors 'none'`, `worker-src 'self'`, `manifest-src 'self'`, `media-src 'self' blob: https:`, explicit `connect-src` allowlist for Supabase/YouTube/Meta), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and production HSTS. `/sw.js` is served with `Service-Worker-Allowed: /` and `Cache-Control: no-cache, no-store, must-revalidate`. Static fallback [`public/offline.html`](../public/offline.html) loads external [`public/offline.js`](../public/offline.js) (both precached under `social-hub-shell-v3`, zero inline scripts under `script-src`).
- **Self-Serve Account Deletion (`deleteOwnAccountAction` in [settings.ts](../src/app/actions/settings.ts)):** Authenticates via `getCurrentUser()` (usable even from `/account-status` by unverified/pending/suspended users), enforces fail-closed `RATE_LIMITS.ACCOUNT_DELETE`, Zod validation + case-insensitive account email match, sole-admin protection, recursive fail-closed `scheduled-videos` Storage deletion, rate-limit email bucket cleanup, `admin_audit_logs` detail anonymization, `auth.admin.deleteUser()`, and `signOut()`.
- **Service Worker Cache Boundaries ([sw.js](../public/sw.js)):** Restricts interception to same-origin `GET` requests, never caches `/api/`, `/auth/`, `_rsc`, `.hot-update.*`, unhashed localhost `/_next/static/*` dev bundles, or authenticated HTML navigations (network-first with `/offline.html` fallback).

---

## 7. Production Security Checklist (Manual Dashboard Steps)
1. Enable **Leaked Password Protection** in **Supabase Dashboard → Authentication → Settings**.
2. Add `https://<your-production-domain>/auth/callback` and `http://localhost:3000/auth/callback` under **Supabase Dashboard → Authentication → URL Configuration → Redirect URLs** (for Google OAuth and Forgot Password recovery links).
3. Set `TOKEN_ENCRYPTION_KEY`, `CRON_SECRET`, `ADMIN_EMAILS`, and `NEXT_PUBLIC_APP_URL` in Vercel Production Environment Variables.
4. Add matching `cron_secret` and `app_base_url` secrets in **Supabase Vault** for `pg_cron` workers.
