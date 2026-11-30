import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getValidMetaToken, formatMetaApiError } from "@/lib/meta/token-manager";

const META_GRAPH_VERSION = "v21.0";

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { socialAccountId, fileSize } = body;

    if (!socialAccountId || !fileSize) {
      return NextResponse.json(
        { error: "socialAccountId and fileSize are required." },
        { status: 400 }
      );
    }

    // 1. Retrieve decrypted Page Access Token
    const { accessToken, account } = await getValidMetaToken(socialAccountId);
    const pageId = account.platform_account_id;

    // 2. Initiate Resumable Upload session on Facebook Graph API
    const initUrl = `https://graph.facebook.com/${META_GRAPH_VERSION}/${pageId}/videos`;

    const res = await fetch(initUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        upload_phase: "start",
        file_size: fileSize,
      }),
    });

    const data = await res.json();

    if (!res.ok) {
      const errorMsg = formatMetaApiError(
        data,
        `Facebook video upload initialization failed (${res.status})`
      );
      return NextResponse.json({ error: errorMsg }, { status: res.status });
    }

    return NextResponse.json({
      uploadSessionId: data.upload_session_id,
      videoId: data.video_id,
      startOffset: data.start_offset || "0",
      endOffset: data.end_offset,
      pageId,
    });
  } catch (err: any) {
    console.error("Error initiating Facebook video upload session:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to initiate Facebook upload session" },
      { status: 500 }
    );
  }
}
