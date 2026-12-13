import type { SupabaseClient, User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasSupabaseAuthCookie } from "@/lib/supabase/auth-cookies";
import { cookies } from "next/headers";
import {
  evaluateProfileAccess,
  formatAccessDeniedMessage,
  isAllowlistedAdminEmail,
  PROFILE_ACCESS_SELECT,
  type ProfileAccessRow,
  type UserAccessState,
} from "@/lib/security/access-policy";

export type ApprovedUserResult =
  | {
      ok: true;
      user: User;
      profile: ProfileAccessRow | null;
      accessState: UserAccessState;
    }
  | {
      ok: false;
      status: 401 | 403;
      error: string;
      user: User | null;
      accessState: UserAccessState | null;
    };

/**
 * Ensures an env-allowlisted Super Admin with a verified email is persisted in DB
 * as role='admin', approval_status='approved' so RLS helpers also allow access.
 */
async function syncAllowlistedAdminProfile(
  user: User,
  profile: ProfileAccessRow | null
): Promise<ProfileAccessRow | null> {
  if (!isAllowlistedAdminEmail(user.email)) {
    return profile;
  }

  const confirmedAt =
    profile?.email_confirmed_at || user.email_confirmed_at || null;
  if (!confirmedAt) {
    return profile;
  }

  if (
    profile &&
    profile.role === "admin" &&
    profile.approval_status === "approved" &&
    profile.email_confirmed_at &&
    !profile.access_starts_at &&
    !profile.access_expires_at &&
    !profile.restriction_reason
  ) {
    return profile;
  }

  try {
    const admin = createAdminClient();
    const { data: updated } = await admin
      .from("profiles")
      .upsert(
        {
          id: user.id,
          email: user.email || profile?.email || "",
          full_name:
            profile?.full_name ||
            (user.user_metadata?.full_name as string | undefined) ||
            null,
          role: "admin",
          approval_status: "approved",
          email_confirmed_at: confirmedAt,
          access_starts_at: null,
          access_expires_at: null,
          restriction_reason: null,
          approved_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      )
      .select(PROFILE_ACCESS_SELECT)
      .maybeSingle();

    return (updated as ProfileAccessRow | null) ?? profile;
  } catch (err) {
    console.error("[AccessControl] Failed to sync allowlisted admin profile:", err);
    return profile;
  }
}

async function fetchUserAccessState(params?: {
  supabase?: SupabaseClient;
  user?: User | null;
}): Promise<{
  user: User | null;
  profile: ProfileAccessRow | null;
  accessState: UserAccessState | null;
}> {
  try {
    let supabase = params?.supabase;
    let user = params?.user ?? null;

    if (!user) {
      const cookieStore = await cookies();
      if (!hasSupabaseAuthCookie(cookieStore.getAll())) {
        return { user: null, profile: null, accessState: null };
      }

      supabase = supabase ?? (await createClient());
      const {
        data: { user: fetchedUser },
        error,
      } = await supabase.auth.getUser();

      if (error || !fetchedUser) {
        return { user: null, profile: null, accessState: null };
      }
      user = fetchedUser;
    } else {
      supabase = supabase ?? (await createClient());
    }

    const { data: rawProfile } = await supabase
      .from("profiles")
      .select(PROFILE_ACCESS_SELECT)
      .eq("id", user.id)
      .maybeSingle();

    const profile = await syncAllowlistedAdminProfile(
      user,
      (rawProfile as ProfileAccessRow | null) ?? null
    );

    const accessState = evaluateProfileAccess({
      userEmail: user.email,
      userEmailConfirmedAt: user.email_confirmed_at,
      profile,
    });

    return { user, profile, accessState };
  } catch {
    return { user: null, profile: null, accessState: null };
  }
}

const getCachedUserAccessState = cache(async () => fetchUserAccessState());

export async function getUserAccessState(params?: {
  supabase?: SupabaseClient;
  user?: User | null;
}): Promise<{
  user: User | null;
  profile: ProfileAccessRow | null;
  accessState: UserAccessState | null;
}> {
  if (params?.supabase || params?.user) {
    return fetchUserAccessState(params);
  }
  return getCachedUserAccessState();
}

export async function requireApprovedUser(): Promise<ApprovedUserResult> {
  const { user, profile, accessState } = await getUserAccessState();

  if (!user || !accessState) {
    return {
      ok: false,
      status: 401,
      error: "Unauthorized. Please sign in.",
      user: null,
      accessState: null,
    };
  }

  if (!accessState.allowed) {
    return {
      ok: false,
      status: 403,
      error: formatAccessDeniedMessage(accessState),
      user,
      accessState,
    };
  }

  return {
    ok: true,
    user,
    profile,
    accessState,
  };
}

export async function requireAdminUser(): Promise<ApprovedUserResult> {
  const res = await requireApprovedUser();
  if (!res.ok) return res;

  if (!res.accessState.isAdmin) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden. Administrator privileges required.",
      user: res.user,
      accessState: res.accessState,
    };
  }

  return res;
}

export async function assertApprovedApiUser(): Promise<
  | { ok: true; user: User; accessState: UserAccessState }
  | { ok: false; response: NextResponse }
> {
  const res = await requireApprovedUser();
  if (!res.ok) {
    return {
      ok: false,
      response: NextResponse.json({ error: res.error }, { status: res.status }),
    };
  }

  return { ok: true, user: res.user, accessState: res.accessState };
}

export async function assertApprovedOrThrow(): Promise<{
  user: User;
  accessState: UserAccessState;
}> {
  const res = await requireApprovedUser();
  if (!res.ok) {
    throw new Error(res.error);
  }
  return { user: res.user, accessState: res.accessState };
}
