/**
 * Structured client-side error wrapper carrying server diagnostic metadata
 * and transient retry classification across YouTube, Facebook, and Instagram uploaders.
 */
export class PlatformApiError extends Error {
  errorCode?: string;
  errorStage?: string;
  errorDetails?: Record<string, unknown> | null;
  isTransient: boolean;
  httpStatus?: number;

  constructor(
    message: string,
    opts?: {
      errorCode?: string;
      errorStage?: string;
      errorDetails?: Record<string, unknown> | null;
      isTransient?: boolean;
      httpStatus?: number;
    }
  ) {
    super(message);
    this.name = "PlatformApiError";
    this.errorCode = opts?.errorCode;
    this.errorStage = opts?.errorStage;
    this.errorDetails = opts?.errorDetails ?? null;
    this.isTransient = Boolean(opts?.isTransient);
    this.httpStatus = opts?.httpStatus;
  }
}

/**
 * Extracts structured `{ error, errorCode, errorStage, isTransient, errorDetails }`
 * from failed Route Handler JSON responses.
 */
export async function parsePlatformErrorResponse(
  res: Response,
  fallbackMessage: string,
  defaultStage: string
): Promise<PlatformApiError> {
  const errData = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const message =
    typeof errData.error === "string" && errData.error.trim()
      ? errData.error
      : fallbackMessage;

  const isTransientStatus =
    res.status >= 500 || res.status === 429 || res.status === 408;

  return new PlatformApiError(message, {
    errorCode: typeof errData.errorCode === "string" ? errData.errorCode : undefined,
    errorStage:
      typeof errData.errorStage === "string" ? errData.errorStage : defaultStage,
    errorDetails:
      errData.errorDetails &&
      typeof errData.errorDetails === "object" &&
      !Array.isArray(errData.errorDetails)
        ? (errData.errorDetails as Record<string, unknown>)
        : { http_status: res.status },
    isTransient:
      typeof errData.isTransient === "boolean"
        ? errData.isTransient
        : isTransientStatus,
    httpStatus: res.status,
  });
}

function isRetryableException(err: unknown): boolean {
  if (err instanceof PlatformApiError) {
    return err.isTransient;
  }
  if (err instanceof TypeError) {
    // Browser network failures (`Failed to fetch` / offline blip)
    return true;
  }
  if (err instanceof Error) {
    if (err.name === "AbortError") return true;
    const lower = err.message.toLowerCase();
    return (
      lower.includes("network") ||
      lower.includes("timeout") ||
      lower.includes("timed out") ||
      lower.includes("failed to fetch")
    );
  }
  return false;
}

/**
 * Executes an async upload step and retries strictly transient or network errors
 * with exponential backoff (`baseDelayMs * 2^attempt`). Permanent 4xx/validation errors fail fast.
 */
export async function runWithTransientRetry<T>(
  operation: () => Promise<T>,
  options?: {
    maxRetries?: number;
    baseDelayMs?: number;
  }
): Promise<T> {
  const maxRetries = options?.maxRetries ?? 2;
  const baseDelayMs = options?.baseDelayMs ?? 1500;

  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (err) {
      if (attempt >= maxRetries || !isRetryableException(err)) {
        throw err;
      }
      const delayMs = baseDelayMs * Math.pow(2, attempt);
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}
