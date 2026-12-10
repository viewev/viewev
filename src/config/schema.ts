import { z } from 'zod';
import { resolveVariants, themeVariantConflict, themesSchema } from './themes.js';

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
    /**
     * How many more times a capture that failed (the page did not load, become ready or settle)
     * is tried again. A screenshot that was taken is never retried.
     */
    retries: z.number().int().min(0).max(5).default(1),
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
    /** Approved baselines to compare with when no CLI or CI target ref is provided. */
    baseRef: z.string().min(1).optional(),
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

const variantSchema = z
  .object({
    /** Becomes part of the scenario id after "@", so it must be file-name safe. */
    name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'must use lowercase letters, digits and "-"'),
    /**
     * Storybook globals to set for this variant, for example { 'backgrounds.value': 'g100' }.
     * Written into the story URL as `globals=key:value;key:value`.
     */
    globals: z
      .record(
        z
          .string()
          .regex(/^[A-Za-z0-9_.]+$/, 'global names may only use letters, digits, "." and "_"'),
        z
          .string()
          .regex(
            /^[A-Za-z0-9_.-]+$/,
            'global values may only use letters, digits, ".", "_" and "-"',
          ),
      )
      .optional(),
    /** Overrides the default viewport for this variant. */
    viewport: viewportSchema.optional(),
  })
  .strict()
  .refine((variant) => variant.globals !== undefined || variant.viewport !== undefined, {
    message: 'A variant needs "globals", "viewport", or both.',
  });

const variantsSchema = z
  .array(variantSchema)
  .superRefine((variants, context) => {
    const seen = new Set<string>();
    variants.forEach((variant, index) => {
      if (seen.has(variant.name)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [index, 'name'],
          message: `Duplicate variant name "${variant.name}".`,
        });
      }
      seen.add(variant.name);
    });
  })
  .default([]);

const impactSchema = z
  .object({
    /**
     * A module (relative to the config file) whose default export maps changed files to
     * scenarios. Viewev has no knowledge of how a repository relates files to UI.
     */
    module: z.string().min(1),
    /** The branch or commit the change is compared with. */
    baseRef: z.string().min(1).default('origin/main'),
  })
  .strict()
  .optional();

const referenceCommandSchema = z
  .object({
    /** Executable to run in the temporary target-branch checkout. */
    command: z.string().min(1),
    /**
     * Arguments are passed as an array, never joined by hand into a command string. On Windows the
     * command runs through cmd.exe so .cmd shims such as npm and yarn work; every word is quoted
     * there, and an argument containing a double quote, a percent sign or a line break is rejected
     * because cmd.exe would interpret it. Put such an argument in a script file instead.
     */
    args: z.array(z.string()).default([]),
    /**
     * Longest this step may run, in milliseconds, before it and everything it started are stopped
     * and the run fails. Defaults to 15 minutes.
     */
    timeoutMs: z.number().int().positive().optional(),
  })
  .strict();

export type ReferenceCommand = z.infer<typeof referenceCommandSchema>;

const referenceSchema = z
  .object({
    /** Target ref used outside pull-request CI. GITHUB_BASE_REF takes precedence in GitHub Actions. */
    baseRef: z.string().min(1).default('origin/main'),
    /** Install and build steps that make the target ref's configured provider available. */
    build: z.array(referenceCommandSchema).min(1),
    /**
     * Fail the run for stories that exist now but not on the target ref. On by default: the new
     * story's screenshot has to be reviewed. Set to false to report new stories without failing.
     */
    failOnNew: z.boolean().default(true),
    /**
     * Fail the run for stories that exist on the target ref but have been removed. When not set,
     * it follows baselines.failOnObsolete (true by default).
     */
    failOnRemoved: z.boolean().optional(),
  })
  .strict()
  .optional();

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
    /**
     * Every story is captured once per variant, with ids like "button--primary@g100".
     * Without variants, every story is captured once, with the default viewport.
     */
    variants: variantsSchema,
    /**
     * Optional: render every story once per theme, for example white, g10, g90 and g100. Themes
     * are variants with a name, a way to apply them and an optional check that they took effect.
     * They can be combined with `variants` (a viewport, say): every theme is then rendered once
     * per variant, with ids like "button--primary@g100@sm".
     */
    themes: themesSchema.optional(),
    /** Optional: lets "viewev test --changed" run only the scenarios a change affects. */
    impact: impactSchema,
    /** Optional: render a target Git ref on demand instead of reading committed image baselines. */
    reference: referenceSchema,
  })
  .strict()
  .refine((config) => config.reference === undefined || config.provider.staticDir !== undefined, {
    path: ['reference'],
    message:
      'Dynamic branch comparison needs provider.staticDir so both Storybooks can be built and captured.',
  })
  .superRefine((config, context) => {
    if (config.themes === undefined) return;
    const conflict = themeVariantConflict(config.themes, config.variants);
    if (conflict !== undefined) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['variants', conflict.index, 'globals', conflict.global],
        message: `"${conflict.global}" is set by "themes.apply", so a variant must not set it too.`,
      });
    }
  })
  // Everything after parsing reads one list of variants: themes are folded into it here.
  .transform((config) => ({
    ...config,
    variants: resolveVariants(config.themes, config.variants),
  }));

/** What a user writes in their config file. */
export type ViewevConfigInput = z.input<typeof configSchema>;

/** The validated configuration with every default applied. */
export type ViewevConfig = z.output<typeof configSchema>;

/** Identity helper that gives config files type checking and editor completion. */
export function defineConfig(config: ViewevConfigInput): ViewevConfigInput {
  return config;
}
