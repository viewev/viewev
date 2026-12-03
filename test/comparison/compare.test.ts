import { describe, expect, it } from 'vitest';
import { compareImages } from '../../src/comparison/compare.js';
import { BLUE, RED, decodePng, makePng } from '../helpers/png.js';

const strict = { colorThreshold: 0.1, maxDiffPixels: 0 };

describe('compareImages', () => {
  it('matches identical images', () => {
    const result = compareImages(makePng(10, 10, BLUE), makePng(10, 10, BLUE), strict);
    expect(result).toEqual({
      kind: 'match',
      stats: { diffPixels: 0, totalPixels: 100, diffRatio: 0 },
    });
  });

  it('fails when a single pixel differs and reports exact counts', () => {
    const actual = makePng(10, 10, BLUE, (set) => set(3, 4, RED));
    const result = compareImages(makePng(10, 10, BLUE), actual, strict);

    expect(result).toMatchObject({
      kind: 'mismatch',
      cause: 'pixels',
      stats: { diffPixels: 1, totalPixels: 100, diffRatio: 0.01 },
    });
  });

  it('produces a diff image with the same dimensions', () => {
    const actual = makePng(10, 8, BLUE, (set) => set(0, 0, RED));
    const result = compareImages(makePng(10, 8, BLUE), actual, strict);

    expect(result.kind).toBe('mismatch');
    if (result.kind === 'mismatch' && result.cause === 'pixels') {
      expect(decodePng(result.diffPng)).toEqual({ width: 10, height: 8 });
    }
  });

  it('reports different dimensions as a failure instead of resizing', () => {
    const result = compareImages(makePng(10, 10, BLUE), makePng(10, 12, BLUE), strict);
    expect(result).toEqual({
      kind: 'mismatch',
      cause: 'dimensions',
      expected: { width: 10, height: 10 },
      actual: { width: 10, height: 12 },
    });
  });

  it('ignores colour changes below the colour threshold', () => {
    const subtle = makePng(10, 10, BLUE, (set) => set(1, 1, [16, 98, 254, 255]));
    expect(compareImages(makePng(10, 10, BLUE), subtle, strict).kind).toBe('match');
    expect(
      compareImages(makePng(10, 10, BLUE), subtle, { colorThreshold: 0, maxDiffPixels: 0 }).kind,
    ).toBe('mismatch');
  });

  it('tolerates up to maxDiffPixels differing pixels', () => {
    const actual = makePng(10, 10, BLUE, (set) => {
      set(0, 0, RED);
      set(1, 0, RED);
    });
    const baseline = makePng(10, 10, BLUE);

    expect(compareImages(baseline, actual, { ...strict, maxDiffPixels: 2 }).kind).toBe('match');
    expect(compareImages(baseline, actual, { ...strict, maxDiffPixels: 1 }).kind).toBe('mismatch');
  });

  it('tolerates up to maxDiffRatio of the pixels', () => {
    const actual = makePng(10, 10, BLUE, (set) => {
      set(0, 0, RED);
      set(1, 0, RED);
    });
    const baseline = makePng(10, 10, BLUE);

    expect(compareImages(baseline, actual, { ...strict, maxDiffRatio: 0.02 }).kind).toBe('match');
    expect(compareImages(baseline, actual, { ...strict, maxDiffRatio: 0.01 }).kind).toBe(
      'mismatch',
    );
  });

  it('uses the larger of the two tolerances', () => {
    const actual = makePng(10, 10, BLUE, (set) => {
      for (let x = 0; x < 5; x += 1) set(x, 0, RED);
    });
    const baseline = makePng(10, 10, BLUE);

    expect(
      compareImages(baseline, actual, { colorThreshold: 0.1, maxDiffPixels: 5, maxDiffRatio: 0.01 })
        .kind,
    ).toBe('match');
  });

  it('keeps the diff stats when a difference is within the tolerance', () => {
    const actual = makePng(10, 10, BLUE, (set) => set(0, 0, RED));
    const result = compareImages(makePng(10, 10, BLUE), actual, { ...strict, maxDiffPixels: 5 });
    expect(result).toMatchObject({ kind: 'match', stats: { diffPixels: 1 } });
  });

  it('rejects input that is not a PNG', () => {
    expect(() => compareImages(new Uint8Array(40), makePng(2, 2), strict)).toThrow(/valid PNG/);
  });
});
