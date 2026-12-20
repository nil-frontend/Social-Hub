# Milestone 6 (v6.0) Requirements: Social-Hub Remote MCP Server (Archived)

**Status:** Shipped & Archived (`2026-12-20`) — see [.planning/milestones/v6.0-REQUIREMENTS.md](milestones/v6.0-REQUIREMENTS.md)  
**Goal:** Allow any MCP-compatible AI client (Antigravity, Claude Desktop/Web, Cursor, Gemini CLI, ChatGPT, custom agents) to securely inspect, plan, optimize, schedule, edit, and manage a creator's Social-Hub workspace.

---

## Functional Requirements

### Auth, Tokens & Settings UI (Phase 22)
- **MCP-01:** `public.mcp_api_tokens` table storing SHA-256 `token_hash` (64-char hex, **revoked from client `SELECT`**), `token_prefix`, `name`, `scopes` (`mcp:read`, `mcp:ai`, `mcp:write`, `mcp:publish`, `mcp:delete`), **mandatory `expires_at`** (`7|30|90|180|365` days — no immortal tokens), max 10 active tokens/user, `last_used_at`, `revoked_at`, RLS (`current_user_access_allowed()`), zero direct client writes, and atomic `verify_mcp_api_token()` `service_role` RPC.
- **MCP-02:** `public.mcp_audit_logs` (`service_role` only, zero client reads/writes, 90-day retention target, anonymized on DPDP account deletion) recording token lifecycle and MCP auth/scope/tool events with recursive secret redaction (`sanitizeErrorDetails`).
- **MCP-03:** Remote **Streamable HTTP** endpoint (`POST / GET /api/mcp`, `DELETE -> 405`) using `@modelcontextprotocol/server@2.6.0` (native Zod v4 compatibility) on Next.js 15 Node runtime with `MCP_ENABLED` kill-switch, strict DNS-rebinding `Origin` check, `256 KB` body cap, `Cache-Control: no-store`, and zero query-string tokens.
- **MCP-04:** Token authentication verifying strict token format (`sh_mcp_<43 base64url chars>`), SHA-256 hash, non-revoked, non-expired, required scope, live `is_user_access_allowed(user_id)` approval/window gate, uniform `401` responses (no enumeration), and **fail-closed** Postgres rate limits (`MCP_AUTH_FAIL` IP brute-force cap + per-token buckets).
- **MCP-05:** Settings UI (**AI & MCP Connections** card in `/settings`) to create scoped tokens (plaintext shown **once** & wiped on close, `mcp:delete` off by default, mandatory expiry), list active/revoked metadata, revoke instantly via `ConfirmModal`, and copy client snippets using safe placeholders for Antigravity, Cursor, Gemini CLI, and Claude Code.

### Read Tools, Resources & Prompts (Phase 23)
- **MCP-06:** Framework-free service layer (`src/lib/mcp/services/`) accepting explicit `userId` context so MCP tools and UI reuse the exact same logic without depending on Next.js `cookies()`.
- **MCP-07:** Read tools (`mcp:read`): `list_channels`, `get_youtube_playlists`, `list_drafts`, `list_calendar_drops`, `list_publish_history`, `list_scheduled_batches`, `get_batch_details`, `get_analytics_summary`, `get_top_videos`, `list_feedback_reports`, `get_platform_schedule_rules`.
- **MCP-08:** MCP Resources: `social-hub://channels`, `social-hub://schedule/upcoming`, `social-hub://analytics/30d`, `social-hub://rules/platforms`.
- **MCP-09:** MCP Prompts: `plan_weekly_schedule`, `diagnose_failed_drops`, `optimize_video_seo`.
- **MCP-10:** Structured JSON outputs (`structuredContent`) clearly isolating untrusted user-generated titles/descriptions/error strings from instructions.

### AI, Drafts, Scheduling & Editing Tools (Phase 24)
- **MCP-11:** AI & validation tools: `generate_video_metadata` (`mcp:ai`), `generate_batch_metadata` (`mcp:ai`), `validate_hosted_video_url` (`mcp:read`, reusing DNS-pinned SSRF probe).
- **MCP-12:** Draft tools (`mcp:write`): `create_video_draft`, `update_video_draft`, `delete_video_draft`, `create_batch_draft` (returning clickable `/upload?draft=<id>` handoff link), `submit_feedback_report`.
- **MCP-13:** Publishing & editing tools (`mcp:publish`): `schedule_instagram_from_url`, `schedule_facebook_from_url` (validating FB 10m–30d window), `update_scheduled_metadata` (YT/FB/IG non-live only), `reschedule_drop`, `reschedule_batch_timeline`, `retry_failed_instagram_task`.
- **MCP-14:** Destructive tools (`mcp:delete`, unchecked by default): `cancel_scheduled_drop` and `delete_scheduled_batch` defaulting to `dryRun: true` preview; batch deletion enforces non-live scheduled-only + `confirmText: "delete"` + concurrent worker-claim guards.

### Handoff UX, Deep Links & Optional Local Upload Bridge (Phase 25)
- **MCP-15:** `/upload?draft=<id>` deep-link support in `UploadTabsContainer` so clicking a link returned by `create_batch_draft` / `create_video_draft` automatically opens that draft in Single or Batch mode for instant MP4 drop & publish.
- **MCP-16:** Optional thin local `stdio` bridge package (`packages/social-hub-mcp-stdio` or documented npx script) that forwards to `/api/mcp` with `SOCIAL_HUB_MCP_TOKEN` and can stream local MP4s directly to signed URLs without passing binary bytes through the LLM.

### OAuth 2.1 Discovery, Security Tests & Docs (Phase 26)
- **MCP-17:** RFC 9728 Protected Resource Metadata endpoint (`/.well-known/oauth-protected-resource`) + `401 WWW-Authenticate` challenge on `/api/mcp` for OAuth-capable clients (Claude.ai web, ChatGPT connectors).
- **MCP-18:** Browser OAuth 2.1 PKCE consent page (`/oauth/mcp-consent`) allowing creators to grant scoped MCP access without copying manual tokens.
- **MCP-19:** Automated security & contract tests verifying cross-tenant IDOR blocking, scope enforcement, revoked/expired tokens, suspended user lockouts, `dryRun` defaults, non-live delete guards, and zero secret leaks in tool responses.
- **MCP-20:** Updated docs (`docs/MCP_INTEGRATION.md`, `README.md`, `docs/DATABASE.md`, `docs/SECURITY.md`, `docs/database/full_production_schema.sql`, and `/privacy` disclosure for optional third-party AI client MCP access).
