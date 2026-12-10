import type { EnvironmentInfo } from '../shared/environment.js';
import type { Size } from '../shared/size.js';

/*
 * The only contract between the core engine and a browser automation library.
 * No automation-library types may appear here. Playwright is the sole implementation in v1
 * and lives in ./playwright.
 */

/** Settings that apply to every capture in a run. */
export interface CaptureEnvironment {
  readonly browser: 'chromium';
  readonly deviceScaleFactor: number;
  readonly locale: string;
  readonly timezoneId: string;
  readonly colorScheme: 'light' | 'dark';
  readonly reducedMotion: boolean;
}

export interface CaptureRequest {
  readonly url: string;
  /** Screenshots are always of the viewport, never the full page. */
  readonly viewport: Size;
  readonly waitForSelector?: string;
  /** Must match before the screenshot; proves a variant such as a theme was applied. */
  readonly verifySelector?: string;
  readonly disableAnimations: boolean;
  readonly timeoutMs: number;
}

export type CapturePhase = 'navigate' | 'ready' | 'stabilize' | 'screenshot';

export interface CaptureError {
  readonly phase: CapturePhase;
  readonly message: string;
}

export type CaptureResult =
  | {
      readonly ok: true;
      readonly png: Uint8Array;
      readonly size: Size;
      /** True when the page content is larger than the viewport and was therefore clipped. */
      readonly clipped: boolean;
    }
  | { readonly ok: false; readonly error: CaptureError };

export interface CaptureSession {
  readonly environment: EnvironmentInfo;
  capture(request: CaptureRequest): Promise<CaptureResult>;
  /** Releases all browser resources. Must be idempotent and safe to call in a finally block. */
  close(): Promise<void>;
}

export interface ScreenshotCapturer {
  open(environment: CaptureEnvironment): Promise<CaptureSession>;
}
