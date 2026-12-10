import { z } from 'zod';
import { ExitCode, ViewevError } from '../shared/errors.js';
import { scenarioIdProblem } from './model.js';
import type { ScenarioId, VisualScenario } from './model.js';

export const scenarioIdSchema = z
  .string()
  .superRefine((value, ctx) => {
    const problem = scenarioIdProblem(value);
    if (problem !== undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Invalid scenario id: ${problem}` });
    }
  })
  .transform((value) => value as ScenarioId);

const dimension = z.number().int().min(1).max(10_000);

const sizeSchema = z.object({ width: dimension, height: dimension }).strict();

const scenarioSchema = z
  .object({
    id: scenarioIdSchema,
    name: z.string().min(1),
    group: z.array(z.string().min(1)).optional(),
    target: z.object({ kind: z.literal('url'), url: z.string().url() }).strict(),
    origin: z
      .object({
        provider: z.string().min(1),
        ref: z.string().min(1),
        source: z.string().min(1).optional(),
      })
      .strict(),
    viewport: sizeSchema,
    variant: z.record(z.string()).optional(),
    capture: z
      .object({
        waitForSelector: z.string().min(1).optional(),
        verifySelector: z.string().min(1).optional(),
        disableAnimations: z.boolean().optional(),
      })
      .strict()
      .optional(),
    comparison: z
      .object({
        colorThreshold: z.number().min(0).max(1).optional(),
        maxDiffPixels: z.number().int().min(0).optional(),
        maxDiffRatio: z.number().min(0).max(1).optional(),
      })
      .strict()
      .optional(),
    tags: z.array(z.string()).optional(),
  })
  .strict();

/**
 * Validates scenarios returned by a provider. A provider that returns malformed or duplicate
 * scenarios is a bug in that provider, reported as an execution error.
 */
export function validateScenarios(input: unknown, providerName: string): VisualScenario[] {
  const parsed = z.array(scenarioSchema).safeParse(input);
  if (!parsed.success) {
    const details = parsed.error.issues
      .slice(0, 10)
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new ViewevError(
      `Scenario provider "${providerName}" returned invalid scenarios:\n${details}`,
      ExitCode.ExecutionError,
    );
  }

  const seen = new Set<string>();
  for (const scenario of parsed.data) {
    if (seen.has(scenario.id)) {
      throw new ViewevError(
        `Scenario provider "${providerName}" returned duplicate scenario id "${scenario.id}".`,
        ExitCode.ExecutionError,
      );
    }
    seen.add(scenario.id);
  }
  return parsed.data;
}
