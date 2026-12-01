-- Support direct HTTPS Hosted Video URLs for scheduled Instagram Reels > 50 MB
ALTER TABLE public.publish_tasks
  ADD COLUMN IF NOT EXISTS hosted_video_url TEXT;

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
          AND (pt.storage_path IS NOT NULL OR pt.hosted_video_url IS NOT NULL)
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
          AND (pt.storage_path IS NOT NULL OR pt.hosted_video_url IS NOT NULL)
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
