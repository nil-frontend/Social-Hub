/**
 * Detects Next.js stale-deployment mismatches (rotated Server Action IDs or old
 * chunk hashes in a tab kept open across a production deploy) and transient
 * network errors, converting them into clear user-facing recovery guidance.
 */

export const STALE_DEPLOY_MESSAGE =
  "Social-Hub was just updated. Please reload this page and try again.";

function extractErrorFields(err: unknown): { name: string; message: string } {
  if (typeof err === "string") {
    return { name: "", message: err.toLowerCase() };
  }
  if (err && typeof err === "object") {
    const rec = err as { name?: unknown; message?: unknown };
    return {
      name: typeof rec.name === "string" ? rec.name.toLowerCase() : "",
      message: typeof rec.message === "string" ? rec.message.toLowerCase() : "",
    };
  }
  return { name: "", message: "" };
}

export function isStaleDeploymentError(err: unknown): boolean {
  const { name, message: lower } = extractErrorFields(err);

  return (
    name === "unrecognizedactionerror" ||
    name === "chunkloaderror" ||
    (lower.includes("server action") && lower.includes("was not found")) ||
    lower.includes("failed to find server action") ||
    lower.includes("failed-to-find-server-action") ||
    (lower.includes("loading chunk") && lower.includes("failed"))
  );
}

export function isLikelyNetworkError(err: unknown, isOfflineNow = false): boolean {
  if (isOfflineNow) return true;
  const { message: lower } = extractErrorFields(err);
  return (
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("network error") ||
    lower.includes("load failed") ||
    lower.includes("fetch failed")
  );
}

export function formatClientActionError(err: unknown, fallback: string): string {
  if (isStaleDeploymentError(err)) {
    return STALE_DEPLOY_MESSAGE;
  }
  const offline = typeof navigator !== "undefined" ? !navigator.onLine : false;
  if (isLikelyNetworkError(err, offline)) {
    return "Network connection lost. Please check your connection and try again.";
  }
  return fallback;
}
