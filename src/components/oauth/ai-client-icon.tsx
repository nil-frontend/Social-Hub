"use client";

import React from "react";
import { Globe, Terminal } from "lucide-react";

export type RecognizedAiClient =
  | "chatgpt"
  | "claude"
  | "gemini"
  | "cursor"
  | "perplexity"
  | "github"
  | "local"
  | "custom";

export interface ResolvedAiClientMeta {
  id: RecognizedAiClient;
  displayLabel: string;
  isVerifiedBrand: boolean;
  isLoopback: boolean;
  isSharedRelay: boolean;
}

function matchesDomain(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

/**
 * Resolves an AI client strictly from its verified OAuth `callbackOrigin` hostname
 * (never from self-reported `client_name`, preventing logo spoofing / phishing).
 */
export function resolveAiClientByOrigin(callbackOrigin: string): ResolvedAiClientMeta {
  let hostname = "";
  try {
    hostname = new URL(callbackOrigin).hostname.toLowerCase();
  } catch {
    return {
      id: "custom",
      displayLabel: "Custom Client",
      isVerifiedBrand: false,
      isLoopback: false,
      isSharedRelay: false,
    };
  }

  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]") {
    return {
      id: "local",
      displayLabel: "Local Client",
      isVerifiedBrand: false,
      isLoopback: true,
      isSharedRelay: false,
    };
  }
  if (matchesDomain(hostname, "chatgpt.com") || matchesDomain(hostname, "openai.com")) {
    return {
      id: "chatgpt",
      displayLabel: "ChatGPT",
      isVerifiedBrand: true,
      isLoopback: false,
      isSharedRelay: false,
    };
  }
  if (matchesDomain(hostname, "claude.ai") || matchesDomain(hostname, "anthropic.com")) {
    return {
      id: "claude",
      displayLabel: "Claude",
      isVerifiedBrand: true,
      isLoopback: false,
      isSharedRelay: false,
    };
  }
  if (
    hostname === "gemini.google.com" ||
    hostname === "vertexaisearch.cloud.google.com"
  ) {
    return {
      id: "gemini",
      displayLabel: "Gemini",
      isVerifiedBrand: true,
      isLoopback: false,
      isSharedRelay: false,
    };
  }
  if (
    hostname === "oauth-redirect.googleusercontent.com" ||
    hostname === "oauth-redirect-sandbox.googleusercontent.com" ||
    hostname === "oauth-redirect-test.googleusercontent.com"
  ) {
    return {
      id: "custom",
      displayLabel: "Google OAuth Relay",
      isVerifiedBrand: false,
      isLoopback: false,
      isSharedRelay: true,
    };
  }
  if (matchesDomain(hostname, "cursor.sh") || matchesDomain(hostname, "cursor.com")) {
    return {
      id: "cursor",
      displayLabel: "Cursor",
      isVerifiedBrand: true,
      isLoopback: false,
      isSharedRelay: false,
    };
  }
  if (matchesDomain(hostname, "perplexity.ai")) {
    return {
      id: "perplexity",
      displayLabel: "Perplexity",
      isVerifiedBrand: true,
      isLoopback: false,
      isSharedRelay: false,
    };
  }
  if (matchesDomain(hostname, "github.com")) {
    return {
      id: "github",
      displayLabel: "GitHub",
      isVerifiedBrand: true,
      isLoopback: false,
      isSharedRelay: false,
    };
  }

  return {
    id: "custom",
    displayLabel: "External Client",
    isVerifiedBrand: false,
    isLoopback: false,
    isSharedRelay: false,
  };
}

interface AiClientBadgeProps {
  clientId: RecognizedAiClient;
  className?: string;
}

/**
 * Crisp 52x52 rounded logo tile for verified AI MCP clients (with neutral
 * fallbacks for loopback and unknown external origins).
 */
export const AiClientBadge: React.FC<AiClientBadgeProps> = ({
  clientId,
  className = "w-14 h-14",
}) => {
  const base = `${className} rounded-2xl border flex items-center justify-center shrink-0 shadow-sm`;

  if (clientId === "chatgpt") {
    return (
      <div className={`${base} bg-[#101010] border-neutral-800 text-white`} aria-label="ChatGPT">
        <svg viewBox="0 0 24 24" fill="currentColor" className="w-7 h-7" aria-hidden="true">
          <path d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759a.771.771 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646zM2.34 7.896a4.485 4.485 0 0 1 2.366-1.973V11.6a.766.766 0 0 0 .388.676l5.815 3.355-2.02 1.168a.076.076 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.872zm16.597 3.855l-5.833-3.387L15.119 7.2a.076.076 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667zm2.01-3.023l-.141-.085-4.774-2.782a.776.776 0 0 0-.785 0L9.409 9.23V6.897a.066.066 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135l-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.375-3.453l-.142.08L8.704 5.46a.795.795 0 0 0-.393.681zm1.097-2.365l2.602-1.5 2.607 1.5v2.999l-2.597 1.5-2.607-1.5z" />
        </svg>
      </div>
    );
  }

  if (clientId === "claude") {
    return (
      <div className={`${base} bg-[#FAF5F0] border-[#E8D5C4] text-[#D97757]`} aria-label="Claude">
        <svg viewBox="0 0 24 24" fill="currentColor" className="w-7 h-7" aria-hidden="true">
          <path d="M12 2.25c.46 0 .85.32.94.77l.78 4.15 2.74-3.22a.95.95 0 0 1 1.44 1.24l-2.42 3.47 4.02-1.31a.95.95 0 0 1 .59 1.81l-3.9 1.62 3.9 1.62a.95.95 0 0 1-.59 1.81l-4.02-1.31 2.42 3.47a.95.95 0 0 1-1.44 1.24l-2.74-3.22-.78 4.15a.95.95 0 0 1-1.88 0l-.78-4.15-2.74 3.22a.95.95 0 0 1-1.44-1.24l2.42-3.47-4.02 1.31a.95.95 0 0 1-.59-1.81l3.9-1.62-3.9-1.62a.95.95 0 0 1 .59-1.81l4.02 1.31-2.42-3.47a.95.95 0 0 1 1.44-1.24l2.74 3.22.78-4.15c.09-.45.48-.77.94-.77z" />
        </svg>
      </div>
    );
  }

  if (clientId === "gemini") {
    return (
      <div className={`${base} bg-white border-blue-200/80`} aria-label="Gemini">
        <svg viewBox="0 0 24 24" className="w-7 h-7" aria-hidden="true">
          <defs>
            <linearGradient id="sh-gemini-grad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#4285F4" />
              <stop offset="50%" stopColor="#9B72CB" />
              <stop offset="100%" stopColor="#D96570" />
            </linearGradient>
          </defs>
          <path
            fill="url(#sh-gemini-grad)"
            d="M12 2c.55 5.45 4.55 9.45 10 10-5.45.55-9.45 4.55-10 10-.55-5.45-4.55-9.45-10-10 5.45-.55 9.45-4.55 10-10z"
          />
        </svg>
      </div>
    );
  }

  if (clientId === "cursor") {
    return (
      <div className={`${base} bg-[#111827] border-neutral-800 text-white`} aria-label="Cursor">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-7 h-7" aria-hidden="true">
          <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" strokeLinejoin="round" />
          <path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" strokeLinejoin="round" />
        </svg>
      </div>
    );
  }

  if (clientId === "perplexity") {
    return (
      <div className={`${base} bg-[#0F2A2E] border-teal-700/50 text-[#22B8CF]`} aria-label="Perplexity">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-7 h-7" aria-hidden="true">
          <path d="M12 3v18M5 8l7 5 7-5M5 16l7-5 7 5" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="7" y="5" width="10" height="14" rx="1" strokeOpacity="0.65" />
        </svg>
      </div>
    );
  }

  if (clientId === "github") {
    return (
      <div className={`${base} bg-[#181717] border-neutral-800 text-white`} aria-label="GitHub">
        <svg viewBox="0 0 24 24" fill="currentColor" className="w-7 h-7" aria-hidden="true">
          <path d="M12 .5C5.37.5 0 5.87 0 12.5c0 5.3 3.44 9.8 8.21 11.39.6.11.82-.26.82-.58v-2.04c-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.33-1.76-1.33-1.76-1.09-.74.08-.73.08-.73 1.2.08 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.5.99.11-.78.42-1.3.76-1.6-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.12-.3-.54-1.52.12-3.17 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.29-1.55 3.3-1.23 3.3-1.23.66 1.65.24 2.87.12 3.17.77.84 1.24 1.91 1.24 3.22 0 4.61-2.81 5.63-5.48 5.92.43.37.81 1.1.81 2.22v3.29c0 .32.22.7.83.58A12 12 0 0 0 24 12.5C24 5.87 18.63.5 12 .5z" />
        </svg>
      </div>
    );
  }

  if (clientId === "local") {
    return (
      <div className={`${base} bg-neutral-100 border-neutral-300 text-neutral-800`} aria-label="Local CLI Client">
        <Terminal className="w-6 h-6" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className={`${base} bg-amber-50 border-amber-300 text-amber-700`} aria-label="External Client">
      <Globe className="w-6 h-6" aria-hidden="true" />
    </div>
  );
};
