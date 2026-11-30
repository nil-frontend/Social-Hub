import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseBody, signedUploadSchema } from "@/lib/validation/schemas";

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = parseBody(signedUploadSchema, rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const { filename, draftId } = parsed.data;
    const ext = filename.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "mp4";
    const safeExt = ["mp4", "mov", "webm"].includes(ext) ? ext : "mp4";
    const folder = draftId || crypto.randomUUID();
    const storagePath = `${user.id}/${folder}/${Date.now()}.${safeExt}`;

    const admin = createAdminClient();
    const { data, error } = await admin.storage
      .from("scheduled-videos")
      .createSignedUploadUrl(storagePath);

    if (error || !data) {
      console.error("Failed to create signed upload URL:", error);
      return NextResponse.json(
        { error: error?.message || "Failed to generate storage upload URL." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      signedUrl: data.signedUrl,
      token: data.token,
      path: data.path,
    });
  } catch (err: any) {
    console.error("Error signing storage upload URL:", err);
    return NextResponse.json(
      { error: err?.message || "Internal error signing upload URL." },
      { status: 500 }
    );
  }
}
