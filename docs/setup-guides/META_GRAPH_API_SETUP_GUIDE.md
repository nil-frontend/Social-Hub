# Meta Graph API Setup Guide (Facebook Pages & Instagram Reels)

This guide walks you through configuring your Meta Developer App to connect **Facebook Pages** and **Instagram Professional / Creator accounts** to Social-Hub.

---

## 1. Create a Meta for Developers App

> [!IMPORTANT]
> **Do NOT select "Business" type!**
> Meta now strictly requires legal company paperwork (official business registration, tax IDs, utility bills) for "Business" type apps.
> Always select **"Other" &rarr; "Consumer"** (or **"None"**), which requires **zero business verification** and works immediately for solo creators and developers.

1. Go to the [Meta for Developers Portal](https://developers.facebook.com/).
2. Log in with your Facebook account.
3. In the top navigation, click **"My Apps"** &rarr; **"Create App"**.
4. When asked *"What do you want your app to do?"*:
   - Scroll to the bottom and select **"Other"** &rarr; Click **Next**.
5. When asked for App Type:
   - Select **"Consumer"** (or **"None"**).
   - *Do NOT select "Business".*
6. Enter App Details:
   - **App Name**: e.g., `Social-Hub`
   - **App Contact Email**: your developer email
   - **Business Account / Portfolio**: Select **"I don't want to connect a business portfolio yet"** (or leave unselected).
7. Click **"Create App"**.

---

## 2. Add Required Products

### 2.1 Add Facebook Login
1. From the App Dashboard, find standard **"Facebook Login"** (NOT "Facebook Login for Business") and click **"Set Up"**.
2. Navigate to **Facebook Login** &rarr; **Settings** in the left sidebar.
3. Under **Client OAuth Settings**:
   - Ensure **"Client OAuth Login"** and **"Web OAuth Login"** are **YES**.
   - Under **"Valid OAuth Redirect URIs"**, add:
     ```
     http://localhost:3000/api/auth/meta/callback
     https://social-hub.nilstudio.dpdns.org/api/auth/meta/callback
     ```
4. Click **"Save Changes"**.

### 2.2 Add Instagram Graph API
1. On the left sidebar, click **"Add Product"** or return to the App Dashboard.
2. Find **"Instagram Graph API"** and click **"Set Up"**.
3. This grants your app the ability to discover linked Instagram Business/Creator accounts and publish Reels.

---

## 3. Retrieve Credentials

1. In the left sidebar, navigate to **App Settings** &rarr; **Basic**.
2. Copy your **App ID**.
3. Click **"Show"** next to **App Secret** and copy it.

---

## 4. Configure Social-Hub

Open your `.env.local` file (and Vercel environment variables for production) and add:

```env
# Meta Graph API Credentials (Facebook & Instagram)
META_APP_ID=your-meta-app-id-here
META_APP_SECRET=your-meta-app-secret-here
```

Restart your Next.js development server:
```bash
npm run dev
```

---

## 5. Verify Connected Accounts

1. Ensure your Facebook Page is linked to your Instagram Professional / Creator account:
   - Go to your Facebook Page &rarr; **Settings** &rarr; **Linked Accounts** &rarr; **Instagram**.
   - Confirm your Instagram account is linked.
2. In Social-Hub, navigate to **"Connected Channels"** (`/channels`).
3. Click **"Add Meta (FB & IG)"**.
4. Log into Meta, select the Facebook Pages you want to manage, and approve the requested permissions (including `read_insights` for Facebook Page Insights and `instagram_manage_insights` for Instagram Reel/account Insights).
5. You will be redirected back to Social-Hub with your Facebook Pages and Instagram accounts active!
