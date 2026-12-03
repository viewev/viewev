import { z } from 'zod';

const dimension = z.number().int().min(1).max(10_000);

const viewportSchema = z.object({ width: dimension, height: dimension }).strict();

const storybookProviderSchema = z
  .object({
    type: z.literal('storybook'),
    /** URL of a running Storybook (for example http://localhost:6006). */
    url: z.string().url().optional(),
    /** Directory of a built Storybook (storybook build output), relative to the config file. */
    staticDir: z.string().min(1).optional(),
  })
  .strict()
  .refine((provider) => (provider.url === undefined) !== (provider.staticDir === undefined), {
    message: 'Specify exactly one of "url" (running Storybook) or "staticDir" (built Storybook).',
  });

const browserSchema = z
  .object({
    engine: z.literal('chromium').default('chromium'),
  })
  .strict()
  .default({});

const captureSchema = z
  .object({
    deviceScaleFactor: z.number().positive().max(4).default(1),
    locale: z.string().min(2).default('en-US'),
    timezoneId: z.string().min(1).default('UTC'),
    colorScheme: z.enum(['light', 'dark']).default('light'),
    reducedMotion: z.boolean().default(true),
    disableAnimations: z.boolean().default(true),
    timeoutMs: z.number().int().positive().default(30_000),
  })
  .strict()
  .default({});

const comparisonSchema = z
  .object({
    colorThreshold: z.number().min(0).max(1).default(0.1),
    maxDiffPixels: z.number().int().min(0).default(0),
    maxDiffRatio: z.number().min(0).max(1).optional(),
  })
  .strict()
  .default({});

const baselinesSchema = z
  .object({
    dir: z.string().min(1).default('.viewev/baselines'),
    failOnObsolete: z.boolean().default(true),
    strictEnvironment: z.boolean().default(false),
  })
  .strict()
  .default({});

const reportSchema = z
  .object({
    dir: z.string().min(1).default('.viewev/report'),
  })
  .strict()
  .default({});

export const configSchema = z
  .object({
    provider: storybookProviderSchema,
    /** Glob patterns matched against scenario ids. Empty means every scenario. */
    include: z.array(z.string().min(1)).default([]),
    exclude: z.array(z.string().min(1)).default([]),
    browser: browserSchema,
    viewport: viewportSchema.default({ width: 1280, height: 720 }),
    capture: captureSchema,
    comparison: comparisonSchema,
    baselines: baselinesSchema,
    report: reportSchema,
    concurrency: z.number().int().min(1).max(32).default(4),
  })
  .strict();

/** What a user writes in their config file. */
export type ViewevConfigInput = z.input<typeof configSchema>;

/** The validated configuration with every default applied. */
export type ViewevConfig = z.output<typeof configSchema>;

/** Identity helper that gives config files type checking and editor completion. */
export function defineConfig(config: ViewevConfigInput): ViewevConfigInput {
  return config;
}
