import { describe, expect, it } from 'vitest';
import { readPngSize } from '../../src/shared/png.js';
import { ViewevError } from '../../src/shared/errors.js';

/** The first 24 bytes of a PNG: signature, IHDR chunk length and type, width, height. */
function pngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  bytes.set([0x00, 0x00, 0x00, 0x0d], 8);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

describe('readPngSize', () => {
  it('reads width and height from the header', () => {
    expect(readPngSize(pngHeader(1280, 720))).toEqual({ width: 1280, height: 720 });
  });

  it('works on a view into a larger buffer', () => {
    const header = pngHeader(64, 32);
    const padded = new Uint8Array(header.length + 10);
    padded.set(header, 10);
    expect(readPngSize(padded.subarray(10))).toEqual({ width: 64, height: 32 });
  });

  it('rejects data that is not a PNG', () => {
    expect(() => readPngSize(new Uint8Array(40))).toThrow(ViewevError);
    expect(() => readPngSize(new Uint8Array(3))).toThrow(/Not a valid PNG/);
  });
});
