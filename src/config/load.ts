import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ZodError } from 'zod';
import { ConfigError } from '../shared/errors.js';
import { configSchema } from './schema.js';
import type { ViewevConfig } from './schema.js';

export const CONFIG_FILE_NAMES = [
  'viewev.config.mjs',
  'viewev.config.js',
  'viewev.config.json',
] as const;

export interface ResolvedPaths {
  readonly baselines: string;
  readonly report: string;
  readonly storybookStaticDir?: string;
  /** Absolute path of the impact analysis module, when impact analysis is configured. */
  readonly impactModule?: string;
}

export interface LoadedConfig {
  /** Directory of the config file; all relative paths in the config resolve against it. */
  readonly rootDir: string;
  readonly configFile: string;
  readonly config: ViewevConfig;
  readonly paths: ResolvedPaths;
}

export interface LoadConfigOptions {
  readonly cwd: string;
  /** Explicit config file (absolute, or relative to cwd). Skips discovery. */
  readonly configPath?: string;
}

async function exists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

async function findConfigFile(options: LoadConfigOptions): Promise<string> {
  if (options.configPath !== undefined) {
    const explicit = path.resolve(options.cwd, options.configPath);
    if (!(await exists(explicit))) {
      throw new ConfigError(`Config file not found: ${explicit}`);
    }
    return explicit;
  }

  const found: string[] = [];
  for (const name of CONFIG_FILE_NAMES) {
    const candidate = path.join(options.cwd, name);
    if (await exists(candidate)) found.push(candidate);
  }

  if (found.length === 0) {
    throw new ConfigError(
      `No config file found in ${options.cwd}. Create one of: ${CONFIG_FILE_NAMES.join(', ')}.`,
    );
  }
  if (found.length > 1) {
    const names = found.map((file) => path.basename(file)).join(', ');
    throw new ConfigError(`Multiple config files found (${names}). Keep only one.`);
  }
  return found[0] as string;
}

async function readRawConfig(file: string): Promise<unknown> {
  if (path.extname(file) === '.json') {
    const text = await readFile(file, 'utf8');
    try {
      return JSON.parse(text) as unknown;
    } catch (error) {
      throw new ConfigError(`Config file is not valid JSON: ${file}`, { cause: error });
    }
  }

  let module: { default?: unknown };
  try {
    module = (await import(/* @vite-ignore */ pathToFileURL(file).href)) as { default?: unknown };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ConfigError(`Could not load config file ${file}: ${reason}`, { cause: error });
  }

  if (module.default === undefined) {
    throw new ConfigError(`Config file must have a default export: ${file}`);
  }
  return module.default;
}

function formatIssues(error: ZodError): string {
  return error.issues
    .map(
      (issue) => `  - ${issue.path.length > 0 ? issue.path.join('.') : '(root)'}: ${issue.message}`,
    )
    .join('\n');
}

export function parseConfig(raw: unknown, source = 'config'): ViewevConfig {
  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ConfigError(`Invalid ${source}:\n${formatIssues(parsed.error)}`);
  }
  return parsed.data;
}

export async function loadConfig(options: LoadConfigOptions): Promise<LoadedConfig> {
  const configFile = await findConfigFile(options);
  const rootDir = path.dirname(configFile);
  const raw = await readRawConfig(configFile);
  const config = parseConfig(raw, `config (${path.basename(configFile)})`);

  const staticDir = config.provider.staticDir;
  const impactModule = config.impact?.module;
  const paths: ResolvedPaths = {
    baselines: path.resolve(rootDir, config.baselines.dir),
    report: path.resolve(rootDir, config.report.dir),
    ...(staticDir !== undefined ? { storybookStaticDir: path.resolve(rootDir, staticDir) } : {}),
    ...(impactModule !== undefined ? { impactModule: path.resolve(rootDir, impactModule) } : {}),
  };

  return { rootDir, configFile, config, paths };
}
