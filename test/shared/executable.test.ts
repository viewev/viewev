import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findExecutable } from '../../src/shared/executable.js';

const windows = process.platform === 'win32';
let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'viewev-executable-'));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

/** Creates a runnable file: an executable script, or a .cmd shim on Windows. */
async function createTool(name: string): Promise<string> {
  const file = path.join(directory, windows ? `${name}.cmd` : name);
  await writeFile(file, windows ? '@echo off\r\n' : '#!/bin/sh\nexit 0\n');
  if (!windows) await chmod(file, 0o755);
  return file;
}

describe('findExecutable', () => {
  it('finds a command on PATH', async () => {
    const tool = await createTool('viewev-test-tool');

    const found = await findExecutable('viewev-test-tool', { PATH: directory });

    // Windows matches PATHEXT extensions in their own case.
    expect(found?.toLowerCase()).toBe(tool.toLowerCase());
  });

  it('returns undefined for a command that is not there', async () => {
    expect(await findExecutable('viewev-missing-tool', { PATH: directory })).toBeUndefined();
    expect(await findExecutable('viewev-missing-tool', {})).toBeUndefined();
  });

  it('checks an absolute path as it is', async () => {
    const tool = await createTool('viewev-absolute-tool');

    expect(await findExecutable(tool, {})).toBe(tool);
    expect(await findExecutable(path.join(directory, 'nope'), {})).toBeUndefined();
  });

  it('ignores a directory with the command name', async () => {
    await mkdir(path.join(directory, 'viewev-dir-tool'));

    expect(await findExecutable('viewev-dir-tool', { PATH: directory })).toBeUndefined();
  });

  it.skipIf(windows)('ignores a file that is not executable', async () => {
    const file = path.join(directory, 'viewev-plain-file');
    await writeFile(file, 'data');
    await chmod(file, 0o644);

    expect(await findExecutable('viewev-plain-file', { PATH: directory })).toBeUndefined();
  });
});
