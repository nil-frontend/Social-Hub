import { NextRequest, NextResponse } from "next/server";
import { assertApprovedApiUser } from "@/lib/security/access-control";
import { createAdminClient } from "@/lib/supabase/admin";
import { uuidSchema } from "@/lib/validation/schemas";
import { sanitizeSafeHttpsUrl } from "@/lib/storage/hosted-url";
import { getValidAccessToken } from "@/lib/youtube/token-manager";
import { fetchChannelProfile } from "@/lib/youtube/oauth";
import {
  deactivateMetaAccountIfRevoked,
  getValidMetaToken,
} from "@/lib/meta/token-manager";
import { fetchFreshMetaAvatarUrl } from "@/lib/meta/oauth";
import {
  checkRateLimit,
  RATE_LIMITS,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

async function fetchYouTubeAvatar(
  accessToken: string,
  platformAccountId: string
): Promise<string | null> {
  const cleanId = platformAccountId.trim();
  if (/^[a-zA-Z0-9_-]{6,64}$/.test(cleanId)) {
    const byIdUrl = `https://www.googleapis.com/youtube/v3/channels?part=snippet&id=${encodeURIComponent(cleanId)}`;
    const res = await fetch(byIdUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (res.ok) {
      const data = await res.json().catch(() => null);
      const thumbs = data?.items?.[0]?.snippet?.thumbnails;
      const thumbUrl = thumbs?.high?.url || thumbs?.medium?.url || thumbs?.default?.url;
      if (typeof thumbUrl === "string" && thumbUrl) {
        return thumbUrl;
      }
    }
  }

  const profile = await fetchChannelProfile(accessToken);
  return profile.avatarUrl || null;
}

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ channelId: string }> }
) {
  try {
    const auth = await assertApprovedApiUser();
    if (!auth.ok) return auth.response;
    const { user } = auth;

    const rl = await checkRateLimit(RATE_LIMITS.AVATAR_REFRESH, `user:${user.id}`);
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl);
    }

    const { channelId } = await context.params;
    const parsedId = uuidSchema.safeParse(channelId);
    if (!parsedId.success) {
      return NextResponse.json({ error: "Invalid channel ID." }, { status: 400 });
    }

    const admin = createAdminClient();
    const { data: account, error: fetchErr } = await admin
      .from("social_accounts")
      .select("id, user_id, platform, platform_account_id, account_avatar_url, is_active")
      .eq("id", parsedId.data)
      .eq("user_id", user.id)
      .single();

    if (fetchErr || !account) {
      return NextResponse.json({ error: "Channel not found." }, { status: 404 });
    }

    if (!account.is_active) {
      return NextResponse.json({ avatarUrl: null, refreshed: false });
    }

    let rawFreshUrl: string | null = null;

    if (account.platform === "youtube") {
      const accessToken = await getValidAccessToken(account.id, user.id);
      rawFreshUrl = await fetchYouTubeAvatar(accessToken, account.platform_account_id);
    } else if (account.platform === "facebook" || account.platform === "instagram") {
      const { accessToken } = await getValidMetaToken(
        account.id,
        account.platform,
        user.id
      );
      const result = await fetchFreshMetaAvatarUrl(
        account.platform,
        account.platform_account_id,
        accessToken
      );
      if (!result.avatarUrl && result.metaErrorResponse) {
        await deactivateMetaAccountIfRevoked(account.id, result.metaErrorResponse);
      }
      rawFreshUrl = result.avatarUrl;
    }

    const safeFreshUrl = sanitizeSafeHttpsUrl(rawFreshUrl);
    if (!safeFreshUrl) {
      return NextResponse.json({ avatarUrl: null, refreshed: false });
    }

    if (safeFreshUrl !== account.account_avatar_url) {
      const { error: updateErr } = await admin
        .from("social_accounts")
        .update({
          account_avatar_url: safeFreshUrl,
          updated_at: new Date().toISOString(),
        })
        .eq("id", account.id)
        .eq("user_id", user.id);

      if (updateErr) {
        console.warn("Failed to persist refreshed avatar URL:", updateErr.message);
      }
    }

    return NextResponse.json({
      avatarUrl: safeFreshUrl,
      refreshed: safeFreshUrl !== account.account_avatar_url,
    });
  } catch (err) {
    console.warn("Avatar refresh skipped:", err instanceof Error ? err.message : "Unknown error");
    return NextResponse.json({ avatarUrl: null, refreshed: false });
  }
}
