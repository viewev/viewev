import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openStorybook } from '../../src/adapters/storybook/index.js';
import type { StorybookSource } from '../../src/adapters/storybook/index.js';
import { createPlaywrightCapturer } from '../../src/browser/playwright/index.js';
import type { CaptureRequest, CaptureSession } from '../../src/browser/types.js';
import { parseConfig } from '../../src/config/load.js';
import { captureEnvironmentFrom, captureRequestFor } from '../../src/core/capture-settings.js';
import { discoverScenarios } from '../../src/core/discovery.js';
import type { VisualScenario } from '../../src/scenarios/model.js';
import { startStaticServer } from '../../src/adapters/storybook/static-server.js';

const fixtureDir = fileURLToPath(new URL('../fixtures/storybook-static', import.meta.url));
const config = parseConfig({
  provider: { type: 'storybook', staticDir: fixtureDir },
  capture: { timeoutMs: 5_000 },
});

let source: StorybookSource;
let session: CaptureSession;
let scenarios: Map<string, VisualScenario>;

function request(id: string): CaptureRequest {
  const scenario = scenarios.get(id);
  if (scenario === undefined) throw new Error(`Fixture scenario missing: ${id}`);
  return captureRequestFor(scenario, config);
}

async function pngOf(id: string): Promise<Buffer> {
  const result = await session.capture(request(id));
  if (!result.ok) throw new Error(`Capture of ${id} failed: ${result.error.message}`);
  return Buffer.from(result.png);
}

beforeAll(async () => {
  source = await openStorybook({ staticDir: fixtureDir, viewport: config.viewport });
  const found = await discoverScenarios(source.provider, { signal: new AbortController().signal });
  scenarios = new Map(found.map((scenario) => [scenario.id, scenario]));
  session = await createPlaywrightCapturer().open(captureEnvironmentFrom(config));
});

afterAll(async () => {
  await session?.close();
  await source?.close();
});

describe('playwright capture', () => {
  it('describes the environment', () => {
    expect(session.environment.browser.name).toBe('chromium');
    expect(session.environment.browser.version).toMatch(/^\d+\./);
    expect(session.environment.automation.name).toBe('playwright-core');
    expect(session.environment.os.platform).toBe(process.platform);
  });

  it('captures the viewport at the requested size', async () => {
    const result = await session.capture(request('fixture-box--default'));
    expect(result).toMatchObject({ ok: true, size: { width: 1280, height: 720 }, clipped: false });
  });

  it('scales the screenshot with the device scale factor', async () => {
    const scaled = await createPlaywrightCapturer().open(
      captureEnvironmentFrom(
        parseConfig({
          provider: { type: 'storybook', staticDir: fixtureDir },
          capture: { deviceScaleFactor: 2 },
        }),
      ),
    );
    try {
      const result = await scaled.capture(request('fixture-box--default'));
      expect(result).toMatchObject({ ok: true, size: { width: 2560, height: 1440 } });
    } finally {
      await scaled.close();
    }
  });

  it('is deterministic: repeated captures are byte-identical', async () => {
    for (const id of scenarios.keys()) {
      const [first, second, third] = [await pngOf(id), await pngOf(id), await pngOf(id)];
      expect(second.equals(first), `${id} differs between captures 1 and 2`).toBe(true);
      expect(third.equals(first), `${id} differs between captures 1 and 3`).toBe(true);
    }
  });

  it('is deterministic when captured concurrently', async () => {
    const ids = [...scenarios.keys()];
    const reference = await Promise.all(ids.map((id) => pngOf(id)));
    const again = await Promise.all(ids.map((id) => pngOf(id)));
    again.forEach((png, index) => {
      expect(png.equals(reference[index] as Buffer), `${ids[index]} differs`).toBe(true);
    });
  });

  it('freezes infinite animations', async () => {
    const first = await pngOf('fixture-spinner--default');
    await new Promise((resolve) => setTimeout(resolve, 250));
    const second = await pngOf('fixture-spinner--default');
    expect(second.equals(first)).toBe(true);
  });

  it('waits for the story to be ready before capturing', async () => {
    // The "late" story renders the same markup as the box story, but only after a delay.
    const late = await pngOf('fixture-late--default');
    const box = await pngOf('fixture-box--default');
    expect(late.equals(box)).toBe(true);
  });

  it('reports content that is larger than the viewport as clipped', async () => {
    const result = await session.capture(request('fixture-tall--default'));
    expect(result).toMatchObject({ ok: true, size: { width: 1280, height: 720 }, clipped: true });
  });

  it('reports a navigation failure with its phase', async () => {
    const running = await startStaticServer(fixtureDir);
    const url = `${running.url}iframe.html?id=fixture-box--default`;
    await running.close();

    const result = await session.capture({ ...request('fixture-box--default'), url });
    expect(result).toMatchObject({ ok: false, error: { phase: 'navigate' } });
  });

  it('reports a story that never becomes ready', async () => {
    const base = request('fixture-box--default');
    const missing = base.url.replace('fixture-box--default', 'fixture-does-not-exist');

    const result = await session.capture({ ...base, url: missing, timeoutMs: 1_000 });

    expect(result).toMatchObject({ ok: false, error: { phase: 'ready' } });
  });

  it('can be closed more than once', async () => {
    const extra = await createPlaywrightCapturer().open(captureEnvironmentFrom(config));
    await extra.close();
    await expect(extra.close()).resolves.toBeUndefined();
  });
});
