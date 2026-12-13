-- ==============================================================================
-- Migration: 20261213000000_security_audit_hardening.sql
-- Purpose:
--   1. Persist DPDP Act consent proof (`dpdp_consent_at`, `dpdp_consent_version`)
--      on `public.profiles`, backfill from `auth.users` metadata where present,
--      grant read-only client SELECT, and sync in `handle_new_user()`.
--   2. Harden `enforce_publish_task_tenant_integrity()` trigger against
--      authenticated-client reopening of terminal/max-retried/backdated tasks.
--   3. Add per-tenant round-robin fairness to `claim_due_instagram_initiate_tasks()`
--      while preserving `FOR UPDATE OF pt SKIP LOCKED`.
-- ==============================================================================

-- 1. DPDP Consent Columns on public.profiles
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS dpdp_consent_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS dpdp_consent_version TEXT;

GRANT SELECT (
    dpdp_consent_at,
    dpdp_consent_version
) ON TABLE public.profiles TO authenticated;

-- Conservative backfill strictly from auth.users metadata when valid ISO-8601 exists
UPDATE public.profiles p
SET
    dpdp_consent_at = COALESCE(
        p.dpdp_consent_at,
        CASE
            WHEN (u.raw_user_meta_data->>'dpdp_consent_at') ~ '^\d{4}-\d{2}-\d{2}T'
            THEN (u.raw_user_meta_data->>'dpdp_consent_at')::timestamptz
            ELSE NULL
        END
    ),
    dpdp_consent_version = COALESCE(
        p.dpdp_consent_version,
        NULLIF(u.raw_user_meta_data->>'dpdp_consent_version', '')
    )
FROM auth.users u
WHERE u.id = p.id
  AND (p.dpdp_consent_at IS NULL OR p.dpdp_consent_version IS NULL)
  AND (
      u.raw_user_meta_data ? 'dpdp_consent_at'
      OR u.raw_user_meta_data ? 'dpdp_consent_version'
  );

-- Update auth.users -> public.profiles sync trigger to capture DPDP consent metadata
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

-- 2. Harden publish_tasks trigger against terminal reopening, retry resets & backdated schedules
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

    -- Client-side lifecycle & retry guards (background workers execute under service_role)
    IF COALESCE(v_role, '') <> 'service_role' THEN
        IF TG_OP = 'UPDATE' THEN
            IF OLD.status IN ('published', 'cancelled') AND NEW.status IS DISTINCT FROM OLD.status THEN
                RAISE EXCEPTION 'Terminal publish tasks cannot transition to %', NEW.status;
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

-- 3. Multi-Tenant Fair Claiming for Scheduled Instagram Initiations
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
        pt.scheduled_publish_at;
END;
$$;
