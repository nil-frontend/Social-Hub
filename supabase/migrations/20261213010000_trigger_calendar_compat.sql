-- ==============================================================================
-- Migration: 20261213010000_trigger_calendar_compat.sql
-- Purpose:
--   Allow cancelling legacy future-scheduled (`published` with future
--   `scheduled_publish_at > NOW()`) YouTube/Facebook tasks -> `'cancelled'`
--   in `enforce_publish_task_tenant_integrity()`, while blocking all other
--   transitions out of terminal `'published'` / `'cancelled'` states.
-- ==============================================================================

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
