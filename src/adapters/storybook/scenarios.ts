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

export interface ConversionOptions {
  readonly baseUrl: string;
  readonly viewport: Size;
}

export function storyUrl(baseUrl: string, storyId: string): string {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const url = new URL('iframe.html', base);
  url.searchParams.set('id', storyId);
  url.searchParams.set('viewMode', 'story');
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

function isCapturableStory(entry: StorybookEntry): boolean {
  if (entry.type !== undefined && entry.type !== 'story') return false;
  if (entry.subtype === 'test') return false;
  return !(entry.tags ?? []).includes(SKIP_TAG);
}

export function toStorybookScenarios(
  entries: readonly StorybookEntry[],
  options: ConversionOptions,
): VisualScenario[] {
  return entries.filter(isCapturableStory).map((entry): VisualScenario => ({
    id: toScenarioId(entry.id) as ScenarioId,
    name: `${entry.title} / ${entry.name}`,
    group: entry.title
      .split('/')
      .map((segment) => segment.trim())
      .filter((segment) => segment.length > 0),
    target: { kind: 'url', url: storyUrl(options.baseUrl, entry.id) },
    origin: { provider: 'storybook', ref: entry.id },
    viewport: options.viewport,
    capture: { waitForSelector: READY_SELECTOR },
    ...(entry.tags !== undefined ? { tags: entry.tags } : {}),
  }));
}
