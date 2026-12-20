# Social-Hub Local Stdio MCP Bridge (`social-hub-mcp-stdio`)

Optional, **zero-dependency** Node.js 20+ companion bridge that connects local `stdio`-only MCP clients to Social-Hub's remote Streamable HTTP server (`/api/mcp`) and adds a local-only `upload_local_video` tool.

## Why Use This?

Social-Hub supports **three** video upload paths with MCP:
1. **Hosted HTTPS URL (Remote, 100% headless):** Works directly via `/api/mcp` with zero local setup — validate a Drive/Dropbox/CDN MP4 URL and schedule Instagram Reels or Facebook Page videos.
2. **`/upload?draft=<id>` Deep-Link Handoff (All platforms incl. YouTube):** AI creates a single or batch draft via MCP and returns a clickable link. Open it to drop local MP4s with auto-matching titles, tags, playlists, and schedules.
3. **Local `stdio` Bridge (this package):** Proxies all 28 remote MCP tools/resources/prompts and streams local `.mp4`/`.mov`/`.webm` files directly from disk to verified Supabase signed upload URLs (`POST /api/mcp/upload-sign`) **without ever passing video bytes through the LLM**.

> **Security:** Never hardcode or commit your `sh_mcp_...` token into git or shared config files. Pass it strictly via environment variables (`SOCIAL_HUB_MCP_TOKEN`).

## Requirements
- Node.js `>= 20`
- A scoped MCP token created in **Social-Hub → Settings → AI & MCP Connections**
  - Add `mcp:publish` scope only if you want `upload_local_video` / scheduling tools.

## Environment Variables
| Variable | Required | Default | Description |
|---|---|---|---|
| `SOCIAL_HUB_MCP_TOKEN` | Yes | — | Personal token matching `sh_mcp_<43 base64url chars>` |
| `SOCIAL_HUB_MCP_URL` | No | `https://social-hub.nilstudio.dpdns.org/api/mcp` | Remote HTTPS endpoint (`http://` allowed only for `localhost`/`127.0.0.1`) |
| `SOCIAL_HUB_STORAGE_HOST` | No | — | Optional exact hostname allowlist override for self-hosted Supabase Storage |

## Client Configuration Examples

```json
{
  "mcpServers": {
    "social-hub": {
      "command": "node",
      "args": ["/absolute/path/to/Social-Hub/packages/social-hub-mcp-stdio/index.mjs"],
      "env": {
        "SOCIAL_HUB_MCP_TOKEN": "<set-via-env-only>",
        "SOCIAL_HUB_MCP_URL": "https://social-hub.nilstudio.dpdns.org/api/mcp"
      }
    }
  }
}
```

## Security Guarantees
- Refuses to start if `SOCIAL_HUB_MCP_TOKEN` is missing or malformed.
- Refuses non-HTTPS endpoints (except exact loopback `localhost` / `127.0.0.1`).
- Never logs to `stdout` (all diagnostics go to `stderr` with token redaction).
- Verifies returned `signedUrl` is `https://` matching `*.supabase.co` / `*.supabase.in` (or `SOCIAL_HUB_STORAGE_HOST`) before reading/streaming local file bytes.
- Allows only regular `.mp4`, `.mov`, and `.webm` files (`> 0` bytes, `<= 1 GB`).
