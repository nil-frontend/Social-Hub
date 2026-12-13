# Maintenance, Operations & AI Context Guide

This handbook explains how to run, deploy, troubleshoot, and safely modify Social-Hub — with explicit architectural invariants so any developer or AI coding agent can work in this repository without breaking security controls or upload flows.

---

## 1. Local Development & Verification Commands

```powershell
# Install dependencies
npm install

# Start development server (http://localhost:3000)
npm run dev

# Static typecheck (always run before commit)
npx tsc --noEmit

# ESLint check (0 errors expected)
npm run lint

# Production build & Next lint check
npm run build
```

---

## 2. Environment Variables Matrix

See [.env.example](../.env.example) for template values.

| Variable | Required | Where Used | Purpose |
| :--- | :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Browser, Edge, Server | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Browser, Edge, Server | Public anon key for cookie auth |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Server only (`admin.ts`, `crypto.ts`) | Admin queries, storage signing, legacy decryption fallback |
| `TOKEN_ENCRYPTION_KEY` | Recommended (Prod) | Server only (`crypto.ts`, `oauth-state.ts`) | 64-hex-char AES-256-GCM encryption + OAuth state HMAC secret |
| `NEXT_PUBLIC_APP_URL` | Yes (Prod) | Auth, OAuth callbacks, Origin validation | Canonical `https://` app origin (prevents proxy host spoofing) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | For YouTube | `lib/youtube/oauth.ts`, `token-manager.ts` | YouTube Data API v3 OAuth & token refresh |
| `FACEBOOK_APP_ID` / `FACEBOOK_APP_SECRET` | For Facebook | `lib/meta/oauth.ts` | Facebook Pages OAuth (falls back to `META_APP_*`) |
| `INSTAGRAM_APP_ID` / `INSTAGRAM_APP_SECRET` | For Instagram | `lib/meta/oauth.ts` | Instagram Professional OAuth (falls back to `META_APP_*`) |
| `INSTAGRAM_CONFIG_ID` | Optional | `lib/meta/oauth.ts` | Meta Unified Login Configuration ID |
| `META_APP_ID` / `META_APP_SECRET` | Optional / Fallback | `lib/meta/oauth.ts` | Unified/fallback Meta Graph API credentials |
| `GEMINI_API_KEY` | Optional | `lib/ai/user-api-key.ts` | Server fallback key when user has no personal Gemini key |
| `CRON_SECRET` | Yes (Scheduled IG) | `lib/workers/cron-auth.ts` | Shared Bearer secret matching Vault `cron_secret` |
| `ADMIN_EMAILS` | Yes (Admin Panel) | `lib/security/access-policy.ts`, `access-control.ts` | Comma-separated Super Admin emails for `/admin` & DB role bootstrap |
| `NEXT_PUBLIC_GRIEVANCE_OFFICER_NAME` / `NEXT_PUBLIC_GRIEVANCE_EMAIL` | Optional | `lib/legal/constants.ts` | Override Grievance Officer display name & email for `/grievance` / `/privacy` |

---

## 3. Critical Architectural Invariants (Read Before Editing Code)

Any developer or AI assistant modifying Social-Hub **must** preserve these invariants:

1. **Never `select("*")` on `public.social_accounts` or select `gemini_api_key_encrypted` via cookie `createClient()`:**
   Postgres column privileges revoke secret columns (`gemini_api_key_encrypted`, `encrypted_access_token`, `encrypted_refresh_token`) from `anon` and `authenticated`. Client-scoped queries MUST specify explicit safe columns (e.g., `PUBLIC_CHANNEL_COLUMNS` in [channels.ts](../src/app/actions/channels.ts)), while secret reads/writes MUST verify user ownership first and run via `createAdminClient()` scoped with `.eq("user_id", user.id)` / `.eq("id", user.id)`.
2. **Keep runtime boundaries clean across imports:**
   - [src/lib/security/origin.ts](../src/lib/security/origin.ts), [src/lib/security/access-policy.ts](../src/lib/security/access-policy.ts), and [src/lib/supabase/auth-cookies.ts](../src/lib/supabase/auth-cookies.ts) are imported by Edge [middleware.ts](../src/middleware.ts) — **never import Node built-ins** (`fs`, `net`, `dns`, `https`) into them.
   - [src/lib/storage/hosted-url.ts](../src/lib/storage/hosted-url.ts) is imported by `"use client"` upload components — **keep it pure JS / browser-safe** (Node DNS/IP pinning lives strictly in [url-safety.ts](../src/lib/security/url-safety.ts)).
3. **Never change `TOKEN_ENCRYPTION_KEY` casually once users connect accounts in production:**
   Changing it without keeping the old key means saved personal Gemini keys and OAuth tokens encrypted with the old key will fail decryption until users reconnect/re-save.
4. **Never log decrypted tokens, `CRON_SECRET`, or full Meta Graph URLs containing `access_token` / `client_secret` query parameters.**
5. **CSP allowlists in [next.config.ts](../next.config.ts):**
   Browser direct uploads hit `*.supabase.co`, `www.googleapis.com`, `upload.youtube.com`, `rupload.facebook.com`, and `graph.facebook.com`. Any new direct-upload provider must be added to `connect-src` in `next.config.ts`.
6. **Fail-Closed Storage Deletion:**
   Never run `.storage.from("scheduled-videos").remove(...)` if the preceding active `publish_tasks` check errored.
7. **Always run `npx tsc --noEmit` and `npm run build`** after edits. *(Note: On Windows sandboxes, if Next.js `npm run build` hits transient NTFS `EPERM: operation not permitted, mkdir` under `.next/`, retry once or build outside the sandbox.)*

---

## 4. Platform Setup Guides (`docs/setup-guides/`)
- [GOOGLE_CLOUD_SETUP_GUIDE.md](./setup-guides/GOOGLE_CLOUD_SETUP_GUIDE.md) — Google Cloud project, OAuth consent screen & YouTube Data API v3 setup
- [FACEBOOK_SETUP_GUIDE.md](./setup-guides/FACEBOOK_SETUP_GUIDE.md) — Meta app setup for Facebook Pages publishing
- [INSTAGRAM_SETUP_GUIDE.md](./setup-guides/INSTAGRAM_SETUP_GUIDE.md) — Instagram Professional & Business Unified Login setup
- [META_GRAPH_API_SETUP_GUIDE.md](./setup-guides/META_GRAPH_API_SETUP_GUIDE.md) — Combined Meta Graph API configuration
- [GEMINI_API_SETUP_GUIDE.md](./setup-guides/GEMINI_API_SETUP_GUIDE.md) — Obtaining a Google AI Studio Gemini API key

---

## 5. Common Troubleshooting

| Symptom | Root Cause | Resolution |
| :--- | :--- | :--- |
| Scheduled Instagram posts remain `scheduled` forever | Vault secrets (`cron_secret`, `app_base_url`) missing or mismatched with Vercel `CRON_SECRET` | Verify `SELECT name FROM vault.decrypted_secrets;` and confirm Vercel `CRON_SECRET` matches `cron_secret` |
| Scheduled >50 MB Instagram Reel fails validation with HTML response | Google Drive showing viewer/virus-scan HTML page or link not shared publicly | Set Google Drive to **Anyone with the link → Viewer**, or use Dropbox (`?raw=1`) or direct CDN MP4 URL |
| Channel marked inactive automatically | Upstream OAuth token revoked (`invalid_grant` or Meta error `190`) | Reconnect the channel in `/channels` |
| Personal Gemini key fails decryption after env change | `TOKEN_ENCRYPTION_KEY` was rotated or removed | Restore the key or instruct the user to re-save their Gemini key in `/settings` |
| Analytics loads slowly or returns zeros | Channel OAuth token expired/paused or upstream timeout (`8s`) | Reactivate/reconnect the channel in `/channels` |
| Password reset link says PKCE verifier missing or invalid redirect | Link opened in a different browser/device from where it was requested, or `/auth/callback` missing from Supabase Redirect URLs | Allowlist `https://<domain>/auth/callback` in Supabase Auth URL Configuration, open link in the same browser, or configure Supabase Recovery email template to use `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password` |
