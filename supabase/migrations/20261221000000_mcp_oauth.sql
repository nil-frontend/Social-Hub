-- Migration: MCP OAuth 2.1 Discovery & PKCE Tables (Phase 26)
-- Strict service_role-only storage for dynamic OAuth clients and single-use hashed authorization codes.

CREATE TABLE IF NOT EXISTS public.mcp_oauth_clients (
    client_id TEXT PRIMARY KEY CHECK (client_id ~ '^sh_client_[A-Za-z0-9_-]{24,64}$'),
    client_name TEXT NOT NULL CHECK (char_length(trim(client_name)) BETWEEN 2 AND 100),
    redirect_uris TEXT[] NOT NULL CHECK (cardinality(redirect_uris) BETWEEN 1 AND 5),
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
