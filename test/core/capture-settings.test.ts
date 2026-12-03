import { describe, expect, it } from 'vitest';
import { captureEnvironmentFrom, captureRequestFor } from '../../src/core/capture-settings.js';
import { parseConfig } from '../../src/config/load.js';
import type { ScenarioId, VisualScenario } from '../../src/scenarios/model.js';

const config = parseConfig({
  provider: { type: 'storybook', url: 'http://localhost:6006' },
  capture: { timeoutMs: 5000, deviceScaleFactor: 2, colorScheme: 'dark' },
});

const scenario: VisualScenario = {
  id: 'button--primary' as ScenarioId,
  name: 'Button / Primary',
  target: { kind: 'url', url: 'http://localhost:6006/iframe.html?id=button--primary' },
  origin: { provider: 'storybook', ref: 'button--primary' },
  viewport: { width: 800, height: 600 },
};

describe('captureEnvironmentFrom', () => {
  it('maps config to the browser environment', () => {
    expect(captureEnvironmentFrom(config)).toEqual({
      browser: 'chromium',
      deviceScaleFactor: 2,
      locale: 'en-US',
      timezoneId: 'UTC',
      colorScheme: 'dark',
      reducedMotion: true,
    });
  });
});

describe('captureRequestFor', () => {
  it('uses the scenario url and viewport with global defaults', () => {
    expect(captureRequestFor(scenario, config)).toEqual({
      url: scenario.target.url,
      viewport: { width: 800, height: 600 },
      waitForSelector: undefined,
      disableAnimations: true,
      timeoutMs: 5000,
    });
  });

  it('lets scenario options override the global settings', () => {
    const request = captureRequestFor(
      { ...scenario, capture: { waitForSelector: '#ready', disableAnimations: false } },
      config,
    );
    expect(request.waitForSelector).toBe('#ready');
    expect(request.disableAnimations).toBe(false);
  });
});
