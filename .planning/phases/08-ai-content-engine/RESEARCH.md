# Phase 8 Research: AI Content Engine (Google Gemini 2.0 Integration)

## Executive Summary
This document outlines the architecture, prompts, and interface design for integrating **Google Gemini 2.0** into Social-Hub. The AI Content Engine empowers creators to generate high-converting video titles, structured SEO descriptions with chapters, and platform-optimized tags and hashtags for YouTube, Facebook, and Instagram in under 2 seconds.

---

## 1. Google Gemini 2.0 Architecture

### 1.1 Model Selection: `gemini-2.0-flash`
- **Latency**: Sub-second initial token latency, producing complete structured metadata in ~1.2s.
- **Structured Output**: Native support for `response_mime_type: "application/json"`, guaranteeing valid JSON without brittle regex parsing.
- **Cost & Quota**: Generous free tier via Google AI Studio (`GEMINI_API_KEY`), ideal for production workflows.

### 1.2 Endpoint & Invocation
Invoked via server-side Server Actions or internal API route handlers, keeping `GEMINI_API_KEY` secure:
```http
POST https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={GEMINI_API_KEY}
Content-Type: application/json

{
  "contents": [
    {
      "parts": [{ "text": "{PROMPT}" }]
    }
  ],
  "generationConfig": {
    "response_mime_type": "application/json",
    "temperature": 0.7
  }
}
```

---

## 2. Structured JSON Output Schema

The model returns a standardized JSON structure matching our internal TypeScript interface:

```json
{
  "titles": {
    "viral": "I Tried Living Off-Grid for 30 Days (It Went Wrong)",
    "educational": "How to Build an Off-Grid Solar Setup: Complete Step-by-Step Guide",
    "storytelling": "The Day Everything Changed in the Mountains"
  },
  "selectedTitle": "I Tried Living Off-Grid for 30 Days (It Went Wrong)",
  "description": "In this video, we explore the reality of going completely off-grid...\n\nTIMESTAMPS:\n0:00 - The Decision\n2:15 - Setting Up Power\n5:40 - The Storm Hits\n9:12 - Final Lessons\n\n🔔 Subscribe for weekly build updates!\n#offgrid #homesteading",
  "tags": ["off grid living", "solar power setup", "homestead build", "diy cabin"],
  "hashtags": {
    "youtube": ["#shorts", "#offgrid", "#diybuild"],
    "instagram": ["#reels", "#offgridliving", "#homestead", "#buildlife", "#solar"],
    "facebook": ["#OffGridLife", "#DIYProjects", "#TinyHouse"]
  },
  "recommendedCategoryId": "28"
}
```

---

## 3. Prompt Engineering for Multi-Platform Video Optimization

### 3.1 Title Engineering
- **Viral / Click-worthy**: Curiosity gap, emotional resonance, numbers, bracket qualifiers (e.g. `[SHOCKING REVEAL]`).
- **Educational / Clear**: Problem-to-solution framing, SEO keyword density for YouTube search.
- **Storytelling / Intriguing**: Narrative hook that piques organic audience interest.

### 3.2 Description & Chapter Timestamp Generation
- Hooks the viewer in the first 2 lines (before the "Show more" fold).
- Auto-generates structured chapters starting at `0:00` (required for YouTube chapter parsing).
- Inserts relevant social links, disclaimers, and call-to-actions.

### 3.3 Platform-Specific Tag & Hashtag Optimization
- **YouTube Tags**: Specific search phrases strictly capped to under 500 characters total.
- **Instagram Reels**: 5-10 high-velocity niche and broad hashtags.
- **Facebook**: 3-5 topical hashtags matching Facebook feed discovery patterns.

---

## 4. UI / UX Design (Apple Design System Fidelity)

1. **Sparkles Copilot Button**:
   - Integrated directly in `UploadWizard` header: `<AppleButton size="sm"><Sparkles className="w-3.5 h-3.5 text-purple-600" /><span>Generate with AI</span></AppleButton>`.
   - Micro-buttons alongside Title, Description, and Tags fields for individual field regeneration.
2. **`AIMetadataModal`**:
   - Frosted glass backdrop (`backdrop-blur-md bg-black/60`).
   - Input fields for:
     - Video topic or draft notes (optional prompt).
     - Tone selector pill: "Viral", "Educational", "Storytelling".
   - Live generation preview with tabbed title switcher and chapter editor.
   - "Apply All to Video" primary capsule CTA.
