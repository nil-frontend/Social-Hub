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
  errorCode?: string | null;
  errorStage?: string | null;
}): string {
  const timestamp = new Date().toISOString();
  const lines = [
    "Social-Hub Upload Error Report",
    `Time: ${timestamp}`,
    `Platform: ${params.platform.toUpperCase()}`,
    `Channel: ${params.channelName}`,
    `Video Title: ${params.videoTitle}`,
  ];
  if (params.errorCode) {
    lines.push(`Error Code: ${params.errorCode}`);
  }
  if (params.errorStage) {
    lines.push(`Stage: ${params.errorStage}`);
  }
  lines.push(`Error: ${params.error}`);
  return lines.join("\n");
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Builds a clean deep-link URL to `/feedback` pre-filled with a failed task or upload context.
 */
export function buildFeedbackErrorUrl(params: {
  taskId?: string | null;
  platform?: string | null;
  channelName?: string | null;
  videoTitle?: string | null;
  errorCode?: string | null;
  errorStage?: string | null;
  errorMessage?: string | null;
  route?: string | null;
}): string {
  const qs = new URLSearchParams();
  qs.set("type", "bug");

  if (params.taskId && UUID_REGEX.test(params.taskId)) {
    qs.set("taskId", params.taskId);
  }
  if (
    params.platform === "youtube" ||
    params.platform === "facebook" ||
    params.platform === "instagram"
  ) {
    qs.set("platform", params.platform);
  }
  if (params.channelName) {
    qs.set("channel", params.channelName.slice(0, 120));
  }
  if (params.videoTitle) {
    qs.set("title", params.videoTitle.slice(0, 120));
  }
  if (params.errorCode) {
    qs.set("code", params.errorCode.slice(0, 80));
  }
  if (params.errorStage) {
    qs.set("stage", params.errorStage.slice(0, 64));
  }
  if (params.route) {
    qs.set("route", params.route.slice(0, 120));
  }
  if (params.errorMessage) {
    qs.set("error", params.errorMessage.slice(0, 500));
  }

  return `/feedback?${qs.toString()}`;
}
