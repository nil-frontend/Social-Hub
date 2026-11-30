# Google Gemini API Setup Guide

This guide walks you through obtaining a free **Google Gemini API Key** to power Social-Hub's **AI Content Engine** (auto-generating viral titles, SEO descriptions, timestamp chapters, YouTube tags under 500 chars, and platform-specific hashtags).

---

## 1. Get a Free Gemini API Key

1. Go to [Google AI Studio](https://aistudio.google.com/).
2. Sign in with your Google account.
3. Click the **"Get API key"** button in the left sidebar or top banner.
4. Click **"Create API key"**.
   - You can choose **"Create API key in new project"** or select an existing Google Cloud project.
5. Copy your generated API key (starts with `AIza...`).

---

## 2. Add Key to Social-Hub

Open your `.env.local` file in the project root and add:

```env
GEMINI_API_KEY=your_actual_gemini_api_key_here
```

Restart your development server or re-deploy to take effect:
```bash
npm run dev
```

---

## 3. Features Enabled

Once configured, the **AI Content Engine** will provide:
- **1-Click AI Metadata Generation**: Click "Generate with AI" in the video distribution wizard.
- **3 Title Variations**:
  - *Viral & Punchy* (high curiosity hook)
  - *Educational & Clear* (search-optimized benefit)
  - *Story-driven* (intriguing narrative angle)
- **Automatic Description with Timestamps**: Pre-structured chapters starting with `0:00 - Introduction` plus high-converting call-to-actions.
- **Search Tags under 500 Chars**: Enforced length limit strictly preventing YouTube API rejection.
- **Multi-Platform Hashtags**: Optimized hashtag sets for YouTube Shorts, Instagram Reels, and Facebook Pages.
- **Inline Helpers**: Inline buttons next to Title and Tags to regenerate individual elements on the fly.

---

## 4. Rate Limits & Pricing
- Google Gemini 2.0 Flash is **free** up to 15 Requests Per Minute (RPM) and 1,500 Requests Per Day (RPD) in Google AI Studio, which is more than sufficient for high-volume content distribution across dozens of channels.
