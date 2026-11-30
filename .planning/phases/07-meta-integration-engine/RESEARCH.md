# Phase 7 Research: Meta Graph API Integration (Facebook Pages & Instagram Reels)

## Executive Summary
This document provides the technical blueprint and architecture for integrating **Facebook Pages** and **Instagram Reels** into Social-Hub. The integration leverages Meta Graph API v21.0/v22.0 to support OAuth connection, multi-account discovery, long-lived token management, and resumable video/reel publishing alongside existing YouTube distribution.

---

## 1. Meta OAuth 2.0 & Token Architecture

### 1.1 Meta App & Permissions
The integration connects to a Meta Developer App in "Business" or "Consumer" type with the following permissions:
- `pages_show_list`: Allows discovering Facebook Pages managed by the creator.
- `pages_read_engagement`: Allows reading Page metadata (name, avatar, follower counts).
- `pages_manage_posts`: Allows publishing posts, videos, and Reels to Facebook Pages.
- `instagram_basic`: Allows reading Instagram Professional / Creator account details connected to the Page.
- `instagram_content_publish`: Allows creating and publishing Instagram Reels.

### 1.2 Multi-Stage Token Exchange
1. **Authorization Code**:
   Redirect creator to Meta OAuth dialog:
   ```
   https://www.facebook.com/v21.0/dialog/oauth?
     client_id={META_APP_ID}&
     redirect_uri={REDIRECT_URI}&
     state={CSRF_NONCE}&
     scope=pages_show_list,pages_read_engagement,pages_manage_posts,instagram_basic,instagram_content_publish&
     response_type=code
   ```

2. **Short-Lived User Access Token**:
   Exchange code at `oauth/access_token` (valid ~1-2 hours).

3. **Long-Lived User Access Token**:
   Exchange short-lived token using `grant_type=fb_exchange_token`:
   ```
   GET https://graph.facebook.com/v21.0/oauth/access_token?
     grant_type=fb_exchange_token&
     client_id={META_APP_ID}&
     client_secret={META_APP_SECRET}&
     fb_exchange_token={SHORT_LIVED_TOKEN}
   ```
   Yields a user token valid for 60 days.

4. **Permanent Page Access Tokens**:
   Fetch user accounts via `/me/accounts`:
   ```
   GET https://graph.facebook.com/v21.0/me/accounts?
     fields=id,name,picture{url},access_token,category,instagram_business_account{id,username,profile_picture_url}&
     access_token={LONG_LIVED_USER_TOKEN}
   ```
   **Key Architectural Benefit**: Page access tokens generated from a long-lived user token **never expire** (Meta specifies `expires_in: 0`), preventing unexpected publishing failures.

5. **Token Storage**:
   Page and Instagram tokens are encrypted at rest using AES-256-GCM (`src/lib/crypto.ts`) and stored in `public.social_accounts` under `platform = 'facebook'` and `platform = 'instagram'`.

---

## 2. Facebook Page Video & Reels Publishing Protocol

### 2.1 Resumable Upload Workflow
Facebook Graph API provides chunked resumable upload on `/{page-id}/videos`:

1. **Start Phase**:
   ```http
   POST https://graph.facebook.com/v21.0/{page-id}/videos
   Authorization: Bearer {PAGE_ACCESS_TOKEN}
   Content-Type: application/json

   {
     "upload_phase": "start",
     "file_size": 25482910
   }
   ```
   *Response*: `upload_session_id`, `video_id`, `start_offset`, `end_offset`.

2. **Transfer Phase**:
   Streams binary chunks (aligned to 4MB-10MB):
   ```http
   POST https://graph.facebook.com/v21.0/{page-id}/videos
   Authorization: Bearer {PAGE_ACCESS_TOKEN}
   Content-Type: multipart/form-data

   upload_phase=transfer
   upload_session_id={SESSION_ID}
   start_offset={START_OFFSET}
   video_file_chunk=@chunk.mp4
   ```

3. **Finish Phase**:
   Finalizes metadata, title, description, and privacy/schedule:
   ```http
   POST https://graph.facebook.com/v21.0/{page-id}/videos
   Authorization: Bearer {PAGE_ACCESS_TOKEN}
   Content-Type: application/json

   {
     "upload_phase": "finish",
     "upload_session_id": "{SESSION_ID}",
     "title": "{TITLE}",
     "description": "{DESCRIPTION}",
     "published": true,
     "scheduled_publish_time": "{UNIX_TIMESTAMP}" (optional)
   }
   ```

---

## 3. Instagram Reels Publishing Protocol

Instagram Graph API follows an asynchronous Container-Publishing lifecycle:

### 3.1 Step 1: Create Reel Container
```http
POST https://graph.facebook.com/v21.0/{ig-user-id}/media
Authorization: Bearer {USER_OR_PAGE_ACCESS_TOKEN}
Content-Type: application/json

{
  "media_type": "REELS",
  "upload_type": "resumable",
  "caption": "{TITLE_AND_HASHTAGS}",
  "share_to_feed": true
}
```
*Response*: Container ID (`id`) and Resumable Upload URI on `rupload.facebook.com`.

### 3.2 Step 2: Upload Video Bytes
Stream video binary chunks directly to the upload URI with headers:
- `offset`: 0
- `file_size`: `{SIZE}`
- `Content-Type`: `application/octet-stream`

### 3.3 Step 3: Poll Status Container
Query container readiness:
```http
GET https://graph.facebook.com/v21.0/{container-id}?fields=status_code,status
```
When `status_code` transitions to `FINISHED` (or error if `ERROR`), proceed to publish.

### 3.4 Step 4: Publish Reel
```http
POST https://graph.facebook.com/v21.0/{ig-user-id}/media_publish
Content-Type: application/json

{
  "creation_id": "{container-id}"
}
```
*Response*: Media ID `{ id: "179..." }`. Permalinks map to `https://www.instagram.com/reel/{code}/`.

---

## 4. UI & Orchestrator Integration

### 4.1 Channels View (`/channels`)
- Split or tabbed account cards:
  - **YouTube Channels**: Connected with Google avatar, subscriber count, and red YouTube pill.
  - **Facebook Pages**: Connected with Page avatar, category, and blue Facebook pill.
  - **Instagram Accounts**: Connected with IG handle, avatar, follower count, and gradient Instagram pill.
- Action Buttons:
  - "+ Add YouTube Channel"
  - "+ Add Facebook & Instagram" (launches Meta OAuth dialog)

### 4.2 Multi-Channel Selector & Modal (`UploadWizard`)
- Visual channel selection grouped by platform:
  - Select all YouTube, select all Facebook Pages, select all Instagram accounts, or pick individually.
- Distribution Confirm Modal:
  - Summarizes channels with platform iconography and per-platform metadata adaptation (e.g. hashtags for IG, tags for YT).

### 4.3 History & Dashboard (`/history`, `/dashboard`)
- Activity row includes platform badge (`YouTube`, `Facebook`, `Instagram`).
- Live watch links route to `youtu.be/{id}`, `facebook.com/{id}`, or `instagram.com/reel/{id}`.
