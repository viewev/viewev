import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ArtifactKind, ArtifactWriter } from '../core/artifacts.js';

const ARTIFACTS_DIR = 'artifacts';

/**
 * Prepares the report directory for a new run. Only the `artifacts` folder inside it is
 * removed, never the report directory itself, so a mistyped path cannot delete anything else.
 */
export async function prepareReportDir(reportDir: string): Promise<void> {
  await rm(path.join(reportDir, ARTIFACTS_DIR), { recursive: true, force: true });
  await mkdir(path.join(reportDir, ARTIFACTS_DIR), { recursive: true });
}

/** Writes report images as `artifacts/<scenario-id>.<kind>.png` inside the report directory. */
export function createArtifactWriter(reportDir: string): ArtifactWriter {
  return {
    async write(id, kind: ArtifactKind, png) {
      const fileName = `${id}.${kind}.png`;
      await writeFile(path.join(reportDir, ARTIFACTS_DIR, fileName), png);
      // Always forward slashes, so the same path works in JSON and HTML on every platform.
      return path.posix.join(ARTIFACTS_DIR, fileName);
    },
  };
}
