import { z } from 'zod';
import type { VisualScenario } from '../scenarios/model.js';

/*
 * Impact analysis is an optional, consumer-provided integration. Viewev cannot know how a
 * repository's source files relate to its UI scenarios, so the repository supplies a module
 * whose default export is an ImpactAnalyzer.
 *
 * The rule for analyzers: when a changed file cannot be mapped with confidence, return
 * { mode: 'all' }. Running too much is always safe; running too little is not.
 */

export interface ImpactInput {
  /** Files changed since the merge base with `baseRef`, relative to the repository root. */
  readonly changedFiles: readonly string[];
  /** Every scenario that was discovered (before any --filter, include or exclude). */
  readonly scenarios: readonly VisualScenario[];
  /** Absolute path of the repository root. */
  readonly repoRoot: string;
  readonly baseRef: string;
  /** Scenarios discovered in the freshly built target branch, for on-demand reference runs. */
  readonly baseScenarios?: readonly VisualScenario[];
  /** Absolute repository path of the freshly built target branch, for on-demand reference runs. */
  readonly baseRepoRoot?: string;
}

export type ImpactSelection =
  /** Run every scenario, for example because a global style or token file changed. */
  | { readonly mode: 'all'; readonly reason: string }
  /** Run only these scenarios. Each id maps to the reasons it was selected. */
  | { readonly mode: 'subset'; readonly scenarios: Readonly<Record<string, readonly string[]>> };

export type ImpactAnalyzer = (input: ImpactInput) => ImpactSelection | Promise<ImpactSelection>;

const selectionSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('all'), reason: z.string().min(1) }).strict(),
  z
    .object({
      mode: z.literal('subset'),
      scenarios: z.record(z.array(z.string().min(1)).min(1)),
    })
    .strict(),
]);

/** Checks what a consumer module returned, because Viewev cannot trust its types at runtime. */
export function parseImpactSelection(value: unknown): ImpactSelection {
  const parsed = selectionSchema.safeParse(value);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new Error(
      `The impact analysis returned an invalid result (${details}). ` +
        'Expected { mode: "all", reason } or { mode: "subset", scenarios: { id: [reasons] } }.',
    );
  }
  return parsed.data;
}
