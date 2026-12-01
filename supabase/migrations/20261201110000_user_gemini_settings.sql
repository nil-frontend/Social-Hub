-- Store user-configured Gemini API key (AES-256-GCM encrypted) and masked preview on profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS gemini_api_key_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS gemini_api_key_hint TEXT,
  ADD COLUMN IF NOT EXISTS gemini_api_key_updated_at TIMESTAMPTZ;
