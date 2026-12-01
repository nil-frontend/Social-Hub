-- ==============================================================================
-- Privilege, Column Grant & Trigger Function Lockdown
-- Fixes:
-- 1. Revoke table-level default privileges on sensitive tables so column-level
--    privileges genuinely exclude secret columns (gemini_api_key_encrypted,
--    encrypted_access_token, encrypted_refresh_token) from anon/authenticated.
-- 2. Revoke EXECUTE on trigger/event-trigger SECURITY DEFINER functions from
--    PUBLIC, anon, and authenticated (closes Supabase Advisor 0028 & 0029).
-- 3. Scope RLS policies explicitly TO authenticated with explicit WITH CHECK.
-- 4. Strengthen publish_tasks trigger against SSRF literals & javascript: URLs.
-- ==============================================================================

-- 1. rate_limit_buckets: zero client-role table privileges
REVOKE ALL ON TABLE public.rate_limit_buckets FROM PUBLIC, anon, authenticated;

-- 2. profiles: revoke table-wide grants, re-grant only non-secret safe columns to authenticated
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT (
    id,
    email,
    full_name,
    avatar_url,
    gemini_api_key_hint,
    gemini_api_key_updated_at,
    created_at,
    updated_at
) ON TABLE public.profiles TO authenticated;
GRANT UPDATE (
    full_name,
    avatar_url,
    updated_at
) ON TABLE public.profiles TO authenticated;

DROP POLICY IF EXISTS "Users can view their own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
CREATE POLICY "Users can view their own profile"
    ON public.profiles FOR SELECT TO authenticated
    USING (auth.uid() = id);
CREATE POLICY "Users can update their own profile"
    ON public.profiles FOR UPDATE TO authenticated
    USING (auth.uid() = id)
    WITH CHECK (auth.uid() = id);

-- 3. social_accounts: revoke table-wide grants, exclude encrypted tokens from authenticated
REVOKE ALL ON TABLE public.social_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT (
    id,
    user_id,
    platform,
    platform_account_id,
    account_name,
    account_avatar_url,
    token_expires_at,
    platform_metadata,
    is_active,
    connected_at,
    updated_at
) ON TABLE public.social_accounts TO authenticated;
GRANT UPDATE (
    is_active,
    account_name,
    account_avatar_url,
    platform_metadata,
    updated_at
) ON TABLE public.social_accounts TO authenticated;
GRANT DELETE ON TABLE public.social_accounts TO authenticated;

DROP POLICY IF EXISTS "Users can view their own social accounts" ON public.social_accounts;
DROP POLICY IF EXISTS "Users can insert their own social accounts" ON public.social_accounts;
DROP POLICY IF EXISTS "Users can update their own social accounts" ON public.social_accounts;
DROP POLICY IF EXISTS "Users can delete their own social accounts" ON public.social_accounts;

CREATE POLICY "Users can view their own social accounts"
    ON public.social_accounts FOR SELECT TO authenticated
    USING (auth.uid() = user_id);
CREATE POLICY "Users can update their own social accounts"
    ON public.social_accounts FOR UPDATE TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete their own social accounts"
    ON public.social_accounts FOR DELETE TO authenticated
    USING (auth.uid() = user_id);

-- 4. video_drafts & publish_tasks: revoke anon, enforce authenticated-only policies
REVOKE ALL ON TABLE public.video_drafts FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.publish_tasks FROM PUBLIC, anon;

DROP POLICY IF EXISTS "Users can manage their own video drafts" ON public.video_drafts;
CREATE POLICY "Users can manage their own video drafts"
    ON public.video_drafts FOR ALL TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can manage their own publish tasks" ON public.publish_tasks;
CREATE POLICY "Users can manage their own publish tasks"
    ON public.publish_tasks FOR ALL TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- 5. Strengthen publish_tasks trigger against SSRF literals & unsafe schemes
CREATE OR REPLACE FUNCTION public.enforce_publish_task_tenant_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_host TEXT;
BEGIN
    -- Verify social_account_id belongs to the task's user_id
    IF NEW.social_account_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.social_accounts sa
            WHERE sa.id = NEW.social_account_id
              AND sa.user_id = NEW.user_id
        ) THEN
            RAISE EXCEPTION 'social_account_id does not belong to user_id';
        END IF;
    END IF;

    -- Verify draft_id (when present) belongs to the task's user_id
    IF NEW.draft_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.video_drafts vd
            WHERE vd.id = NEW.draft_id
              AND vd.user_id = NEW.user_id
        ) THEN
            RAISE EXCEPTION 'draft_id does not belong to user_id';
        END IF;
    END IF;

    -- Enforce safe user-scoped storage_path
    IF NEW.storage_path IS NOT NULL THEN
        IF NEW.storage_path LIKE '%..%'
           OR NEW.storage_path LIKE '%\\%'
           OR NEW.storage_path NOT LIKE (NEW.user_id::text || '/%')
           OR NEW.storage_path !~ ('^' || NEW.user_id::text || '/[a-zA-Z0-9_-]+/[a-zA-Z0-9._-]+$') THEN
            RAISE EXCEPTION 'storage_path must be strictly scoped to user_id';
        END IF;
    END IF;

    -- Enforce hosted_video_url must be HTTPS without credentials or private/loopback IP literals
    IF NEW.hosted_video_url IS NOT NULL THEN
        IF NEW.hosted_video_url !~* '^https://[^/@\s]+' THEN
            RAISE EXCEPTION 'hosted_video_url must use https:// without embedded credentials';
        END IF;
        v_host := lower(split_part(regexp_replace(NEW.hosted_video_url, '^https?://([^/]+).*', '\1'), ':', 1));
        IF v_host = 'localhost'
           OR v_host ~ '\.(local|internal|localhost)$'
           OR NEW.hosted_video_url ~* '^https://(\[?::|127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2[0-9]|3[01])\.|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.)' THEN
            RAISE EXCEPTION 'hosted_video_url cannot target private or loopback network addresses';
        END IF;
    END IF;

    -- Enforce platform_video_url scheme safety (prevents javascript: URI injection)
    IF NEW.platform_video_url IS NOT NULL AND NEW.platform_video_url <> '' THEN
        IF NEW.platform_video_url !~* '^https?://' THEN
            RAISE EXCEPTION 'platform_video_url must use http:// or https://';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

-- 6. Revoke public/anon/authenticated EXECUTE on internal trigger functions
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_publish_task_tenant_integrity() FROM PUBLIC, anon, authenticated;
