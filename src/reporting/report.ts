import { copyFile, lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { RunResult } from '../core/result.js';
import { ConfigError } from '../shared/errors.js';
import { renderReportHtml } from './html.js';
import {
  RESULTS_FILE_NAME,
  parseResultsFile,
  toResultsFile,
  writeResultsFile,
} from './results-json.js';
import type { ResultsFile } from './results-json.js';

export const REPORT_FILE_NAME = 'index.html';

export interface ReportPaths {
  readonly resultsPath: string;
  readonly reportPath: string;
}

export async function writeHtmlReport(reportDir: string, file: ResultsFile): Promise<string> {
  await mkdir(reportDir, { recursive: true });
  const reportPath = path.join(reportDir, REPORT_FILE_NAME);
  await writeFile(reportPath, renderReportHtml(file));
  return reportPath;
}

/** Writes results.json and the HTML report for a finished run. */
export async function writeReport(reportDir: string, result: RunResult): Promise<ReportPaths> {
  const resultsPath = await writeResultsFile(reportDir, result);
  const reportPath = await writeHtmlReport(reportDir, toResultsFile(result));
  return { resultsPath, reportPath };
}

/** Reads the results of the last run so the report can be rendered again. */
export async function readResultsFile(reportDir: string): Promise<ResultsFile> {
  return readResultsFilePath(path.join(reportDir, RESULTS_FILE_NAME));
}

/** Reads and fully validates a results JSON file. */
export async function readResultsFilePath(file: string): Promise<ResultsFile> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new ConfigError(`No results found at ${file}. Run "viewev test" first.`);
    }
    throw error;
  }

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new ConfigError(`${file} is not valid JSON.`, { cause: error });
  }
  const results = parseResultsFile(json);
  if (results === undefined) {
    throw new ConfigError(`${file} is not a Viewev results file, or its version is not supported.`);
  }
  return results;
}

/** Copies only screenshot files referenced by a validated results file into a report directory. */
export async function copyReportArtifacts(
  sourceDir: string,
  reportDir: string,
  file: ResultsFile,
): Promise<void> {
  const sourceRoot = path.resolve(sourceDir);
  const reportRoot = path.resolve(reportDir);
  if (sourceRoot === reportRoot) return;
  const referenced = new Set<string>();
  for (const scenario of file.scenarios) {
    if (!('artifacts' in scenario.outcome)) continue;
    for (const artifact of Object.values(scenario.outcome.artifacts)) {
      if (artifact !== undefined) referenced.add(artifact);
    }
  }

  for (const relativePath of referenced) {
    const source = path.resolve(sourceRoot, relativePath);
    const destination = path.resolve(reportRoot, relativePath);
    if (
      !source.startsWith(`${sourceRoot}${path.sep}`) ||
      !destination.startsWith(`${reportRoot}${path.sep}`)
    ) {
      throw new ConfigError(`Unsafe report image path: ${relativePath}`);
    }
    const info = await lstat(source).catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new ConfigError(`Report image is missing: ${relativePath}`);
      }
      throw error;
    });
    if (!info.isFile() || info.isSymbolicLink()) {
      throw new ConfigError(`Report image is not a regular file: ${relativePath}`);
    }
    await mkdir(path.dirname(destination), { recursive: true });
    await copyFile(source, destination);
  }
}
