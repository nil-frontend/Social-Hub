import { ImageResponse } from "next/og";

export const SOCIAL_PREVIEW_ALT =
  "Social-Hub — Multi-Account Video Distribution & Staggered Publishing Studio";

export const SOCIAL_PREVIEW_SIZE = {
  width: 1200,
  height: 630,
};

export const SOCIAL_PREVIEW_CONTENT_TYPE = "image/png";

export function createSocialPreviewResponse() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 64px",
          background:
            "linear-gradient(135deg, #0a0a0c 0%, #14161b 55%, #0b1629 100%)",
          color: "#ffffff",
          fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
        }}
      >
        {/* Top Row: Brand Pill */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
            <div
              style={{
                width: "58px",
                height: "58px",
                borderRadius: "16px",
                background: "linear-gradient(180deg, #1E1E22 0%, #0B0B0D 100%)",
                border: "1.5px solid rgba(255,255,255,0.18)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <svg width="36" height="36" viewBox="0 0 120 120" fill="none">
                <circle cx="60" cy="60" r="14" fill="#FFFFFF" />
                <line
                  x1="60"
                  y1="48"
                  x2="60"
                  y2="20"
                  stroke="#2997FF"
                  strokeWidth="8"
                  strokeLinecap="round"
                />
                <line
                  x1="50"
                  y1="66"
                  x2="24"
                  y2="86"
                  stroke="#5E5CE6"
                  strokeWidth="8"
                  strokeLinecap="round"
                />
                <line
                  x1="70"
                  y1="66"
                  x2="96"
                  y2="86"
                  stroke="#00C7BE"
                  strokeWidth="8"
                  strokeLinecap="round"
                />
              </svg>
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span
                style={{
                  fontSize: "28px",
                  fontWeight: 700,
                  letterSpacing: "-0.02em",
                }}
              >
                Social-Hub
              </span>
              <span style={{ fontSize: "15px", color: "#9ca3af" }}>
                Multi-Channel Creator Distribution Studio
              </span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              padding: "10px 18px",
              borderRadius: "999px",
              background: "rgba(255,255,255,0.08)",
              border: "1px solid rgba(255,255,255,0.14)",
              fontSize: "16px",
              color: "#e5e7eb",
            }}
          >
            <div
              style={{
                width: "9px",
                height: "9px",
                borderRadius: "999px",
                background: "#10b981",
              }}
            />
            <span>YouTube · Facebook · Instagram</span>
          </div>
        </div>

        {/* Center Headline */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "18px",
            maxWidth: "980px",
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              fontSize: "62px",
              fontWeight: 700,
              lineHeight: 1.08,
              letterSpacing: "-0.03em",
            }}
          >
            <span>One video upload.</span>
            <span>Every channel published.</span>
          </div>
          <div
            style={{
              display: "flex",
              fontSize: "25px",
              lineHeight: 1.4,
              color: "#cbd5e1",
              fontWeight: 400,
            }}
          >
            Direct resumable streaming, 15-video staggered queues, YouTube playlists, and Gemini AI metadata inside one secure workspace.
          </div>
        </div>

        {/* Bottom Feature Badges */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "14px",
            fontSize: "17px",
            color: "#d1d5db",
          }}
        >
          {[
            "Direct Resumable Upload",
            "Staggered Calendar",
            "Gemini AI Studio",
            "AES-256-GCM Security",
          ].map((label) => (
            <div
              key={label}
              style={{
                display: "flex",
                padding: "10px 16px",
                borderRadius: "8px",
                background: "rgba(255,255,255,0.06)",
                border: "1px solid rgba(255,255,255,0.12)",
              }}
            >
              {label}
            </div>
          ))}
        </div>
      </div>
    ),
    {
      ...SOCIAL_PREVIEW_SIZE,
    }
  );
}
