# Instagram Professional & Reels OAuth Setup Guide

This guide walks you through setting up dedicated **Instagram OAuth** verified directly by Instagram for automated Reels publishing in Social-Hub.

---

## Overview: How Instagram Verification Works

For automated Reels publishing via the Instagram Graph API:
1. **Your Instagram Account must be Professional**: Personal accounts do not support API publishing. Switching to a free **Creator** or **Business** account takes 30 seconds inside the Instagram mobile app.
2. **Direct Instagram Verification**: In Development mode, you register your Instagram account as an **Instagram Tester**. Instagram sends an invite directly to your Instagram profile settings, where you tap **Accept**. This verifies your account directly with Instagram!
3. **Dedicated OAuth Flow**: Clicking **+ Add Instagram** in Social-Hub initiates a dedicated authorization flow with Instagram scopes (`instagram_basic,instagram_content_publish,instagram_manage_insights,pages_show_list`), and saves exclusively your Instagram account into your dashboard.

---

## Step 1: Switch Instagram Account to Professional (Creator / Business)

If your account is currently personal:
1. Open the **Instagram** app on your phone.
2. Go to your **Profile** &rarr; tap the **Menu** (three lines in top right) &rarr; **Settings and privacy**.
3. Scroll down and tap **Account type and tools** &rarr; **Switch to professional account**.
4. Select **Creator** (recommended for individuals) or **Business**.
5. Pick a category (e.g., Video Creator) &rarr; tap **Done**.
> [!NOTE]
> This is 100% free and takes less than 1 minute.

---

## Step 2: Add Instagram Product to Your Meta App

1. Go to [Meta for Developers](https://developers.facebook.com/apps/).
2. Select your app (or create a new app of type **Other &rarr; Consumer/None** without a business portfolio).
3. On the **Dashboard**, look under **Available Products** (as seen in your dashboard screenshot):
   - Locate **Instagram** ("Allow creators and businesses to manage messages and comments, publish content, track insights...").
   - Click the **Set up** button next to Instagram!
4. In the left sidebar, click **Instagram** (or **Instagram Basic Display / API** depending on portal view).

---

## Step 3: Configure Valid OAuth Redirect URIs for Instagram

1. In the left sidebar under your Instagram product settings:
2. Look for **Valid OAuth Redirect URIs** (or **Client OAuth settings**).
3. Add the following redirect URIs:
   - For local development:
     ```
     http://localhost:3000/api/auth/instagram/callback
     ```
   - For live production:
     ```
     https://social-hub.nilstudio.dpdns.org/api/auth/instagram/callback
     ```
4. Click **Save Changes**.

---

## Step 4: Verify Your Instagram Account (Add as Instagram Tester)

Because the app is in Development mode, you verify your Instagram account directly:
1. In the left sidebar, click **App roles** &rarr; **Roles**.
2. Scroll down to **Instagram Testers** (or **Testers**).
3. Click **Add Instagram Testers**.
4. Enter your Instagram handle (e.g., `your_instagram_handle`) &rarr; click **Submit**.
5. **Accept Verification on Instagram**:
   - Open a browser on your phone or PC and go to [https://www.instagram.com/accounts/manage_access/](https://www.instagram.com/accounts/manage_access/) (or in mobile app: **Settings** &rarr; **Website Permissions** &rarr; **Apps and Websites** &rarr; **Tester Invites**).
   - Click **Accept** on the pending invite from your App!
   - Your Instagram account is now verified and authorized!

---

## Step 5: Get App ID & App Secret

1. In the left sidebar, click **App settings** &rarr; **Basic**.
2. Copy:
   - **App ID**: e.g., `1234567890123456`
   - **App Secret**: Click **Show** and copy.

---

## Step 6: Add Credentials to `.env.local`

In your `Social-Hub` folder, add to `.env.local`:

```bash
# Instagram App Credentials (or you can use META_APP_ID / META_APP_SECRET)
INSTAGRAM_APP_ID=your_instagram_app_id_here
INSTAGRAM_APP_SECRET=your_instagram_app_secret_here

# App Domain
NEXT_PUBLIC_APP_URL=https://social-hub.nilstudio.dpdns.org
```

> [!TIP]
> If you are using the same Meta App for both Facebook and Instagram, you can simply set:
> ```bash
> META_APP_ID=your_meta_app_id_here
> META_APP_SECRET=your_meta_app_secret_here
> ```
> Social-Hub automatically uses `META_APP_ID` as the default for both Facebook and Instagram!

---

## Step 7: Connect Instagram in Social-Hub

1. In Social-Hub, navigate to `/channels`.
2. Click the pink gradient button: **+ Add Instagram**.
3. Authorize your verified Instagram Professional account.
4. Social-Hub imports and securely encrypts your token, redirecting back to `/channels?status=instagram_connected`.
5. You can now publish Reels directly to Instagram alongside YouTube and Facebook!

> [!NOTE]
> **Real Reels Views & Shares in Analytics:** `instagram_basic` + `instagram_content_publish` provide live Reel Likes, Comments, Permalinks, and Thumbnails. To also unlock live Instagram **Views** and **Shares** on `/analytics`, enable `instagram_manage_insights` in your Meta App / Unified Login Configuration and reconnect your Instagram account in `/channels`. Without that permission, Social-Hub displays `0` views (alongside a notice banner) rather than showing fake estimates.
