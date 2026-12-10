import { chromium } from 'playwright-core';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import type { EnvironmentInfo } from '../../shared/environment.js';
import { ExitCode, ViewevError } from '../../shared/errors.js';
import { readPngSize } from '../../shared/png.js';
import type {
  CaptureEnvironment,
  CapturePhase,
  CaptureRequest,
  CaptureResult,
  CaptureSession,
  ScreenshotCapturer,
} from '../types.js';
import { describeEnvironment } from './environment.js';

/**
 * Flags that reduce rendering differences between runs. They are starting points to be
 * validated by the determinism tests, not a guarantee of identical output across machines.
 */
const CHROMIUM_ARGS = [
  '--font-render-hinting=none',
  '--disable-lcd-text',
  '--force-color-profile=srgb',
  '--hide-scrollbars',
  '--disable-gpu',
];

/** A screenshot is accepted once two consecutive screenshots are byte-identical. */
const MAX_STABILITY_ATTEMPTS = 5;
const STABILITY_INTERVAL_MS = 100;

// Evaluated as strings so this module does not need the DOM type library. The waits are bounded
// inside the page: a font or image that never settles must not hang a whole run.
function waitForFonts(timeoutMs: number): string {
  return `Promise.race([
    document.fonts.ready.then(() => true),
    new Promise((resolve) => setTimeout(() => resolve(false), ${Math.trunc(timeoutMs)})),
  ])`;
}

/**
 * Waits for images that can still change the screenshot. Lazy images outside the viewport never
 * load until scrolled into view and never appear in a viewport screenshot, so they are skipped.
 */
function waitForImages(timeoutMs: number): string {
  return `Promise.race([
    Promise.all(
      Array.from(document.images)
        .filter((image) => {
          if (image.complete) return false;
          if (image.loading !== 'lazy') return true;
          const box = image.getBoundingClientRect();
          return box.bottom > 0 && box.right > 0 &&
            box.top < window.innerHeight && box.left < window.innerWidth;
        })
        .map((image) => new Promise((resolve) => {
          image.addEventListener('load', resolve, { once: true });
          image.addEventListener('error', resolve, { once: true });
        }))
    ).then(() => true),
    new Promise((resolve) => setTimeout(() => resolve(false), ${Math.trunc(timeoutMs)})),
  ])`;
}
const CONTENT_OVERFLOWS = `(() => {
  const root = document.documentElement;
  return root.scrollWidth > root.clientWidth || root.scrollHeight > root.clientHeight;
})()`;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Extra time the Node side allows beyond the in-page timeout, for pages that stop responding. */
const PAGE_RESPONSE_GRACE_MS = 5_000;

/** Rejects when the page does not answer in time, for example because its scripts are frozen. */
async function within<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} timed out after ${ms} ms.`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Playwright appends a multi-line call log to its errors; only the first line is useful. */
function firstLine(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.split('\n')[0]?.trim() || 'Unknown error';
}

function launchFailure(error: unknown): ViewevError {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("Executable doesn't exist")) {
    return new ViewevError(
      'Chromium is not installed for Playwright. Run: npx viewev install (or yarn viewev install)',
      ExitCode.ExecutionError,
      { cause: error },
    );
  }
  return new ViewevError(
    `Could not launch Chromium: ${firstLine(error)}`,
    ExitCode.ExecutionError,
    {
      cause: error,
    },
  );
}

class PlaywrightSession implements CaptureSession {
  private closed = false;

  constructor(
    private readonly browser: Browser,
    private readonly settings: CaptureEnvironment,
    readonly environment: EnvironmentInfo,
  ) {}

  async capture(request: CaptureRequest): Promise<CaptureResult> {
    let phase: CapturePhase = 'navigate';
    let context: BrowserContext | undefined;
    try {
      context = await this.browser.newContext({
        viewport: request.viewport,
        deviceScaleFactor: this.settings.deviceScaleFactor,
        locale: this.settings.locale,
        timezoneId: this.settings.timezoneId,
        colorScheme: this.settings.colorScheme,
        reducedMotion: this.settings.reducedMotion ? 'reduce' : 'no-preference',
        serviceWorkers: 'block',
      });
      const page = await context.newPage();

      await page.goto(request.url, { waitUntil: 'load', timeout: request.timeoutMs });

      phase = 'ready';
      if (request.waitForSelector !== undefined) {
        await page.waitForSelector(request.waitForSelector, {
          state: 'attached',
          timeout: request.timeoutMs,
        });
      }
      if (request.verifySelector !== undefined) {
        // Checked after the page is ready and before fonts and images settle, because a theme can
        // change both. A page that never matches is reported instead of captured in the wrong theme.
        try {
          await page.waitForSelector(request.verifySelector, {
            state: 'attached',
            timeout: request.timeoutMs,
          });
        } catch {
          throw new Error(
            `Variant not applied: "${request.verifySelector}" did not match within ${request.timeoutMs} ms.`,
          );
        }
      }
      const settleTimeoutMs = request.timeoutMs + PAGE_RESPONSE_GRACE_MS;
      await within(
        page.evaluate(waitForFonts(request.timeoutMs)),
        settleTimeoutMs,
        'Waiting for fonts',
      );
      await within(
        page.evaluate(waitForImages(request.timeoutMs)),
        settleTimeoutMs,
        'Waiting for images',
      );
      const png = await this.stableScreenshot(page, request, (next) => {
        phase = next;
      });
      const clipped = (await page.evaluate(CONTENT_OVERFLOWS)) as boolean;

      return { ok: true, png, size: readPngSize(png), clipped };
    } catch (error) {
      return { ok: false, error: { phase, message: firstLine(error) } };
    } finally {
      await context?.close().catch(() => undefined);
    }
  }

  private async stableScreenshot(
    page: Page,
    request: CaptureRequest,
    setPhase: (phase: CapturePhase) => void,
  ): Promise<Uint8Array> {
    let previous: Buffer | undefined;
    for (let attempt = 1; attempt <= MAX_STABILITY_ATTEMPTS; attempt += 1) {
      setPhase('screenshot');
      const shot = await page.screenshot({
        type: 'png',
        animations: request.disableAnimations ? 'disabled' : 'allow',
        caret: 'hide',
      });
      setPhase('stabilize');
      if (previous?.equals(shot)) return shot;
      previous = shot;
      if (attempt < MAX_STABILITY_ATTEMPTS) await sleep(STABILITY_INTERVAL_MS);
    }
    throw new Error(`Screenshot did not stabilize after ${MAX_STABILITY_ATTEMPTS} attempts.`);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.browser.close();
  }
}

export function createPlaywrightCapturer(): ScreenshotCapturer {
  return {
    async open(settings: CaptureEnvironment): Promise<CaptureSession> {
      let browser: Browser;
      try {
        browser = await chromium.launch({ headless: true, args: CHROMIUM_ARGS });
      } catch (error) {
        throw launchFailure(error);
      }
      try {
        return new PlaywrightSession(browser, settings, describeEnvironment(browser.version()));
      } catch (error) {
        await browser.close().catch(() => undefined);
        throw error;
      }
    },
  };
}
