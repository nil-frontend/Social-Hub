# Phase 9: Interactive Content Calendar & Batch Publishing Queue - Research

**Date:** 2026-11-30  
**Phase:** 09-content-calendar-batch-queue  
**Milestone:** 2 (V2 - Multi-Platform Expansion & AI Content Studio)

---

## 1. Domain & Architecture Analysis

### Current Schema & State
- **Drafts (`public.video_drafts`)**:
  - Contains `scheduled_publish_at TIMESTAMP WITH TIME ZONE NULL`.
  - Holds `title`, `description`, `tags`, `category_id`, `privacy_status`, `thumbnail_url`, `original_filename`.
- **Publish Tasks (`public.publish_tasks`)**:
  - Relates `draft_id` with `social_account_id`.
  - Tracks execution `status` (`pending`, `uploading`, `processing`, `published`, `failed`), `platform_video_id`, and `completed_at`.
- **Social Accounts (`public.social_accounts`)**:
  - Has `platform` (`youtube`, `facebook`, `instagram`), `account_name`, `account_avatar_url`.

### Calendar Data Model Needs
To provide a fast, responsive calendar without client-side waterfalls:
1. Query all video drafts where `scheduled_publish_at IS NOT NULL` OR where a publish task was created for a specific window.
2. Group by date string (`YYYY-MM-DD`) and sort chronologically by time.
3. Color-code by platform:
   - **YouTube**: `#ef4444` (Action Red / Soft Red)
   - **Facebook**: `#1877f2` (Meta Blue)
   - **Instagram**: `#e1306c` / Gradient (Instagram Pink/Purple)

### Rescheduling Logic
- When a user reschedules a drop on the calendar, we update `video_drafts.scheduled_publish_at` for that draft.
- If a publish task has already been scheduled or is pending, its associated release date/time in any future background worker is synced.
- If a video has already been published to YouTube / Facebook / Instagram, the card indicates "Published" (read-only history with direct watch link), whereas "Scheduled" drops are fully editable and draggable.

### Batch Queue & Staggered Scheduling
- Content creators batch produce videos (e.g., 5-10 YouTube Shorts / Instagram Reels at a time).
- Manually calculating dates ("Video 1 tomorrow at 2 PM, Video 2 day after at 2 PM...") is tedious.
- The **Staggered Scheduling Engine**:
  - Starting timestamp $T_0$.
  - Offset interval $\Delta t$ (e.g. +24 hours, +48 hours, +4 hours).
  - Formula:
    $$T_i = T_0 + i \times \Delta t \quad (i = 0, 1, \dots, n-1)$$
  - Creator can visually tweak any individual drop before confirming the batch.

---

## 2. Design System Alignment (`DESIGN.md`)
- **Apple Calendar Aesthetic**:
  - Clean minimalist month grid, hairline column dividers (`border-apple-hairline`).
  - Active day pill indicator (`bg-apple-blue text-white`).
  - Drop chips with rounded pill borders, platform favicon, and subtle colored backgrounds (`bg-red-50 text-red-800`, `bg-blue-50 text-blue-800`, `bg-pink-50 text-pink-800`).
  - Frosted glass control bar with segmented control for Month / Week / Day view.

---

## 3. Plan Wave Structure
- **Wave 1**: Plan 09-01 — Calendar Server Actions & Scheduled Drops Engine
- **Wave 2**: Plan 09-02 — Apple-Styled Content Calendar Page & Reschedule Modal (`/calendar`)
- **Wave 3**: Plan 09-03 — Batch Video Uploader & Staggered Scheduling Queue
