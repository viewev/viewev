import { PNG } from 'pngjs';

export type Rgba = readonly [number, number, number, number];

export const WHITE: Rgba = [255, 255, 255, 255];
export const BLUE: Rgba = [15, 98, 254, 255];
export const RED: Rgba = [218, 30, 40, 255];

/** Builds a PNG filled with one colour, optionally changing individual pixels. */
export function makePng(
  width: number,
  height: number,
  fill: Rgba = WHITE,
  paint?: (set: (x: number, y: number, color: Rgba) => void) => void,
): Uint8Array {
  const image = new PNG({ width, height });
  const set = (x: number, y: number, color: Rgba): void => {
    const offset = (y * width + x) * 4;
    image.data[offset] = color[0];
    image.data[offset + 1] = color[1];
    image.data[offset + 2] = color[2];
    image.data[offset + 3] = color[3];
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) set(x, y, fill);
  }
  paint?.(set);
  return new Uint8Array(PNG.sync.write(image));
}

export function decodePng(bytes: Uint8Array): { width: number; height: number } {
  const image = PNG.sync.read(Buffer.from(bytes));
  return { width: image.width, height: image.height };
}
