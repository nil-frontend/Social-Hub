-- Migration: Facebook Tester Profile ID Submission & Admin Approval Queue
-- Mirrors public.instagram_tester_requests with strict RLS and column-level least privilege.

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

-- Excludes admin UUID `reviewed_by` from client reads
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

-- Omits `status` on INSERT so clients cannot self-approve; defaults strictly to 'pending_admin'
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
