# Phase 10: Cross-Platform Analytics & Intelligence Dashboard - Research

**Date:** 2026-11-30  
**Phase:** 10-cross-platform-analytics  
**Milestone:** 2 (V2 - Multi-Platform Expansion & AI Content Studio)

---

## 1. Domain & API Architecture Analysis

### YouTube Data API v3 Statistics
- **Endpoint**: `GET https://www.googleapis.com/youtube/v3/videos?part=statistics,snippet&id={ids}`
- **Batch capability**: Accepts up to 50 comma-delimited video IDs in a single query.
- **Fields returned**:
  - `statistics.viewCount`
  - `statistics.likeCount`
  - `statistics.commentCount`
- **Channel totals**: `GET https://www.googleapis.com/youtube/v3/channels?part=statistics&mine=true` returns overall channel lifetime views and subscribers.
- **Authentication**: Uses stored encrypted Google OAuth refresh token exchanged for a valid access token via `getValidAccessToken()`.

### Meta Graph API v21.0 Video & Reel Insights
- **Facebook Page Videos**:
  - `GET /{video-id}?fields=views,likes.summary(true),comments.summary(true)`
  - `GET /{video-id}/video_insights?metric=total_video_views,total_video_view_time`
  - Uses the Page Access Token.
- **Instagram Reels**:
  - `GET /{media-id}/insights?metric=plays,reach,saved,likes,comments,shares`
  - `GET /{media-id}?fields=like_count,comments_count`
  - Uses the Instagram User Access Token.

### Published Video Discovery
- `public.publish_tasks` records contain:
  - `platform_video_id`: YouTube video ID, Facebook video ID, or Instagram media ID.
  - `platform_video_url`: Direct public watch link.
  - `status`: `'published'`.
  - `completed_at`: Timestamp when the video went live.
  - `social_account_id`: Links to target channel with platform, channel title, avatar.
  - `draft_id`: Links to video draft with title, description, thumbnail.

---

## 2. Interactive SVG Visualization Architecture
- **Constraints**: React 19 / Next.js 15.2. Heavy external charting libraries (like old Recharts) often fail npm resolution with React 19 peer dependencies.
- **Solution**: Native Apple-styled responsive SVG components.
  - Ultra-crisp rendering on Retina displays.
  - Zero hydration mismatch, sub-millisecond render time, zero runtime dependencies.
  - Smooth Bézier curves using SVG path commands (`M`, `C`, `L`).
  - Subtle gradient area fills beneath lines:
    - YouTube: Red gradient (`rgba(239, 68, 68, 0.15)` to `transparent`)
    - Facebook: Blue gradient (`rgba(24, 119, 242, 0.15)` to `transparent`)
    - Instagram: Pink gradient (`rgba(225, 48, 108, 0.15)` to `transparent`)
  - Frosted glass interactive cursor tooltip on mouse hover (`pointer-events-none`).

---

## 3. Plan Wave Structure
- **Wave 1**: Plan 10-01 — Multi-Platform Analytics Fetcher & Server Actions
- **Wave 2**: Plan 10-02 — Apple-Styled Metric Cards & Interactive SVG Comparison Charts
- **Wave 3**: Plan 10-03 — Content Performance Leaderboard, Release Slot Insights & Navigation
