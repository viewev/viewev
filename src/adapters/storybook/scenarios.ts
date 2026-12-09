import { createHash } from 'node:crypto';
import { MAX_SCENARIO_ID_LENGTH, scenarioIdProblem } from '../../scenarios/model.js';
import type { ScenarioId, VisualScenario } from '../../scenarios/model.js';
import type { Size } from '../../shared/size.js';
import type { StorybookEntry } from './storybook-index.js';

/** Stories carrying this tag are not captured. */
export const SKIP_TAG = 'viewev-skip';

/**
 * Storybook marks the preview body with `sb-show-main` once a story has rendered, and with
 * `sb-show-errordisplay` when rendering failed. Both are DOM class names, not internal APIs.
 */
export const READY_SELECTOR = 'body.sb-show-main:not(.sb-show-errordisplay)';

/** One way of rendering every story, for example a theme or a narrow viewport. */
export interface StorybookVariant {
  readonly name: string;
  readonly globals?: Readonly<Record<string, string>>;
  readonly viewport?: Size;
}

export interface ConversionOptions {
  readonly baseUrl: string;
  readonly viewport: Size;
  /** Empty or missing means every story is captured once, without a variant. */
  readonly variants?: readonly StorybookVariant[];
}

/**
 * Builds the preview URL of a story. `globals` use Storybook's own URL syntax
 * (`globals=key:value;key:value`), which the config schema restricts to safe characters.
 */
export function storyUrl(
  baseUrl: string,
  storyId: string,
  globals?: Readonly<Record<string, string>>,
): string {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const url = new URL('iframe.html', base);
  url.searchParams.set('id', storyId);
  url.searchParams.set('viewMode', 'story');
  if (globals !== undefined && Object.keys(globals).length > 0) {
    url.searchParams.set(
      'globals',
      Object.entries(globals)
        .map(([key, value]) => `${key}:${value}`)
        .join(';'),
    );
  }
  return url.toString();
}

/** Storybook ids are already close to Viewev ids; this removes anything file systems dislike. */
export function toScenarioId(storyId: string): string {
  return storyId
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9._@-]+/g, '-')
    .replace(/^[^a-z0-9]+/, '');
}

const ID_HASH_LENGTH = 8;

/** A short, stable fingerprint of the original Storybook id. */
function shortHash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, ID_HASH_LENGTH);
}

/**
 * Makes a valid id from one that is too long, empty, reserved or shared with another story:
 * a truncated stem plus a hash of the original Storybook id, so it is unique and stable.
 */
function hashedScenarioId(plain: string, storyId: string, budget: number): string {
  const hash = shortHash(storyId);
  // Dots are dropped from the stem: "nul.x" is still a reserved name on Windows.
  const stem = plain
    .replace(/\./g, '-')
    .slice(0, Math.max(budget - ID_HASH_LENGTH - 1, 0))
    .replace(/[^a-z0-9]+$/, '');
  return stem === '' ? hash : `${stem}-${hash}`;
}

function isCapturableStory(entry: StorybookEntry): boolean {
  if (entry.type !== undefined && entry.type !== 'story') return false;
  if (entry.subtype === 'test') return false;
  return !(entry.tags ?? []).includes(SKIP_TAG);
}

export function toStorybookScenarios(
  entries: readonly StorybookEntry[],
  options: ConversionOptions,
): VisualScenario[] {
  const variants: ReadonlyArray<StorybookVariant | undefined> =
    options.variants !== undefined && options.variants.length > 0 ? options.variants : [undefined];
  const capturable = entries.filter(isCapturableStory);

  // Every variant of a story shares one base id, so it must leave room for the longest suffix.
  const suffixLength = Math.max(
    0,
    ...variants.map((variant) => (variant === undefined ? 0 : variant.name.length + 1)),
  );
  const budget = MAX_SCENARIO_ID_LENGTH - suffixLength;

  const plainIds = new Map<string, string>(
    capturable.map((entry) => [entry.id, toScenarioId(entry.id)]),
  );
  const uses = new Map<string, number>();
  for (const plain of plainIds.values()) uses.set(plain, (uses.get(plain) ?? 0) + 1);

  const baseIdFor = (entry: StorybookEntry): string => {
    const plain = plainIds.get(entry.id) ?? toScenarioId(entry.id);
    const usable =
      plain.length <= budget && scenarioIdProblem(plain) === undefined && uses.get(plain) === 1;
    return usable ? plain : hashedScenarioId(plain, entry.id, budget);
  };

  return capturable.flatMap((entry) =>
    variants.map((variant): VisualScenario => {
      const baseId = baseIdFor(entry);
      return {
        id: (variant === undefined ? baseId : `${baseId}@${variant.name}`) as ScenarioId,
        name:
          `${entry.title} / ${entry.name}` + (variant === undefined ? '' : ` [${variant.name}]`),
        group: entry.title
          .split('/')
          .map((segment) => segment.trim())
          .filter((segment) => segment.length > 0),
        target: { kind: 'url', url: storyUrl(options.baseUrl, entry.id, variant?.globals) },
        origin: {
          provider: 'storybook',
          ref: entry.id,
          ...(entry.importPath !== undefined ? { source: entry.importPath } : {}),
        },
        viewport: variant?.viewport ?? options.viewport,
        ...(variant !== undefined ? { variant: { name: variant.name } } : {}),
        capture: { waitForSelector: READY_SELECTOR },
        ...(entry.tags !== undefined ? { tags: entry.tags } : {}),
      };
    }),
  );
}
