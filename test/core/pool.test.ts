import { describe, expect, it } from 'vitest';
import { mapWithConcurrency } from '../../src/core/pool.js';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('mapWithConcurrency', () => {
  it('returns results in input order', async () => {
    const result = await mapWithConcurrency([30, 5, 15], 3, async (ms, index) => {
      await sleep(ms);
      return index;
    });
    expect(result).toEqual([0, 1, 2]);
  });

  it('never exceeds the limit', async () => {
    let active = 0;
    let peak = 0;
    await mapWithConcurrency(
      Array.from({ length: 12 }, (_, i) => i),
      3,
      async () => {
        active += 1;
        peak = Math.max(peak, active);
        await sleep(5);
        active -= 1;
      },
    );
    expect(peak).toBe(3);
  });

  it('handles empty input', async () => {
    expect(await mapWithConcurrency([], 4, async () => 1)).toEqual([]);
  });

  it('works with a limit larger than the number of items', async () => {
    expect(await mapWithConcurrency([1, 2], 10, async (n) => n * 2)).toEqual([2, 4]);
  });

  it('rejects when a task throws', async () => {
    await expect(
      mapWithConcurrency([1], 1, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
  });
});
