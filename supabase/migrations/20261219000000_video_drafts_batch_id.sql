-- Add nullable batch_id to group video_drafts dispatched together in a Bulk Upload job.
-- Existing rows remain NULL and are grouped safely by channel set + sequential created_at proximity.

ALTER TABLE public.video_drafts
  ADD COLUMN IF NOT EXISTS batch_id UUID NULL;

CREATE INDEX IF NOT EXISTS idx_video_drafts_user_batch_id
  ON public.video_drafts (user_id, batch_id)
  WHERE batch_id IS NOT NULL;
