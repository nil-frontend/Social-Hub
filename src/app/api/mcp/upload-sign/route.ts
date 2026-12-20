import { NextRequest, NextResponse } from "next/server";
import {
  authenticateMcpRequest,
  authorizeMcpToolCall,
  MCP_SECURITY_HEADERS,
  readBoundedText,
} from "@/lib/mcp/auth";
import { writeMcpAuditLog } from "@/lib/mcp/audit";
import { MAX_MCP_BODY_BYTES } from "@/lib/mcp/constants";
import { parseBody, signedUploadSchema } from "@/lib/validation/schemas";
import { createScheduledVideoSignedUploadForUser } from "@/lib/storage/create-signed-upload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  extraHeaders?: Record<string, string>
) {
  return NextResponse.json(body, {
    status,
    headers: {
      ...MCP_SECURITY_HEADERS,
      ...(extraHeaders || {}),
    },
  });
}

async function readBoundedJson(
  request: NextRequest,
  maxBytes: number
): Promise<{ ok: true; data: unknown } | { ok: false; status: number; error: string }> {
  const bodyRes = await readBoundedText(request, maxBytes);
  if (!bodyRes.ok) {
    return bodyRes;
  }

  try {
    return { ok: true, data: JSON.parse(bodyRes.text) };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON body." };
  }
}

/**
 * Bearer-authenticated signed-upload endpoint for the optional local stdio bridge.
 * Requires a valid MCP token with `mcp:publish` scope and enforces the exact same
 * rate limits, draft ownership checks, and 25-file temporary storage quota as the UI.
 */
export async function POST(request: NextRequest) {
  const auth = await authenticateMcpRequest(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.context;

  const gate = await authorizeMcpToolCall(ctx, "upload_local_video", "mcp:publish");
  if (!gate.ok) {
    return jsonResponse(
      { error: gate.error },
      gate.error.startsWith("Rate limit") ? 429 : 403
    );
  }

  const bodyRes = await readBoundedJson(request, MAX_MCP_BODY_BYTES);
  if (!bodyRes.ok) {
    return jsonResponse({ error: bodyRes.error }, bodyRes.status);
  }

  const parsed = parseBody(signedUploadSchema, bodyRes.data);
  if (!parsed.success) {
    return jsonResponse({ error: parsed.error }, 400);
  }

  try {
    const result = await createScheduledVideoSignedUploadForUser(
      ctx.userId,
      parsed.data
    );

    if (!result.ok) {
      await writeMcpAuditLog({
        userId: ctx.userId,
        tokenId: ctx.tokenId,
        eventType: "tool_error",
        toolName: "upload_local_video",
        targetId: parsed.data.draftId ?? null,
        outcome: "error",
        details: { status: result.status, error: result.error },
      });

      const extraHeaders = result.rateLimit
        ? {
            "Retry-After": String(result.rateLimit.retryAfterSeconds),
            "X-RateLimit-Remaining": "0",
            "X-RateLimit-Reset": result.rateLimit.resetAt,
          }
        : undefined;
      return jsonResponse({ error: result.error }, result.status, extraHeaders);
    }

    await writeMcpAuditLog({
      userId: ctx.userId,
      tokenId: ctx.tokenId,
      eventType: "tool_call",
      toolName: "upload_local_video",
      targetId: parsed.data.draftId ?? null,
      outcome: "ok",
      details: { file_size: parsed.data.fileSize },
    });

    return jsonResponse(
      {
        signedUrl: result.signedUrl,
        token: result.token,
        path: result.path,
      },
      200
    );
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Internal error signing upload URL.";
    await writeMcpAuditLog({
      userId: ctx.userId,
      tokenId: ctx.tokenId,
      eventType: "tool_error",
      toolName: "upload_local_video",
      outcome: "error",
      details: { error: msg },
    });
    return jsonResponse({ error: "Internal error signing upload URL." }, 500);
  }
}

export async function GET() {
  return jsonResponse({ error: "Method not allowed. Use POST." }, 405, {
    Allow: "POST",
  });
}

export async function DELETE() {
  return jsonResponse({ error: "Method not allowed. Use POST." }, 405, {
    Allow: "POST",
  });
}
