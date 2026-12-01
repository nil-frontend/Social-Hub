-- ==============================================================================
-- Social-Hub Security Hardening & Distributed Rate-Limiting Migration
-- 1. Atomic rate_limit_buckets + check_rate_limit RPC (service_role only)
-- 2. Lock down SECURITY DEFINER worker/cron RPCs (REVOKE PUBLIC + search_path + tenant match)
-- 3. Enforce publish_tasks tenant ownership trigger (social_accounts, drafts, storage_path)
-- 4. Revoke browser-role SELECT/UPDATE on encrypted credential columns
-- ==============================================================================

-- 1. Distributed Rate Limiting Store
CREATE TABLE IF NOT EXISTS public.rate_limit_buckets (
    bucket_key TEXT PRIMARY KEY,
    window_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    request_count INTEGER NOT NULL DEFAULT 1
);

ALTER TABLE public.rate_limit_buckets ENABLE ROW LEVEL SECURITY;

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

REVOKE ALL ON FUNCTION public.check_rate_limit(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(TEXT, INTEGER, INTEGER) TO service_role;

DO $$
BEGIN
    PERFORM cron.unschedule('social_hub_rate_limit_gc');
EXCEPTION
    WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
    'social_hub_rate_limit_gc',
    '15 * * * *',
    $$DELETE FROM public.rate_limit_buckets WHERE window_start < NOW() - INTERVAL '1 day';$$
);

-- 2. Harden handle_new_user search_path
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    INSERT INTO public.profiles (id, email, full_name, avatar_url)
    VALUES (
        NEW.id,
        NEW.email,
        NEW.raw_user_meta_data->>'full_name',
        NEW.raw_user_meta_data->>'avatar_url'
    )
    ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        full_name = COALESCE(EXCLUDED.full_name, public.profiles.full_name),
        avatar_url = COALESCE(EXCLUDED.avatar_url, public.profiles.avatar_url),
        updated_at = NOW();
    RETURN NEW;
END;
$$;

-- 3. Lock down Scheduler / Cron SECURITY DEFINER RPCs and enforce tenant integrity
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

REVOKE ALL ON FUNCTION public.claim_due_instagram_initiate_tasks(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_instagram_initiate_tasks(INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.claim_due_instagram_publish_tasks(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_instagram_publish_tasks(INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.dispatch_due_instagram_jobs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_due_instagram_jobs() TO service_role;

REVOKE ALL ON FUNCTION public.dispatch_storage_cleanup_job() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_storage_cleanup_job() TO service_role;

-- 4. Publish Tasks Cross-Tenant Integrity Trigger
CREATE OR REPLACE FUNCTION public.enforce_publish_task_tenant_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM public.social_accounts sa
        WHERE sa.id = NEW.social_account_id
          AND sa.user_id = NEW.user_id
    ) THEN
        RAISE EXCEPTION 'Forbidden: social_account_id does not belong to user';
    END IF;

    IF NEW.draft_id IS NOT NULL AND NOT EXISTS (
        SELECT 1
        FROM public.video_drafts vd
        WHERE vd.id = NEW.draft_id
          AND vd.user_id = NEW.user_id
    ) THEN
        RAISE EXCEPTION 'Forbidden: draft_id does not belong to user';
    END IF;

    IF NEW.storage_path IS NOT NULL THEN
        IF NEW.storage_path LIKE '%..%'
           OR NEW.storage_path LIKE '%\\%'
           OR NEW.storage_path NOT LIKE NEW.user_id::text || '/%' THEN
            RAISE EXCEPTION 'Forbidden: invalid storage_path for user';
        END IF;
    END IF;

    IF NEW.hosted_video_url IS NOT NULL AND NEW.hosted_video_url !~ '^https://' THEN
        RAISE EXCEPTION 'Invalid hosted_video_url: must use https://';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_publish_tasks_tenant_integrity ON public.publish_tasks;
CREATE TRIGGER trg_publish_tasks_tenant_integrity
    BEFORE INSERT OR UPDATE ON public.publish_tasks
    FOR EACH ROW EXECUTE FUNCTION public.enforce_publish_task_tenant_integrity();

-- 5. Revoke direct browser-role access to encrypted secret columns
REVOKE SELECT (gemini_api_key_encrypted), UPDATE (gemini_api_key_encrypted)
    ON public.profiles FROM anon, authenticated;

REVOKE SELECT (encrypted_access_token, encrypted_refresh_token),
       UPDATE (encrypted_access_token, encrypted_refresh_token),
       INSERT (encrypted_access_token, encrypted_refresh_token)
    ON public.social_accounts FROM anon, authenticated;
