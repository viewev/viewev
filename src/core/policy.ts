import type { ViewevConfig } from '../config/schema.js';
import type { RunPolicy } from './result.js';

/**
 * The single place that decides which kinds of difference fail a run. The exit code, the console
 * summary, `results.json` and the GitHub summary all use its answer, so they cannot disagree.
 *
 * - Image-baseline mode: a scenario without a baseline always fails; an obsolete baseline fails
 *   unless `baselines.failOnObsolete` is false.
 * - Branch comparison: a new story fails unless `reference.failOnNew` is false; a removed story
 *   fails according to `reference.failOnRemoved`, which follows `baselines.failOnObsolete` when
 *   it is not set.
 */
export function runPolicyFor(config: ViewevConfig, branchComparison: boolean): RunPolicy {
  if (!branchComparison) {
    return { failOnMissing: true, failOnObsolete: config.baselines.failOnObsolete };
  }
  return {
    failOnMissing: config.reference?.failOnNew ?? true,
    failOnObsolete: config.reference?.failOnRemoved ?? config.baselines.failOnObsolete,
  };
}
