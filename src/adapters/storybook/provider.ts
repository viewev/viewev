import { stat } from 'node:fs/promises';
import path from 'node:path';
import type {
  ScenarioProvider,
  ScenarioProviderContext,
  VisualScenario,
} from '../../scenarios/model.js';
import { ConfigError, ExitCode, ViewevError } from '../../shared/errors.js';
import type { Size } from '../../shared/size.js';
import { toStorybookScenarios } from './scenarios.js';
import type { StorybookVariant } from './scenarios.js';
import { startStaticServer } from './static-server.js';
import type { StaticServer } from './static-server.js';
import { parseStorybookIndex } from './storybook-index.js';
import type { StorybookEntry } from './storybook-index.js';

const INDEX_FILES = ['index.json', 'stories.json'] as const;
const REQUEST_TIMEOUT_MS = 15_000;

export interface OpenStorybookOptions {
  /** URL of a running Storybook. Exactly one of `url` and `staticDir` must be set. */
  readonly url?: string;
  /** Absolute path of a built Storybook directory. */
  readonly staticDir?: string;
  readonly viewport: Size;
  /** Render every story once per variant. Empty or missing means once, without a variant. */
  readonly variants?: readonly StorybookVariant[];
}

export interface StorybookSource {
  readonly provider: ScenarioProvider;
  /** Where the Storybook is reachable, with a trailing slash. */
  readonly baseUrl: string;
  /** Stops the built-in server, if one was started. Safe to call more than once. */
  close(): Promise<void>;
}

function describeFetchError(error: unknown): string {
  if (error instanceof Error) {
    const cause = error.cause;
    return cause instanceof Error ? cause.message : error.message;
  }
  return String(error);
}

async function fetchIndex(
  baseUrl: string,
  parent: AbortSignal,
): Promise<{ file: string; json: unknown } | undefined> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('timed out')), REQUEST_TIMEOUT_MS);
  const forward = (): void => controller.abort(parent.reason);
  if (parent.aborted) forward();
  else parent.addEventListener('abort', forward, { once: true });

  try {
    for (const file of INDEX_FILES) {
      const url = new URL(file, baseUrl);
      let response: Response;
      try {
        response = await fetch(url, { signal: controller.signal });
      } catch (error) {
        throw new ViewevError(
          `Could not reach Storybook at ${baseUrl}: ${describeFetchError(error)}. Is it running?`,
          ExitCode.ExecutionError,
          { cause: error },
        );
      }
      if (response.status === 404) continue;
      if (!response.ok) {
        throw new ViewevError(
          `Storybook returned HTTP ${response.status} for ${url.toString()}.`,
          ExitCode.ExecutionError,
        );
      }
      try {
        return { file, json: (await response.json()) as unknown };
      } catch (error) {
        throw new ViewevError(
          `${url.toString()} did not contain valid JSON.`,
          ExitCode.ExecutionError,
          { cause: error },
        );
      }
    }
    return undefined;
  } finally {
    clearTimeout(timer);
    parent.removeEventListener('abort', forward);
  }
}

async function loadEntries(baseUrl: string, signal: AbortSignal): Promise<StorybookEntry[]> {
  const found = await fetchIndex(baseUrl, signal);
  if (found === undefined) {
    throw new ViewevError(
      `No ${INDEX_FILES.join(' or ')} found at ${baseUrl}. ` +
        'Storybook 6.4 or later generates it; make sure the URL points at the Storybook root.',
      ExitCode.ExecutionError,
    );
  }
  return parseStorybookIndex(found.json, new URL(found.file, baseUrl).toString());
}

async function assertBuiltStorybook(directory: string): Promise<void> {
  const iframe = path.join(directory, 'iframe.html');
  try {
    if ((await stat(iframe)).isFile()) return;
  } catch {
    // fall through to the error below
  }
  throw new ConfigError(
    `No built Storybook found in ${directory} (iframe.html is missing). ` +
      'Run "storybook build" first, or point provider.url at a running Storybook.',
  );
}

/**
 * Prepares a Storybook for discovery and capture. A running Storybook is used as is; a built
 * one is served from a loopback HTTP server that lives until `close()` is called.
 */
export async function openStorybook(options: OpenStorybookOptions): Promise<StorybookSource> {
  let server: StaticServer | undefined;
  let baseUrl: string;

  if (options.staticDir !== undefined) {
    await assertBuiltStorybook(options.staticDir);
    server = await startStaticServer(options.staticDir);
    baseUrl = server.url;
  } else if (options.url !== undefined) {
    baseUrl = options.url.endsWith('/') ? options.url : `${options.url}/`;
  } else {
    throw new ConfigError('The Storybook provider needs either "url" or "staticDir".');
  }

  const provider: ScenarioProvider = {
    name: 'storybook',
    async discover(context: ScenarioProviderContext): Promise<readonly VisualScenario[]> {
      const entries = await loadEntries(baseUrl, context.signal);
      return toStorybookScenarios(entries, {
        baseUrl,
        viewport: options.viewport,
        ...(options.variants !== undefined ? { variants: options.variants } : {}),
      });
    },
  };

  let closed = false;
  return {
    provider,
    baseUrl,
    close: async () => {
      if (closed) return;
      closed = true;
      await server?.close();
    },
  };
}
