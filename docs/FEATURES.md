# Features & Specifications

---

## 1. Multi-Channel Connection & Management (`/channels`)
- **Separate OAuth Flows:** Dedicated Connect flows for **YouTube** (`/api/auth/youtube/connect`), **Facebook Pages** (`/api/auth/facebook/connect`), and **Instagram Professional** (`/api/auth/instagram/connect`, pre-guided via `InstagramPreConnectModal`), plus legacy unified `/api/auth/meta/connect`.
- **8-Tier Instagram Account Discovery (`fetchInstagramAccountsOnly`):** Supports Unified Business Login SUAT (`/me/assigned_instagram_accounts`), `client_business_id`, `/debug_token` `granular_scopes.target_ids`, `graph.instagram.com/v21.0/me`, Page-linked accounts (`/me/accounts`), `/me`, `/me/businesses`, and optional env `INSTAGRAM_ACCOUNT_ID`.
- **Channel Lifecycle Controls:** Creators can pause/activate accounts (`toggleChannelActive`), disconnect channels (`disconnectChannel`), and automatically receive inactive warnings when Meta returns error `190` or Google returns `invalid_grant`.

---

## 2. Single Video Distribution Studio (`/upload` → Single Tab)
- **Browser Video Preflight (`video-preflight.ts`):** Uses an off-screen `<video>` element (`3s` timeout) to extract duration, resolution, aspect ratio, file size (`1 GB` max), and MIME type (`mp4`, `mov`, `webm` recommended), flagging platform rules (e.g., YouTube Shorts duration/aspect tips, Instagram `> 50 MB` Supabase Free cap warning).
- **Platform Metadata Transformation (`metadata-transformer.ts`):**
  - **YouTube:** Appends `#shorts` automatically when video duration `<= 60s` (within 100-char title limit), trims description `<= 5000` chars, and enforces YouTube's `< 480`-char combined tag byte/character budget.
  - **Facebook:** Appends up to 5 hashtags and enforces title `<= 255` chars.
  - **Instagram:** Combines title + body + up to 15 formatted hashtags inside Instagram's `2,200`-character caption limit.
- **Custom Thumbnail Picker:** Supports image upload (`<= 2 MB`, JPG/PNG/WebP) applied via YouTube `thumbnails.set` API immediately after resumable completion.
- **Schedule Bounds (`schedule-bounds.ts`):** Dynamically sets HTML `datetime-local` `min` (`+11 min` when Facebook is selected, `+5 min` otherwise) and `max` (`+30 days - 5 min` when Facebook is selected).
- **Hosted Video URL (> 50 MB Instagram Fallback):**
  - Normalizes Google Drive share URLs (`/file/d/<id>/view` or `?id=<id>`) into `drive.usercontent.google.com/download?id=...&export=download&confirm=t` and Dropbox URLs to `?raw=1`.
  - Runs live SSRF-safe Range probe (`POST /api/storage/validate-url`) confirming public streamability, non-HTML `video/*` or binary octet-stream `Content-Type`, and size `<= 1 GB`.
  - Includes `HostedUrlGuideModal` walkthrough and confirmation warning in `DistributeConfirmModal` alerting the creator if a `> 50 MB` video has no hosted URL when Instagram is selected.

---

## 3. Multi-Video Batch Queue (`/upload` → Batch Tab)
- **Up to 15 Videos per Batch:** Enforced both in UI and Zod schemas ([batch.ts](../src/app/actions/batch.ts), [ai.ts](../src/app/actions/ai.ts)).
- **Auto-Clean Filenames:** Strips prefixes (`FDownloader.Net_`), dimensions (`1080x1920`), quality badges (`1080p`, `720p`, `480p`, `4k`, `hd`), and trailing `(1)` copy markers.
- **Drag-and-Drop Queue (`SortableBatchItem`):** Reorder queue items cleanly and automatically recalculate staggered release slots.
- **Staggered Timeline Presets (`staggered-scheduler.ts`):** Presets for `4h`, `8h`, `12h`, `24h` (Daily), `48h`, and `weekly` (`168h`), while allowing per-item manual timestamp overrides (`isCustomTime`).
- **Batch Template System & Local Presets:** Interpolates `{{title}}`, `{{hook}}`, `{{index}}`, `{{date}}`, and `{{filename}}`, plus saveable reusable presets stored in `localStorage` (`social_hub_batch_presets_v1`).
- **Bulk Paste Titles & Batch AI Rewrite:** Paste newline-separated titles in one modal (`batch-paste-titles-modal.tsx`) or optimize titles, 1-line hooks, and episode-specific tags across all queued clips in one structured Gemini request (`generateBatchMetadataAction`).
- **Non-Blocking Dispatch & Undo:** Runs background queue uploads in [batch-upload-provider.tsx](../src/components/providers/batch-upload-provider.tsx) and offers a timed Undo toast (`cancelBatchDraftsAction`).

---

## 4. AI Metadata Studio (Gemini)
- **3 Audience Tones:** `viral`, `educational`, and `storytelling`.
- **Generated Suite (`generateVideoMetadata`):** 3 distinct titles, recommended `selectedTitle`, formatted multi-paragraph description with timestamps + CTA, structured `chapters` array, SEO search `tags` (`< 480` chars), platform-tailored `hashtags` (`youtube`, `instagram`, `facebook`), and YouTube `recommendedCategoryId`.
- **Single-Field Regeneration:** Quick actions to regenerate 5 title variants (`regenerateTitlesAction`) or 15 SEO search tags (`regenerateTagsAction`).

---

## 5. Content Calendar (`/calendar`), Analytics (`/analytics`) & History (`/history`)
- **Calendar:** Displays active, scheduled, published, and failed drops by local browser day (`LocalTime`). Clicking a drop opens [reschedule-modal.tsx](../src/components/calendar/reschedule-modal.tsx) to move release dates (syncing live to YouTube `publishAt` and Facebook `scheduled_publish_time` when not yet live) or cancel pending/scheduled/processing drops (deleting unreleased external YouTube/FB videos and freeing Supabase Storage). Also supports clearing orphaned metadata-only target drafts (`clearUnqueuedTargetDraftsAction`).
- **Analytics:** Aggregates views, likes, comments, shares, engagement rate, daily timeline, platform share breakdown, best release slot insights, and content leaderboard (`ContentLeaderboard`) with `7d`, `30d`, `90d`, and `all` time windows across up to 100 recent published tasks.
- **Publish History:** Lists per-channel tasks with status badges (`Published`, `Scheduled`, `Processing`, `Queued`, `Failed`, `Cancelled`), live watch links, automatic cleanup of stuck non-scheduled uploads (`> 1 hour`), and one-click retry (`retryScheduledTaskAction`, up to 10 retries) for failed scheduled Instagram tasks backed by Storage or Hosted URL.

---

## 6. Settings & Security (`/settings`) & Navigation (`Cmd/Ctrl+K`)
- **Profile Display Name:** Updates Supabase Auth `user_metadata.full_name` and `public.profiles.full_name`.
- **Password Management:** Allows email users to change passwords after verifying `currentPassword` (or trigger a password reset email via `sendPasswordResetEmailAction`).
- **Personal Gemini API Key (BYOK):** Validates keys live against `GEMINI_MODEL_CHAIN`, encrypts keys with AES-256-GCM before saving (`gemini_api_key_encrypted`), stores only a masked hint (`gemini_api_key_hint`) for display, and includes `GeminiGuideModal` setup walkthrough.
- **Global Command Palette:** `Cmd/Ctrl + K` shortcut (`CommandPalette`) for keyboard-first navigation across all workspace routes and channel connection dialogs.
