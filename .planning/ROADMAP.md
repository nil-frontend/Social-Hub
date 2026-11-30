# Social-Hub: Roadmap (Milestone 2 - V2)

## Milestone 2: Multi-Platform Expansion (Meta Suite, AI Engine, Content Calendar, Analytics)

```mermaid
flowchart TD
    M1["Milestone 1: YouTube V1 Core (Shipped v1.0)"] --> P7["Phase 7: Meta Integration Engine (Facebook & Instagram)"]
    P7 --> P8["Phase 8: AI Content Engine (Gemini 2.0 Integration)"]
    P8 --> P9["Phase 9: Interactive Content Calendar & Batch Queue"]
    P9 --> P10["Phase 10: Cross-Platform Analytics Dashboard"]
```

---

### Archive Reference
- [x] **Milestone 1 (v1.0)**: Shipped 2026-11-29. See [.planning/milestones/v1.0-ROADMAP.md](milestones/v1.0-ROADMAP.md) and [.planning/milestones/v1.0-REQUIREMENTS.md](milestones/v1.0-REQUIREMENTS.md).

---

### [x] Phase 7: Meta Integration Engine (Facebook Pages & Instagram Reels)
- [x] Implement Meta Graph API OAuth 2.0 flow supporting Facebook login and token exchange for long-lived Page and Instagram Business access tokens.
- [x] Build Meta Channel Manager on `/channels`: discover and connect Facebook Pages and linked Instagram accounts.
- [x] Implement Facebook Video/Reels publishing pipeline via Graph API resumable upload protocol.
- [x] Implement Instagram Reels publishing pipeline via Graph API container creation and release endpoints.
- [x] Update `UploadWizard` channel selector and multi-platform dispatcher to broadcast to YouTube, Facebook, and Instagram concurrently.

### [ ] Phase 8: AI Content Engine (Gemini-Powered Metadata & Hashtags)
- [ ] Integrate Google Gemini API client with API key management and server actions.
- [ ] Build "Generate with AI" modal and metadata copilot inside `UploadWizard`.
- [ ] Support viral title generation (3 creative variants: click-worthy, educational, story-driven).
- [ ] Generate SEO video descriptions with chapters/timestamps and call-to-actions.
- [ ] Generate platform-specific YouTube tags and Facebook/Instagram hashtags with 1-click apply.

### [ ] Phase 9: Interactive Content Calendar & Batch Publishing Queue
- [ ] Build Apple-styled Content Calendar view on `/calendar` (month, week, and day grid).
- [ ] Render color-coded platform drop cards with scheduled times, thumbnail previews, and channel badges.
- [ ] Support interactive rescheduling (drag-and-drop or modal time adjustment).
- [ ] Implement Batch Video Uploader to queue multiple video drafts simultaneously.
- [ ] Automated staggered scheduling engine (e.g., distribute 5 videos across consecutive days).

### [ ] Phase 10: Cross-Platform Analytics & Intelligence Dashboard
- [ ] Integrate YouTube Data API v3 Analytics (views, likes, comments, watch time).
- [ ] Integrate Meta Graph API Insights (Page video views, Instagram Reels plays and engagement).
- [ ] Build unified Analytics Dashboard on `/analytics` with Apple-styled metric tiles.
- [ ] Render interactive comparative performance charts (views and engagement by platform over time).
- [ ] Implement top-performing content leaderboard with best-performing drop time insights.
