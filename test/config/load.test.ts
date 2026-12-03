import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config/load.js';
import { ConfigError } from '../../src/shared/errors.js';

const validConfig = {
  provider: { type: 'storybook', staticDir: 'storybook-static' },
  baselines: { dir: 'visual/baselines' },
};

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'viewev-config-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('loadConfig', () => {
  it('loads viewev.config.json and resolves paths against the config directory', async () => {
    await writeFile(path.join(dir, 'viewev.config.json'), JSON.stringify(validConfig));

    const loaded = await loadConfig({ cwd: dir });

    expect(loaded.rootDir).toBe(dir);
    expect(loaded.paths.baselines).toBe(path.join(dir, 'visual', 'baselines'));
    expect(loaded.paths.report).toBe(path.join(dir, '.viewev', 'report'));
    expect(loaded.paths.storybookStaticDir).toBe(path.join(dir, 'storybook-static'));
    expect(path.isAbsolute(loaded.paths.baselines)).toBe(true);
  });

  it('loads an ES module config with a default export', async () => {
    await writeFile(
      path.join(dir, 'viewev.config.mjs'),
      `export default ${JSON.stringify({ provider: { type: 'storybook', url: 'http://localhost:6006' } })};\n`,
    );

    const loaded = await loadConfig({ cwd: dir });

    expect(loaded.config.provider.url).toBe('http://localhost:6006');
  });

  it('honours an explicit config path', async () => {
    await writeFile(path.join(dir, 'custom.json'), JSON.stringify(validConfig));

    const loaded = await loadConfig({ cwd: dir, configPath: 'custom.json' });

    expect(loaded.configFile).toBe(path.join(dir, 'custom.json'));
  });

  it('fails clearly when no config exists', async () => {
    await expect(loadConfig({ cwd: dir })).rejects.toThrow(/No config file found/);
  });

  it('fails when an explicit config path does not exist', async () => {
    await expect(loadConfig({ cwd: dir, configPath: 'missing.json' })).rejects.toThrow(
      /Config file not found/,
    );
  });

  it('fails when several config files exist', async () => {
    await writeFile(path.join(dir, 'viewev.config.json'), JSON.stringify(validConfig));
    await writeFile(path.join(dir, 'viewev.config.mjs'), 'export default {};\n');

    await expect(loadConfig({ cwd: dir })).rejects.toThrow(/Multiple config files/);
  });

  it('fails on invalid JSON', async () => {
    await writeFile(path.join(dir, 'viewev.config.json'), '{ nope');

    await expect(loadConfig({ cwd: dir })).rejects.toThrow(/not valid JSON/);
  });

  it('fails when a module config has no default export', async () => {
    await writeFile(path.join(dir, 'viewev.config.mjs'), 'export const config = {};\n');

    await expect(loadConfig({ cwd: dir })).rejects.toThrow(/default export/);
  });

  it('reports schema problems as ConfigError', async () => {
    await writeFile(path.join(dir, 'viewev.config.json'), JSON.stringify({ provider: {} }));

    await expect(loadConfig({ cwd: dir })).rejects.toBeInstanceOf(ConfigError);
  });
});
