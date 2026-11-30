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
    const { socialAccountId, containerId } = body;

    if (!socialAccountId || !containerId) {
      return NextResponse.json(
        { error: "socialAccountId and containerId are required." },
        { status: 400 }
      );
    }

    const { accessToken } = await getValidMetaToken(socialAccountId);

    const statusUrl = `https://graph.facebook.com/${META_GRAPH_VERSION}/${containerId}?fields=status_code,status`;

    const res = await fetch(statusUrl, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    const data = await res.json();

    if (!res.ok) {
      const errorMsg = formatMetaApiError(
        data,
        `Failed to check Instagram container status (${res.status})`
      );
      return NextResponse.json({ error: errorMsg }, { status: res.status });
    }

    return NextResponse.json({
      statusCode: data.status_code, // "FINISHED" | "IN_PROGRESS" | "ERROR" | "EXPIRED"
      status: data.status,
    });
  } catch (err: any) {
    console.error("Error polling Instagram container status:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to check Instagram container status" },
      { status: 500 }
    );
  }
}
