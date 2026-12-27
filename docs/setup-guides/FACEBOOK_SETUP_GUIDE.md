# Facebook Pages OAuth Setup Guide

This guide walks you through connecting your **Facebook Pages** to Social-Hub with zero business verification roadblocks.

---

## Why did you see "Business Verification is required"?
If you created an app of type **"Business"** and selected **"Facebook Login for Business"**, Meta requires legal enterprise documents (tax ID, business license) before allowing you to save Redirect URIs.

**The Fix**: Create an app with type **"Other" &rarr; "Consumer" (or "None")** and attach standard **Facebook Login**. This bypasses business verification entirely and gives you instant development access to your own Facebook Pages.

---

## Step 1: Create a Personal / Developer App (No Business Verification)

1. Open [Meta for Developers](https://developers.facebook.com/apps/).
2. Click **Create App** (green or blue button in the top right).
3. When asked: **"What do you want your app to do?"**:
   - Select **Other** &rarr; Click **Next**.
4. When asked for **App Type**:
   - Select **Consumer** (or **None** if visible) &rarr; Click **Next**.
   > [!IMPORTANT]
   > Do **NOT** select "Business". Consumer/None apps never require Business Portfolio verification!
5. In **App Details**:
   - **App Name**: `Social-Hub Facebook` (or any name you prefer).
   - **App Contact Email**: Your personal email.
   - **Business Portfolio**: Leave as **"No business portfolio selected"**.
6. Click **Create App** and enter your Facebook password if prompted.

---

## Step 2: Add Facebook Login Product

1. On your new app's **Dashboard**, look under **Available Products**.
2. Find **Facebook Login** (NOT "Facebook Login for Business") &rarr; Click **Set up**.
3. Choose **Web** as the platform.
4. When asked for Site URL, you can enter:
   - For local: `http://localhost:3000`
   - For production: `https://social-hub.nilstudio.dpdns.org`
   - Click **Save**.

---

## Step 3: Configure Valid OAuth Redirect URIs

1. In the left sidebar under **Facebook Login**, click **Settings**.
2. Scroll to the **Valid OAuth Redirect URIs** field.
3. Paste the following exact URLs:
   - Local development:
     ```
     http://localhost:3000/api/auth/facebook/callback
     ```
   - Live production:
     ```
     https://social-hub.nilstudio.dpdns.org/api/auth/facebook/callback
     ```
4. Click **Save Changes** at the bottom right. Notice that it saves immediately without any "Advanced Access" or "Business verification" errors!

---

## Step 4: Get App ID & App Secret

1. In the left sidebar, click **App settings** &rarr; **Basic**.
2. You will see:
   - **App ID**: e.g., `1234567890123456`
   - **App Secret**: Click **Show** (enter your password) and copy the secret string.

---

## Step 5: Add Credentials to `.env.local`

In your `Social-Hub` folder, edit `.env.local` and add:

```bash
# Facebook App Credentials (or you can use META_APP_ID / META_APP_SECRET)
FACEBOOK_APP_ID=your_facebook_app_id_here
FACEBOOK_APP_SECRET=your_facebook_app_secret_here

# Also set production or local app URL
NEXT_PUBLIC_APP_URL=https://social-hub.nilstudio.dpdns.org
```

---

## Step 6: Connect Facebook Page in Social-Hub

> **Development Mode Tester Onboarding:** While the Meta app is in Development Mode, invited creators first submit their personal **Facebook Profile ID**, username, or profile URL in `/channels` (**Facebook Tester Verification Queue**). Once an admin adds the profile under Meta **App Roles → Testers** and marks the request **Invite Sent**, the creator accepts the invite at `https://developers.facebook.com/requests/` before clicking **Add Facebook**.

1. Open Social-Hub and navigate to `/channels`.
2. Click **Add Facebook** (opens the pre-connect checklist modal).
3. Facebook will prompt you to select which Pages you want Social-Hub to manage.
4. Confirm permissions (`pages_show_list`, `pages_manage_posts`, `pages_read_engagement`, `read_insights`).
5. You will be redirected back to `/channels?status=facebook_connected`.
6. Your Facebook Page is now authenticated and ready for video/post distribution!
