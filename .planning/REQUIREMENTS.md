# Social-Hub: Requirements Matrix (Milestone 2 - V2)

**Milestone**: V2 - Multi-Platform Expansion (Meta Suite, AI Engine, Content Calendar, Analytics)  
**Status**: Shipped & Enhanced with Separated OAuth Flows

---

## 1. Meta Integration Suite: Facebook Pages & Instagram Reels (META-EXP)
- [x] **META-01a**: Dedicated Facebook OAuth 2.0 flow (`/api/auth/facebook/connect`, `/api/auth/facebook/callback`) requesting `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, isolating Facebook Page imports without requiring Business Verification.
- [x] **META-01b**: Dedicated Instagram OAuth flow (`/api/auth/instagram/connect`, `/api/auth/instagram/callback`) requesting `instagram_basic`, `instagram_content_publish`, isolating Instagram accounts with direct Instagram verification.
- [x] **META-01c**: Unified/legacy Meta OAuth fallback (`/api/auth/meta/connect`, `/api/auth/meta/callback`) supporting both unified `META_APP_ID` or separated `FACEBOOK_APP_ID` and `INSTAGRAM_APP_ID`.
- [x] **META-02**: Channel listing & discovery for Facebook Pages and verified Instagram Professional / Creator accounts with platform-filtered tabs ("All", "YouTube", "Facebook", "Instagram").
- [x] **META-03**: Secure AES-256-GCM storage and automated token exchange for long-lived Page and Instagram User access tokens.
- [x] **META-04**: Facebook Video & Reel publishing via Graph API resumable upload protocol (`/{page-id}/videos` & `/{page-id}/video_reels`).
- [x] **META-05**: Instagram Reels publishing via the Instagram Graph API container endpoint (`/{ig-user-id}/media` with `media_type=REELS` and `/{ig-user-id}/media_publish`).
- [x] **META-06**: Integrated multi-platform channel selector in `UploadWizard` allowing simultaneous broadcast to YouTube channels, Facebook Pages, and Instagram accounts in one distribution job.
- [x] **META-07**: Complete documentation and setup guides: `docs/FACEBOOK_SETUP_GUIDE.md` and `docs/INSTAGRAM_SETUP_GUIDE.md`.

## 2. AI Content Engine: Gemini-Powered Metadata Generation (AI-GEN)
- [x] **AI-01**: Integration with Google Gemini API (gemini-2.0-flash / gemini-1.5-pro) via Next.js Server Actions.
- [x] **AI-02**: "Generate with AI" modal and inline helper in `UploadWizard`: analyzes uploaded video title, draft notes, or user prompt to generate 3 viral title alternatives.
- [x] **AI-03**: AI Description Generator: Produces structured video descriptions with auto-generated chapters/timestamps, key takeaways, and call-to-actions.
- [x] **AI-04**: AI Tag & Hashtag Generator: Produces optimized YouTube search tags (under 500 characters) and platform-specific Instagram/Facebook hashtags (`#shorts`, `#reels`, niche tags).
- [x] **AI-05**: 1-click "Apply to Form" action allowing creators to instantly populate metadata fields.

## 3. Interactive Content Calendar & Batch Queue (CAL-QUEUE)
- [x] **CAL-01**: Apple-styled monthly, weekly, and daily Content Calendar view (`/calendar`) showing all scheduled drops across YouTube, Facebook, and Instagram.
- [x] **CAL-02**: Color-coded platform cards on the calendar (YouTube Red, Facebook Blue, Instagram Gradient/Purple) displaying video title, time, and target channel.
- [x] **CAL-03**: Interactive drag-and-drop or 1-click modal to reschedule scheduled drops directly on the calendar.
- [x] **CAL-04**: Batch Video Uploader: Queue multiple video files simultaneously, assigning individual metadata and staggered release dates/times.
- [x] **CAL-05**: Bulk status monitor tracking parallel rendering and upload pipelines across queued batch jobs.

## 4. Cross-Platform Analytics & Performance Dashboard (ANALYTICS)
- [x] **ANA-01**: YouTube Data API v3 Analytics integration fetching view counts, like counts, comment counts, and estimated minutes watched.
- [x] **ANA-02**: Meta Graph API Insights integration fetching Facebook Page video views, reach, and Instagram Reels plays and likes.
- [x] **ANA-03**: Unified Analytics page (`/analytics`) featuring Apple-styled metric summary cards (Total Cross-Platform Views, Overall Engagement Rate, Top-Performing Channel).
- [x] **ANA-04**: Interactive cross-platform performance comparison chart (views over time broken down by platform: YouTube vs Facebook vs Instagram).
- [x] **ANA-05**: Content performance leaderboard identifying top viral videos and highest-converting release time slots.
