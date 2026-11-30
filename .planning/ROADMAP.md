# Social-Hub: Roadmap (Milestone 2 - V2)

## Milestone 2: Multi-Platform Expansion (Meta Suite, AI Engine, Content Calendar, Analytics)

```mermaid
flowchart TD
    M1["Milestone 1: YouTube V1 Core (Shipped v1.0)"] --> P7["Phase 7: Meta Integration Engine (Separated FB & IG)"]
    P7 --> P8["Phase 8: AI Content Engine (Gemini 2.0 Integration)"]
    P8 --> P9["Phase 9: Interactive Content Calendar & Batch Queue"]
    P9 --> P10["Phase 10: Cross-Platform Analytics Dashboard"]
```

---

### Archive Reference
- [x] **Milestone 1 (v1.0)**: Shipped 2026-11-29. See [.planning/milestones/v1.0-ROADMAP.md](milestones/v1.0-ROADMAP.md) and [.planning/milestones/v1.0-REQUIREMENTS.md](milestones/v1.0-REQUIREMENTS.md).

---

### [x] Phase 7: Meta Integration Engine (Separated Facebook Pages & Instagram Reels)
- [x] Implement separated Facebook Pages OAuth 2.0 flow (`/api/auth/facebook/connect`, `/api/auth/facebook/callback`) with scopes `pages_show_list,pages_manage_posts,pages_read_engagement`.
- [x] Implement separated Instagram OAuth flow (`/api/auth/instagram/connect`, `/api/auth/instagram/callback`) with direct Instagram account verification and scopes `instagram_basic,instagram_content_publish`.
- [x] Support both dedicated credentials (`FACEBOOK_APP_ID`, `INSTAGRAM_APP_ID`) and unified (`META_APP_ID`).
- [x] Build Meta Channel Manager on `/channels`: discover and connect Facebook Pages and verified Instagram accounts with platform-filtered tabs ("All", "YouTube", "Facebook", "Instagram").
- [x] Implement Facebook Video/Reels publishing pipeline via Graph API resumable upload protocol.
- [x] Implement Instagram Reels publishing pipeline via Graph API container creation and release endpoints.
- [x] Update `UploadWizard` channel selector and multi-platform dispatcher to broadcast to YouTube, Facebook, and Instagram concurrently.
- [x] Provide standalone setup guides: `docs/FACEBOOK_SETUP_GUIDE.md` and `docs/INSTAGRAM_SETUP_GUIDE.md`.

### [x] Phase 8: AI Content Engine (Gemini-Powered Metadata & Hashtags)
- [x] Integrate Google Gemini API client with API key management and server actions.
- [x] Build "Generate with AI" modal and metadata copilot inside `UploadWizard`.
- [x] Support viral title generation (3 creative variants: click-worthy, educational, story-driven).
- [x] Generate SEO video descriptions with chapters/timestamps and call-to-actions.
- [x] Generate platform-specific YouTube tags and Facebook/Instagram hashtags with 1-click apply.

### [x] Phase 9: Interactive Content Calendar & Batch Publishing Queue
- [x] Build Apple-styled Content Calendar view on `/calendar` (month, week, and day grid).
- [x] Render color-coded platform drop cards with scheduled times, thumbnail previews, and channel badges.
- [x] Support interactive rescheduling (drag-and-drop or modal time adjustment).
- [x] Implement Batch Video Uploader to queue multiple video drafts simultaneously.
- [x] Automated staggered scheduling engine (e.g., distribute 5 videos across consecutive days).

### [x] Phase 10: Cross-Platform Analytics & Intelligence Dashboard
- [x] Integrate YouTube Data API v3 Analytics (views, likes, comments, watch time).
- [x] Integrate Meta Graph API Insights (Page video views, Instagram Reels plays and engagement).
- [x] Build unified Analytics Dashboard on `/analytics` with Apple-styled metric tiles.
- [x] Render interactive comparative performance charts (views and engagement by platform over time).
- [x] Implement top-performing content leaderboard with best-performing drop time insights.
