import { describe, expect, it } from 'vitest';
import type { CaptureRequest, CaptureResult, CaptureSession } from '../../src/browser/types.js';
import { captureWithRetry } from '../../src/core/capture-retry.js';
import { readPngSize } from '../../src/shared/png.js';
import { testEnvironment } from '../helpers/fakes.js';
import { BLUE, makePng } from '../helpers/png.js';

const request: CaptureRequest = {
  url: 'http://localhost/a--one',
  viewport: { width: 4, height: 4 },
  disableAnimations: true,
  timeoutMs: 1000,
};

const png = makePng(4, 4, BLUE);
const success: CaptureResult = { ok: true, png, size: readPngSize(png), clipped: false };
const failure: CaptureResult = {
  ok: false,
  error: { phase: 'stabilize', message: 'did not settle' },
};

/** A session that answers with the given results in order, then repeats the last one. */
function sessionReturning(results: readonly CaptureResult[]) {
  const state = { calls: 0 };
  const session: CaptureSession = {
    environment: testEnvironment(),
    async capture() {
      const result = results[Math.min(state.calls, results.length - 1)] as CaptureResult;
      state.calls += 1;
      return result;
    },
    async close() {},
  };
  return { session, state };
}

describe('captureWithRetry', () => {
  it('uses a screenshot that was taken without capturing again', async () => {
    const { session, state } = sessionReturning([success]);

    expect((await captureWithRetry(session, request, 2, 0)).ok).toBe(true);
    expect(state.calls).toBe(1);
  });

  it('tries again after a failed capture and returns the later success', async () => {
    const { session, state } = sessionReturning([failure, success]);

    expect((await captureWithRetry(session, request, 1, 0)).ok).toBe(true);
    expect(state.calls).toBe(2);
  });

  it('gives up after the allowed retries and returns the failure', async () => {
    const { session, state } = sessionReturning([failure]);

    const result = await captureWithRetry(session, request, 2, 0);

    expect(result).toEqual(failure);
    expect(state.calls).toBe(3);
  });

  it('does not retry when retries is 0', async () => {
    const { session, state } = sessionReturning([failure, success]);

    expect((await captureWithRetry(session, request, 0, 0)).ok).toBe(false);
    expect(state.calls).toBe(1);
  });
});
