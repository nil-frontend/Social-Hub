import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  getValidMetaToken,
  formatMetaApiError,
  deactivateMetaAccountIfRevoked,
} from "@/lib/meta/token-manager";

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

    const formData = await request.formData();
    const socialAccountId = formData.get("socialAccountId") as string;
    const uploadSessionId = formData.get("uploadSessionId") as string;
    const startOffset = (formData.get("startOffset") as string) || "0";
    const chunk = formData.get("video_file_chunk") as File;

    if (!socialAccountId || !uploadSessionId || !chunk) {
      return NextResponse.json(
        { error: "socialAccountId, uploadSessionId, and video_file_chunk are required." },
        { status: 400 }
      );
    }

    // 1. Retrieve decrypted Page Access Token
    const { accessToken, account } = await getValidMetaToken(socialAccountId);
    const pageId = account.platform_account_id;

    // 2. Transfer chunk to Facebook Graph API
    const transferUrl = `https://graph.facebook.com/${META_GRAPH_VERSION}/${pageId}/videos`;

    const fbFormData = new FormData();
    fbFormData.append("upload_phase", "transfer");
    fbFormData.append("upload_session_id", uploadSessionId);
    fbFormData.append("start_offset", startOffset);
    fbFormData.append("video_file_chunk", chunk, "chunk.mp4");

    const res = await fetch(transferUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: fbFormData,
    });

    const data = await res.json();

    if (!res.ok) {
      await deactivateMetaAccountIfRevoked(socialAccountId, data);
      const errorMsg = formatMetaApiError(
        data,
        `Facebook video chunk transfer failed (${res.status})`
      );
      return NextResponse.json({ error: errorMsg }, { status: res.status });
    }

    return NextResponse.json({
      startOffset: data.start_offset,
      endOffset: data.end_offset,
    });
  } catch (err: any) {
    console.error("Error transferring Facebook video chunk:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to transfer video chunk" },
      { status: 500 }
    );
  }
}
