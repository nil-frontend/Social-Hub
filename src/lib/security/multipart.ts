import { NextRequest, NextResponse } from "next/server";

export type BoundedFormDataResult =
  | { ok: true; formData: FormData }
  | { ok: false; response: NextResponse };

/**
 * Parses `multipart/form-data` while enforcing a strict maximum request body byte
 * limit both from `Content-Length` and while streaming the request body so
 * oversized or unframed payloads cannot exhaust server memory before parsing.
 */
export async function readBoundedFormData(
  request: NextRequest,
  maxBodyBytes: number
): Promise<BoundedFormDataResult> {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Expected multipart/form-data request." },
        { status: 400 }
      ),
    };
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredBytes = Number(contentLengthHeader);
    if (!Number.isFinite(declaredBytes) || declaredBytes < 0) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Invalid Content-Length header." },
          { status: 400 }
        ),
      };
    }
    if (declaredBytes > maxBodyBytes) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Request payload exceeds maximum allowed size." },
          { status: 413 }
        ),
      };
    }
  }

  const bodyStream = request.body;
  if (!bodyStream) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Missing multipart upload body." },
        { status: 400 }
      ),
    };
  }

  const reader = bodyStream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      totalBytes += value.byteLength;
      if (totalBytes > maxBodyBytes) {
        await reader.cancel().catch(() => {});
        return {
          ok: false,
          response: NextResponse.json(
            { error: "Request payload exceeds maximum allowed size." },
            { status: 413 }
          ),
        };
      }
      chunks.push(value);
    }
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Failed reading multipart upload body." },
        { status: 400 }
      ),
    };
  }

  const buffer = Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
  const parsedForm = await new Response(buffer, {
    headers: { "content-type": contentType },
  })
    .formData()
    .catch(() => null);

  if (!parsedForm) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Invalid multipart form upload." },
        { status: 400 }
      ),
    };
  }

  return { ok: true, formData: parsedForm };
}
