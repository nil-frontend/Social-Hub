#!/usr/bin/env node
/**
 * Social-Hub Optional Local Stdio MCP Bridge (zero external dependencies).
 *
 * Proxies newline-delimited JSON-RPC messages between local stdio MCP clients
 * (Antigravity, Claude Desktop, Cursor, Gemini CLI) and Social-Hub's remote
 * Streamable HTTP endpoint (`/api/mcp`). Also exposes a local-only
 * `upload_local_video` tool that streams local MP4/MOV/WebM files directly
 * to verified Supabase signed upload URLs without passing binary bytes through
 * the LLM context window.
 *
 * Security invariants:
 * - Never write diagnostics to stdout (stderr only, redacted).
 * - Never pass bearer tokens in URL query strings.
 * - Require https: URLs except exact loopback (localhost / 127.0.0.1 / [::1]).
 * - Strictly verify returned signedUrl hostname before streaming local file bytes.
 */

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

const DEFAULT_MCP_URL = "https://social-hub.nilstudio.dpdns.org/api/mcp";
const TOKEN_REGEX = /^sh_mcp_[A-Za-z0-9_-]{43}$/;
const MAX_LINE_BYTES = 256 * 1024;
const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024; // 1 GiB
const ALLOWED_EXT_MIME = new Map([
  [".mp4", "video/mp4"],
  [".mov", "video/quicktime"],
  [".webm", "video/webm"],
]);

const RAW_TOKEN = (process.env.SOCIAL_HUB_MCP_TOKEN || "").trim();
const RAW_MCP_URL = (process.env.SOCIAL_HUB_MCP_URL || DEFAULT_MCP_URL).trim();
const EXTRA_STORAGE_HOST = (process.env.SOCIAL_HUB_STORAGE_HOST || "")
  .trim()
  .toLowerCase();

function logErr(msg) {
  const safe = String(msg || "")
    .replace(/sh_mcp_[A-Za-z0-9_-]+/g, "sh_mcp_[REDACTED]")
    .replace(/([?&]token=)[^&\s]+/gi, "$1[REDACTED]");
  process.stderr.write(`[social-hub-mcp-stdio] ${safe}\n`);
}

process.stdout.on("error", (err) => {
  if (err && err.code === "EPIPE") {
    process.exit(0);
  }
});

function isLoopbackHost(hostname) {
  const lower = hostname.toLowerCase();
  return lower === "localhost" || lower === "127.0.0.1" || lower === "[::1]";
}

function validateMcpEndpointUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("SOCIAL_HUB_MCP_URL must be a valid URL.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("SOCIAL_HUB_MCP_URL must not contain embedded credentials.");
  }
  if (parsed.search || parsed.hash) {
    throw new Error("SOCIAL_HUB_MCP_URL must not contain query parameters or hash.");
  }
  if (parsed.protocol !== "https:") {
    if (!(parsed.protocol === "http:" && isLoopbackHost(parsed.hostname))) {
      throw new Error(
        "SOCIAL_HUB_MCP_URL must use https:// (http:// is allowed only for localhost/127.0.0.1)."
      );
    }
  }
  return parsed;
}

function isAllowedStorageSignedUrl(rawSignedUrl) {
  let parsed;
  try {
    parsed = new URL(rawSignedUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== "443") return false;

  const host = parsed.hostname.toLowerCase();
  if (host.endsWith(".supabase.co") || host.endsWith(".supabase.in")) {
    return true;
  }
  if (EXTRA_STORAGE_HOST && host === EXTRA_STORAGE_HOST) {
    return true;
  }
  return false;
}

if (!TOKEN_REGEX.test(RAW_TOKEN)) {
  logErr(
    "Missing or invalid SOCIAL_HUB_MCP_TOKEN. Create a scoped token in Social-Hub Settings → AI & MCP Connections and pass it via environment variable."
  );
  process.exit(1);
}

let mcpUrl;
try {
  mcpUrl = validateMcpEndpointUrl(RAW_MCP_URL);
} catch (err) {
  logErr(err instanceof Error ? err.message : "Invalid SOCIAL_HUB_MCP_URL.");
  process.exit(1);
}

const uploadSignUrl = new URL("/api/mcp/upload-sign", mcpUrl.origin).toString();

const LOCAL_UPLOAD_TOOL_DEF = {
  name: "upload_local_video",
  title: "Upload Local Video to Temporary Scheduled Storage",
  description:
    "Streams a local .mp4, .mov, or .webm video file directly from disk to a verified Social-Hub Supabase signed upload URL without passing binary bytes through the model. Requires token scope 'mcp:publish'.",
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  inputSchema: {
    type: "object",
    properties: {
      filePath: {
        type: "string",
        description: "Absolute or relative path to a local .mp4, .mov, or .webm video file.",
      },
      draftId: {
        type: "string",
        description: "Optional UUID of an owned Social-Hub draft to associate with the storage path.",
      },
    },
    required: ["filePath"],
    additionalProperties: false,
  },
};

function writeJsonRpc(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function makeRpcError(id, code, message) {
  return {
    jsonrpc: "2.0",
    id: id ?? null,
    error: { code, message },
  };
}

function makeToolError(id, message) {
  return {
    jsonrpc: "2.0",
    id: id ?? null,
    result: {
      isError: true,
      content: [{ type: "text", text: message }],
    },
  };
}

async function handleLocalVideoUpload(msg) {
  const args = msg?.params?.arguments || {};
  const rawFilePath = typeof args.filePath === "string" ? args.filePath.trim() : "";
  const draftId = typeof args.draftId === "string" ? args.draftId.trim() : undefined;

  if (!rawFilePath || rawFilePath.includes("\0")) {
    return makeToolError(msg.id, "A valid local filePath is required.");
  }

  let realPath;
  let stat;
  try {
    realPath = fs.realpathSync(rawFilePath);
    stat = fs.statSync(realPath);
  } catch {
    return makeToolError(msg.id, "Local video file not found or unreadable.");
  }

  if (!stat.isFile()) {
    return makeToolError(msg.id, "filePath must point to a regular video file.");
  }

  const ext = path.extname(realPath).toLowerCase();
  const contentType = ALLOWED_EXT_MIME.get(ext);
  if (!contentType) {
    return makeToolError(
      msg.id,
      "Unsupported file extension. Only .mp4, .mov, and .webm videos are allowed."
    );
  }

  if (stat.size <= 0 || stat.size > MAX_UPLOAD_BYTES) {
    return makeToolError(
      msg.id,
      "Video file size must be greater than 0 bytes and at most 1 GB."
    );
  }

  const filename = path.basename(realPath).slice(0, 255);
  const signPayload = {
    filename,
    contentType,
    fileSize: stat.size,
    ...(draftId ? { draftId } : {}),
  };

  let signRes;
  let signJson;
  try {
    signRes = await fetch(uploadSignUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RAW_TOKEN}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(signPayload),
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
    signJson = await signRes.json().catch(() => ({}));
  } catch (err) {
    logErr(`Upload-sign request failed: ${err instanceof Error ? err.message : "unknown"}`);
    return makeToolError(msg.id, "Could not reach Social-Hub upload-sign endpoint.");
  }

  if (!signRes.ok || !signJson?.signedUrl || !signJson?.path) {
    const errMsg =
      typeof signJson?.error === "string"
        ? signJson.error
        : `Upload signing failed (HTTP ${signRes.status}).`;
    return makeToolError(msg.id, errMsg);
  }

  if (!isAllowedStorageSignedUrl(signJson.signedUrl)) {
    logErr("Blocked upload: signedUrl failed storage host allowlist verification.");
    return makeToolError(
      msg.id,
      "Refused to upload local file: server returned an unverified storage URL host."
    );
  }

  let stream;
  try {
    stream = fs.createReadStream(realPath);
    stream.on("error", (err) => {
      logErr(`Read stream error: ${err instanceof Error ? err.message : "unknown"}`);
    });
    const uploadTimeoutMs = Math.max(
      120_000,
      Math.min(600_000, Math.ceil(stat.size / (128 * 1024)) * 1000)
    );
    const putRes = await fetch(signJson.signedUrl, {
      method: "PUT",
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(stat.size),
      },
      body: stream,
      duplex: "half",
      redirect: "error",
      signal: AbortSignal.timeout(uploadTimeoutMs),
    });

    if (!putRes.ok) {
      await putRes.body?.cancel?.().catch(() => {});
      return makeToolError(
        msg.id,
        `Storage upload failed with HTTP ${putRes.status}. Note: Supabase free tier caps single files at 50 MB.`
      );
    }
  } catch (err) {
    stream?.destroy();
    logErr(`Local video stream failed: ${err instanceof Error ? err.message : "unknown"}`);
    return makeToolError(msg.id, "Failed while streaming video file to storage.");
  }

  const resultPayload = {
    uploaded: true,
    storagePath: String(signJson.path),
    fileName: filename,
    sizeBytes: stat.size,
    contentType,
    note: "Video streamed directly from disk to temporary scheduled storage (zero bytes passed through the LLM).",
  };

  return {
    jsonrpc: "2.0",
    id: msg.id ?? null,
    result: {
      structuredContent: resultPayload,
      content: [{ type: "text", text: JSON.stringify(resultPayload, null, 2) }],
    },
  };
}

async function forwardToRemoteMcp(msg) {
  let res;
  let rawText;
  try {
    res = await fetch(mcpUrl.toString(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RAW_TOKEN}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify(msg),
      redirect: "error",
      signal: AbortSignal.timeout(65_000),
    });

    if (msg.id === undefined && (res.status === 202 || res.status === 204)) {
      return null;
    }

    rawText = await res.text();
  } catch (err) {
    logErr(`Remote MCP request failed: ${err instanceof Error ? err.message : "unknown"}`);
    if (msg.id !== undefined) {
      return makeRpcError(msg.id, -32000, "Failed to reach remote Social-Hub MCP server.");
    }
    return null;
  }
  if (!rawText.trim()) {
    return msg.id !== undefined
      ? makeRpcError(msg.id, -32000, `Empty response from MCP server (HTTP ${res.status}).`)
      : null;
  }

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return msg.id !== undefined
      ? makeRpcError(
          msg.id,
          -32000,
          `Non-JSON response from MCP server (HTTP ${res.status}).`
        )
      : null;
  }

  // Augment tools/list with the local-only disk uploader tool
  if (
    msg.method === "tools/list" &&
    parsed?.result &&
    Array.isArray(parsed.result.tools)
  ) {
    const alreadyExists = parsed.result.tools.some(
      (t) => t && t.name === LOCAL_UPLOAD_TOOL_DEF.name
    );
    if (!alreadyExists) {
      parsed.result.tools.push(LOCAL_UPLOAD_TOOL_DEF);
    }
  }

  return parsed;
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

let inFlight = 0;
let stdinClosed = false;

function maybeExit() {
  if (stdinClosed && inFlight === 0) {
    process.exit(0);
  }
}

rl.on("line", async (line) => {
  if (!line.trim()) return;
  if (Buffer.byteLength(line, "utf8") > MAX_LINE_BYTES) {
    logErr("Dropped oversized stdin JSON-RPC frame (> 256 KiB).");
    writeJsonRpc(makeRpcError(null, -32600, "Request payload exceeds 256 KiB limit."));
    return;
  }

  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    writeJsonRpc(makeRpcError(null, -32700, "Invalid JSON-RPC input."));
    return;
  }

  inFlight += 1;
  try {
    let response;
    if (
      msg?.method === "tools/call" &&
      msg?.params?.name === LOCAL_UPLOAD_TOOL_DEF.name
    ) {
      response = await handleLocalVideoUpload(msg);
    } else {
      response = await forwardToRemoteMcp(msg);
    }

    if (response) {
      writeJsonRpc(response);
    }
  } catch (err) {
    logErr(`Bridge handler error: ${err instanceof Error ? err.message : "unknown"}`);
    if (msg && typeof msg === "object" && msg.id !== undefined) {
      writeJsonRpc(makeRpcError(msg.id, -32603, "Internal bridge error."));
    }
  } finally {
    inFlight -= 1;
    maybeExit();
  }
});

rl.on("close", () => {
  stdinClosed = true;
  maybeExit();
});
