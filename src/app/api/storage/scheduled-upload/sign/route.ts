import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { assertApprovedApiUser } from "@/lib/security/access-control";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseBody, signedUploadSchema } from "@/lib/validation/schemas";
import { validateSafeStoragePath } from "@/lib/security/url-safety";
import { countUserStorageObjects } from "@/lib/storage/scheduled-cleanup";
import {
  checkRateLimit,
  RATE_LIMITS,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

const MAX_ACTIVE_QUEUED_STORAGE_FILES = 25;

export async function POST(request: NextRequest) {
  try {
    const auth = await assertApprovedApiUser();
    if (!auth.ok) return auth.response;
    const { user } = auth;
    const supabase = await createClient();

    const rl = await checkRateLimit(RATE_LIMITS.STORAGE_SIGN, `user:${user.id}`);
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl);
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = parseBody(signedUploadSchema, rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const { filename, draftId } = parsed.data;

    if (draftId) {
      const { data: draft, error: draftErr } = await supabase
        .from("video_drafts")
        .select("id")
        .eq("id", draftId)
        .eq("user_id", user.id)
        .single();

      if (draftErr || !draft) {
        return NextResponse.json(
          { error: "Video draft not found or access denied." },
          { status: 404 }
        );
      }
    }

    // Cap active temporary scheduled storage tasks & actual stored objects per user
    const { count: activeCount, error: countErr } = await supabase
      .from("publish_tasks")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .not("storage_path", "is", null)
      .in("status", ["pending", "scheduled", "uploading", "processing"]);

    if (countErr || activeCount === null) {
      console.error("[Storage Sign] Failed counting active publish_tasks:", countErr);
      return NextResponse.json(
        { error: "Unable to verify scheduled storage quota." },
        { status: 500 }
      );
    }

    const admin = createAdminClient();
    const storedCountRes = await countUserStorageObjects(
      admin,
      "scheduled-videos",
      user.id
    );
    if (!storedCountRes.ok) {
      console.error("[Storage Sign] Failed counting stored objects:", storedCountRes.error);
      return NextResponse.json(
        { error: "Unable to verify scheduled storage usage." },
        { status: 500 }
      );
    }

    const effectiveCount = Math.max(activeCount, storedCountRes.count);
    if (effectiveCount >= MAX_ACTIVE_QUEUED_STORAGE_FILES) {
      return NextResponse.json(
        {
          error: `You already have ${effectiveCount} scheduled videos in temporary storage (max ${MAX_ACTIVE_QUEUED_STORAGE_FILES}). Wait for scheduled posts to publish or delete unused drops first.`,
        },
        { status: 429 }
      );
    }

    const ext = filename.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "mp4";
    const safeExt = ["mp4", "mov", "webm"].includes(ext) ? ext : "mp4";
    const folder = draftId || crypto.randomUUID();
    const storagePath = `${user.id}/${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${safeExt}`;

    if (!validateSafeStoragePath(storagePath, user.id)) {
      return NextResponse.json({ error: "Invalid generated storage path." }, { status: 400 });
    }

    const { data, error } = await admin.storage
      .from("scheduled-videos")
      .createSignedUploadUrl(storagePath);

    if (error || !data) {
      console.error("Failed to create signed upload URL:", error);
      return NextResponse.json(
        { error: "Failed to generate storage upload URL." },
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
      { error: "Internal error signing upload URL." },
      { status: 500 }
    );
  }
}
