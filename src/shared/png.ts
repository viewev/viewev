import { ExitCode, ViewevError } from './errors.js';
import type { Size } from './size.js';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const IHDR = [0x49, 0x48, 0x44, 0x52];

/** Reads the pixel dimensions from a PNG header without decoding the image. */
export function readPngSize(png: Uint8Array): Size {
  const hasSignature = PNG_SIGNATURE.every((byte, index) => png[index] === byte);
  const hasHeader = IHDR.every((byte, index) => png[12 + index] === byte);
  if (png.byteLength < 24 || !hasSignature || !hasHeader) {
    throw new ViewevError('Not a valid PNG image.', ExitCode.ExecutionError);
  }
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}
