-- Migration: Relax mcp_oauth_clients redirect_uris cap for RFC 7591 DCR interoperability (e.g., Gemini multi-sandbox callbacks)
ALTER TABLE public.mcp_oauth_clients
  DROP CONSTRAINT IF EXISTS mcp_oauth_clients_redirect_uris_check,
  ADD CONSTRAINT mcp_oauth_clients_redirect_uris_check
    CHECK (cardinality(redirect_uris) BETWEEN 1 AND 10);
