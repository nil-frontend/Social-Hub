-- ==============================================================================
-- Social-Hub V3 Phase 12: Instagram Background Scheduler & Storage Queue
-- Enables pg_cron + pg_net, private Storage bucket, atomic job claim RPCs,
-- and Vault-authenticated cron dispatchers to Next.js Worker API routes.
-- ==============================================================================

-- 1. Enable required scheduling & async HTTP extensions
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- 2. Extend publish_tasks status constraint & add scheduler columns
ALTER TABLE public.publish_tasks
    DROP CONSTRAINT IF EXISTS publish_tasks_status_check;

ALTER TABLE public.publish_tasks
    ADD CONSTRAINT publish_tasks_status_check
    CHECK (status IN ('pending', 'scheduled', 'uploading', 'processing', 'published', 'failed', 'cancelled'));

ALTER TABLE public.publish_tasks
    ADD COLUMN IF NOT EXISTS storage_path TEXT,
    ADD COLUMN IF NOT EXISTS container_id TEXT,
    ADD COLUMN IF NOT EXISTS scheduled_publish_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS retry_count INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS caption TEXT;

CREATE INDEX IF NOT EXISTS idx_publish_tasks_scheduled_due
    ON public.publish_tasks (status, scheduled_publish_at, next_retry_at)
    WHERE status IN ('scheduled', 'processing');

-- 3. Private Supabase Storage bucket for queued scheduled Reels/videos
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'scheduled-videos',
    'scheduled-videos',
    false,
    1073741824, -- 1 GB
    ARRAY['video/mp4', 'video/quicktime', 'video/webm']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Users can upload own scheduled videos" ON storage.objects;
CREATE POLICY "Users can upload own scheduled videos"
    ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'scheduled-videos'
        AND (storage.foldername(name))[1] = auth.uid()::text
    );

DROP POLICY IF EXISTS "Users can read own scheduled videos" ON storage.objects;
CREATE POLICY "Users can read own scheduled videos"
    ON storage.objects FOR SELECT TO authenticated
    USING (
        bucket_id = 'scheduled-videos'
        AND (storage.foldername(name))[1] = auth.uid()::text
    );

DROP POLICY IF EXISTS "Users can delete own scheduled videos" ON storage.objects;
CREATE POLICY "Users can delete own scheduled videos"
    ON storage.objects FOR DELETE TO authenticated
    USING (
        bucket_id = 'scheduled-videos'
        AND (storage.foldername(name))[1] = auth.uid()::text
    );

-- 4. Atomic claim RPCs (prevents duplicate execution across cron ticks)
CREATE OR REPLACE FUNCTION public.claim_due_instagram_initiate_tasks(p_limit INTEGER DEFAULT 5)
RETURNS TABLE (
    id UUID,
    user_id UUID,
    draft_id UUID,
    social_account_id UUID,
    storage_path TEXT,
    caption TEXT,
    scheduled_publish_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
    RETURN QUERY
    WITH due AS (
        SELECT pt.id
        FROM public.publish_tasks pt
        INNER JOIN public.social_accounts sa ON sa.id = pt.social_account_id
        WHERE sa.platform = 'instagram'
          AND sa.is_active = TRUE
          AND pt.status = 'scheduled'
          AND pt.storage_path IS NOT NULL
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
AS $$
BEGIN
    RETURN QUERY
    WITH due AS (
        SELECT pt.id
        FROM public.publish_tasks pt
        INNER JOIN public.social_accounts sa ON sa.id = pt.social_account_id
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

-- 5. Cron Dispatcher Functions (reads cron_secret & app_base_url from Supabase Vault)
CREATE OR REPLACE FUNCTION public.dispatch_due_instagram_jobs()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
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
        INNER JOIN public.social_accounts sa ON sa.id = pt.social_account_id
        WHERE sa.platform = 'instagram'
          AND sa.is_active = TRUE
          AND pt.status = 'scheduled'
          AND pt.storage_path IS NOT NULL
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
        INNER JOIN public.social_accounts sa ON sa.id = pt.social_account_id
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

-- 6. Schedule pg_cron jobs safely (unschedule first if re-running)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'social-hub-instagram-dispatcher') THEN
        PERFORM cron.unschedule('social-hub-instagram-dispatcher');
    END IF;

    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'social-hub-storage-cleanup') THEN
        PERFORM cron.unschedule('social-hub-storage-cleanup');
    END IF;
END;
$$;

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
