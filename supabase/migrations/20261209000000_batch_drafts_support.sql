-- Add unified batch draft support to public.video_drafts so Bulk Upload
-- saves as a single restorable batch draft instead of N separate single drafts.
ALTER TABLE public.video_drafts
  ADD COLUMN IF NOT EXISTS draft_type TEXT NOT NULL DEFAULT 'single'
    CHECK (draft_type IN ('single', 'batch')),
  ADD COLUMN IF NOT EXISTS batch_payload JSONB;

CREATE INDEX IF NOT EXISTS idx_video_drafts_user_type_updated
  ON public.video_drafts(user_id, draft_type, updated_at DESC);
