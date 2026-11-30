# Meta Graph API Setup Guide (Facebook Pages & Instagram Reels)

This guide walks you through configuring your Meta Developer App to connect **Facebook Pages** and **Instagram Professional / Creator accounts** to Social-Hub.

---

## 1. Create a Meta for Developers App

1. Go to the [Meta for Developers Portal](https://developers.facebook.com/).
2. Log in with your Facebook account.
3. In the top navigation, click **"My Apps"** &rarr; **"Create App"**.
4. Select App Type:
   - Choose **"Business"** (or "Other" &rarr; "Business").
5. Enter your App Details:
   - **App Name**: e.g., `Social-Hub`
   - **App Contact Email**: your developer email
   - **Business Account**: Select your Meta Business Portfolio (optional for development).
6. Click **"Create App"**.

---

## 2. Add Required Products

### 2.1 Add Facebook Login for Business
1. From the App Dashboard, find **"Facebook Login for Business"** and click **"Set Up"**.
2. Navigate to **Facebook Login for Business** &rarr; **Settings** in the left sidebar.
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
4. Log into Meta, select the Facebook Pages you want to manage, and approve the requested permissions.
5. You will be redirected back to Social-Hub with your Facebook Pages and Instagram accounts active!
