import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { RunResult } from '../core/result.js';
import { ConfigError } from '../shared/errors.js';
import { renderReportHtml } from './html.js';
import { RESULTS_FILE_NAME, toResultsFile, writeResultsFile } from './results-json.js';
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

function isResultsFile(value: unknown): value is ResultsFile {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate['schemaVersion'] === 1 &&
    Array.isArray(candidate['scenarios']) &&
    Array.isArray(candidate['obsolete']) &&
    Array.isArray(candidate['warnings']) &&
    typeof candidate['summary'] === 'object' &&
    candidate['summary'] !== null
  );
}

/** Reads the results of the last run so the report can be rendered again. */
export async function readResultsFile(reportDir: string): Promise<ResultsFile> {
  const file = path.join(reportDir, RESULTS_FILE_NAME);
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
  if (!isResultsFile(json)) {
    throw new ConfigError(`${file} is not a Viewev results file, or its version is not supported.`);
  }
  return json;
}
