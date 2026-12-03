import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isValidScenarioId } from '../scenarios/model.js';
import type { ScenarioId } from '../scenarios/model.js';
import { ExitCode, ViewevError } from '../shared/errors.js';
import { parseMetadata, serializeMetadata, sha256Hex } from './metadata.js';
import type { BaselineStore, StoredBaseline } from './types.js';

export interface FileBaselineStoreOptions {
  /** Root baseline directory (for example .viewev/baselines). */
  readonly dir: string;
  /** Sub-directory for this rendering environment, for example "linux-chromium". */
  readonly environmentKey: string;
}

function isNotFound(error: unknown): boolean {
  return error instanceof Error && (error as NodeJS.ErrnoException).code === 'ENOENT';
}

async function readOptional(file: string): Promise<Buffer | undefined> {
  try {
    return await readFile(file);
  } catch (error) {
    if (isNotFound(error)) return undefined;
    throw error;
  }
}

/** Writes through a temporary file so a crash never leaves a half-written baseline. */
async function writeAtomic(file: string, data: Uint8Array | string): Promise<void> {
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, data);
  await rename(temporary, file);
}

async function removeIfPresent(file: string): Promise<void> {
  try {
    await unlink(file);
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
}

/**
 * Stores baselines as `<dir>/<environmentKey>/<scenario-id>.png` with a `.json` sidecar.
 * One sidecar per image keeps Git merges simple.
 */
export function createFileBaselineStore(options: FileBaselineStoreOptions): BaselineStore {
  const directory = path.join(options.dir, options.environmentKey);
  const imagePath = (id: ScenarioId): string => path.join(directory, `${id}.png`);
  const metadataPath = (id: ScenarioId): string => path.join(directory, `${id}.json`);

  return {
    async read(id): Promise<StoredBaseline | undefined> {
      const png = await readOptional(imagePath(id));
      const metadataText = await readOptional(metadataPath(id));
      if (png === undefined && metadataText === undefined) return undefined;
      if (png === undefined || metadataText === undefined) {
        const missing = png === undefined ? 'image' : 'metadata';
        throw new ViewevError(
          `Baseline "${id}" is incomplete: its ${missing} file is missing in ${directory}.`,
          ExitCode.ExecutionError,
        );
      }

      const metadata = parseMetadata(metadataText.toString('utf8'), metadataPath(id));
      if (metadata.scenarioId !== id) {
        throw new ViewevError(
          `Baseline metadata ${metadataPath(id)} belongs to "${metadata.scenarioId}", not "${id}".`,
          ExitCode.ExecutionError,
        );
      }
      if (sha256Hex(png) !== metadata.sha256) {
        throw new ViewevError(
          `Baseline image ${imagePath(id)} does not match the checksum in its metadata. ` +
            'It was modified or corrupted; update the baseline to replace it.',
          ExitCode.ExecutionError,
        );
      }
      return { png, metadata };
    },

    async write(id, baseline): Promise<void> {
      await mkdir(directory, { recursive: true });
      await writeAtomic(imagePath(id), baseline.png);
      await writeAtomic(metadataPath(id), serializeMetadata(baseline.metadata));
    },

    async list(): Promise<readonly ScenarioId[]> {
      let names: string[];
      try {
        names = await readdir(directory);
      } catch (error) {
        if (isNotFound(error)) return [];
        throw error;
      }
      return names
        .filter((name) => name.endsWith('.png'))
        .map((name) => name.slice(0, -'.png'.length))
        .filter(isValidScenarioId)
        .sort();
    },

    async remove(id): Promise<void> {
      await removeIfPresent(imagePath(id));
      await removeIfPresent(metadataPath(id));
    },
  };
}
