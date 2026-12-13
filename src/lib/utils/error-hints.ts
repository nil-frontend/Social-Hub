/**
 * Maps raw YouTube, Facebook, Instagram, or network error strings to concise,
 * actionable guidance so creators know whether to edit metadata, reconnect
 * a channel, attach a Hosted URL, or report an issue.
 */
export function getUploadErrorHint(
  platform: string,
  errorMessage?: string | null
): string | null {
  const msg = (errorMessage || "").toLowerCase();
  if (!msg) return null;

  if (
    msg.includes("invalid video keywords") ||
    msg.includes("invalidtags") ||
    msg.includes("tags")
  ) {
    return "YouTube enforces a strict 500-character limit across all tags (including commas and +2 quote characters per multi-word tag) and rejects < or >. Click Edit & Re-upload to trim a few tags.";
  }

  if (
    msg.includes("quotaexceeded") ||
    msg.includes("daily limit") ||
    msg.includes("uploadlimitexceeded") ||
    msg.includes("rate limit")
  ) {
    return "Platform API quota or daily upload cap reached. Wait and retry later (or check channel limits in YouTube Studio / Meta Business Suite).";
  }

  if (
    msg.includes("token") ||
    msg.includes("expired") ||
    msg.includes("unauthorized") ||
    msg.includes("revoked") ||
    msg.includes("permission") ||
    msg.includes("reconnect")
  ) {
    return `Channel authorization expired or missing permissions. Open Channels to reconnect this ${platform} account, then retry.`;
  }

  if (
    msg.includes("hosted") ||
    msg.includes("50 mb") ||
    msg.includes("video_url") ||
    msg.includes("file_url")
  ) {
    return "Files over 50 MB on Instagram or Facebook need a publicly reachable Hosted Video URL. Click Edit & Re-upload to attach or verify a link.";
  }

  if (msg.includes("schedule") || msg.includes("publishat") || msg.includes("10 min")) {
    return "Adjust the scheduled release date/time (at least 5 min ahead for YouTube/Instagram, or 10 min–30 days for Facebook) and retry.";
  }

  if (msg.includes("network") || msg.includes("timeout") || msg.includes("502") || msg.includes("503")) {
    return "Temporary network or platform timeout. Click Retry Failed to try uploading again.";
  }

  return "Review the error message above, click Edit & Re-upload to adjust details, or copy this error report to troubleshoot.";
}

export function buildErrorDiagnosticReport(params: {
  platform: string;
  channelName: string;
  videoTitle: string;
  error: string;
}): string {
  const timestamp = new Date().toISOString();
  return [
    "Social-Hub Upload Error Report",
    `Time: ${timestamp}`,
    `Platform: ${params.platform.toUpperCase()}`,
    `Channel: ${params.channelName}`,
    `Video Title: ${params.videoTitle}`,
    `Error: ${params.error}`,
  ].join("\n");
}
