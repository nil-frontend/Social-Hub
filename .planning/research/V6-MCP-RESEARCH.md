# Research: Social-Hub Remote MCP Server (Milestone 6 — v6.0)

**Date:** 2026-12-20  
**Target Spec:** Model Context Protocol (MCP) `2025-06-18` / `2025-11-25` (Streamable HTTP + OAuth 2.1 Resource Server + Structured Tool Outputs + URL-mode Elicitation)

---

## 1. Why Remote Streamable HTTP Inside Next.js (Not a Separate Server)?

Social-Hub already runs on **Next.js 15 App Router + Vercel + Supabase PostgreSQL**. Hosting the MCP server directly at `https://social-hub.nilstudio.dpdns.org/api/mcp` gives major advantages:

| Approach | Pros | Cons | Verdict |
|---|---|---|---|
| **Remote Streamable HTTP (`src/app/api/mcp/route.ts`)** | Zero extra hosting cost; reuses existing Supabase clients, crypto (`AES-256-GCM`), SSRF probes, rate limiter, and platform token managers; works from web, desktop, mobile, and CLI AI clients. | Cannot read local disk files directly (solved via Hosted HTTPS URLs + draft deep-link handoff or optional thin stdio wrapper). | **PRIMARY (Recommended)** |
| **Standalone Local `stdio` Package (`npx social-hub-mcp`)** | Can read local `.mp4` files from disk and upload directly to YouTube/Storage. | Requires Node installed on user's machine; doesn't work in Claude.ai web / ChatGPT / cloud agents. | **OPTIONAL ADD-ON (Phase 25)** |
| **Legacy HTTP+SSE Transport** | Older client compatibility. | Deprecated in favor of Streamable HTTP; poor fit for serverless timeouts. | **Skip** |

**Verified Package (Phase 22):**
- `@modelcontextprotocol/server@2.6.0` (official v2 split server package, verified live on npm — native Standard Schema / Zod v4 support, avoiding legacy `@modelcontextprotocol/sdk` v1.x Zod v3 breakage and `@vercel/otel` bloat from `mcp-handler`).
- `zod` (already installed at `^4.6.7`).

---

## 2. How Authentication Works Across EVERY AI Model/Client

Most AI clients split into two auth patterns. Supporting **Scoped Bearer Personal Access Tokens first (Phase 22)** and **OAuth 2.1 Discovery second (Phase 26)** covers **100% of clients**:

| Client | Streamable HTTP | Bearer PAT (`sh_mcp_...`) | OAuth 2.1 Discovery |
|---|---|---|---|
| **Antigravity / Cursor / Windsurf** | Yes | Yes (`headers.Authorization`) | Yes |
| **Claude Code / Gemini CLI** | Yes | Yes | Yes |
| **Claude Desktop / Claude.ai Web** | Yes | Via thin `stdio`/proxy or header | **Native (Best UX)** |
| **ChatGPT Custom MCP Connectors** | Yes | Limited | **Native (Best UX)** |
| **Custom Agents / LangChain / `@ai-sdk/mcp`** | Yes | Yes | Optional |

### Token Security Architecture (`public.mcp_api_tokens`)
- Format: `sh_mcp_<32-byte-base64url>` (high entropy, easily detectable by secret scanners!).
- Stored in Postgres strictly as **SHA-256 hash (`token_hash`)** + display prefix (`token_prefix`, e.g. `sh_mcp_a1b2...`). **Plaintext is shown exactly ONCE upon creation.**
- Every MCP request checks:
  1. Global kill-switch `process.env.MCP_ENABLED !== "false"`
  2. Strict `Origin` validation (blocks browser DNS rebinding while allowing absent-Origin CLI/desktop clients) & zero query-string tokens (`?token=` rejected)
  3. Token format (`/^sh_mcp_[A-Za-z0-9_-]{43}$/`), atomic `verify_mcp_api_token(p_token_hash)` RPC (SHA-256 lookup + `revoked_at IS NULL` + `expires_at > NOW()` mandatory <= 365d + **`is_user_access_allowed(t.user_id) = TRUE`**)
  4. Uniform `401` responses + IP-keyed fail-closed brute-force lockout (`MCP_AUTH_FAIL`: 15/5m)
  5. **Scope check:** `mcp:read`, `mcp:ai`, `mcp:write`, `mcp:publish`, `mcp:delete` (least privilege; `mcp:delete` OFF by default!)
  6. **Rate limit:** atomic fail-closed Postgres `check_rate_limit()` per token + per user
  7. **Audit log:** throttled `last_used_at` update + redacted `mcp_audit_logs` (`service_role` only, 90d retention, anonymized on account deletion)

---

## 3. Critical Architectural Refactor: Decoupling Auth Context from `cookies()`

Right now, Server Actions (`src/app/actions/*.ts`) call `requireApprovedUser()` which reads Next.js `cookies()`. MCP requests carry `Authorization: Bearer sh_mcp_...` with **no cookies**.

**Clean Solution (`src/lib/mcp/context.ts`):**
- Define `McpExecutionContext = { userId, tokenId, scopes, supabaseAdmin }`.
- Extract framework-free domain service helpers that accept `userId` and strictly filter `.eq("user_id", userId)` on every query (never trusting client-supplied `userId`!).
- **Important:** Because `createAdminClient()` bypasses RLS, every MCP data helper must enforce `userId` ownership checks **explicitly** and validate every foreign key (`social_account_id`, `draft_id`, `task_id`, `batch_key`) belongs to `ctx.userId`.
- *(Alternative for extra defense-in-depth)*: Mint a short-lived user-scoped Supabase JWT or keep explicit service-role queries wrapped inside strict typed repository helpers with automated cross-tenant unit/integration tests.

---

## 4. Complete Social-Hub MCP Tool, Resource & Prompt Catalog

Every capability in Social-Hub mapped honestly to what works headlessly over MCP:

### A. Read Tools (`mcp:read` — Safe, Side-Effect Free)
| Tool | Existing App Backing | What It Returns |
|---|---|---|
| `list_channels` | `channels.ts` (`PUBLIC_CHANNEL_COLUMNS`) | Connected YT/FB/IG channels, active state, metadata (no tokens!) |
| `get_youtube_playlists` | `/api/youtube/playlists` logic | Playlists for an owned YouTube channel (`id`, `title`, `privacyStatus`) |
| `list_drafts` | `drafts.ts` | Single & unified batch drafts (`draft_type`, `batch_payload`, schedules) |
| `list_calendar_drops` | `calendar.ts` | Drops filtered by `from`, `to`, `platform`, `status` |
| `list_publish_history` | `tasks.ts` (`getPublishHistoryPage`) | Paginated history (`page`, `pageSize <= 50`) with effective status, watch URLs, error hints |
| `list_scheduled_batches` | `batch-scheduled.ts` | Bulk Scheduled batches with accurate live/partial-live/scheduled/failed counts |
| `get_batch_details` | `batch-scheduled.ts` | Full per-video & per-channel status for one batch (`batchKey`) |
| `get_analytics_summary` | `analytics.ts` | KPIs, daily timeline, platform share, best release slots (`7d`/`30d`/`90d`/`all`) |
| `get_top_videos` | `analytics.ts` | Top-performing videos leaderboard with views/likes/comments/shares |
| `list_feedback_reports` | `error-reports.ts` | User's own bug reports & feature requests + admin triage replies |
| `get_platform_schedule_rules` | `schedule-bounds.ts`, `tags.ts` | Live FB 10m–30d window, YT 500-char tag budget, IG 2,200-char caption & 50 MB rules |

### B. AI & Validation Tools (`mcp:ai` / `mcp:read`)
| Tool | Existing App Backing | Purpose |
|---|---|---|
| `generate_video_metadata` | `actions/ai.ts` (`gemini-client.ts`) | Generate viral/educational/storytelling title, description, hook, tags & hashtags |
| `generate_batch_metadata` | `actions/ai.ts` | Polish up to 15 video titles, hooks, and tags in one batch call |
| `validate_hosted_video_url` | `/api/storage/validate-url` logic | SSRF-hardened DNS-pinned probe of Drive/Dropbox/direct HTTPS MP4 URL |

### C. Draft & Planning Tools (`mcp:write`)
| Tool | Existing App Backing | Purpose |
|---|---|---|
| `create_video_draft` | `drafts.ts` | Save a single-video draft ready for review/upload in `/upload` |
| `update_video_draft` | `drafts.ts` | Edit an existing un-dispatched draft |
| `create_batch_draft` | `drafts.ts` (`saveBatchDraft`) | Plan a 1–15 video staggered series directly into **Saved Drafts** (returns `/upload` handoff URL!) |
| `submit_feedback_report` | `error-reports.ts` | Turn a diagnosed failure or idea into a Bug Report / Feature Request |

### D. Scheduling, Metadata Editing & Publishing Tools (`mcp:publish` — Higher Trust)
| Tool | Existing App Backing | Purpose |
|---|---|---|
| `schedule_instagram_from_url` | `/api/meta/instagram/schedule` logic | **100% headless** IG Reel scheduling from a verified public HTTPS video URL |
| `schedule_facebook_from_url` | `/api/meta/facebook/upload/finish` (`file_url`) | **100% headless** FB Page video scheduling (10m–30d window) from a verified HTTPS URL |
| `update_scheduled_metadata` | `batch-scheduled.ts` | Edit title, description, tags & queued IG caption on non-live scheduled drops |
| `reschedule_drop` | `calendar.ts` | Move a single scheduled drop (syncs live to YT/FB/IG queue) |
| `reschedule_batch_timeline` | `batch-scheduled.ts` | Auto-stagger all unposted videos in a batch (`dryRun` supported!) |
| `retry_failed_instagram_task` | `tasks.ts` | Re-queue a failed IG task with valid storage/hosted URL backup |

### E. Destructive Tools (`mcp:delete` — OFF by Default, Always `dryRun`-Capable)
| Tool | Guardrails |
|---|---|
| `cancel_scheduled_drop` | Defaults to `dryRun: true` preview; requires explicit `dryRun: false` to execute; never deletes live videos. |
| `delete_scheduled_batch` | Non-live scheduled-only (`liveTaskCount === 0`, `inFlightTaskCount === 0`, `scheduledTaskCount > 0`), requires `dryRun: false` AND `confirmText: "delete"`. |

### F. MCP Resources (`resources/read`) & Prompts (`prompts/get`)
- **Resources:** `social-hub://channels`, `social-hub://schedule/upcoming`, `social-hub://analytics/30d`, `social-hub://rules/platforms`
- **Prompts:** `plan_weekly_schedule`, `diagnose_failed_drops`, `optimize_video_seo`

---

## 5. The Big Real-World Question: Video Binary Uploads via MCP
LLMs **cannot** send 50–1000 MB `.mp4` files inside JSON-RPC tool arguments. Social-Hub solves this with **three honest, seamless paths**:
1. **Hosted HTTPS URL Path (100% Headless):** User gives AI a Google Drive / Dropbox / S3 / R2 MP4 link → AI validates with `validate_hosted_video_url` → schedules directly on Instagram (and Facebook `file_url`)!
2. **Draft Handoff Path (Works for ALL platforms incl. YouTube):** AI plans titles, descriptions, tags, playlists, and staggered times → calls `create_batch_draft` → replies with a clickable Social-Hub link (`https://social-hub.nilstudio.dpdns.org/upload?draft=<id>`) where the creator drops the local MP4 files (auto-matched by filename!) and clicks **Schedule Batch**.
3. **Optional Local Stdio Companion (`packages/social-hub-mcp-stdio`):** Later/optional thin CLI bridge that proxies to `/api/mcp` and adds a local `upload_local_video` tool streaming directly from disk to Google/Supabase signed URLs without ever touching the LLM context window.

---

## 6. Security Threat Model (Non-Negotiable Controls)
1. **Token theft / leakage:** Store only SHA-256 hash; never log `Authorization` header; show plaintext once; support instant revoke & expiry; secret-prefix `sh_mcp_` for scanner detection.
2. **Cross-tenant IDOR:** Every MCP query explicitly filters by `token.user_id` AND checks parent ownership (`social_account_id`, `draft_id`, `task_id`, `batch_key`).
3. **Prompt injection via video titles/errors:** Treat all DB titles, descriptions, captions, and API error strings as **untrusted data** — return inside typed `structuredContent` JSON and never interpolate them into system instructions.
4. **Revoked/suspended user bypass:** Every MCP request checks `is_user_access_allowed(token.user_id)` in live Postgres (suspended/expired users locked out immediately).
5. **Accidental mass deletion by an AI agent:** Separate `mcp:delete` scope (unchecked by default when creating tokens), `dryRun: true` default on destructive tools, non-live scheduled-only guard + `confirmText: "delete"`.
6. **SSRF & DNS rebinding:** `schedule_*_from_url` and `validate_hosted_video_url` reuse existing `assertHostnameResolvesPublicly()` + pinned `https.request`!
7. **Token/cost abuse:** Strict Postgres rate limits (`MCP_READ`, `MCP_WRITE`, `MCP_PUBLISH`, `MCP_AI`) + AI daily budget reuse (`AI_SHARED_DAILY`).
8. **Zero secret exposure:** Never expose `encrypted_access_token`, `encrypted_refresh_token`, `gemini_api_key_encrypted`, `resolved_by`, or other users' data.
