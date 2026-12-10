import type { CaptureEnvironment, CaptureRequest } from '../browser/types.js';
import type { ViewevConfig } from '../config/schema.js';
import type { VisualScenario } from '../scenarios/model.js';

export function captureEnvironmentFrom(config: ViewevConfig): CaptureEnvironment {
  return {
    browser: config.browser.engine,
    deviceScaleFactor: config.capture.deviceScaleFactor,
    locale: config.capture.locale,
    timezoneId: config.capture.timezoneId,
    colorScheme: config.capture.colorScheme,
    reducedMotion: config.capture.reducedMotion,
  };
}

/** Scenario-level options override the global capture settings. */
export function captureRequestFor(scenario: VisualScenario, config: ViewevConfig): CaptureRequest {
  return {
    url: scenario.target.url,
    viewport: scenario.viewport,
    waitForSelector: scenario.capture?.waitForSelector,
    ...(scenario.capture?.verifySelector !== undefined
      ? { verifySelector: scenario.capture.verifySelector }
      : {}),
    disableAnimations: scenario.capture?.disableAnimations ?? config.capture.disableAnimations,
    timeoutMs: config.capture.timeoutMs,
  };
}
