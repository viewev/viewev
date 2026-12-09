import { access, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';

async function isExecutableFile(file: string): Promise<boolean> {
  try {
    if (!(await stat(file)).isFile()) return false;
    // Windows has no execute bit; the extension (PATHEXT) decides there.
    if (process.platform !== 'win32') await access(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Finds the file a shell would run for a bare command name by searching PATH (and PATHEXT on
 * Windows), without running it. An absolute path is checked as it is.
 */
export async function findExecutable(
  command: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<string | undefined> {
  if (path.isAbsolute(command)) return (await isExecutableFile(command)) ? command : undefined;

  const windows = process.platform === 'win32';
  // Environment variable names are case-insensitive on Windows ("Path" is common).
  const pathKey = windows
    ? (Object.keys(env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH')
    : 'PATH';
  const directories = (env[pathKey] ?? '').split(path.delimiter).filter((entry) => entry !== '');
  const extensions = windows
    ? ['', ...(env['PATHEXT'] ?? '.COM;.EXE;.BAT;.CMD').split(';').filter((entry) => entry !== '')]
    : [''];

  for (const directory of directories) {
    for (const extension of extensions) {
      const candidate = path.join(directory, `${command}${extension}`);
      if (await isExecutableFile(candidate)) return candidate;
    }
  }
  return undefined;
}
