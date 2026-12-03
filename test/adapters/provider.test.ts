import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openStorybook } from '../../src/adapters/storybook/provider.js';
import { startStaticServer } from '../../src/adapters/storybook/static-server.js';
import { discoverScenarios } from '../../src/core/discovery.js';
import { ConfigError, ViewevError } from '../../src/shared/errors.js';

const fixtureDir = fileURLToPath(new URL('../fixtures/storybook-static', import.meta.url));
const viewport = { width: 1280, height: 720 };
const signal = new AbortController().signal;

let emptyDir: string;

beforeEach(async () => {
  emptyDir = await mkdtemp(path.join(tmpdir(), 'viewev-empty-'));
});

afterEach(async () => {
  await rm(emptyDir, { recursive: true, force: true });
});

describe('openStorybook with a built Storybook', () => {
  it('serves the directory and discovers its stories', async () => {
    const source = await openStorybook({ staticDir: fixtureDir, viewport });
    try {
      expect(source.baseUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);

      const scenarios = await discoverScenarios(source.provider, { signal });

      // docs entries and stories tagged viewev-skip are not captured
      expect(scenarios.map((s) => s.id)).toEqual([
        'fixture-box--default',
        'fixture-late--default',
        'fixture-spinner--default',
        'fixture-tall--default',
      ]);
      expect(scenarios[0]?.target.url).toBe(
        `${source.baseUrl}iframe.html?id=fixture-box--default&viewMode=story`,
      );
    } finally {
      await source.close();
    }
  });

  it('stops the server on close, and close can be repeated', async () => {
    const source = await openStorybook({ staticDir: fixtureDir, viewport });
    await source.close();
    await source.close();
    await expect(fetch(new URL('index.json', source.baseUrl))).rejects.toThrow();
  });

  it('reports a missing build as a configuration error', async () => {
    await expect(openStorybook({ staticDir: emptyDir, viewport })).rejects.toBeInstanceOf(
      ConfigError,
    );
    await expect(openStorybook({ staticDir: emptyDir, viewport })).rejects.toThrow(
      /storybook build/,
    );
  });
});

describe('openStorybook with a running Storybook', () => {
  it('discovers stories from a url', async () => {
    const running = await startStaticServer(fixtureDir);
    // Without the trailing slash, as a user would normally write it.
    const source = await openStorybook({ url: running.url.slice(0, -1), viewport });
    try {
      const scenarios = await discoverScenarios(source.provider, { signal });
      expect(scenarios).toHaveLength(4);
    } finally {
      await source.close();
      await running.close();
    }
  });

  it('explains when nothing is listening', async () => {
    const running = await startStaticServer(fixtureDir);
    const url = running.url;
    await running.close();

    const source = await openStorybook({ url, viewport });
    await expect(discoverScenarios(source.provider, { signal })).rejects.toThrow(
      /Could not reach Storybook/,
    );
  });

  it('explains when the index is missing', async () => {
    const running = await startStaticServer(emptyDir);
    const source = await openStorybook({ url: running.url, viewport });
    try {
      await expect(discoverScenarios(source.provider, { signal })).rejects.toThrow(
        /No index\.json or stories\.json found/,
      );
    } finally {
      await running.close();
    }
  });

  it('requires either url or staticDir', async () => {
    await expect(openStorybook({ viewport })).rejects.toBeInstanceOf(ViewevError);
  });
});
