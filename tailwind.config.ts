import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        apple: {
          // Primary Ink & Accent (Monochrome Ink + Subtle Link Blue)
          blue: "#0066cc",
          "blue-focus": "#0052a3",
          "blue-sky": "#2997ff",

          // Inks & Text
          ink: "#111827",
          "ink-muted": "#6b7280",
          "ink-subtle": "#374151",
          "body-muted": "#9ca3af",

          // Crisp Daylight Canvases & Surfaces
          canvas: "#ffffff",
          parchment: "#fafafa",
          pearl: "#f4f4f5",
          "tile-1": "#111827",
          "tile-2": "#1f2937",
          "tile-3": "#18181b",
          black: "#0a0a0a",

          // Hairline Borders & Dividers
          hairline: "#e5e7eb",
          "divider-soft": "#f3f4f6",
          border: "rgba(0, 0, 0, 0.08)",
        },
      },
      fontFamily: {
        sans: [
          "-apple-system",
          "BlinkMacSystemFont",
          '"Inter"',
          '"SF Pro Text"',
          "system-ui",
          "sans-serif",
        ],
        display: [
          '"SF Pro Display"',
          "-apple-system",
          "BlinkMacSystemFont",
          '"Inter"',
          "system-ui",
          "sans-serif",
        ],
      },
      fontSize: {
        "apple-body": ["15px", { lineHeight: "1.5", letterSpacing: "-0.01em" }],
        "apple-headline": ["32px", { lineHeight: "1.15", letterSpacing: "-0.02em" }],
        "apple-tagline": ["18px", { lineHeight: "1.35", letterSpacing: "-0.01em" }],
        "apple-caption": ["13px", { lineHeight: "1.4", letterSpacing: "-0.005em" }],
      },
      // Strict antislop border-radius ceiling (<= 8px)
      borderRadius: {
        "sharp-xs": "2px",
        "sharp-sm": "4px",
        "sharp-md": "6px",
        "sharp-lg": "8px",
        "apple-sm": "4px",
        "apple-md": "6px",
        "apple-lg": "8px",
        "apple-pill": "4px",
        xl: "6px",
        "2xl": "8px",
        "3xl": "8px",
      },
      boxShadow: {
        "apple-product": "0 8px 24px rgba(0, 0, 0, 0.08)",
        "apple-soft": "0 1px 2px rgba(0, 0, 0, 0.04)",
      },
    },
  },
  plugins: [],
};

export default config;
