import { createHash } from 'node:crypto';
import { z } from 'zod';
import { scenarioIdSchema } from '../scenarios/schema.js';
import type { ScenarioId, VisualScenario } from '../scenarios/model.js';
import type { EnvironmentInfo } from '../shared/environment.js';
import { ExitCode, ViewevError } from '../shared/errors.js';
import { readPngSize } from '../shared/png.js';
import type { BaselineMetadata, StoredBaseline } from './types.js';

const positiveInt = z.number().int().positive();
const sizeSchema = z.object({ width: positiveInt, height: positiveInt }).strict();

const metadataSchema = z
  .object({
    schemaVersion: z.literal(1),
    scenarioId: scenarioIdSchema,
    environment: z
      .object({
        browser: z.object({ name: z.literal('chromium'), version: z.string() }).strict(),
        automation: z.object({ name: z.string(), version: z.string() }).strict(),
        os: z
          .object({
            platform: z.enum(['darwin', 'linux', 'win32']),
            arch: z.string(),
            release: z.string(),
          })
          .strict(),
        container: z.boolean(),
      })
      .strict(),
    viewport: sizeSchema,
    deviceScaleFactor: z.number().positive(),
    screenshot: sizeSchema,
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    variant: z.record(z.string()).optional(),
  })
  .strict();

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export interface MetadataInput {
  readonly scenario: VisualScenario;
  readonly environment: EnvironmentInfo;
  readonly deviceScaleFactor: number;
  readonly png: Uint8Array;
}

export function createMetadata(input: MetadataInput): BaselineMetadata {
  const { scenario } = input;
  return {
    schemaVersion: 1,
    scenarioId: scenario.id,
    environment: input.environment,
    viewport: scenario.viewport,
    deviceScaleFactor: input.deviceScaleFactor,
    screenshot: readPngSize(input.png),
    sha256: sha256Hex(input.png),
    ...(scenario.variant !== undefined ? { variant: scenario.variant } : {}),
  };
}

/** Stable, human-readable JSON so baseline sidecars produce small Git diffs. */
export function serializeMetadata(metadata: BaselineMetadata): string {
  return `${JSON.stringify(metadata, null, 2)}\n`;
}

export function parseMetadata(text: string, source: string): BaselineMetadata {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new ViewevError(
      `Baseline metadata is not valid JSON: ${source}`,
      ExitCode.ExecutionError,
      {
        cause: error,
      },
    );
  }
  const parsed = metadataSchema.safeParse(json);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new ViewevError(
      `Baseline metadata is invalid: ${source}\n${details}`,
      ExitCode.ExecutionError,
    );
  }
  return parsed.data;
}

/** Validates the image and sidecar pair regardless of whether they came from disk or Git. */
export function parseStoredBaseline(
  id: ScenarioId,
  png: Uint8Array,
  metadataText: string,
  imageSource: string,
  metadataSource: string,
): StoredBaseline {
  const metadata = parseMetadata(metadataText, metadataSource);
  if (metadata.scenarioId !== id) {
    throw new ViewevError(
      `Baseline metadata ${metadataSource} belongs to "${metadata.scenarioId}", not "${id}".`,
      ExitCode.ExecutionError,
    );
  }
  if (sha256Hex(png) !== metadata.sha256) {
    throw new ViewevError(
      `Baseline image ${imageSource} does not match the checksum in its metadata. ` +
        'It was modified or corrupted; update the baseline to replace it.',
      ExitCode.ExecutionError,
    );
  }
  return { png, metadata };
}
