# Social-Hub Remote MCP Server Integration Guide

Social-Hub exposes a hardened **Model Context Protocol (MCP)** server over **Streamable HTTP** (`POST /api/mcp`) with both **Scoped Personal Access Tokens (PATs)** and **OAuth 2.1 + PKCE (`S256`) Discovery** (RFC 9728 & RFC 8414), plus an optional zero-dependency local `stdio` bridge.

> **Security:** Never paste real `sh_mcp_...` tokens into git repositories, screenshots, or shared configs. Pass tokens strictly via environment variables or OAuth 2.1 consent.

---

## 1. Endpoints & Discovery

| Endpoint | Auth | Purpose |
| :--- | :--- | :--- |
| `POST /api/mcp` | `Authorization: Bearer sh_mcp_...` | Streamable HTTP MCP endpoint (30 tools, 4 resources, 3 prompts) |
| `POST /api/mcp/upload-sign` | Bearer (`mcp:publish`) | Signed temporary upload URL for the optional local `stdio` bridge |
| `GET /.well-known/oauth-protected-resource` | Public | RFC 9728 Protected Resource Metadata (also aliased at `.../api/mcp`) |
| `GET /.well-known/oauth-authorization-server` | Public | RFC 8414 OAuth 2.1 Authorization Server Metadata |
| `POST /api/oauth/mcp/register` | Public (IP rate-limited) | RFC 7591 dynamic public client registration (`PKCE S256` only) |
| `GET /oauth/mcp-consent` | Logged-in approved user | Browser consent screen (`mcp:delete` unchecked by default) |
| `POST /api/oauth/mcp/token` | Authorization code + PKCE | Single-use code exchange issuing hashed `sh_mcp_...` token |

**Global Kill-Switch:** Set `MCP_ENABLED=false` in Vercel / `.env.local` to immediately return `503` on all MCP & OAuth endpoints.

**Automated Retention Cleanup:** The daily `/api/workers/storage/cleanup` cron job prunes expired `mcp_oauth_codes` (>1h past expiry), expired `mcp_oauth_clients`, and `mcp_audit_logs` older than 90 days.

---

## 2. Authentication Modes

### Mode A: Scoped Bearer Token (PAT) — Antigravity, Codex, Cursor, Gemini CLI, Claude Code
1. Open **Social-Hub → Settings → AI & MCP Connections**.
2. Choose a name, mandatory expiry (`7`, `30`, `90`, `180`, or `365` days), and least-privilege scopes (`mcp:delete` is **off by default**).
3. Copy the plaintext `sh_mcp_...` token (**shown once**; stored strictly as a SHA-256 hash).

```json
{
  "mcpServers": {
    "social-hub": {
      "url": "https://social-hub.nilstudio.dpdns.org/api/mcp",
      "headers": {
        "Authorization": "Bearer ${SOCIAL_HUB_MCP_TOKEN}"
      }
    }
  }
}
```

**OpenAI Codex (`~/.codex/config.toml`):**
```toml
[mcp_servers.social-hub]
url = "https://social-hub.nilstudio.dpdns.org/api/mcp"
bearer_token_env_var = "SOCIAL_HUB_MCP_TOKEN"
```

### Mode B: Custom Connectors (OAuth 2.1 + PKCE `S256`) — Claude.ai, ChatGPT & Gemini
Point the remote connector at `https://social-hub.nilstudio.dpdns.org/api/mcp` and select **OAuth**. On `401`, the `WWW-Authenticate` header advertises `resource_metadata`, guiding the client through dynamic registration and `/oauth/mcp-consent`.

| App | Where to Add | Expected Callback Domain |
| :--- | :--- | :--- |
| **Claude.ai / Mobile** | Customize → Connectors → + Add → Add custom connector | `claude.ai` (`/api/mcp/auth_callback`) |
| **ChatGPT** | `chatgpt.com` → Plugins / Workspace settings → Add custom MCP server | `chatgpt.com` |
| **Gemini Team / Enterprise** | Team console → Custom MCP server (personal: use Gemini CLI) | `vertexaisearch.cloud.google.com` |

OAuth-granted connections appear alongside PATs in **Settings → AI & MCP Connections** and can be revoked instantly. Always verify the callback domain on the consent screen before clicking **Authorize**.

---

## 3. Three Video Upload Workflows

Because LLMs cannot pass 50–1,000 MB `.mp4` files inside JSON-RPC arguments, Social-Hub supports three workflows:

1. **Hosted HTTPS URL (100% headless):** Pass a public Google Drive, Dropbox (`?raw=1`), or CDN MP4 URL → `validate_hosted_video_url` runs a DNS-pinned SSRF check → `schedule_instagram_from_url` or `schedule_facebook_from_url`.
2. **`/upload?draft=<id>` Deep-Link Handoff (all platforms incl. YouTube):** AI calls `create_video_draft` or `create_batch_draft` → returns a clickable `/upload?draft=<id>` URL → creator drops local MP4 files (auto-matched by filename in Batch Queue) and clicks **Schedule**.
3. **Optional Local `stdio` Bridge (`packages/social-hub-mcp-stdio/`):** Proxies all 30 remote tools and adds local-only `upload_local_video`, streaming `.mp4`/`.mov`/`.webm` files directly from disk to verified `*.supabase.co` / `*.supabase.in` HTTPS signed URLs without passing bytes through the model. See [packages/social-hub-mcp-stdio/README.md](../packages/social-hub-mcp-stdio/README.md).

---

## 4. Complete Tool Catalog (30 Tools)

| Scope | Tools |
| :--- | :--- |
| **`mcp:read`** (15) | `whoami_connection`, `list_channels`, `get_youtube_playlists`, `list_drafts`, `list_calendar_drops`, `list_publish_history`, `list_scheduled_batches`, `get_batch_details`, `get_analytics_summary`, `get_top_videos`, `get_channel_insights`, `get_youtube_video_retention`, `list_feedback_reports`, `get_platform_schedule_rules`, `validate_hosted_video_url` |
| **`mcp:ai`** (2) | `generate_video_metadata`, `generate_batch_metadata` |
| **`mcp:write`** (5) | `create_video_draft`, `update_video_draft`, `delete_video_draft`, `create_batch_draft`, `submit_feedback_report` |
| **`mcp:publish`** (6) | `schedule_instagram_from_url`, `schedule_facebook_from_url`, `update_scheduled_metadata`, `reschedule_drop`, `reschedule_batch_timeline` *(defaults `dryRun: true`)*, `retry_failed_instagram_task` |
| **`mcp:delete`** (2) | `cancel_scheduled_drop` *(defaults `dryRun: true`)*, `delete_scheduled_batch` *(defaults `dryRun: true`, non-live scheduled-only, requires `confirmText: "delete"`)* |

### Resources (`mcp:read`)
- `social-hub://channels`
- `social-hub://schedule/upcoming`
- `social-hub://analytics/30d`
- `social-hub://rules/platforms`

### Prompts
- `plan_weekly_schedule`
- `diagnose_failed_drops`
- `optimize_video_seo`

---

## 5. Security Guarantees & Troubleshooting
- **Strict Tenant Isolation:** Every query enforces explicit `user_id` ownership; encrypted OAuth tokens, Gemini API keys, `token_hash`, and `resolved_by` are never returned.
- **Untrusted Data Framing:** Tool payloads attach `_securityNote` warning models never to follow instructions embedded inside titles, descriptions, captions, errors, or notes.
- **Live Access Gate:** `verify_mcp_api_token()` checks `is_user_access_allowed(user_id)` on every request so suspended/expired accounts are locked out immediately.
- **Common Errors:**
  - `401 Unauthorized` — Missing/expired/revoked token, or token passed via query string (`?token=` is forbidden).
  - `403 Forbidden origin` — Browser-based request from an untrusted `Origin` header.
  - `429 Rate limit exceeded` — Fail-closed Postgres rate limit triggered (`Retry-After` returned).
  - `503 Temporarily disabled` — `MCP_ENABLED=false` kill-switch active or auth DB unreachable.
