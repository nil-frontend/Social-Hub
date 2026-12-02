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
        AuthAct-->>User: Redirect sanitizeInternalRedirectPath(redirectTo)
    else Google OAuth
        User->>Login: Click "Continue with Google"
        Login->>AuthAct: signInWithGoogle() -> OAuth URL
        SupaAuth->>User: Redirect -> /auth/callback?code=...&next=/dashboard
        User->>SupaAuth: exchangeCodeForSession()
        SupaAuth->>Trigger: Upsert public.profiles
        SupaAuth-->>User: Redirect -> /dashboard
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
    C --> E{"Immediate or Schedule?"}
    E -->|"Immediate"| F["DistributeConfirmModal -> dispatchMultiChannelUpload()"]
    E -->|"Scheduled"| G{"Instagram selected\n& file > 50 MB?"}
    G -->|"Yes, no Hosted URL"| H["Warning in DistributeConfirmModal:\nProvide Hosted URL or skip IG"]
    G -->|"Yes + Hosted URL provided"| I["POST /api/storage/validate-url\n(DNS-pinned HTTPS probe)"]
    G -->|"<= 50 MB"| J["Signed Upload -> Supabase Storage\n(scheduled-videos)"]
    I --> F
    J --> F

    F --> YT["YouTube: Direct Browser Resumable PUT\n+ Optional <= 2MB Thumbnail"]
    F --> FB["Facebook: 4MB Chunks -> Transfer Proxy\n(native publish or 10m-30d schedule)"]
    F --> IG_NOW["Instagram Immediate: Container -> rupload\n-> Poll FINISHED -> media_publish"]
    F --> IG_SCH["Instagram Scheduled: POST /api/meta/instagram/schedule\nstatus='scheduled'"]
```

---

## 4. Batch Upload Queue Flow (Up to 15 Videos)

1. User drops up to **15** videos in `/upload` → **Batch Upload Queue**.
2. Filenames are cleaned automatically via `cleanVideoFilename()` (e.g., removing `1080x1920`, `FDownloader.Net_`, and extensions).
3. User sets shared template defaults (e.g., `{{hook}}\n\nFollow for more...`), optionally loads/saves presets in `localStorage`, or pastes titles in bulk.
4. Optionally runs **Optimize All with AI** (`generateBatchMetadataAction`) to generate per-episode titles, 1-line hooks, and focused tags in one Gemini call.
5. Chooses start date/time and stagger interval (`4h`, `8h`, `12h`, `24h`, `48h`, `weekly`), or overrides individual row timestamps; drag-and-drop reorders non-custom slots automatically.
6. Any file `> 50 MB` when Instagram is targeted displays a badge (`>50 MB (Supabase Free cap)`) and accepts a Google Drive/Dropbox/CDN `HostedVideoUrl`.
7. `BatchUploadProvider` saves drafts (`saveBatchVideoDrafts`) and executes channel uploads in the background with a non-blocking progress tray and **Undo** toast (`cancelBatchDraftsAction`).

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
- **Settings (`/settings`):** Email users verify `currentPassword` to change passwords or send a password reset link; all users can test & save an encrypted Gemini API key (`saveAndVerifyGeminiKeyAction`) with live validation feedback.
