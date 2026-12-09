import type { CaptureRequest, CaptureResult, CaptureSession } from '../browser/types.js';

/** Base pause before a retry; it grows with each attempt so a briefly busy page can recover. */
export const RETRY_DELAY_MS = 250;

function pause(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
 * Captures a page and, when the capture fails (a navigation that did not finish, a page that
 * never became ready or stable), tries again up to `retries` more times. Only failed captures
 * are retried. A screenshot that was taken is always used as it is, so a retry can never hide
 * a visual difference.
 */
export async function captureWithRetry(
  session: CaptureSession,
  request: CaptureRequest,
  retries: number,
  delayMs: number = RETRY_DELAY_MS,
): Promise<CaptureResult> {
  let result = await session.capture(request);
  for (let attempt = 1; !result.ok && attempt <= retries; attempt += 1) {
    await pause(delayMs * attempt);
    result = await session.capture(request);
  }
  return result;
}
