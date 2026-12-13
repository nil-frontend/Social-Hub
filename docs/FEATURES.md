# Features & Specifications

---

## 1. Multi-Channel Connection & Management (`/channels`)
- **Separate OAuth Flows:** Dedicated Connect flows for **YouTube** (`/api/auth/youtube/connect`), **Facebook Pages** (`/api/auth/facebook/connect`), and **Instagram Professional** (`/api/auth/instagram/connect`, pre-guided via `InstagramPreConnectModal`), plus legacy unified `/api/auth/meta/connect`.
- **Instagram Tester Verification Queue (`instagram_tester_requests`):** Creators submit their Instagram handle via `InstagramTesterCard` (`/channels`) or `InstagramTesterBanner` (`/dashboard`) using `submitInstagramTesterRequestAction` / `cancelInstagramTesterRequestAction`; OAuth callbacks automatically transition `pending_admin` / `invite_sent` requests to `connected` once linked.
- **8-Tier Instagram Account Discovery (`fetchInstagramAccountsOnly`):** Supports Unified Business Login SUAT (`/me/assigned_instagram_accounts`), `client_business_id`, `/debug_token` `granular_scopes.target_ids`, `graph.instagram.com/v21.0/me`, Page-linked accounts (`/me/accounts`), `/me`, `/me/businesses`, and optional env `INSTAGRAM_ACCOUNT_ID`.
- **Channel Lifecycle, Self-Healing Avatars & Troubleshooting:** Creators can pause/activate accounts (`toggleChannelActive`), disconnect channels cleanly via [`ConfirmModal`](../src/components/ui/confirm-modal.tsx) (`disconnectChannel`), and receive inactive warnings when Meta returns error `190` or Google returns `invalid_grant`, alongside a Facebook browser-logout troubleshooting notice on Meta OAuth errors. [`ChannelAvatar`](../src/components/ui/channel-avatar.tsx) renders with `no-referrer`, detects broken avatar URLs, triggers one-shot refresh via `POST /api/channels/[channelId]/refresh-avatar`, and falls back cleanly to crisp platform icons.

---

## 2. Single Video Distribution Studio (`/upload` → Single Tab)
- **Default Privacy = `public` & Release Controls:** Privacy defaults to `Public` (`Public (on release)` when scheduling), while `/api/youtube/upload/initiate` transmits `privacyStatus: "private"` + `publishAt` per YouTube Data API v3 rules. Includes an **8-second Publish Grace Countdown** (`showPublishGraceToast`) for immediate dispatches and a **10-second Undo** toast (`showScheduledUndoToast`) for scheduled drops.
- **YouTube Playlists & Channel Guardrails:** Platform filter tabs (`All`, `YouTube`, `Facebook`, `Instagram`), disconnected-channel guardrails (`toggleChannel` / `selectAllChannels`), and per-channel [`YouTubePlaylistPicker`](../src/components/upload/youtube-playlist-picker.tsx) backed by shared [`playlist-cache.ts`](../src/lib/youtube/playlist-cache.ts) (`fetchedAt: 0` on errors + automatic tab-switch retry via `retryErroredChannelPlaylists`) and [`POST /api/youtube/playlists/add-video`](../src/app/api/youtube/playlists/add-video/route.ts) (non-fatal if playlist insert fails after video upload).
- **Rich Tags (`TagInput`) & Browser Video Preflight:** Comma-separated paste splitting (`mergeTagsFromRawInput`), one-click **Copy Tags** button, and off-screen `<video>` metadata extraction (`duration`, `resolution`, `1 GB` cap, `> 50 MB` Instagram notice).
- **Platform Metadata Transformation (`metadata-transformer.ts`):**
  - **YouTube:** Appends `#shorts` automatically when video duration `<= 60s` (within 100-char title limit), trims description `<= 5000` chars, and enforces YouTube's `< 480`-char combined tag byte/character budget.
  - **Facebook:** Appends up to 5 hashtags and enforces title `<= 255` chars.
  - **Instagram:** Combines title + body + up to 15 formatted hashtags inside Instagram's `2,200`-character caption limit.
- **Custom Thumbnail Picker:** Supports image upload (`<= 2 MB`, JPG/PNG/WebP) applied via YouTube `thumbnails.set` API immediately after resumable completion.
- **Schedule Bounds (`schedule-bounds.ts`):** Dynamically sets HTML `datetime-local` `min` (`+11 min` when Facebook is selected, `+5 min` otherwise) and `max` (`+30 days - 5 min` when Facebook is selected).
- **Hosted Video URL (> 50 MB Instagram Bypass — Immediate & Scheduled):**
  - Renders `<HostedUrlField>` directly under **Step 1 (Video File)** whenever Instagram is selected and a `> 50 MB` file is chosen (or optionally via toggle for smaller clips), supporting both **Immediate** Reel publishing (`POST /api/meta/instagram/upload/initiate` via Meta `video_url` without browser `rupload` XHR limits) and **Scheduled** drops (`> 50 MB` Supabase Storage cap bypass).
  - Normalizes Google Drive share URLs (`/file/d/<id>/view` or `?id=<id>`) into `drive.usercontent.google.com/download?id=...&export=download&confirm=t` and Dropbox URLs to `?raw=1`.
  - Runs live SSRF-safe Range probe (`POST /api/storage/validate-url`) confirming public streamability, non-HTML `video/*` or binary octet-stream `Content-Type`, and size `<= 1 GB`.
  - Includes `HostedUrlGuideModal` walkthrough and confirmation warning in `DistributeConfirmModal` alerting the creator if a `> 50 MB` video has no hosted URL when Instagram is selected.

---

## 3. Multi-Video Batch Queue (`/upload` → Batch & Saved Drafts Tabs)
- **Up to 15 Videos per Batch:** Enforced in UI (`handleFilesAdded` + file-reselect reset + extension fallback for `.mp4/.mov/.webm/.m4v/.mkv`) and Zod schemas ([batch.ts](../src/app/actions/batch.ts), [ai.ts](../src/app/actions/ai.ts), [drafts.ts](../src/app/actions/drafts.ts)).
- **Auto-Clean Filenames & Video Preview Modal:** Strips prefixes (`FDownloader.Net_`), dimensions (`1080x1920`), quality badges (`1080p`, `720p`, `480p`, `4k`, `hd`), and trailing `(1)` copy markers. Clicking any row's file icon opens [`BatchVideoPreviewModal`](../src/components/upload/batch-video-preview-modal.tsx) with object-URL cleanup, playback controls, and `Prev`/`Next`/`Esc` navigation.
- **Instant Stagger Sync & Drag-and-Drop Reorder:** Changing `First Video Release Date & Time` or clicking a preset (`4h`, `8h`, `12h`, `24h` default, `48h`, `weekly`) recalculates all non-custom items live (`applyStaggerToQueue`) while preserving manual overrides (`isCustomTime`). Reordering or removing rows dynamically recalculates non-custom slots.
- **Defaults (`Public (on release)`), Templates, Per-Item Drawer & YouTube Playlists:** Defaults to `privacyStatus: "public"`. Supports `{{title}}`, `{{hook}}`, `{{index}}`, `{{date}}`, `{{filename}}` interpolation, reusable `localStorage` presets (`social_hub_batch_presets_v1`), `Part {{index}} | {{title}}` pattern helper, per-item hook/description/tags/Hosted URL overrides, and shared-cache per-channel YouTube Playlist selection.
- **Unified Batch Drafts & Paginated Saved Drafts Tab (`DraftsPanel`):** Clicking **Save Batch Draft** saves **one unified Batch Draft** (`draft_type='batch'`, `batch_payload` JSONB via [`saveBatchDraft`](../src/app/actions/drafts.ts)). `DraftsPanel` paginates saved drafts (`12/page` via `PaginationBar` with page clamping after deletions). Resuming a Batch Draft restores all defaults, stagger cadence, playlists, and matches re-dropped local video files automatically via `matchFilesToBatchDraftItems()`. Completed batch drafts auto-delete upon full success; active dispatches stream via [`BatchUploadProvider`](../src/components/providers/batch-upload-provider.tsx) (`BatchDispatchModal` minimizable dock + `try/finally` deadlock protection + 10s `cancelBatchDraftsAction` Undo).

---

## 4. AI Metadata Studio (Gemini)
- **Model Fallback Chain (`GEMINI_MODEL_CHAIN`):** `gemini-4-hydrogen` → `gemini-3.5-flash-lite` → `gemini-3.6-flash` → `gemini-3-flash-preview` → `gemini-3.1-flash-lite`.
- **3 Audience Tones & Structured Suite:** `viral`, `educational`, and `storytelling` tones across `generateVideoMetadata`, `regenerateTitlesAction`, `regenerateTagsAction`, and `generateBatchMetadataAction`.
- **Actionable 40*/50* Key Fallback CTA:** When upstream AI requests fail (`40*`/`50*` or missing key), `formatGeminiErrorForUser()` returns a user-safe message with a `suggestSettingsKey` prompt linking straight to `/settings`.

---

## 5. Content Calendar (`/calendar`), Analytics (`/analytics`) & History (`/history`)
- **Calendar:** Displays active, scheduled, published, and failed drops by local browser day (`LocalTime`). Clicking a drop opens [reschedule-modal.tsx](../src/components/calendar/reschedule-modal.tsx) to move release dates (syncing live to YouTube `publishAt` and Facebook `scheduled_publish_time` when not yet live) or cancel pending/scheduled/processing drops (deleting unreleased external YouTube/FB videos and freeing Supabase Storage). Also supports clearing orphaned metadata-only target drafts (`clearUnqueuedTargetDraftsAction`).
- **Analytics:** Resolves both immediately published uploads and natively auto-published scheduled YouTube/Facebook drops via `resolveEffectiveTaskStatus()` (including accurate `completed_at || scheduled_publish_at || created_at` release dates), aggregates real Views, Likes, Comments, Shares, engagement rate, honest period-over-period comparisons, monotone cubic trajectory charts (`7d`, `30d`, `90d`, `all`), platform share breakdown, data-derived best release slots, and a paginated `ContentLeaderboard` (`15/page` preserving global rank across pages) over up to 100 recent live drops, plus channel/insights permission warnings when Graph Insights permissions are absent.
- **Publish History & Effective Status Parity:** Server-paginated per-channel task log (`/history?page=`, `20/page` via `getPublishHistoryPage`, while `/dashboard` displays the latest `5` items) with status badges (`Published`, `Scheduled`, `Processing`, `Queued`, `Failed`, `Cancelled`) using unified `resolveEffectiveTaskStatus()` (showing past-due native YouTube/Facebook schedules as `Live` across Calendar, Dashboard, and History), live watch links, automatic cleanup of stuck non-scheduled uploads (`> 1 hour`), and one-click retry (`retryScheduledTaskAction`, up to 10 retries) for failed scheduled Instagram tasks backed by `storage_path` or `hosted_video_url`.

---

## 6. Settings, Danger Zone, PWA & Navigation (`Cmd/Ctrl+K`)
- **Profile Display Name, Password & Forgot Password Recovery:** Updates `public.profiles.full_name` and email passwords (or sends a reset link via Settings `sendPasswordResetEmailAction` / `/login` **Forgot password?** `requestPasswordReset`). Both reset flows redirect via `/auth/callback` to `/reset-password` where [`completePasswordReset`](../src/app/actions/auth.ts) sets the new password without requiring the old password, protected by a single-use 10-minute `sh_pw_recovery` HMAC cookie.
- **Personal Gemini API Key (BYOK):** Live-verifies keys, encrypts with AES-256-GCM, stores masked `gemini_api_key_hint`, and provides `GeminiGuideModal`.
- **Danger Zone — Permanent Account Deletion:** Below the Gemini Key card (and also available on `/account-status` for pending/restricted/unverified accounts via `<DangerZoneCard>`), requires typing exact account email (`deleteOwnAccountAction`), recursively cleans up `scheduled-videos` media, purges email rate-limit keys and anonymizes audit details, deletes the auth user cleanly, and blocks accidental deletion of the sole workspace admin.
- **Installable PWA & Offline Resilience:** `InstallAppButton` (Chrome/Edge native install + iOS guide), live offline notification banner/toast (`PwaProvider`), CSP-compliant offline shell fallback (`public/offline.html` + external `public/offline.js`), and `/sw.js` (`social-hub-shell-v3`, bypassing localhost `/_next/static/*` dev bundles).
- **Global Command Palette:** `Cmd/Ctrl + K` shortcut (`CommandPalette`) for keyboard-first navigation.

---

## 7. Admin Governance, Legal Pages & Social Link Previews
- **Admin Console (`/admin`) & Access Gate (`/account-status`):** Super Admin approval queue (`approve` / `reject` / `suspend`), `admin`/`user` role promotion & demotion (`updateUserRoleAction`), `[access_starts_at, access_expires_at]` UTC window assignment, Instagram tester request queue (`invite_sent` / `rejected`), and immutable `admin_audit_logs` — paginated at `20` items per page across Users, IG Tester Queue, and Audit Log tabs.
- **Indian Legal Compliance Pages:** `/privacy` (standalone DPDP Act 2023 Privacy Notice + Google API Limited Use), `/terms` (IT Rules 2021 Rule 3(1)(b) & Copyright/Platform terms), `/grievance` (Rule 3(2) Grievance Officer + 24h/15d statutory SLAs + DPBI escalation), `/data-deletion` (self-serve & manual erasure), `/cookies` (essential auth/CSRF/recovery/consent cookies & PWA storage disclosure), plus required DPDP sign-up consent checkbox on `/login` (`dpdp_consent_at`, `dpdp_consent_version`) and one-click confirmation on `/account-status`.
- **Social Link Previews:** Dynamic 1200x630 PNG cards (`opengraph-image.tsx`, `twitter-image.tsx`), `metadataBase` + OpenGraph/Twitter tags (`layout.tsx`), `robots.ts`, and `sitemap.ts` for X, WhatsApp, Telegram, and LinkedIn.
