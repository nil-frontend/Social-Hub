-- Phase 22-01: Hardened MCP API Tokens (SHA-256 hashed only) & Audit Logs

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

-- Immutable MCP Audit Logs (service_role only)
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

-- Atomic token verification RPC (service_role only)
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
