import type { Size } from '../shared/size.js';

declare const scenarioIdBrand: unique symbol;

/**
 * Stable identifier of a scenario. It is also used as a file name for baselines, so it is
 * restricted to a set of characters that is safe on macOS, Linux and Windows
 * (case-insensitive file systems, reserved device names, no path separators).
 */
export type ScenarioId = string & { readonly [scenarioIdBrand]: true };

export const MAX_SCENARIO_ID_LENGTH = 120;

const SCENARIO_ID_PATTERN = /^[a-z0-9][a-z0-9._@-]*$/;

const WINDOWS_RESERVED_NAMES = new Set([
  'con',
  'prn',
  'aux',
  'nul',
  ...Array.from({ length: 9 }, (_, i) => `com${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `lpt${i + 1}`),
]);

/** Returns a human-readable reason when the value is not a valid scenario ID. */
export function scenarioIdProblem(value: string): string | undefined {
  if (value.length === 0) return 'must not be empty';
  if (value.length > MAX_SCENARIO_ID_LENGTH) {
    return `must be at most ${MAX_SCENARIO_ID_LENGTH} characters`;
  }
  if (!SCENARIO_ID_PATTERN.test(value)) {
    return 'may only contain lowercase letters, digits, ".", "_", "@" and "-", and must start with a letter or digit';
  }
  if (value.endsWith('.')) return 'must not end with "."';
  const base = value.split('.')[0] ?? value;
  if (WINDOWS_RESERVED_NAMES.has(base)) return `"${base}" is a reserved file name on Windows`;
  return undefined;
}

export function isValidScenarioId(value: string): value is ScenarioId {
  return scenarioIdProblem(value) === undefined;
}

export type ScenarioTarget = { readonly kind: 'url'; readonly url: string };

/** Where a scenario came from. Opaque to the core; used for display and debugging. */
export interface ScenarioOrigin {
  readonly provider: string;
  readonly ref: string;
  /** The source file that defines the scenario, when the provider knows it (for impact analysis). */
  readonly source?: string;
}

export interface ScenarioCaptureOptions {
  /** CSS selector that must be present before the screenshot is taken. */
  readonly waitForSelector?: string;
  /**
   * CSS selector that proves the scenario's variant (for example a theme) was applied. Waited for
   * after `waitForSelector`; when it never matches, the capture fails instead of producing a
   * screenshot in the wrong variant.
   */
  readonly verifySelector?: string;
  readonly disableAnimations?: boolean;
}

export interface ScenarioComparisonOptions {
  readonly colorThreshold?: number;
  readonly maxDiffPixels?: number;
  readonly maxDiffRatio?: number;
}

/**
 * A UI state that Viewev can capture and evaluate. Provider-independent: the target is always
 * a resolved URL, so the core never needs to know how the scenario was discovered.
 */
export interface VisualScenario {
  readonly id: ScenarioId;
  readonly name: string;
  readonly group?: readonly string[];
  readonly target: ScenarioTarget;
  readonly origin: ScenarioOrigin;
  readonly viewport: Size;
  /** Extra axes such as theme; part of the scenario identity, opaque to the core. */
  readonly variant?: Readonly<Record<string, string>>;
  readonly capture?: ScenarioCaptureOptions;
  readonly comparison?: ScenarioComparisonOptions;
  readonly tags?: readonly string[];
}

export interface ScenarioProviderContext {
  readonly signal: AbortSignal;
}

/** Discovers scenarios. Storybook is the first implementation. */
export interface ScenarioProvider {
  readonly name: string;
  discover(context: ScenarioProviderContext): Promise<readonly VisualScenario[]>;
}
