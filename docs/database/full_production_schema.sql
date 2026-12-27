-- ==============================================================================
-- Social-Hub: Complete Production Database Schema (Verified Replica)
-- ==============================================================================
-- Recreates the entire production PostgreSQL schema on a fresh Supabase project:
--   1. Required extensions (pgcrypto, uuid-ossp, pg_cron, pg_net, supabase_vault)
--   2. Public tables, defaults, constraints & partial/composite indexes
--   3. Triggers & helper functions (auth signup sync + tenant integrity trigger)
--   4. Service-only RPCs (atomic Postgres rate limiter + Instagram cron claim/dispatch)
--   5. Row Level Security (RLS) policies & strict table/column/function grants
--   6. Private Supabase Storage bucket (`scheduled-videos`) & object RLS policies
--   7. pg_cron background job schedules (+ Supabase Vault secret instructions)
--
-- Usage on a fresh Supabase database:
--   Run this entire script as the `postgres` role in Supabase SQL Editor.
--   After running, add two secrets in Supabase Vault (SQL below Section 7):
--     - `cron_secret`  (exact match to Vercel/env `CRON_SECRET`)
--     - `app_base_url` (production URL, e.g. `https://your-app.vercel.app`)
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Extensions
-- ------------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;
CREATE EXTENSION IF NOT EXISTS supabase_vault;

-- ------------------------------------------------------------------------------
-- 2. Tables, Constraints & Indexes
-- ------------------------------------------------------------------------------

-- 2a. User Profiles (1:1 with auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    full_name TEXT,
    avatar_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    gemini_api_key_encrypted TEXT,
    gemini_api_key_hint TEXT,
    gemini_api_key_updated_at TIMESTAMPTZ,
    role TEXT NOT NULL DEFAULT 'user'::text,
    approval_status TEXT NOT NULL DEFAULT 'pending'::text,
    email_confirmed_at TIMESTAMPTZ,
    access_starts_at TIMESTAMPTZ,
    access_expires_at TIMESTAMPTZ,
    restriction_reason TEXT,
    approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    dpdp_consent_at TIMESTAMPTZ,
    dpdp_consent_version TEXT,
    CONSTRAINT profiles_role_check
        CHECK (role = ANY (ARRAY['user'::text, 'admin'::text])),
    CONSTRAINT profiles_approval_status_check
        CHECK (approval_status = ANY (ARRAY[
            'pending'::text,
            'approved'::text,
            'rejected'::text,
            'suspended'::text
        ])),
    CONSTRAINT profiles_access_window_check
        CHECK (
            access_starts_at IS NULL
            OR access_expires_at IS NULL
            OR access_expires_at > access_starts_at
        )
);

-- 2b. Connected Social Accounts (YouTube, Facebook Pages, Instagram)
CREATE TABLE IF NOT EXISTS public.social_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    platform TEXT NOT NULL,
    platform_account_id TEXT NOT NULL,
    account_name TEXT NOT NULL,
    account_avatar_url TEXT,
    encrypted_access_token TEXT NOT NULL,
    encrypted_refresh_token TEXT,
    token_expires_at TIMESTAMPTZ,
    platform_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT social_accounts_platform_check
        CHECK (platform = ANY (ARRAY['youtube'::text, 'facebook'::text, 'instagram'::text])),
    CONSTRAINT unique_user_platform_account
        UNIQUE (user_id, platform, platform_account_id)
);

-- 2c. Video Drafts (Single & Batch Upload Metadata)
CREATE TABLE IF NOT EXISTS public.video_drafts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    batch_id UUID,
    title TEXT NOT NULL,
    description TEXT DEFAULT ''::text,
    tags TEXT[] DEFAULT '{}'::text[],
    category_id TEXT DEFAULT '22'::text,
    privacy_status TEXT NOT NULL DEFAULT 'private'::text,
    made_for_kids BOOLEAN NOT NULL DEFAULT FALSE,
    scheduled_publish_at TIMESTAMPTZ,
    thumbnail_url TEXT,
    original_filename TEXT,
    file_size_bytes BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    draft_type TEXT NOT NULL DEFAULT 'single'::text,
    batch_payload JSONB,
    CONSTRAINT video_drafts_privacy_status_check
        CHECK (privacy_status = ANY (ARRAY['public'::text, 'unlisted'::text, 'private'::text])),
    CONSTRAINT video_drafts_draft_type_check
        CHECK (draft_type = ANY (ARRAY['single'::text, 'batch'::text]))
);

-- 2d. Publish Tasks (Per-channel upload telemetry & Instagram cron queue)
CREATE TABLE IF NOT EXISTS public.publish_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    draft_id UUID REFERENCES public.video_drafts(id) ON DELETE SET NULL,
    social_account_id UUID NOT NULL REFERENCES public.social_accounts(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending'::text,
    progress_percent INTEGER DEFAULT 0,
    platform_video_id TEXT,
    platform_video_url TEXT,
    error_message TEXT,
    error_code TEXT,
    error_stage TEXT,
    error_details JSONB,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    storage_path TEXT,
    container_id TEXT,
    scheduled_publish_at TIMESTAMPTZ,
    retry_count INTEGER NOT NULL DEFAULT 0,
    next_retry_at TIMESTAMPTZ,
    caption TEXT,
    hosted_video_url TEXT,
    CONSTRAINT publish_tasks_progress_percent_check
        CHECK (progress_percent >= 0 AND progress_percent <= 100),
    CONSTRAINT publish_tasks_error_details_object_check
        CHECK (error_details IS NULL OR jsonb_typeof(error_details) = 'object'),
    CONSTRAINT publish_tasks_status_check
        CHECK (status = ANY (ARRAY[
            'pending'::text,
            'scheduled'::text,
            'uploading'::text,
            'processing'::text,
            'published'::text,
            'failed'::text,
            'cancelled'::text
        ]))
);

-- 2e. Distributed Postgres Rate-Limit Buckets (service_role only)
CREATE TABLE IF NOT EXISTS public.rate_limit_buckets (
    bucket_key TEXT PRIMARY KEY,
    window_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    request_count INTEGER NOT NULL DEFAULT 1
);

-- 2f. Instagram Tester Onboarding Requests Queue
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

-- 2g. Immutable Admin Audit Logs (service_role only)
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    target_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    target_request_id UUID REFERENCES public.instagram_tester_requests(id) ON DELETE SET NULL,
    target_report_id UUID,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2g-2. User Bug Reports & Feature Requests
CREATE TABLE IF NOT EXISTS public.error_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    report_type TEXT NOT NULL DEFAULT 'bug'::text,
    task_id UUID REFERENCES public.publish_tasks(id) ON DELETE SET NULL,
    platform TEXT,
    channel_name TEXT,
    route TEXT,
    error_code TEXT,
    title TEXT NOT NULL,
    error_summary TEXT,
    user_note TEXT NOT NULL DEFAULT ''::text,
    diagnostic_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'open'::text,
    admin_note TEXT,
    resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT error_reports_type_check
        CHECK (report_type = ANY (ARRAY['bug'::text, 'feature'::text])),
    CONSTRAINT error_reports_platform_check
        CHECK (platform IS NULL OR platform = ANY (ARRAY['youtube'::text, 'facebook'::text, 'instagram'::text])),
    CONSTRAINT error_reports_status_check
        CHECK (status = ANY (ARRAY['open'::text, 'investigating'::text, 'planned'::text, 'resolved'::text])),
    CONSTRAINT error_reports_diagnostic_object_check
        CHECK (jsonb_typeof(diagnostic_payload) = 'object')
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'admin_audit_logs_target_report_id_fkey'
    ) THEN
        ALTER TABLE public.admin_audit_logs
            ADD CONSTRAINT admin_audit_logs_target_report_id_fkey
            FOREIGN KEY (target_report_id) REFERENCES public.error_reports(id) ON DELETE SET NULL;
    END IF;
END $$;

-- 2h. Performance, Approval Queue & Scheduler Indexes
CREATE INDEX IF NOT EXISTS idx_profiles_approval_queue
    ON public.profiles USING btree (approval_status, email_confirmed_at, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ig_tester_requests_active_unique
    ON public.instagram_tester_requests USING btree (user_id, instagram_username)
    WHERE (status = ANY (ARRAY['pending_admin'::text, 'invite_sent'::text]));

CREATE INDEX IF NOT EXISTS idx_ig_tester_requests_admin_queue
    ON public.instagram_tester_requests USING btree (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ig_tester_requests_user_id
    ON public.instagram_tester_requests USING btree (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at
    ON public.admin_audit_logs USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_social_accounts_user_platform
    ON public.social_accounts USING btree (user_id, platform);

CREATE INDEX IF NOT EXISTS idx_video_drafts_user_id
    ON public.video_drafts USING btree (user_id);

CREATE INDEX IF NOT EXISTS idx_video_drafts_user_type_updated
    ON public.video_drafts USING btree (user_id, draft_type, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_video_drafts_user_batch_id
    ON public.video_drafts USING btree (user_id, batch_id)
    WHERE (batch_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_publish_tasks_user_status
    ON public.publish_tasks USING btree (user_id, status);

CREATE INDEX IF NOT EXISTS idx_publish_tasks_account_id
    ON public.publish_tasks USING btree (social_account_id);

CREATE INDEX IF NOT EXISTS idx_publish_tasks_scheduled_due
    ON public.publish_tasks USING btree (status, scheduled_publish_at, next_retry_at)
    WHERE (status = ANY (ARRAY['scheduled'::text, 'processing'::text]));

CREATE INDEX IF NOT EXISTS idx_publish_tasks_failed_created
    ON public.publish_tasks USING btree (status, created_at DESC)
    WHERE (status = 'failed'::text);

CREATE INDEX IF NOT EXISTS idx_error_reports_user_created
    ON public.error_reports USING btree (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_error_reports_admin_triage
    ON public.error_reports USING btree (status, report_type, created_at DESC);

-- ------------------------------------------------------------------------------
-- 3. Trigger Functions & Triggers
-- ------------------------------------------------------------------------------

-- 3a. Sync auth.users -> public.profiles on signup/profile update
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_consent_at TIMESTAMPTZ := NULL;
    v_consent_version TEXT := NULL;
BEGIN
    IF (NEW.raw_user_meta_data->>'dpdp_consent_at') ~ '^\d{4}-\d{2}-\d{2}T' THEN
        v_consent_at := (NEW.raw_user_meta_data->>'dpdp_consent_at')::timestamptz;
    END IF;
    v_consent_version := NULLIF(NEW.raw_user_meta_data->>'dpdp_consent_version', '');

    INSERT INTO public.profiles (
        id,
        email,
        full_name,
        avatar_url,
        email_confirmed_at,
        dpdp_consent_at,
        dpdp_consent_version
    )
    VALUES (
        NEW.id,
        NEW.email,
        NEW.raw_user_meta_data->>'full_name',
        NEW.raw_user_meta_data->>'avatar_url',
        NEW.email_confirmed_at,
        v_consent_at,
        v_consent_version
    )
    ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        full_name = COALESCE(EXCLUDED.full_name, public.profiles.full_name),
        avatar_url = COALESCE(EXCLUDED.avatar_url, public.profiles.avatar_url),
        email_confirmed_at = COALESCE(EXCLUDED.email_confirmed_at, public.profiles.email_confirmed_at),
        dpdp_consent_at = COALESCE(public.profiles.dpdp_consent_at, EXCLUDED.dpdp_consent_at),
        dpdp_consent_version = COALESCE(public.profiles.dpdp_consent_version, EXCLUDED.dpdp_consent_version),
        updated_at = NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT OR UPDATE ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 3b. Enforce tenant ownership & URL/path safety on publish_tasks writes
CREATE OR REPLACE FUNCTION public.enforce_publish_task_tenant_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_host TEXT;
    v_role TEXT := COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), auth.role());
BEGIN
    IF NEW.social_account_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.social_accounts sa
            WHERE sa.id = NEW.social_account_id
              AND sa.user_id = NEW.user_id
        ) THEN
            RAISE EXCEPTION 'social_account_id does not belong to user_id';
        END IF;
    END IF;

    IF NEW.draft_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.video_drafts vd
            WHERE vd.id = NEW.draft_id
              AND vd.user_id = NEW.user_id
        ) THEN
            RAISE EXCEPTION 'draft_id does not belong to user_id';
        END IF;
    END IF;

    IF NEW.storage_path IS NOT NULL THEN
        IF NEW.storage_path LIKE '%..%'
           OR NEW.storage_path LIKE '%\\%'
           OR NEW.storage_path NOT LIKE (NEW.user_id::text || '/%')
           OR NEW.storage_path !~ ('^' || NEW.user_id::text || '/[a-zA-Z0-9_-]+/[a-zA-Z0-9._-]+$') THEN
            RAISE EXCEPTION 'storage_path must be strictly scoped to user_id';
        END IF;
    END IF;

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

    IF NEW.platform_video_url IS NOT NULL AND NEW.platform_video_url <> '' THEN
        IF NEW.platform_video_url !~* '^https?://' THEN
            RAISE EXCEPTION 'platform_video_url must use http:// or https://';
        END IF;
    END IF;

    IF COALESCE(v_role, '') <> 'service_role' THEN
        IF TG_OP = 'UPDATE' THEN
            IF OLD.status = 'cancelled' AND NEW.status IS DISTINCT FROM OLD.status THEN
                RAISE EXCEPTION 'Terminal publish tasks cannot transition to %', NEW.status;
            END IF;

            IF OLD.status = 'published' AND NEW.status IS DISTINCT FROM OLD.status THEN
                IF NOT (
                    NEW.status = 'cancelled'
                    AND OLD.scheduled_publish_at IS NOT NULL
                    AND OLD.scheduled_publish_at > NOW()
                ) THEN
                    RAISE EXCEPTION 'Terminal publish tasks cannot transition to %', NEW.status;
                END IF;
            END IF;

            IF OLD.status = 'failed' AND NEW.status IN ('pending', 'scheduled', 'uploading', 'processing') THEN
                IF NEW.status <> 'scheduled' THEN
                    RAISE EXCEPTION 'Failed tasks can only be re-queued as scheduled';
                END IF;
                IF COALESCE(OLD.retry_count, 0) >= 10 THEN
                    RAISE EXCEPTION 'Maximum retry limit reached for this task';
                END IF;
                IF COALESCE(NEW.retry_count, 0) <> COALESCE(OLD.retry_count, 0) + 1 THEN
                    RAISE EXCEPTION 'Retrying a failed task must increment retry_count';
                END IF;
            ELSIF COALESCE(NEW.retry_count, 0) < COALESCE(OLD.retry_count, 0) THEN
                RAISE EXCEPTION 'retry_count cannot be decremented';
            END IF;
        END IF;

        IF NEW.status = 'scheduled'
           AND NEW.scheduled_publish_at IS NOT NULL
           AND (
               TG_OP = 'INSERT'
               OR OLD.status IS DISTINCT FROM 'scheduled'
               OR NEW.scheduled_publish_at IS DISTINCT FROM OLD.scheduled_publish_at
           )
           AND NEW.scheduled_publish_at < NOW() - INTERVAL '1 minute' THEN
            RAISE EXCEPTION 'scheduled_publish_at cannot be set in the past';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_publish_tasks_tenant_integrity ON public.publish_tasks;
CREATE TRIGGER trg_publish_tasks_tenant_integrity
    BEFORE INSERT OR UPDATE ON public.publish_tasks
    FOR EACH ROW EXECUTE FUNCTION public.enforce_publish_task_tenant_integrity();

-- 3c. Enforce task_id ownership on error_reports writes
CREATE OR REPLACE FUNCTION public.enforce_error_report_tenant_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.task_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.publish_tasks pt
            WHERE pt.id = NEW.task_id
              AND pt.user_id = NEW.user_id
        ) THEN
            RAISE EXCEPTION 'task_id does not belong to user_id';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_error_reports_tenant_integrity ON public.error_reports;
CREATE TRIGGER trg_error_reports_tenant_integrity
    BEFORE INSERT OR UPDATE ON public.error_reports
    FOR EACH ROW EXECUTE FUNCTION public.enforce_error_report_tenant_integrity();

-- ------------------------------------------------------------------------------
-- 4. Service-Role RPC Functions (Rate Limiting & Instagram Worker Queue)
-- ------------------------------------------------------------------------------

-- 4a-pre. User Approval & Date-Window Access Helpers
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

CREATE OR REPLACE FUNCTION public.current_user_access_allowed()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
    SELECT auth.uid() IS NOT NULL
       AND EXISTS (
           SELECT 1
           FROM public.profiles p
           WHERE p.id = auth.uid()
             AND p.email_confirmed_at IS NOT NULL
             AND p.approval_status = 'approved'::text
             AND (p.access_starts_at IS NULL OR NOW() >= p.access_starts_at)
             AND (p.access_expires_at IS NULL OR NOW() <= p.access_expires_at)
       );
$$;

-- 4a. Atomic Fixed-Window Rate Limit Check
CREATE OR REPLACE FUNCTION public.check_rate_limit(
    p_bucket_key TEXT,
    p_max_requests INTEGER,
    p_window_seconds INTEGER
)
RETURNS TABLE (
    allowed BOOLEAN,
    remaining INTEGER,
    reset_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := NOW();
    v_window INTERVAL := make_interval(secs => GREATEST(1, p_window_seconds));
    v_count INTEGER;
    v_start TIMESTAMPTZ;
BEGIN
    INSERT INTO public.rate_limit_buckets AS b (bucket_key, window_start, request_count)
    VALUES (p_bucket_key, v_now, 1)
    ON CONFLICT (bucket_key) DO UPDATE
    SET request_count = CASE
            WHEN b.window_start + v_window <= v_now THEN 1
            ELSE b.request_count + 1
        END,
        window_start = CASE
            WHEN b.window_start + v_window <= v_now THEN v_now
            ELSE b.window_start
        END
    RETURNING request_count, window_start INTO v_count, v_start;

    RETURN QUERY SELECT
        (v_count <= p_max_requests) AS allowed,
        GREATEST(0, p_max_requests - v_count) AS remaining,
        (v_start + v_window) AS reset_at;
END;
$$;

-- 4b. Atomic Claim for Due Scheduled Instagram Initiations (FOR UPDATE SKIP LOCKED)
DROP FUNCTION IF EXISTS public.claim_due_instagram_initiate_tasks(INTEGER);
CREATE OR REPLACE FUNCTION public.claim_due_instagram_initiate_tasks(p_limit INTEGER DEFAULT 5)
RETURNS TABLE (
    id UUID,
    user_id UUID,
    draft_id UUID,
    social_account_id UUID,
    storage_path TEXT,
    hosted_video_url TEXT,
    caption TEXT,
    scheduled_publish_at TIMESTAMPTZ,
    retry_count INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    RETURN QUERY
    WITH ranked AS (
        SELECT
            pt.id,
            pt.scheduled_publish_at,
            ROW_NUMBER() OVER (
                PARTITION BY pt.user_id
                ORDER BY pt.scheduled_publish_at ASC
            ) AS tenant_rank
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
          AND (pt.next_retry_at IS NULL OR pt.next_retry_at <= NOW())
    ),
    due AS (
        SELECT pt.id
        FROM ranked r
        INNER JOIN public.publish_tasks pt
            ON pt.id = r.id
        WHERE pt.status = 'scheduled'
          AND pt.container_id IS NULL
        ORDER BY r.tenant_rank ASC, r.scheduled_publish_at ASC
        LIMIT GREATEST(1, COALESCE(p_limit, 5))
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
        pt.scheduled_publish_at,
        pt.retry_count;
END;
$$;

-- 4c. Atomic Claim for Instagram Containers Ready for Status Check / Publish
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

-- 4d. pg_cron -> pg_net Webhook Dispatcher for Instagram Scheduled Publishing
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
          AND (pt.next_retry_at IS NULL OR pt.next_retry_at <= NOW())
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

-- 4e. pg_cron -> pg_net Webhook Dispatcher for Orphan Storage Cleanup
CREATE OR REPLACE FUNCTION public.dispatch_storage_cleanup_job()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_secret TEXT;
    v_base_url TEXT;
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

    PERFORM net.http_post(
        url := RTRIM(v_base_url, '/') || '/api/workers/storage/cleanup',
        headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || v_secret
        ),
        body := '{}'::jsonb
    );
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. Row Level Security, Table/Column Grants & Function Privileges
-- ------------------------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.video_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.publish_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limit_buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instagram_tester_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.error_reports ENABLE ROW LEVEL SECURITY;

-- 5a. Table & Column Privileges (Secret & admin/approval columns excluded from anon/authenticated)
REVOKE ALL ON TABLE public.rate_limit_buckets FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.admin_audit_logs FROM PUBLIC, anon, authenticated;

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
    dpdp_consent_at,
    dpdp_consent_version,
    created_at,
    updated_at
) ON TABLE public.profiles TO authenticated;
GRANT UPDATE (
    full_name,
    avatar_url,
    updated_at
) ON TABLE public.profiles TO authenticated;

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

REVOKE ALL ON TABLE public.video_drafts FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.publish_tasks FROM PUBLIC, anon;

REVOKE ALL ON TABLE public.error_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT (
    id,
    user_id,
    report_type,
    task_id,
    platform,
    channel_name,
    route,
    error_code,
    title,
    error_summary,
    user_note,
    diagnostic_payload,
    status,
    admin_note,
    resolved_at,
    created_at,
    updated_at
) ON TABLE public.error_reports TO authenticated;
GRANT INSERT (
    user_id,
    report_type,
    task_id,
    platform,
    channel_name,
    route,
    error_code,
    title,
    error_summary,
    user_note,
    diagnostic_payload
) ON TABLE public.error_reports TO authenticated;

-- 5b. RLS Policies (strictly scoped to authenticated owner)
DROP POLICY IF EXISTS "Users can view their own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
CREATE POLICY "Users can view their own profile"
    ON public.profiles FOR SELECT TO authenticated
    USING (auth.uid() = id);
CREATE POLICY "Users can update their own profile"
    ON public.profiles FOR UPDATE TO authenticated
    USING (auth.uid() = id)
    WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can view their own social accounts" ON public.social_accounts;
DROP POLICY IF EXISTS "Users can insert their own social accounts" ON public.social_accounts;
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

DROP POLICY IF EXISTS "Users can view own error reports" ON public.error_reports;
CREATE POLICY "Users can view own error reports"
    ON public.error_reports FOR SELECT TO authenticated
    USING (auth.uid() = user_id AND public.current_user_access_allowed());

DROP POLICY IF EXISTS "Users can submit own error reports" ON public.error_reports;
CREATE POLICY "Users can submit own error reports"
    ON public.error_reports FOR INSERT TO authenticated
    WITH CHECK (
        auth.uid() = user_id
        AND status = 'open'::text
        AND public.current_user_access_allowed()
    );

-- 5c. Function Execution Privileges
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_publish_task_tenant_integrity() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_error_report_tenant_integrity() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'rls_auto_enable'
    ) THEN
        EXECUTE 'REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated';
    END IF;
END $$;

REVOKE ALL ON FUNCTION public.is_user_access_allowed(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_user_access_allowed(UUID) TO service_role;

REVOKE ALL ON FUNCTION public.current_user_access_allowed() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_access_allowed() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.check_rate_limit(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(TEXT, INTEGER, INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.claim_due_instagram_initiate_tasks(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_instagram_initiate_tasks(INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.claim_due_instagram_publish_tasks(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_instagram_publish_tasks(INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.dispatch_due_instagram_jobs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_due_instagram_jobs() TO service_role;

REVOKE ALL ON FUNCTION public.dispatch_storage_cleanup_job() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_storage_cleanup_job() TO service_role;

-- ------------------------------------------------------------------------------
-- 6. Private Storage Bucket (`scheduled-videos`) & Object Policies
-- ------------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'scheduled-videos',
    'scheduled-videos',
    false,
    1073741824, -- 1 GB max object ceiling (Supabase Free plan uploads <= 50 MB)
    ARRAY['video/mp4', 'video/quicktime', 'video/webm']
)
ON CONFLICT (id) DO UPDATE SET
    public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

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
-- 7. Background pg_cron Schedules
-- ------------------------------------------------------------------------------

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'social-hub-instagram-dispatcher') THEN
        PERFORM cron.unschedule('social-hub-instagram-dispatcher');
    END IF;
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'social-hub-storage-cleanup') THEN
        PERFORM cron.unschedule('social-hub-storage-cleanup');
    END IF;
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'social_hub_rate_limit_gc') THEN
        PERFORM cron.unschedule('social_hub_rate_limit_gc');
    END IF;
END $$;

SELECT cron.schedule(
    'social-hub-instagram-dispatcher',
    '* * * * *',
    $$SELECT public.dispatch_due_instagram_jobs();$$
);

SELECT cron.schedule(
    'social-hub-storage-cleanup',
    '30 3 * * *',
    $$SELECT public.dispatch_storage_cleanup_job();$$
);

SELECT cron.schedule(
    'social_hub_rate_limit_gc',
    '15 * * * *',
    $$DELETE FROM public.rate_limit_buckets WHERE window_start < NOW() - INTERVAL '1 day';$$
);

-- ------------------------------------------------------------------------------
-- 7b. MCP API Tokens (SHA-256 hashed only) & Audit Logs (Phase 22)
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.mcp_api_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    token_prefix TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    scopes TEXT[] NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    last_used_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT mcp_api_tokens_name_length_check
        CHECK (char_length(btrim(name)) BETWEEN 2 AND 60),
    CONSTRAINT mcp_api_tokens_prefix_length_check
        CHECK (char_length(token_prefix) BETWEEN 7 AND 20),
    CONSTRAINT mcp_api_tokens_hash_format_check
        CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT mcp_api_tokens_scopes_non_empty_check
        CHECK (
            coalesce(array_length(scopes, 1), 0) >= 1
            AND scopes <@ ARRAY['mcp:read', 'mcp:ai', 'mcp:write', 'mcp:publish', 'mcp:delete']::text[]
        )
);

CREATE INDEX IF NOT EXISTS idx_mcp_api_tokens_user_active
    ON public.mcp_api_tokens USING btree (user_id, created_at DESC)
    WHERE (revoked_at IS NULL);

CREATE INDEX IF NOT EXISTS idx_mcp_api_tokens_expires_at
    ON public.mcp_api_tokens USING btree (expires_at)
    WHERE (revoked_at IS NULL);

ALTER TABLE public.mcp_api_tokens ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.mcp_api_tokens FROM PUBLIC, anon, authenticated;
GRANT SELECT (
    id,
    user_id,
    name,
    token_prefix,
    scopes,
    expires_at,
    last_used_at,
    revoked_at,
    created_at,
    updated_at
) ON TABLE public.mcp_api_tokens TO authenticated;

DROP POLICY IF EXISTS "Users can view own MCP tokens" ON public.mcp_api_tokens;
CREATE POLICY "Users can view own MCP tokens"
    ON public.mcp_api_tokens FOR SELECT TO authenticated
    USING ((auth.uid() = user_id) AND public.current_user_access_allowed());

CREATE TABLE IF NOT EXISTS public.mcp_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    token_id UUID REFERENCES public.mcp_api_tokens(id) ON DELETE SET NULL,
    event_type TEXT NOT NULL,
    tool_name TEXT,
    target_id TEXT,
    outcome TEXT NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT mcp_audit_logs_event_type_check
        CHECK (event_type = ANY (ARRAY[
            'token_created'::text,
            'token_revoked'::text,
            'auth_denied'::text,
            'scope_denied'::text,
            'tool_call'::text,
            'tool_error'::text
        ])),
    CONSTRAINT mcp_audit_logs_outcome_check
        CHECK (outcome = ANY (ARRAY['ok'::text, 'denied'::text, 'error'::text])),
    CONSTRAINT mcp_audit_logs_details_object_check
        CHECK (jsonb_typeof(details) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_mcp_audit_logs_user_created
    ON public.mcp_audit_logs USING btree (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mcp_audit_logs_created_at
    ON public.mcp_audit_logs USING btree (created_at DESC);

ALTER TABLE public.mcp_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mcp_audit_logs FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.verify_mcp_api_token(p_token_hash TEXT)
RETURNS TABLE (
    token_id UUID,
    user_id UUID,
    token_prefix TEXT,
    scopes TEXT[],
    expires_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_row public.mcp_api_tokens%ROWTYPE;
BEGIN
    IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
        RETURN;
    END IF;

    SELECT * INTO v_row
    FROM public.mcp_api_tokens t
    WHERE t.token_hash = p_token_hash
      AND t.revoked_at IS NULL
      AND t.expires_at > NOW()
      AND public.is_user_access_allowed(t.user_id)
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    IF v_row.last_used_at IS NULL OR v_row.last_used_at < NOW() - INTERVAL '60 seconds' THEN
        UPDATE public.mcp_api_tokens
        SET last_used_at = NOW(),
            updated_at = NOW()
        WHERE id = v_row.id;
    END IF;

    RETURN QUERY SELECT
        v_row.id,
        v_row.user_id,
        v_row.token_prefix,
        v_row.scopes,
        v_row.expires_at;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_mcp_api_token(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_mcp_api_token(TEXT) TO service_role;

CREATE TABLE IF NOT EXISTS public.mcp_oauth_clients (
    client_id TEXT PRIMARY KEY CHECK (client_id ~ '^sh_client_[A-Za-z0-9_-]{24,64}$'),
    client_name TEXT NOT NULL CHECK (char_length(trim(client_name)) BETWEEN 2 AND 100),
    redirect_uris TEXT[] NOT NULL CHECK (cardinality(redirect_uris) BETWEEN 1 AND 10),
    token_endpoint_auth_method TEXT NOT NULL DEFAULT 'none' CHECK (token_endpoint_auth_method = 'none'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '365 days')
);

CREATE INDEX IF NOT EXISTS mcp_oauth_clients_expires_idx
    ON public.mcp_oauth_clients USING btree (expires_at);

ALTER TABLE public.mcp_oauth_clients ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mcp_oauth_clients FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.mcp_oauth_clients TO service_role;

CREATE TABLE IF NOT EXISTS public.mcp_oauth_codes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code_hash TEXT NOT NULL UNIQUE CHECK (code_hash ~ '^[0-9a-f]{64}$'),
    client_id TEXT NOT NULL REFERENCES public.mcp_oauth_clients(client_id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    redirect_uri TEXT NOT NULL,
    scopes TEXT[] NOT NULL CHECK (cardinality(scopes) >= 1),
    code_challenge TEXT NOT NULL CHECK (code_challenge ~ '^[A-Za-z0-9_-]{43,128}$'),
    code_challenge_method TEXT NOT NULL CHECK (code_challenge_method = 'S256'),
    resource TEXT NOT NULL,
    token_expiry_days INTEGER NOT NULL DEFAULT 30 CHECK (token_expiry_days IN (7, 30, 90)),
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS mcp_oauth_codes_expires_idx
    ON public.mcp_oauth_codes USING btree (expires_at);
CREATE INDEX IF NOT EXISTS mcp_oauth_codes_user_idx
    ON public.mcp_oauth_codes USING btree (user_id);

ALTER TABLE public.mcp_oauth_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mcp_oauth_codes FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.mcp_oauth_codes TO service_role;

-- ------------------------------------------------------------------------------
-- 7c. Facebook Tester Onboarding Queue (Profile ID / URL Submission & Approval)
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.facebook_tester_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    facebook_profile_id TEXT NOT NULL,
    submitted_input TEXT NOT NULL CHECK (char_length(trim(submitted_input)) BETWEEN 1 AND 300),
    status TEXT NOT NULL DEFAULT 'pending_admin',
    admin_note TEXT CHECK (admin_note IS NULL OR char_length(admin_note) <= 300),
    invited_at TIMESTAMPTZ,
    connected_at TIMESTAMPTZ,
    reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT facebook_tester_requests_profile_id_check
        CHECK (
            facebook_profile_id ~ '^([0-9]{5,25}|[a-z0-9][a-z0-9.]{3,48}[a-z0-9])$'
            AND facebook_profile_id !~ '^[0-9]{26,}$'
            AND position('..' IN facebook_profile_id) = 0
        ),
    CONSTRAINT facebook_tester_requests_status_check
        CHECK (status IN ('pending_admin', 'invite_sent', 'connected', 'rejected'))
);

CREATE UNIQUE INDEX IF NOT EXISTS facebook_tester_requests_active_unique_idx
    ON public.facebook_tester_requests USING btree (user_id, facebook_profile_id)
    WHERE status IN ('pending_admin', 'invite_sent');

CREATE INDEX IF NOT EXISTS facebook_tester_requests_status_created_idx
    ON public.facebook_tester_requests USING btree (status, created_at DESC);

CREATE INDEX IF NOT EXISTS facebook_tester_requests_user_created_idx
    ON public.facebook_tester_requests USING btree (user_id, created_at DESC);

ALTER TABLE public.facebook_tester_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.facebook_tester_requests FROM PUBLIC, anon, authenticated;

GRANT SELECT (
    id,
    user_id,
    facebook_profile_id,
    submitted_input,
    status,
    admin_note,
    invited_at,
    connected_at,
    created_at,
    updated_at
) ON TABLE public.facebook_tester_requests TO authenticated;

GRANT INSERT (
    user_id,
    facebook_profile_id,
    submitted_input
) ON TABLE public.facebook_tester_requests TO authenticated;

GRANT DELETE ON TABLE public.facebook_tester_requests TO authenticated;
GRANT ALL ON TABLE public.facebook_tester_requests TO service_role;

DROP POLICY IF EXISTS "Users can view own facebook tester requests" ON public.facebook_tester_requests;
CREATE POLICY "Users can view own facebook tester requests"
    ON public.facebook_tester_requests FOR SELECT TO authenticated
    USING (
        auth.uid() = user_id
        AND public.current_user_access_allowed()
    );

DROP POLICY IF EXISTS "Users can submit own facebook tester requests" ON public.facebook_tester_requests;
CREATE POLICY "Users can submit own facebook tester requests"
    ON public.facebook_tester_requests FOR INSERT TO authenticated
    WITH CHECK (
        auth.uid() = user_id
        AND status = 'pending_admin'
        AND public.current_user_access_allowed()
    );

DROP POLICY IF EXISTS "Users can cancel pending facebook tester requests" ON public.facebook_tester_requests;
CREATE POLICY "Users can cancel pending facebook tester requests"
    ON public.facebook_tester_requests FOR DELETE TO authenticated
    USING (
        auth.uid() = user_id
        AND status = 'pending_admin'
        AND public.current_user_access_allowed()
    );

CREATE OR REPLACE FUNCTION public.enforce_facebook_tester_request_cap()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_active_count integer;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('fb_tester_cap:' || NEW.user_id::text));

    SELECT count(*)
    INTO v_active_count
    FROM public.facebook_tester_requests
    WHERE user_id = NEW.user_id
      AND status IN ('pending_admin', 'invite_sent');

    IF v_active_count >= 5 THEN
        RAISE EXCEPTION 'MAX_ACTIVE_FB_TESTER_REQUESTS'
            USING ERRCODE = 'check_violation',
                  DETAIL = 'Maximum 5 active Facebook tester requests allowed per user.';
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_facebook_tester_request_cap() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_facebook_tester_request_cap ON public.facebook_tester_requests;
CREATE TRIGGER trg_facebook_tester_request_cap
    BEFORE INSERT ON public.facebook_tester_requests
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_facebook_tester_request_cap();

-- ------------------------------------------------------------------------------
-- 8. Post-Install Manual Vault Secrets (Run once with your real values)
-- ------------------------------------------------------------------------------
-- SELECT vault.create_secret('YOUR_CRON_SECRET_MATCHING_ENV', 'cron_secret');
-- SELECT vault.create_secret('https://your-production-domain.com', 'app_base_url');
