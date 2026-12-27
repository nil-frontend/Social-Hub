# User Flows & Operational Sequences

End-to-end user journeys and system interactions across authentication, OAuth channel linking, single/batch distribution, background Instagram publishing, calendar sync, and settings.

---

## 1. Authentication & Workspace Gate

```mermaid
sequenceDiagram
    actor User
    participant MW as Edge Middleware
    participant Login as /login Page
    participant AuthAct as actions/auth.ts
    participant SupaAuth as Supabase Auth
    participant Trigger as handle_new_user()

    User->>MW: GET /dashboard (unauthenticated)
    MW-->>User: 307 Redirect -> /login?redirectTo=/dashboard (fail-closed)
    alt Email & Password
        User->>Login: Submit credentials
        Login->>AuthAct: signIn() (IP+Email & Email rate checks)
        AuthAct->>SupaAuth: signInWithPassword()
        SupaAuth-->>AuthAct: Session cookies set
        AuthAct-->>User: If pending/restricted -> /account-status; else sanitizeInternalRedirectPath(redirectTo)
    else Google OAuth
        User->>Login: Click "Continue with Google"
        Login->>AuthAct: signInWithGoogle() -> OAuth URL
        SupaAuth->>User: Redirect -> /auth/callback?code=...&next=/dashboard
        User->>SupaAuth: exchangeCodeForSession()
        SupaAuth->>Trigger: Upsert public.profiles + sync email_confirmed_at
        SupaAuth-->>User: Gate via evaluateProfileAccess() -> /dashboard or /account-status
    else Forgot Password & Recovery
        User->>Login: Click "Forgot password?" -> enter email
        Login->>AuthAct: requestPasswordReset() (IP + Email rate checks)
        AuthAct->>SupaAuth: resetPasswordForEmail(redirectTo=/auth/callback?next=/reset-password)
        AuthAct-->>User: Neutral non-enumerating confirmation message
        User->>SupaAuth: Click email link -> /auth/callback (PKCE code or token_hash recovery)
        SupaAuth-->>User: Verify recovery session + set 10m HMAC sh_pw_recovery cookie -> /reset-password
        User->>AuthAct: completePasswordReset() (updatePasswordSchema + verify proof cookie)
        AuthAct-->>User: Update password, consume cookie -> /dashboard or /account-status
    end
```

---

## 2. Channel OAuth Connection (HMAC User-Bound CSRF Flow)

```mermaid
sequenceDiagram
    actor User
    participant UI as /channels
    participant Connect as /api/auth/{platform}/connect
    participant Provider as Google / Meta OAuth
    participant Callback as /api/auth/{platform}/callback
    participant AdminDB as Supabase Admin Client

    User->>UI: Click "Connect YouTube / Facebook / Instagram"
    UI->>Connect: GET /connect
    Connect->>Connect: Require user session + RATE_LIMITS.OAUTH_CONNECT
    Connect->>Connect: state = nonce + "." + HMAC(secret, userId:nonce)
    Connect-->>User: 302 -> Provider OAuth + HttpOnly SameSite=Lax cookie
    User->>Provider: Approve scopes & select channel/page/IG account
    Provider-->>Callback: GET /callback?code=...&state=...
    Callback->>Callback: Require current user + verifyOAuthStateCookie(..., user.id)
    Callback->>Provider: Exchange code -> access_token (+ long-lived exchange)
    Callback->>Callback: Encrypt tokens via encryptToken() (AES-256-GCM)
    Callback->>AdminDB: Upsert public.social_accounts (service_role)
    Callback-->>User: 302 -> /channels?status=... (clears state cookie)
```

---

## 3. Single Video Distribution & Scheduling Flow

```mermaid
flowchart TD
    A["Drop Video on /upload (Single Studio)"] --> B["extractVideoMetadata(): duration, resolution, size"]
    B --> C{"Select Target Channels\n& Metadata / AI Assist"}
    C -->|"Click Generate with AI"| D["generateVideoMetadataAction()\nBYOK Gemini Key or ENV Fallback"]
    D --> C
    C --> E{"Instagram or Facebook selected\n& file > 50 MB?"}
    E -->|"Yes, Hosted URL verified\n(or auto-verified on Distribute)"| I["POST /api/storage/validate-url\n(DNS-pinned HTTPS probe)"]
    E -->|"Yes, no Hosted URL\n(Red+Yellow >50MB alert)"| H["Warning + See Hosted URL Guide CTA\nin DistributeConfirmModal"]
    E -->|"No (<= 50 MB)"| M{"Immediate or Schedule?"}
    I --> F["DistributeConfirmModal -> dispatchMultiChannelUpload()"]
    H --> F
    M -->|"Immediate"| F
    M -->|"Scheduled"| J["Signed Upload -> Supabase Storage\n(scheduled-videos)"]
    J --> F

    F --> YT["YouTube: Direct Browser Resumable PUT\n+ Optional <= 2MB Thumbnail & Playlist Add"]
    F --> FB["Facebook: Hosted file_url (if verified) or 4MB Chunks -> Transfer Proxy\n(native publish or 10m-30d schedule)"]
    F --> IG_NOW["Instagram Immediate: Container (video_url or rupload)\n-> Poll FINISHED -> media_publish"]
    F --> IG_SCH["Instagram Scheduled: POST /api/meta/instagram/schedule\nstatus='scheduled'"]
```

---

## 4. Batch Upload Queue, Unified Drafts & Preview Flow (Up to 15 Videos)

1. User drops up to **15** videos in `/upload` → **Batch Queue (Staggered)** (plus clicking any file icon opens `BatchVideoPreviewModal`).
2. Filenames are cleaned automatically via `cleanVideoFilename()` (`1080x1920`, `FDownloader.Net_`, extensions stripped) and privacy defaults to **Public (on release)**.
3. User sets shared template defaults (`{{hook}}`, `{{title}}`, `{{index}}`, `{{date}}`), copies/pastes comma-separated tags, optionally loads/saves presets in `localStorage`, or pastes titles in bulk.
4. Optionally runs **AI Polish All** (`generateBatchMetadataAction`) to generate per-episode titles, 1-line hooks, and focused tags in one Gemini call (displaying a Settings API key prompt on `40*`/`50*` errors).
5. Chooses start date/time and stagger interval (`4h`, `8h`, `12h`, `24h`, `48h`, `weekly`): updates apply live across all non-custom items while drag-and-drop reorder maintains sequence cleanly.
6. User selects target channels and optional per-channel YouTube Playlists (`YouTubePlaylistPicker` shared cache across tabs). When Instagram or Facebook is selected and any row exceeds `50 MB` without a verified Hosted Video URL, the row shows a red+amber `>50 MB` alert badge; clicking **Schedule Batch** auto-verifies any pasted unverified Hosted URLs via `/api/storage/validate-url` first and surfaces a confirmation warning + **See Hosted URL Guide** CTA if any `>50 MB` rows remain without a verified link.
7. Clicking **Save Batch Draft** saves **one unified Batch Draft** (`saveBatchDraft` with `draft_type='batch'`); opening **Saved Drafts** and clicking **Continue Batch** restores all settings and auto-matches re-dropped local video files (`matchFilesToBatchDraftItems()`).
8. `BatchUploadProvider` runs channel dispatches sequentially in background (`BatchDispatchModal` dock + `cancelBatchDraftsAction` 10s Undo) and cleans up completed restored batch drafts automatically.

---

## 5. Background Instagram Scheduled Publishing Flow

```mermaid
sequenceDiagram
    participant Cron as pg_cron (* * * * *)
    participant Dispatch as dispatch_due_instagram_jobs()
    participant InitWorker as POST /api/workers/instagram/initiate
    participant PubWorker as POST /api/workers/instagram/publish
    participant Meta as Meta Graph API v21.0
    participant DB as public.publish_tasks

    Cron->>Dispatch: Execute every minute
    Dispatch->>InitWorker: pg_net POST (Bearer cron_secret) when due tasks exist
    InitWorker->>DB: claim_due_instagram_initiate_tasks() [SKIP LOCKED]
    InitWorker->>InitWorker: Validate Hosted URL DNS OR mint 1h Storage Signed URL
    InitWorker->>Meta: POST /{igUserId}/media (media_type=REELS, video_url)
    Meta-->>InitWorker: container_id
    InitWorker->>DB: Save container_id, next_retry_at = +45s

    Cron->>Dispatch: Next cron tick
    Dispatch->>PubWorker: pg_net POST (Bearer cron_secret)
    PubWorker->>DB: claim_due_instagram_publish_tasks() [SKIP LOCKED]
    PubWorker->>Meta: GET /{container_id}?fields=status_code
    alt IN_PROGRESS
        PubWorker->>DB: increment retry_count (max 10), next_retry_at = +30s
    else FINISHED
        PubWorker->>Meta: POST /{igUserId}/media_publish
        PubWorker->>DB: status='published', platform_video_id, platform_video_url
        PubWorker->>PubWorker: cleanupStorageIfUnused() removes temp video
    end
```

---

## 6. Calendar Reschedule / Cancel & History Retry Flow
- **Reschedule (`/calendar` → Click drop → Pick future date):**
  - **YouTube:** Fetches existing `videos.status` first (preserving `selfDeclaredMadeForKids`), updates `privacyStatus: "private"` + `publishAt`, updates `publish_tasks` & parent draft.
  - **Facebook:** Enforces 10m–30d window and updates `scheduled_publish_time` on Graph API.
  - **Instagram:** Updates `scheduled_publish_at` on `publish_tasks` cleanly while in `scheduled`/`failed`.
- **Cancel Drop:** Deletes unreleased future external YouTube/Facebook videos via API (refuses deleting already-live videos), sets task `status = 'cancelled'` (including active `'processing'` tasks), and runs `cleanupStorageIfUnused()`.
- **Settings (`/settings`):** Email users verify `currentPassword` to change passwords or trigger `sendPasswordResetEmailAction` (which routes through `/auth/callback?next=/reset-password`); all users can test & save an encrypted Gemini API key (`saveAndVerifyGeminiKeyAction`), install the PWA (`InstallAppButton`), or permanently erase their account and scheduled storage media via **Danger Zone → Delete Account** (`deleteOwnAccountAction`, confirmed by typing exact account email).

---

## 7. Admin Approval & Meta Tester Onboarding Flow (`/admin`)
- New sign-ups confirm their email and wait on `/account-status` (`approval_status = 'pending'`) until an allowlisted Super Admin approves or sets a `[access_starts_at, access_expires_at]` UTC window on `/admin` (logged to `admin_audit_logs`).
- Creators wanting Instagram access submit their handle on `/channels` (`submitInstagramTesterRequestAction`) → Admin invites & marks `invite_sent` → Creator accepts Meta Website Permissions → OAuth callback automatically updates matching requests to `connected`.
- Creators wanting Facebook Page access submit their personal Facebook Profile ID, username, or profile URL on `/channels` (`submitFacebookTesterRequestAction`, validated with zero SSRF via `parseFacebookProfileInput`) → Admin adds them under Meta App Roles & marks `invite_sent` → Creator accepts at `developers.facebook.com/requests` → OAuth callback best-effort auto-resolves matching app-scoped numeric IDs via `/me?fields=id` (or admin clicks **Mark Connected**).
