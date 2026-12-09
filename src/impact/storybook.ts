import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { builtinModules, createRequire } from 'node:module';
import type { ImpactSelection } from './types.js';
import type { VisualScenario } from '../scenarios/model.js';

export interface StorybookImpactSide {
  readonly repoRoot: string;
  /** Usually the directory containing the Storybook config and story sources. */
  readonly storyRoot: string;
  readonly scenarios: readonly VisualScenario[];
}

interface ScenarioSide {
  readonly scenario: VisualScenario;
  readonly side: StorybookImpactSide;
}

const SOURCE_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.html',
  '.htm',
];
const STYLE_EXTENSIONS = ['.css', '.scss', '.sass', '.less'];
const SOURCE_FILE =
  /\.(?:[cm]?[jt]sx?|css|scss|sass|less|mdx?|html?|json|svg|png|jpe?g|webp|gif|ico|woff2?|ttf|otf)$/i;
const ASSET_EXTENSIONS = [
  '.svg',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.ico',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
];
const GLOBAL_FILES = new Set([
  'package.json',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  'bun.lock',
  '.pnp.cjs',
  'tsconfig.json',
  '.storybook',
  'vite.config.js',
  'vite.config.ts',
  'webpack.config.js',
  'webpack.config.ts',
  'rollup.config.js',
  'rollup.config.ts',
  'babel.config.js',
  'babel.config.json',
  'postcss.config.js',
  'postcss.config.cjs',
  '.yarnrc.yml',
  '.npmrc',
]);

function slash(file: string): string {
  return file.split(path.sep).join('/');
}

/**
 * Files that describe the project rather than render in it: Markdown (not MDX, which Storybook
 * renders) and the repository's `.github` folder. A story can only depend on one of these through
 * an import, which the dependency graph already finds, so a change to one that no story imports
 * cannot change a screenshot. A load the analysis cannot follow (a `?raw` import, a computed path)
 * still makes the graph incomplete and selects everything. Files inside `.storybook` are never
 * treated as documentation.
 */
function isDocumentation(file: string): boolean {
  if (file.split('/').includes('.storybook')) return false;
  return file.startsWith('.github/') || /\.md$/i.test(file);
}

function sourceSpecifiers(contents: string, extension: string): string[] {
  const found = new Set<string>();
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[^'"`]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  if (STYLE_EXTENSIONS.includes(extension.toLowerCase())) {
    patterns.push(/@(?:import|use|forward)\s+(?:url\()?['"]?([^'"\s)]+)['"]?\)?/g);
    patterns.push(/url\(\s*['"]?([^'"\s)]+)['"]?\s*\)/g);
  }
  if (/\.[jt]sx?$/i.test(extension)) {
    patterns.push(/\b(?:templateUrl|styleUrl)\s*:\s*['"]([^'"]+)['"]/g);
  }
  if (/\.html?$/i.test(extension)) {
    patterns.push(/\b(?:src|href)\s*=\s*['"]([^'"]+)['"]/g);
  }
  for (const pattern of patterns) {
    for (const match of contents.matchAll(pattern)) {
      const specifier = match[1];
      if (specifier !== undefined) found.add(specifier);
    }
  }
  if (/\.[jt]sx?$/i.test(extension)) {
    for (const match of contents.matchAll(/\bstyleUrls\s*:\s*\[([^\]]*)\]/g)) {
      for (const source of match[1]?.matchAll(/['"]([^'"]+)['"]/g) ?? []) {
        if (source[1] !== undefined) found.add(source[1]);
      }
    }
  }
  return [...found];
}

async function existingFile(file: string): Promise<string | undefined> {
  try {
    if ((await stat(file)).isFile()) return await realpath(file);
  } catch {
    // Try the common source extensions below.
  }
  const requestedExtension = path.extname(file);
  const stem = requestedExtension === '' ? file : file.slice(0, -requestedExtension.length);
  const substituted =
    requestedExtension === '.js'
      ? ['.ts', '.tsx', '.js']
      : requestedExtension === '.jsx'
        ? ['.tsx', '.jsx']
        : requestedExtension === '.mjs'
          ? ['.mts', '.mjs']
          : requestedExtension === '.cjs'
            ? ['.cts', '.cjs']
            : [];
  for (const candidate of [
    ...substituted.map((extension) => `${stem}${extension}`),
    ...[...SOURCE_EXTENSIONS, ...STYLE_EXTENSIONS, '.mdx', ...ASSET_EXTENSIONS].map(
      (extension) => `${file}${extension}`,
    ),
  ]) {
    try {
      if ((await stat(candidate)).isFile()) return await realpath(candidate);
    } catch {
      // Try the next extension.
    }
  }
  for (const extension of [...SOURCE_EXTENSIONS, ...STYLE_EXTENSIONS]) {
    const candidate = path.join(file, `index${extension}`);
    try {
      if ((await stat(candidate)).isFile()) return await realpath(candidate);
    } catch {
      // Try the next extension.
    }
  }
  return undefined;
}

function isInside(root: string, file: string): boolean {
  const relative = path.relative(root, file);
  return (
    relative === '' ||
    (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
  );
}

interface TsPaths {
  readonly baseUrl: string;
  readonly paths: Readonly<Record<string, readonly string[]>>;
}

async function tsPaths(root: string, storyRoot: string): Promise<TsPaths | undefined> {
  const candidates = [path.join(storyRoot, 'tsconfig.json'), path.join(root, 'tsconfig.json')];
  for (const file of candidates) {
    try {
      const json = JSON.parse(await readFile(file, 'utf8')) as {
        compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> };
      };
      const options = json.compilerOptions;
      if (options?.paths !== undefined) {
        return {
          baseUrl: path.resolve(path.dirname(file), options.baseUrl ?? '.'),
          paths: options.paths,
        };
      }
    } catch {
      // Missing or extended tsconfigs are handled by falling back to all scenarios if aliases fail.
    }
  }
  return undefined;
}

async function resolveAlias(
  specifier: string,
  aliases: TsPaths | undefined,
): Promise<string | undefined> {
  if (aliases === undefined) return undefined;
  for (const [pattern, targets] of Object.entries(aliases.paths)) {
    const star = pattern.indexOf('*');
    const prefix = star < 0 ? pattern : pattern.slice(0, star);
    const suffix = star < 0 ? '' : pattern.slice(star + 1);
    if (!specifier.startsWith(prefix) || !specifier.endsWith(suffix)) continue;
    const middle = specifier.slice(prefix.length, specifier.length - suffix.length || undefined);
    for (const target of targets) {
      const replacement = target.replace('*', middle);
      const resolved = await existingFile(path.resolve(aliases.baseUrl, replacement));
      if (resolved !== undefined) return resolved;
    }
  }
  return undefined;
}

async function resolveImport(
  specifier: string,
  fromFile: string,
  repoRoot: string,
  aliases: TsPaths | undefined,
): Promise<{ readonly file?: string; readonly unresolved: boolean }> {
  if (specifier.startsWith('.') || path.isAbsolute(specifier)) {
    const resolved = await existingFile(path.resolve(path.dirname(fromFile), specifier));
    return resolved === undefined
      ? { unresolved: true }
      : isInside(repoRoot, resolved)
        ? { file: resolved, unresolved: false }
        : { unresolved: false };
  }
  if (specifier.startsWith('node:') || builtinModules.includes(specifier)) {
    return { unresolved: false };
  }

  const aliased = await resolveAlias(specifier, aliases);
  if (aliased !== undefined) {
    return isInside(repoRoot, aliased)
      ? { file: aliased, unresolved: false }
      : { unresolved: false };
  }

  try {
    const resolved = createRequire(fromFile).resolve(specifier);
    return isInside(repoRoot, resolved)
      ? { file: resolved, unresolved: false }
      : { unresolved: false };
  } catch {
    // If the project resolver cannot account for a bare specifier, it may be a bundler alias or
    // workspace dependency. The complete run is safer than pretending it is an external package.
    return { unresolved: true };
  }
}

/** What one source file contributes to a dependency graph. Computed once per file and side. */
interface FileInfo {
  readonly readable: boolean;
  /** True when the file loads modules in ways static analysis cannot follow. */
  readonly dynamic: boolean;
  readonly resolutions: ReadonlyArray<{ readonly file?: string; readonly unresolved: boolean }>;
}

interface Graph {
  readonly files: ReadonlySet<string>;
  readonly complete: boolean;
}

/**
 * Everything needed to trace one side (one checkout) of a comparison. Parsed files and graphs
 * are cached, because many scenarios share a story file (every story in it, every variant) and
 * most of their imports.
 */
interface SideContext {
  readonly repoRoot: string;
  readonly storyRoot: string;
  readonly aliases: TsPaths | undefined;
  /** Storybook preview files: they wrap every story, so every story depends on them. */
  readonly previews: readonly string[];
  readonly files: Map<string, Promise<FileInfo>>;
  readonly graphs: Map<string, Promise<Graph>>;
}

async function createSideContext(side: StorybookImpactSide): Promise<SideContext> {
  const [repoRoot, storyRoot] = await Promise.all([
    realpath(side.repoRoot),
    realpath(side.storyRoot),
  ]);
  const aliases = await tsPaths(repoRoot, storyRoot);
  const previews: string[] = [];
  for (const root of new Set([storyRoot, repoRoot])) {
    for (const extension of ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']) {
      const preview = await existingFile(path.join(root, '.storybook', `preview${extension}`));
      if (preview !== undefined && isInside(repoRoot, preview)) previews.push(preview);
    }
  }
  return { repoRoot, storyRoot, aliases, previews, files: new Map(), graphs: new Map() };
}

async function computeFileInfo(context: SideContext, file: string): Promise<FileInfo> {
  let contents: string;
  try {
    contents = await readFile(file, 'utf8');
  } catch {
    return { readable: false, dynamic: false, resolutions: [] };
  }

  const dynamic =
    /\bimport\.meta\.glob\s*\(/.test(contents) ||
    /\bimport\s*\(\s*(?!['"])/.test(contents) ||
    /\brequire\s*\(\s*(?!['"])/.test(contents);

  const resolutions: Array<{ file?: string; unresolved: boolean }> = [];
  for (const specifier of sourceSpecifiers(contents, path.extname(file))) {
    if (/^(?:data:|https?:|#)/i.test(specifier)) continue;
    resolutions.push(await resolveImport(specifier, file, context.repoRoot, context.aliases));
  }
  return { readable: true, dynamic, resolutions };
}

function fileInfo(context: SideContext, file: string): Promise<FileInfo> {
  let info = context.files.get(file);
  if (info === undefined) {
    info = computeFileInfo(context, file);
    context.files.set(file, info);
  }
  return info;
}

async function buildGraph(context: SideContext, source: string): Promise<Graph> {
  let entry: string | undefined;
  for (const candidate of [
    path.resolve(context.storyRoot, source),
    path.resolve(context.repoRoot, source),
  ]) {
    entry = await existingFile(candidate);
    if (entry !== undefined) break;
  }
  if (entry === undefined || !isInside(context.repoRoot, entry)) {
    return { files: new Set(), complete: false };
  }

  const queue = [entry, ...context.previews];
  const visited = new Set<string>();
  const files = new Set<string>();
  let complete = true;

  while (queue.length > 0) {
    const file = queue.pop();
    if (file === undefined || visited.has(file)) continue;
    visited.add(file);
    if (!isInside(context.repoRoot, file)) continue;
    files.add(slash(path.relative(context.repoRoot, file)));

    const info = await fileInfo(context, file);
    if (!info.readable) {
      complete = false;
      continue;
    }
    if (info.dynamic) complete = false;
    for (const resolution of info.resolutions) {
      if (resolution.unresolved) {
        complete = false;
      } else if (resolution.file !== undefined) {
        queue.push(resolution.file);
      }
    }
  }

  return { files, complete };
}

/** One graph per story source file and side, shared by all stories and variants in that file. */
function graphFor(context: SideContext, scenario: VisualScenario): Promise<Graph> {
  const source = scenario.origin.source;
  if (source === undefined) return Promise.resolve({ files: new Set(), complete: false });
  let graph = context.graphs.get(source);
  if (graph === undefined) {
    graph = buildGraph(context, source);
    context.graphs.set(source, graph);
  }
  return graph;
}

/**
 * Selects Storybook scenarios by tracing source imports from each story. The analyzer is
 * deliberately conservative: if a changed file cannot be mapped, it selects every scenario.
 */
export async function selectStorybookImpact(input: {
  readonly changedFiles: readonly string[];
  readonly sides: readonly StorybookImpactSide[];
}): Promise<ImpactSelection> {
  const changedFiles = input.changedFiles.filter((file) => {
    const normalized = slash(path.normalize(file));
    return normalized !== '.viewev' && !normalized.startsWith('.viewev/');
  });
  if (changedFiles.length === 0) return { mode: 'subset', scenarios: {} };

  const pairs: ScenarioSide[] = input.sides.flatMap((side) =>
    side.scenarios.map((scenario) => ({ scenario, side })),
  );

  // A side is prepared the first time one of its scenarios needs it.
  const contexts = new Map<StorybookImpactSide, Promise<SideContext>>();
  const contextOf = (side: StorybookImpactSide): Promise<SideContext> => {
    let context = contexts.get(side);
    if (context === undefined) {
      context = createSideContext(side);
      contexts.set(side, context);
    }
    return context;
  };

  const filesById = new Map<string, Set<string>>();
  for (const { scenario, side } of pairs) {
    const graph = await graphFor(await contextOf(side), scenario);
    if (!graph.complete) {
      return {
        mode: 'all',
        reason: `Could not reliably map the source dependencies for "${scenario.id}".`,
      };
    }
    const existing = filesById.get(scenario.id) ?? new Set<string>();
    for (const file of graph.files) existing.add(file);
    filesById.set(scenario.id, existing);
  }

  const normalizedChanges = changedFiles.map((file) => slash(path.normalize(file)));
  const selected: Record<string, string[]> = {};
  const matched = new Set<string>();
  for (const [id, dependencies] of filesById) {
    const reasons = normalizedChanges.filter((file) => dependencies.has(file));
    if (reasons.length > 0) {
      selected[id] = reasons.map((file) => `source dependency changed: ${file}`);
      for (const file of reasons) matched.add(file);
    }
  }

  const unknown = normalizedChanges.find((file) => {
    const basename = path.posix.basename(file);
    if (GLOBAL_FILES.has(basename) || file.split('/').includes('.storybook')) return true;
    return !matched.has(file) && SOURCE_FILE.test(file) && !isDocumentation(file);
  });
  if (unknown !== undefined) {
    const basename = path.posix.basename(unknown);
    const global = GLOBAL_FILES.has(basename) || unknown.split('/').includes('.storybook');
    return {
      mode: 'all',
      reason: global
        ? `Changed global dependency or Storybook configuration file "${unknown}"; every scenario was selected to preserve coverage.`
        : `Changed file "${unknown}" could not be mapped to a Storybook scenario.`,
    };
  }
  return { mode: 'subset', scenarios: selected };
}
