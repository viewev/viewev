import type { Size } from '../shared/size.js';

export interface ComparisonOptions {
  /** Pixelmatch per-pixel perceptual (YIQ) distance, 0 (exact) to 1. */
  readonly colorThreshold: number;
  /** Number of differing pixels that is tolerated. */
  readonly maxDiffPixels: number;
  /**
   * Ratio of differing pixels that is tolerated (0 to 1). The tolerance applied is the larger
   * of `maxDiffPixels` and `maxDiffRatio` times the number of pixels.
   */
  readonly maxDiffRatio?: number;
}

export interface DiffStats {
  readonly diffPixels: number;
  readonly totalPixels: number;
  /** diffPixels / totalPixels, between 0 and 1. */
  readonly diffRatio: number;
}

export type ComparisonResult =
  | { readonly kind: 'match'; readonly stats: DiffStats }
  | {
      readonly kind: 'mismatch';
      readonly cause: 'pixels';
      readonly stats: DiffStats;
      readonly diffPng: Uint8Array;
    }
  | {
      readonly kind: 'mismatch';
      readonly cause: 'dimensions';
      readonly expected: Size;
      readonly actual: Size;
    };

/** Compares an approved baseline with a new screenshot. Pure: no I/O. */
export type ImageComparator = (
  baseline: Uint8Array,
  actual: Uint8Array,
  options: ComparisonOptions,
) => ComparisonResult;
