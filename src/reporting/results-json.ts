import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { summarize } from '../core/result.js';
import type {
  ReferenceInfo,
  RunPolicy,
  RunResult,
  RunSummary,
  ScenarioOutcome,
  SelectionInfo,
} from '../core/result.js';
import type { EnvironmentInfo } from '../shared/environment.js';
import type { Size } from '../shared/size.js';
import { scenarioIdSchema } from '../scenarios/schema.js';

export const RESULTS_FILE_NAME = 'results.json';

const nonNegativeInt = z.number().int().nonnegative();
const positiveInt = z.number().int().positive();
const sizeSchema = z.object({ width: positiveInt, height: positiveInt }).strict();
const statsSchema = z
  .object({
    diffPixels: nonNegativeInt,
    totalPixels: nonNegativeInt,
    diffRatio: z.number().min(0).max(1),
  })
  .strict();
const imagePathSchema = z
  .string()
  .regex(/^artifacts\/[A-Za-z0-9._@/-]+\.png$/)
  .refine((value) => !value.split('/').some((part) => part === '.' || part === '..'));
const artifactsSchema = z
  .object({
    expected: imagePathSchema.optional(),
    actual: imagePathSchema.optional(),
    diff: imagePathSchema.optional(),
  })
  .strict();
const outcomeSchema = z.union([
  z.object({ status: z.literal('passed'), stats: statsSchema }).strict(),
  z
    .object({
      status: z.literal('regression'),
      cause: z.literal('pixels'),
      stats: statsSchema,
      artifacts: artifactsSchema,
    })
    .strict(),
  z
    .object({
      status: z.literal('regression'),
      cause: z.literal('dimensions'),
      expected: sizeSchema,
      actual: sizeSchema,
      artifacts: artifactsSchema,
    })
    .strict(),
  z
    .object({
      status: z.literal('changed'),
      change: z.literal('added'),
      artifacts: artifactsSchema,
    })
    .strict(),
  z
    .object({
      status: z.literal('changed'),
      change: z.literal('modified'),
      cause: z.literal('pixels'),
      stats: statsSchema,
      artifacts: artifactsSchema,
    })
    .strict(),
  z
    .object({
      status: z.literal('changed'),
      change: z.literal('modified'),
      cause: z.literal('dimensions'),
      expected: sizeSchema,
      actual: sizeSchema,
      artifacts: artifactsSchema,
    })
    .strict(),
  z.object({ status: z.literal('missing-baseline'), artifacts: artifactsSchema }).strict(),
  z
    .object({
      status: z.literal('error'),
      error: z
        .object({
          phase: z.enum([
            'discover',
            'navigate',
            'ready',
            'stabilize',
            'screenshot',
            'compare',
            'baseline',
          ]),
          message: z.string(),
        })
        .strict(),
    })
    .strict(),
]);

const environmentSchema = z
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
  .strict();

const resultsFileSchema = z
  .object({
    schemaVersion: z.literal(1),
    startedAt: z.string(),
    durationMs: nonNegativeInt,
    environment: environmentSchema.optional(),
    reference: z.object({ ref: z.string(), commit: z.string() }).strict().optional(),
    policy: z
      .object({ failOnMissing: z.boolean(), failOnObsolete: z.boolean() })
      .strict()
      .optional(),
    summary: z
      .object({
        total: nonNegativeInt,
        passed: nonNegativeInt,
        regressions: nonNegativeInt,
        changed: nonNegativeInt,
        missingBaselines: nonNegativeInt,
        errors: nonNegativeInt,
        obsolete: nonNegativeInt,
        removed: nonNegativeInt.optional(),
      })
      .strict(),
    warnings: z.array(z.string()),
    scenarios: z.array(
      z
        .object({
          id: scenarioIdSchema,
          name: z.string(),
          group: z.array(z.string()).optional(),
          origin: z
            .object({ provider: z.string(), ref: z.string(), source: z.string().optional() })
            .strict(),
          viewport: sizeSchema,
          variant: z.record(z.string()).optional(),
          tags: z.array(z.string()).optional(),
          durationMs: nonNegativeInt,
          clipped: z.boolean().optional(),
          outcome: outcomeSchema,
        })
        .strict(),
    ),
    obsolete: z.array(scenarioIdSchema),
    removed: z.array(scenarioIdSchema).optional(),
    selection: z
      .object({
        mode: z.enum(['all', 'impact']),
        total: nonNegativeInt,
        selected: nonNegativeInt,
        baseRef: z.string().optional(),
        changedFileCount: nonNegativeInt.optional(),
        reason: z.string().optional(),
        reasons: z.record(z.array(z.string())).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export interface ResultsFile {
  readonly schemaVersion: 1;
  readonly startedAt: string;
  readonly durationMs: number;
  readonly environment?: EnvironmentInfo;
  readonly reference?: ReferenceInfo;
  readonly summary: RunSummary;
  readonly warnings: readonly string[];
  readonly scenarios: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly group?: readonly string[];
    readonly origin: { readonly provider: string; readonly ref: string };
    readonly viewport: Size;
    readonly variant?: Readonly<Record<string, string>>;
    readonly tags?: readonly string[];
    readonly durationMs: number;
    readonly clipped?: boolean;
    readonly outcome: ScenarioOutcome;
  }>;
  readonly obsolete: readonly string[];
  /** Baselines that the change under test removes together with their scenario. */
  readonly removed: readonly string[];
  /** Present when impact analysis chose the scenarios. */
  readonly selection?: SelectionInfo;
  /** Which differences fail the run; absent in files written by older versions (all fail). */
  readonly policy?: RunPolicy;
}

/** Validates JSON before it is used to render HTML, especially when supplied by an untrusted PR. */
export function parseResultsFile(value: unknown): ResultsFile | undefined {
  const parsed = resultsFileSchema.safeParse(value);
  if (!parsed.success) return undefined;
  return {
    ...parsed.data,
    summary: { ...parsed.data.summary, removed: parsed.data.summary.removed ?? 0 },
    removed: parsed.data.removed ?? [],
  };
}

/** The machine-readable result of a run; the HTML report is rendered from it. */
export function toResultsFile(result: RunResult): ResultsFile {
  return {
    schemaVersion: 1,
    startedAt: result.startedAt,
    durationMs: result.durationMs,
    ...(result.environment !== undefined ? { environment: result.environment } : {}),
    ...(result.reference !== undefined ? { reference: result.reference } : {}),
    summary: summarize(result),
    warnings: result.warnings ?? [],
    scenarios: result.scenarios.map(({ scenario, outcome, durationMs, clipped }) => ({
      id: scenario.id,
      name: scenario.name,
      ...(scenario.group !== undefined ? { group: scenario.group } : {}),
      origin: scenario.origin,
      viewport: scenario.viewport,
      ...(scenario.variant !== undefined ? { variant: scenario.variant } : {}),
      ...(scenario.tags !== undefined ? { tags: scenario.tags } : {}),
      durationMs,
      ...(clipped === true ? { clipped } : {}),
      outcome,
    })),
    obsolete: result.obsolete,
    removed: result.removed ?? [],
    ...(result.selection !== undefined ? { selection: result.selection } : {}),
    ...(result.policy !== undefined ? { policy: result.policy } : {}),
  };
}

export async function writeResultsFile(reportDir: string, result: RunResult): Promise<string> {
  await mkdir(reportDir, { recursive: true });
  const file = path.join(reportDir, RESULTS_FILE_NAME);
  await writeFile(file, `${JSON.stringify(toResultsFile(result), null, 2)}\n`);
  return file;
}
