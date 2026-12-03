import type { EnvironmentInfo } from '../shared/environment.js';

/**
 * Describes how two environments differ in ways that can change rendering: the browser and
 * automation versions, the CPU architecture and the operating system. The OS release and
 * whether a container was used are recorded but do not count as differences.
 */
export function environmentDifferences(
  baseline: EnvironmentInfo,
  current: EnvironmentInfo,
): string[] {
  const differences: string[] = [];
  if (baseline.browser.version !== current.browser.version) {
    differences.push(
      `Chromium ${baseline.browser.version} (baseline) vs ${current.browser.version} (now)`,
    );
  }
  if (
    baseline.automation.name !== current.automation.name ||
    baseline.automation.version !== current.automation.version
  ) {
    differences.push(
      `${baseline.automation.name} ${baseline.automation.version} (baseline) vs ` +
        `${current.automation.name} ${current.automation.version} (now)`,
    );
  }
  if (baseline.os.arch !== current.os.arch) {
    differences.push(`CPU ${baseline.os.arch} (baseline) vs ${current.os.arch} (now)`);
  }
  if (baseline.os.platform !== current.os.platform) {
    differences.push(`OS ${baseline.os.platform} (baseline) vs ${current.os.platform} (now)`);
  }
  return differences;
}
