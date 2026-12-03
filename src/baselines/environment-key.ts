import type { BrowserEngine, EnvironmentInfo, Platform } from '../shared/environment.js';

export function environmentKeyFor(platform: Platform, engine: BrowserEngine): string {
  return `${platform}-${engine}`;
}

/**
 * Directory name that separates baselines by rendering environment, for example
 * "linux-chromium" or "darwin-chromium". Baselines are only ever compared against
 * baselines of the same key.
 */
export function environmentKey(environment: Pick<EnvironmentInfo, 'os' | 'browser'>): string {
  return environmentKeyFor(environment.os.platform, environment.browser.name);
}
