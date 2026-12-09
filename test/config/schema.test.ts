import { describe, expect, it } from 'vitest';
import { ConfigError } from '../../src/shared/errors.js';
import { parseConfig } from '../../src/config/load.js';

const minimal = { provider: { type: 'storybook', url: 'http://localhost:6006' } };

describe('config schema', () => {
  it('applies defaults to a minimal config', () => {
    const config = parseConfig(minimal);
    expect(config.browser.engine).toBe('chromium');
    expect(config.viewport).toEqual({ width: 1280, height: 720 });
    expect(config.capture.deviceScaleFactor).toBe(1);
    expect(config.capture.locale).toBe('en-US');
    expect(config.capture.timezoneId).toBe('UTC');
    expect(config.capture.disableAnimations).toBe(true);
    expect(config.capture.retries).toBe(1);
    expect(config.comparison).toEqual({ colorThreshold: 0.1, maxDiffPixels: 0 });
    expect(config.baselines).toEqual({
      dir: '.viewev/baselines',
      failOnObsolete: true,
      strictEnvironment: false,
    });
    expect(config.report.dir).toBe('.viewev/report');
    expect(config.include).toEqual([]);
    expect(config.exclude).toEqual([]);
    expect(config.concurrency).toBe(4);
  });

  it('accepts a built Storybook directory instead of a url', () => {
    const config = parseConfig({ provider: { type: 'storybook', staticDir: 'storybook-static' } });
    expect(config.provider.staticDir).toBe('storybook-static');
  });

  it('accepts a default Git ref for approved baselines', () => {
    const config = parseConfig({
      ...minimal,
      baselines: { baseRef: 'origin/release' },
    });

    expect(config.baselines.baseRef).toBe('origin/release');
  });

  it('accepts target-ref build commands for fresh PR references', () => {
    const config = parseConfig({
      ...minimal,
      provider: { type: 'storybook', staticDir: 'storybook-static' },
      reference: {
        baseRef: 'origin/release',
        build: [{ command: 'yarn', args: ['install', '--immutable'] }],
      },
    });
    expect(config.reference).toEqual({
      baseRef: 'origin/release',
      build: [{ command: 'yarn', args: ['install', '--immutable'] }],
      failOnNew: true,
    });
  });

  it('lets a branch comparison report new or removed stories without failing', () => {
    const config = parseConfig({
      ...minimal,
      provider: { type: 'storybook', staticDir: 'storybook-static' },
      reference: {
        build: [{ command: 'yarn', args: ['build'] }],
        failOnNew: false,
        failOnRemoved: false,
      },
    });
    expect(config.reference?.failOnNew).toBe(false);
    expect(config.reference?.failOnRemoved).toBe(false);
  });

  it('accepts a timeout on a build step and rejects a non-positive one', () => {
    const withTimeout = (timeoutMs: number) => ({
      ...minimal,
      provider: { type: 'storybook', staticDir: 'storybook-static' },
      reference: { build: [{ command: 'yarn', args: ['build'], timeoutMs }] },
    });
    expect(parseConfig(withTimeout(60_000)).reference?.build[0]?.timeoutMs).toBe(60_000);
    expect(() => parseConfig(withTimeout(0))).toThrow(/timeoutMs/);
  });

  it('requires at least one target-ref build command', () => {
    expect(() =>
      parseConfig({
        ...minimal,
        reference: { build: [] },
      }),
    ).toThrow(/reference.build/);
  });

  it('requires exactly one of url and staticDir', () => {
    expect(() => parseConfig({ provider: { type: 'storybook' } })).toThrow(/exactly one of/);
    expect(() =>
      parseConfig({
        provider: { type: 'storybook', url: 'http://localhost:6006', staticDir: 'out' },
      }),
    ).toThrow(/exactly one of/);
  });

  it('requires a provider', () => {
    expect(() => parseConfig({})).toThrow(ConfigError);
  });

  it('rejects unknown keys so typos are caught', () => {
    expect(() => parseConfig({ ...minimal, viewprt: { width: 1, height: 1 } })).toThrow(/viewprt/);
    expect(() => parseConfig({ ...minimal, capture: { colourScheme: 'dark' } })).toThrow(
      ConfigError,
    );
  });

  it('validates value ranges', () => {
    expect(() => parseConfig({ ...minimal, capture: { retries: -1 } })).toThrow(/capture.retries/);
    expect(() => parseConfig({ ...minimal, capture: { retries: 6 } })).toThrow(/capture.retries/);
    expect(() => parseConfig({ ...minimal, comparison: { colorThreshold: 2 } })).toThrow(
      /comparison.colorThreshold/,
    );
    expect(() => parseConfig({ ...minimal, viewport: { width: 0, height: 720 } })).toThrow(
      /viewport.width/,
    );
    expect(() => parseConfig({ ...minimal, concurrency: 0 })).toThrow(/concurrency/);
  });

  it('reports every problem with its path', () => {
    try {
      parseConfig({ ...minimal, concurrency: 0, comparison: { colorThreshold: 2 } });
      expect.unreachable();
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain('concurrency');
      expect(message).toContain('comparison.colorThreshold');
    }
  });
});
