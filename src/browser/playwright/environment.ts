import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import type { EnvironmentInfo, Platform } from '../../shared/environment.js';
import { ExitCode, ViewevError } from '../../shared/errors.js';

export function currentPlatform(): Platform {
  const platform = process.platform;
  switch (platform) {
    case 'darwin':
    case 'linux':
    case 'win32':
      return platform;
    default:
      throw new ViewevError(
        `Unsupported platform "${platform}". Viewev supports macOS, Linux and Windows.`,
        ExitCode.ConfigError,
      );
  }
}

function isContainer(): boolean {
  return existsSync('/.dockerenv') || process.env['container'] !== undefined;
}

export function playwrightVersion(): string {
  try {
    const nodeRequire = createRequire(import.meta.url);
    return (nodeRequire('playwright-core/package.json') as { version: string }).version;
  } catch {
    return 'unknown';
  }
}

export function describeEnvironment(browserVersion: string): EnvironmentInfo {
  return {
    browser: { name: 'chromium', version: browserVersion },
    automation: { name: 'playwright-core', version: playwrightVersion() },
    os: { platform: currentPlatform(), arch: process.arch, release: os.release() },
    container: isContainer(),
  };
}
