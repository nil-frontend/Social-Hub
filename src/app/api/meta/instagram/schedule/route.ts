import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { assertApprovedApiUser } from "@/lib/security/access-control";
import { parseBody, instagramScheduleSchema } from "@/lib/validation/schemas";
import { normalizeHostedVideoUrl } from "@/lib/storage/hosted-url";
import {
  assertHostnameResolvesPublicly,
  validateSafeStoragePath,
} from "@/lib/security/url-safety";
import {
  checkRateLimit,
  RATE_LIMITS,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

export async function POST(request: NextRequest) {
  try {
    const auth = await assertApprovedApiUser();
    if (!auth.ok) return auth.response;
    const { user } = auth;
    const supabase = await createClient();

    const rl = await checkRateLimit(RATE_LIMITS.DRAFT_MUTATION, `user:${user.id}:ig_schedule`);
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl);
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = parseBody(instagramScheduleSchema, rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const { socialAccountId, taskId, storagePath, hostedVideoUrl, caption, scheduledPublishAt } =
      parsed.data;

    let cleanStoragePath: string | null = null;
    let cleanHostedUrl: string | null = null;

    if (hostedVideoUrl) {
      try {
        cleanHostedUrl = normalizeHostedVideoUrl(hostedVideoUrl).normalizedUrl;
        await assertHostnameResolvesPublicly(new URL(cleanHostedUrl).hostname);
      } catch (urlErr: any) {
        return NextResponse.json(
          { error: urlErr?.message || "Hosted Video URL failed security validation." },
          { status: 400 }
        );
      }
    } else if (storagePath) {
      if (!validateSafeStoragePath(storagePath, user.id)) {
        return NextResponse.json({ error: "Forbidden storage path." }, { status: 403 });
      }
      cleanStoragePath = storagePath;
    } else {
      return NextResponse.json(
        { error: "Either storagePath or hostedVideoUrl is required." },
        { status: 400 }
      );
    }

    const scheduledDate = new Date(scheduledPublishAt);
    if (scheduledDate.getTime() <= Date.now()) {
      return NextResponse.json(
        { error: "Scheduled release time must be in the future." },
        { status: 400 }
      );
    }

    // Verify account belongs to user and is active Instagram account
    const { data: account, error: accErr } = await supabase
      .from("social_accounts")
      .select("id, platform, is_active")
      .eq("id", socialAccountId)
      .eq("user_id", user.id)
      .single();

    if (accErr || !account || account.platform !== "instagram") {
      return NextResponse.json(
        { error: "Instagram account not found or access denied." },
        { status: 404 }
      );
    }

    if (!account.is_active) {
      return NextResponse.json(
        { error: "Instagram account is inactive. Please reconnect it in Channels." },
        { status: 400 }
      );
    }

    // Verify task ownership and reject mutating published or active processing tasks
    const { data: existingTask, error: taskFetchErr } = await supabase
      .from("publish_tasks")
      .select("id, status")
      .eq("id", taskId)
      .eq("user_id", user.id)
      .single();

    if (taskFetchErr || !existingTask) {
      return NextResponse.json(
        { error: "Publish task not found or access denied." },
        { status: 404 }
      );
    }

    if (
      existingTask.status === "published" ||
      existingTask.status === "processing" ||
      existingTask.status === "cancelled"
    ) {
      return NextResponse.json(
        { error: `Cannot schedule a task that is already ${existingTask.status}.` },
        { status: 409 }
      );
    }

    const { data: updatedRows, error: updateErr } = await supabase
      .from("publish_tasks")
      .update({
        social_account_id: socialAccountId,
        status: "scheduled",
        progress_percent: 100,
        storage_path: cleanStoragePath,
        hosted_video_url: cleanHostedUrl,
        caption: caption.slice(0, 2200),
        scheduled_publish_at: scheduledDate.toISOString(),
        container_id: null,
        retry_count: 0,
        next_retry_at: null,
        error_message: null,
        error_code: null,
        error_stage: null,
        error_details: null,
      })
      .eq("id", taskId)
      .eq("user_id", user.id)
      .in("status", ["pending", "uploading", "scheduled", "failed"])
      .select("id");

    if (updateErr) {
      return NextResponse.json({ error: "Failed to update schedule task." }, { status: 500 });
    }

    if (!updatedRows || updatedRows.length === 0) {
      return NextResponse.json({ error: "Task state changed concurrently or not found." }, { status: 409 });
    }

    return NextResponse.json({
      success: true,
      taskId,
      scheduledPublishAt: scheduledDate.toISOString(),
    });
  } catch (err: any) {
    console.error("Error queuing scheduled Instagram task:", err);
    return NextResponse.json(
      { error: "Failed to queue scheduled Instagram Reel." },
      { status: 500 }
    );
  }
}
