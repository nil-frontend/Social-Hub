-- ==============================================================================
-- Phase 15: Admin Role, User Approval Gate, Date-Range Access Control &
--           Instagram Tester Onboarding Queue
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Extend public.profiles with role, verification, approval & date-range columns
-- ------------------------------------------------------------------------------
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user'::text,
    ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'pending'::text,
    ADD COLUMN IF NOT EXISTS email_confirmed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS access_starts_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS access_expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS restriction_reason TEXT,
    ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

ALTER TABLE public.profiles
    DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_role_check
    CHECK (role = ANY (ARRAY['user'::text, 'admin'::text]));

ALTER TABLE public.profiles
    DROP CONSTRAINT IF EXISTS profiles_approval_status_check;
ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_approval_status_check
    CHECK (approval_status = ANY (ARRAY[
        'pending'::text,
        'approved'::text,
        'rejected'::text,
        'suspended'::text
    ]));

ALTER TABLE public.profiles
    DROP CONSTRAINT IF EXISTS profiles_access_window_check;
ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_access_window_check
    CHECK (
        access_starts_at IS NULL
        OR access_expires_at IS NULL
        OR access_expires_at > access_starts_at
    );

-- Backfill pre-existing users so current accounts & test accounts stay active
UPDATE public.profiles p
SET email_confirmed_at = u.email_confirmed_at,
    approval_status = CASE
        WHEN u.email_confirmed_at IS NOT NULL THEN 'approved'::text
        ELSE 'pending'::text
    END,
    approved_at = CASE
        WHEN u.email_confirmed_at IS NOT NULL THEN COALESCE(p.approved_at, NOW())
        ELSE p.approved_at
    END
FROM auth.users u
WHERE u.id = p.id;

CREATE INDEX IF NOT EXISTS idx_profiles_approval_queue
    ON public.profiles USING btree (approval_status, email_confirmed_at, created_at DESC);

-- ------------------------------------------------------------------------------
-- 2. Sync email_confirmed_at on auth.users INSERT/UPDATE without clobbering role
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    INSERT INTO public.profiles (id, email, full_name, avatar_url, email_confirmed_at)
    VALUES (
        NEW.id,
        NEW.email,
        NEW.raw_user_meta_data->>'full_name',
        NEW.raw_user_meta_data->>'avatar_url',
        NEW.email_confirmed_at
    )
    ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        full_name = COALESCE(EXCLUDED.full_name, public.profiles.full_name),
        avatar_url = COALESCE(EXCLUDED.avatar_url, public.profiles.avatar_url),
        email_confirmed_at = COALESCE(EXCLUDED.email_confirmed_at, public.profiles.email_confirmed_at),
        updated_at = NOW();
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 3. Instagram Tester Requests Queue
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.instagram_tester_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    instagram_username TEXT NOT NULL,
    submitted_input TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending_admin'::text,
    admin_note TEXT,
    invited_at TIMESTAMPTZ,
    connected_at TIMESTAMPTZ,
    reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT instagram_tester_requests_username_check
        CHECK (instagram_username ~ '^[a-z0-9._]{1,30}$'),
    CONSTRAINT instagram_tester_requests_status_check
        CHECK (status = ANY (ARRAY[
            'pending_admin'::text,
            'invite_sent'::text,
            'connected'::text,
            'rejected'::text
        ]))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ig_tester_requests_active_unique
    ON public.instagram_tester_requests USING btree (user_id, instagram_username)
    WHERE (status = ANY (ARRAY['pending_admin'::text, 'invite_sent'::text]));

CREATE INDEX IF NOT EXISTS idx_ig_tester_requests_admin_queue
    ON public.instagram_tester_requests USING btree (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ig_tester_requests_user_id
    ON public.instagram_tester_requests USING btree (user_id, created_at DESC);

-- ------------------------------------------------------------------------------
-- 4. Immutable Admin Audit Logs (service_role only)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    target_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    target_request_id UUID REFERENCES public.instagram_tester_requests(id) ON DELETE SET NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at
    ON public.admin_audit_logs USING btree (created_at DESC);

-- ------------------------------------------------------------------------------
-- 5. Access-Check Security Functions (No Cross-User Enumeration)
-- ------------------------------------------------------------------------------

-- Service/Worker-only function (revoked from PUBLIC, anon, authenticated)
CREATE OR REPLACE FUNCTION public.is_user_access_allowed(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = p_user_id
          AND p.email_confirmed_at IS NOT NULL
          AND p.approval_status = 'approved'::text
          AND (p.access_starts_at IS NULL OR NOW() >= p.access_starts_at)
          AND (p.access_expires_at IS NULL OR NOW() <= p.access_expires_at)
    );
$$;

REVOKE ALL ON FUNCTION public.is_user_access_allowed(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_user_access_allowed(UUID) TO service_role;

-- Zero-argument RLS helper bound strictly to auth.uid()
CREATE OR REPLACE FUNCTION public.current_user_access_allowed()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT auth.uid() IS NOT NULL
       AND public.is_user_access_allowed(auth.uid());
$$;

REVOKE ALL ON FUNCTION public.current_user_access_allowed() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_access_allowed() TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 6. Column-Level Privileges & RLS Policies
-- ------------------------------------------------------------------------------
ALTER TABLE public.instagram_tester_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- Admin audit logs: service_role only
REVOKE ALL ON TABLE public.admin_audit_logs FROM PUBLIC, anon, authenticated;

-- Profiles: read own status/access fields, NEVER update role/approval/dates
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT (
    id,
    email,
    full_name,
    avatar_url,
    gemini_api_key_hint,
    gemini_api_key_updated_at,
    role,
    approval_status,
    email_confirmed_at,
    access_starts_at,
    access_expires_at,
    restriction_reason,
    approved_at,
    created_at,
    updated_at
) ON TABLE public.profiles TO authenticated;
GRANT UPDATE (
    full_name,
    avatar_url,
    updated_at
) ON TABLE public.profiles TO authenticated;

-- Instagram tester requests: users can read own, submit new pending_admin, or cancel pending_admin
REVOKE ALL ON TABLE public.instagram_tester_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT (
    id,
    user_id,
    instagram_username,
    submitted_input,
    status,
    admin_note,
    invited_at,
    connected_at,
    created_at,
    updated_at
) ON TABLE public.instagram_tester_requests TO authenticated;
GRANT INSERT (
    user_id,
    instagram_username,
    submitted_input
) ON TABLE public.instagram_tester_requests TO authenticated;
GRANT DELETE ON TABLE public.instagram_tester_requests TO authenticated;

DROP POLICY IF EXISTS "Users can view own instagram tester requests" ON public.instagram_tester_requests;
CREATE POLICY "Users can view own instagram tester requests"
    ON public.instagram_tester_requests FOR SELECT TO authenticated
    USING (auth.uid() = user_id AND public.current_user_access_allowed());

DROP POLICY IF EXISTS "Users can submit own instagram tester requests" ON public.instagram_tester_requests;
CREATE POLICY "Users can submit own instagram tester requests"
    ON public.instagram_tester_requests FOR INSERT TO authenticated
    WITH CHECK (
        auth.uid() = user_id
        AND status = 'pending_admin'::text
        AND public.current_user_access_allowed()
    );

DROP POLICY IF EXISTS "Users can cancel pending instagram tester requests" ON public.instagram_tester_requests;
CREATE POLICY "Users can cancel pending instagram tester requests"
    ON public.instagram_tester_requests FOR DELETE TO authenticated
    USING (
        auth.uid() = user_id
        AND status = 'pending_admin'::text
        AND public.current_user_access_allowed()
    );

-- Gate social_accounts, video_drafts, publish_tasks, and storage behind current_user_access_allowed()
DROP POLICY IF EXISTS "Users can view their own social accounts" ON public.social_accounts;
DROP POLICY IF EXISTS "Users can update their own social accounts" ON public.social_accounts;
DROP POLICY IF EXISTS "Users can delete their own social accounts" ON public.social_accounts;
CREATE POLICY "Users can view their own social accounts"
    ON public.social_accounts FOR SELECT TO authenticated
    USING (auth.uid() = user_id AND public.current_user_access_allowed());
CREATE POLICY "Users can update their own social accounts"
    ON public.social_accounts FOR UPDATE TO authenticated
    USING (auth.uid() = user_id AND public.current_user_access_allowed())
    WITH CHECK (auth.uid() = user_id AND public.current_user_access_allowed());
CREATE POLICY "Users can delete their own social accounts"
    ON public.social_accounts FOR DELETE TO authenticated
    USING (auth.uid() = user_id AND public.current_user_access_allowed());

DROP POLICY IF EXISTS "Users can manage their own video drafts" ON public.video_drafts;
CREATE POLICY "Users can manage their own video drafts"
    ON public.video_drafts FOR ALL TO authenticated
    USING (auth.uid() = user_id AND public.current_user_access_allowed())
    WITH CHECK (auth.uid() = user_id AND public.current_user_access_allowed());

DROP POLICY IF EXISTS "Users can manage their own publish tasks" ON public.publish_tasks;
CREATE POLICY "Users can manage their own publish tasks"
    ON public.publish_tasks FOR ALL TO authenticated
    USING (auth.uid() = user_id AND public.current_user_access_allowed())
    WITH CHECK (auth.uid() = user_id AND public.current_user_access_allowed());

DROP POLICY IF EXISTS "Users can upload own scheduled videos" ON storage.objects;
CREATE POLICY "Users can upload own scheduled videos"
    ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'scheduled-videos'
        AND (storage.foldername(name))[1] = auth.uid()::text
        AND public.current_user_access_allowed()
    );

DROP POLICY IF EXISTS "Users can read own scheduled videos" ON storage.objects;
CREATE POLICY "Users can read own scheduled videos"
    ON storage.objects FOR SELECT TO authenticated
    USING (
        bucket_id = 'scheduled-videos'
        AND (storage.foldername(name))[1] = auth.uid()::text
        AND public.current_user_access_allowed()
    );

DROP POLICY IF EXISTS "Users can delete own scheduled videos" ON storage.objects;
CREATE POLICY "Users can delete own scheduled videos"
    ON storage.objects FOR DELETE TO authenticated
    USING (
        bucket_id = 'scheduled-videos'
        AND (storage.foldername(name))[1] = auth.uid()::text
        AND public.current_user_access_allowed()
    );

-- ------------------------------------------------------------------------------
-- 7. Gate Background Instagram Cron Workers on Active Access Window
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_due_instagram_initiate_tasks(p_limit INTEGER DEFAULT 5)
RETURNS TABLE (
    id UUID,
    user_id UUID,
    draft_id UUID,
    social_account_id UUID,
    storage_path TEXT,
    hosted_video_url TEXT,
    caption TEXT,
    scheduled_publish_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    RETURN QUERY
    WITH due AS (
        SELECT pt.id
        FROM public.publish_tasks pt
        INNER JOIN public.social_accounts sa
            ON sa.id = pt.social_account_id
           AND sa.user_id = pt.user_id
        WHERE sa.platform = 'instagram'
          AND sa.is_active = TRUE
          AND public.is_user_access_allowed(pt.user_id)
          AND pt.status = 'scheduled'
          AND (pt.storage_path IS NOT NULL OR pt.hosted_video_url IS NOT NULL)
          AND (
              pt.storage_path IS NULL
              OR (
                  pt.storage_path NOT LIKE '%..%'
                  AND pt.storage_path LIKE pt.user_id::text || '/%'
              )
          )
          AND pt.container_id IS NULL
          AND pt.scheduled_publish_at IS NOT NULL
          AND pt.scheduled_publish_at <= NOW()
        ORDER BY pt.scheduled_publish_at ASC
        LIMIT p_limit
        FOR UPDATE OF pt SKIP LOCKED
    )
    UPDATE public.publish_tasks pt
    SET status = 'processing',
        started_at = COALESCE(pt.started_at, NOW()),
        next_retry_at = NOW() + INTERVAL '90 seconds'
    FROM due
    WHERE pt.id = due.id
    RETURNING
        pt.id,
        pt.user_id,
        pt.draft_id,
        pt.social_account_id,
        pt.storage_path,
        pt.hosted_video_url,
        pt.caption,
        pt.scheduled_publish_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_due_instagram_publish_tasks(p_limit INTEGER DEFAULT 5)
RETURNS TABLE (
    id UUID,
    user_id UUID,
    draft_id UUID,
    social_account_id UUID,
    storage_path TEXT,
    container_id TEXT,
    retry_count INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    RETURN QUERY
    WITH due AS (
        SELECT pt.id
        FROM public.publish_tasks pt
        INNER JOIN public.social_accounts sa
            ON sa.id = pt.social_account_id
           AND sa.user_id = pt.user_id
        WHERE sa.platform = 'instagram'
          AND public.is_user_access_allowed(pt.user_id)
          AND pt.status = 'processing'
          AND pt.container_id IS NOT NULL
          AND (pt.next_retry_at IS NULL OR pt.next_retry_at <= NOW())
        ORDER BY pt.next_retry_at ASC NULLS FIRST
        LIMIT p_limit
        FOR UPDATE OF pt SKIP LOCKED
    )
    UPDATE public.publish_tasks pt
    SET next_retry_at = NOW() + INTERVAL '60 seconds'
    FROM due
    WHERE pt.id = due.id
    RETURNING
        pt.id,
        pt.user_id,
        pt.draft_id,
        pt.social_account_id,
        pt.storage_path,
        pt.container_id,
        pt.retry_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.dispatch_due_instagram_jobs()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_secret TEXT;
    v_base_url TEXT;
    v_has_initiate BOOLEAN;
    v_has_publish BOOLEAN;
BEGIN
    SELECT decrypted_secret INTO v_secret
    FROM vault.decrypted_secrets
    WHERE name = 'cron_secret'
    LIMIT 1;

    SELECT decrypted_secret INTO v_base_url
    FROM vault.decrypted_secrets
    WHERE name = 'app_base_url'
    LIMIT 1;

    IF v_secret IS NULL OR v_base_url IS NULL THEN
        RETURN;
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.publish_tasks pt
        INNER JOIN public.social_accounts sa
            ON sa.id = pt.social_account_id
           AND sa.user_id = pt.user_id
        WHERE sa.platform = 'instagram'
          AND sa.is_active = TRUE
          AND public.is_user_access_allowed(pt.user_id)
          AND pt.status = 'scheduled'
          AND (pt.storage_path IS NOT NULL OR pt.hosted_video_url IS NOT NULL)
          AND (
              pt.storage_path IS NULL
              OR (
                  pt.storage_path NOT LIKE '%..%'
                  AND pt.storage_path LIKE pt.user_id::text || '/%'
              )
          )
          AND pt.container_id IS NULL
          AND pt.scheduled_publish_at <= NOW()
    ) INTO v_has_initiate;

    IF v_has_initiate THEN
        PERFORM net.http_post(
            url := RTRIM(v_base_url, '/') || '/api/workers/instagram/initiate',
            headers := jsonb_build_object(
                'Content-Type', 'application/json',
                'Authorization', 'Bearer ' || v_secret
            ),
            body := '{}'::jsonb
        );
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.publish_tasks pt
        INNER JOIN public.social_accounts sa
            ON sa.id = pt.social_account_id
           AND sa.user_id = pt.user_id
        WHERE sa.platform = 'instagram'
          AND public.is_user_access_allowed(pt.user_id)
          AND pt.status = 'processing'
          AND pt.container_id IS NOT NULL
          AND (pt.next_retry_at IS NULL OR pt.next_retry_at <= NOW())
    ) INTO v_has_publish;

    IF v_has_publish THEN
        PERFORM net.http_post(
            url := RTRIM(v_base_url, '/') || '/api/workers/instagram/publish',
            headers := jsonb_build_object(
                'Content-Type', 'application/json',
                'Authorization', 'Bearer ' || v_secret
            ),
            body := '{}'::jsonb
        );
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_due_instagram_initiate_tasks(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_instagram_initiate_tasks(INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.claim_due_instagram_publish_tasks(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_instagram_publish_tasks(INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.dispatch_due_instagram_jobs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_due_instagram_jobs() TO service_role;
