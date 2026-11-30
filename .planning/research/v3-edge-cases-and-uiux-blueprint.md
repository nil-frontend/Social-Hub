# Social-Hub v3.0 Research & Architecture Blueprint
**Focus:** Edge-Case Fixes, Crash Protection, Instagram Scheduling, and Anti-Slop Minimalist UI/UX Reconstruction

---

## 1. Edge Cases, Crash Protection & Instagram Scheduling

### 1.1 Multi-Platform Scheduling Matrix (YT + FB + IG)
Currently in `src/lib/youtube/dispatcher.ts`, selecting **YouTube + Facebook + Instagram** and choosing a future schedule date causes a critical bug:
- **YouTube**: Uploads as `private` with `publishAt` (works).
- **Facebook Page**: Uploads with `published: false` and `scheduled_publish_time` (works *only* between **10 minutes and 30 days** in the future).
- **Instagram**: `metadata.scheduledPublishAt` is ignored — it calls `/media_publish` **immediately**!

| Platform | Native API Scheduling | Hard Constraints | v3.0 Handling Strategy |
| :--- | :--- | :--- | :--- |
| **YouTube** | Yes (`status.publishAt`) | Must be `private`; future ISO timestamp | Native upload + sync `videos.update`/`delete` on Calendar reschedule/cancel |
| **Facebook Page** | Yes (`scheduled_publish_time`) | **10 min to 30 days** in future; Page only (no Personal Profile) | Validate 10m–30d window in UI; if >30d, route via our backend queue |
| **Instagram Reels** | **No** | Unpublished `rupload` containers **expire in 24h** | Upload to **Supabase Storage** now $\rightarrow$ **2-Step Background Worker** at publish time |

### 1.2 How Instagram Scheduling Will Work (Vercel Hobby Safe)
Because Vercel Hobby limits crons to **1×/day** and serverless functions to **60s max timeout** (while Meta encoding takes 30–90s), we cannot run a 1-minute Vercel cron or a blocking `while` loop.

**2-Step Non-Blocking Queue Architecture (Upstash QStash + Supabase Storage):**
1. **At Schedule Time (Browser):**
   - Upload video once to private Supabase Storage bucket (`scheduled-videos/{userId}/{draftId}.mp4`) using resumable upload.
   - Insert/update `publish_tasks` (`status = 'scheduled'`, `storage_path`, `scheduled_publish_at`).
   - Enqueue a **QStash** delayed webhook at `scheduled_publish_at` with `{ taskId }`.
2. **Step A — Worker Initiate (`POST /api/workers/instagram/initiate`):**
   - Verify QStash signature + acquire atomic DB lock (`UPDATE publish_tasks SET status = 'processing' WHERE id = $1 AND status = 'scheduled' RETURNING *`) to prevent duplicate posts.
   - Generate a 1-hour Supabase signed URL for `storage_path`.
   - Call `POST /{ig-user-id}/media` with `media_type=REELS` and `video_url=<signedUrl>`.
   - Save `container_id` on `publish_tasks` and enqueue **Step B** with a **45s delay**.
3. **Step B — Worker Publish (`POST /api/workers/instagram/publish`):**
   - Check `GET /{container_id}?fields=status_code`.
   - If `IN_PROGRESS` (and retries < 5), re-enqueue Step B with a **30s delay**.
   - If `FINISHED`, call `POST /{ig-user-id}/media_publish` $\rightarrow$ mark `status = 'published'` $\rightarrow$ delete temp file from Supabase Storage (if no other platform still needs it).
   - If `ERROR`/`EXPIRED`, mark `status = 'failed'` with exact Meta error message.

### 1.3 Crash Protection & Error Handling Rules
1. **Runtime Input & Env Validation (`zod`)**: Validate all API route bodies and environment variables with `zod` so missing/malformed inputs return structured `400` JSON errors instead of `500` crashes.
2. **Pre-Flight Video & Platform Validator (Client-side before upload):**
   - Inspect video duration, file size, MIME type, and aspect ratio (`<video>` metadata) before upload begins.
   - Warn/block **before** starting a 500MB upload if e.g. Instagram is selected with an invalid format/size or Facebook is scheduled `< 10m` or `> 30d`.
3. **Mid-Upload Tab Close / Stale Task Recovery:**
   - Detect `publish_tasks` stuck in `'uploading'` or `'initiating'` for `> 1 hour` and auto-transition to `'failed'` (`"Upload interrupted or timed out"`), with a **Retry** option when backed by Storage.
4. **Token Expiry & Revocation Handling:**
   - On Meta error code `190` or Google `invalid_grant`, mark `social_accounts.is_active = false`, set task error to `"Account authorization expired — reconnect in Channels"`, and show a persistent warning banner.
5. **Calendar Resync:**
   - Updating or canceling a scheduled drop in `/calendar` must also call YouTube (`videos.update` / `videos.delete`), Facebook (`POST/DELETE /{video_id}`), or QStash (`messages.delete`) instead of only updating Supabase.
6. **Global React Error Boundaries (`error.tsx` & `global-error.tsx`)**: Catch unexpected client render exceptions cleanly with a minimalist recovery screen instead of a white crash page.

---

## 2. Minimalist & Premium UI/UX Rules (Anti-Slop Specification)

### 2.1 Strict Border Radius Scale (Max `8px`)
Eliminate all `rounded-2xl` (`16px`), `rounded-xl` (`12px`), `rounded-apple-lg` (`18px`), and `rounded-apple-pill` (`9999px`) on cards, buttons, and inputs.
- **`2px` (`rounded-[2px]`)**: Checkboxes, progress bars, tight code/shortcut badges (`⌘K`).
- **`4px` (`rounded-[4px]`)**: Buttons, inputs, dropdown items, status badges, table rows.
- **`6px` (`rounded-[6px]`)**: Cards, sidebar nav items, toast notifications, inline warning callouts.
- **`8px` (`rounded-[8px]`)**: **Maximum allowed** — Modals, popovers, main dropzone container, dialog sheets.
- *(Exception: User/channel avatars may use `rounded-full` or `rounded-[6px]` for clean square-rounded framing.)*

### 2.2 Navigation & Layout Reconstruction
**Problem today:** The app has **two competing navigation menus** (`GlobalNav` top bar + `DashboardLayout` sidebar), and they don't even match (`Calendar` and `Analytics` are missing from the sidebar).

**New Unified App Shell (Linear / Vercel / Raycast Pattern):**
- **Single Collapsible Left Sidebar** (`224px` expanded / `56px` collapsed, persisted in `localStorage`, toggleable via button or `[` shortcut):
  - Brand header (`Social-Hub`) + Collapse toggle
  - Primary Nav: `Overview`, `Distribute`, `Calendar`, `Channels`, `Analytics`, `History`
  - Bottom Footer: Connection health indicator + Sign Out / Account menu
- **Minimal `48px` Sticky Top Bar**:
  - Left: Mobile drawer trigger + current page breadcrumb/title
  - Right: `⌘K` Quick Jump trigger + primary contextual CTA (e.g., `+ New Drop` or `+ Add Channel`)
- **Result:** Reclaims ~20% horizontal workspace, removes duplicate nav links, and scales cleanly on desktop & mobile.

### 2.3 Surfaces, Typography, Icons & Warnings
- **Surfaces:** Flat `#ffffff` canvas / `#fafafa` subtle secondary surface with crisp `1px solid #e5e5e5` hairline borders. Avoid heavy shadows (`shadow-apple-product` removed; use `0 1px 2px rgba(0,0,0,0.04)` max).
- **Typography:** Clean sans + monospace for IDs, timestamps, byte speeds, and quotas (`tabular-nums` on all counters, percentages, and dates).
- **Icons (`lucide-react`):** Standardized `strokeWidth={1.65}` (`16px` inside buttons/nav, `14px` inside badges/alerts).
- **User Warnings & Feedback:**
  - **Toast Layer (`sonner`)**: Sharp `6px` radius toasts in bottom-right for instant async feedback (`"Draft saved"`, `"Video queued"`, `"Instagram token expired"` with `"Reconnect"` action button).
  - **Inline Pre-Flight Warnings**: Compact `6px` radius amber/rose callouts with `1px` border directly next to the relevant control (e.g., inside `SchedulePicker` when FB >30d, or inside `ChannelSelector` when IG is incompatible).

---

## 3. NPM Modules & Components Needed

### 3.1 NPM Packages to Install
1. **`sonner`** — Minimalist, accessible toast notifications (fits sharp `6px` styling cleanly).
2. **`zod`** — Strict schema validation for API routes, webhooks, and env config.
3. **`@upstash/qstash`** — Delayed webhook & retry queue for exact-time Instagram Reels scheduling on Vercel Hobby.
4. **`cmdk`** *(optional, high-value)* — Fast `⌘K` Command Palette to jump between pages, drafts, and actions.

### 3.2 Core UI Component Primitives to Build/Refactor (`src/components/ui/`)
Replace `src/components/ui/apple/*` with a clean, sharp, token-strict UI kit:
- `Button` (`2px`/`4px` radius, `sm` / `md`, `primary` / `secondary` / `ghost` / `danger`)
- `Card` (`6px` radius, `1px` hairline border, zero blur)
- `Badge` (`4px` radius, semantic `neutral` / `success` / `warning` / `error` + platform tags)
- `AlertBanner` (`6px` radius, compact inline warning/error/success with optional action button)
- `Modal` / `Dialog` (`8px` radius, ESC + backdrop close, accessible focus)
- `Tooltip` (clean `4px` radius dark tooltip for collapsed sidebar icons & disabled states)
- `AppShell` (`CollapsibleSidebar` + `TopBar` + `Toaster`)

---

## 4. Skills Needed (Existing + Custom `antislop`)

### 4.1 Existing Installed Skills to Use
- **`gsd-new-milestone`** / **`gsd-plan-phase`** / **`gsd-execute-phase`** — Structured milestone planning & execution.
- **`frontend-design`** & **`ui-skills`** & **`web-design-guidelines`** — Clean layout hierarchy, accessibility, and responsive constraints.
- **`error-handling-patterns`** & **`systematic-debugging`** — API failure modes, retries, and boundary handling.
- **`writing-skills`** — To author and register our custom `antislop` skill properly.

### 4.2 Custom Skill to Add: `antislop`
A dedicated guardrail skill enforcing:
1. **Strict Radius Ceiling:** Never exceed `8px` (`2px`, `4px`, `6px`, max `8px`). Zero `rounded-2xl`, `rounded-3xl`, or pill buttons on rectangular UI.
2. **Zero Dual-Nav / Zero Layout Bloat:** One clear navigation shell, max 1 primary CTA per header.
3. **No AI-Slop Aesthetics:** No gratuitous purple/pink gradients, no glassmorphism blur cards on white backgrounds, no decorative emojis in headers, no oversized marketing hero cards inside authenticated app pages.
4. **Information Density & Alignment:** Consistent `4px`/`8px` spacing grid, `tabular-nums` for numbers, concise 1-line microcopy, and honest error/warning states.

---

## 5. Recommended Milestone v3.0 Phase Breakdown

When you run `/gsd-new-milestone`, we can organize it into 4 focused phases:
1. **Phase 11 — Crash Protection, Zod Validation & Error Boundaries**: API `zod` schemas, global `error.tsx`, stale task timeout cleanup, pre-flight video/date/token checks, and safe scheduling guardrails.
2. **Phase 12 — Instagram Background Scheduler & Calendar Sync**: Supabase Storage upload flow, Upstash QStash 2-step IG worker (`/initiate` + `/publish` with idempotency lock), and Calendar reschedule/cancel sync for YT/FB/IG.
3. **Phase 13 — `antislop` Skill, Design Tokens (`<= 8px`) & App Shell**: Create `antislop` skill, update `tailwind.config.ts`, install `sonner`, build `AppShell` (collapsible sidebar + minimal top bar), and build sharp UI primitives.
4. **Phase 14 — Full UI/UX Page Reconstruction**: Refactor `/dashboard`, `/channels`, `/upload`, `/calendar`, `/analytics`, `/history`, and `/login` onto the new minimalist UI layer with inline warnings and toasts.
