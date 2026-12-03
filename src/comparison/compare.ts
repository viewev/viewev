import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { readPngSize } from '../shared/png.js';
import type { ComparisonOptions, ComparisonResult, ImageComparator } from './types.js';

function toBuffer(bytes: Uint8Array): Buffer {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/**
 * Pixel-level comparison with Pixelmatch.
 *
 * - Images of different dimensions are a failure; nothing is resized or padded.
 * - Anti-aliased pixels are counted, because screenshots come from one deterministic
 *   environment and every pixel is expected to match.
 * - The comparison passes when the number of differing pixels is within the tolerance, which
 *   is the larger of `maxDiffPixels` and `maxDiffRatio` times the total pixel count.
 */
export const compareImages: ImageComparator = (
  baseline: Uint8Array,
  actual: Uint8Array,
  options: ComparisonOptions,
): ComparisonResult => {
  const expectedSize = readPngSize(baseline);
  const actualSize = readPngSize(actual);
  if (expectedSize.width !== actualSize.width || expectedSize.height !== actualSize.height) {
    return { kind: 'mismatch', cause: 'dimensions', expected: expectedSize, actual: actualSize };
  }

  const expectedImage = PNG.sync.read(toBuffer(baseline));
  const actualImage = PNG.sync.read(toBuffer(actual));
  const { width, height } = expectedImage;
  const diffImage = new PNG({ width, height });

  const diffPixels = pixelmatch(
    expectedImage.data,
    actualImage.data,
    diffImage.data,
    width,
    height,
    {
      threshold: options.colorThreshold,
      includeAA: true,
    },
  );

  const totalPixels = width * height;
  const stats = {
    diffPixels,
    totalPixels,
    diffRatio: totalPixels === 0 ? 0 : diffPixels / totalPixels,
  };

  const tolerance = Math.max(
    options.maxDiffPixels,
    options.maxDiffRatio === undefined ? 0 : Math.floor(options.maxDiffRatio * totalPixels),
  );
  if (diffPixels <= tolerance) return { kind: 'match', stats };

  return { kind: 'mismatch', cause: 'pixels', stats, diffPng: PNG.sync.write(diffImage) };
};
