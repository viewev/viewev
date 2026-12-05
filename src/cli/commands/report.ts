import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Command } from 'commander';
import { parseReportUrl, renderGithubSummary } from '../../ci/github-summary.js';
import { copyReportArtifacts, readResultsFile, writeHtmlReport } from '../../reporting/report.js';
import { ConfigError } from '../../shared/errors.js';
import { loadConfigFor } from '../context.js';
import type { CommandContext } from '../context.js';

interface ReportOptions {
  from?: string;
  to?: string;
  url?: string;
  githubSummary?: string;
}

export function registerReportCommand(program: Command, context: CommandContext): void {
  program
    .command('report')
    .description('Render the HTML report again from the results of the last test run')
    .option('--from <directory>', 'read results.json and images from a report directory')
    .option('--to <directory>', 'write the rendered report and referenced images to a directory')
    .option('--url <url>', 'hosted report URL to link from the GitHub summary')
    .option('--github-summary <file>', 'write a GitHub markdown summary to this file')
    .action(async (options: ReportOptions) => {
      const { io } = context;
      const hasFrom = options.from !== undefined;
      const hasTo = options.to !== undefined;
      if (hasFrom !== hasTo) {
        throw new ConfigError(
          'Use both --from and --to to render a report from a separate directory.',
        );
      }

      let reportUrl: string | undefined;
      if (options.url !== undefined) {
        if (options.githubSummary === undefined) {
          throw new ConfigError(
            'Use --url together with --github-summary to include the report link in the summary.',
          );
        }
        reportUrl = parseReportUrl(options.url);
        if (reportUrl === undefined) {
          throw new ConfigError('--url must be an http:// or https:// URL.');
        }
      }

      const sourceDir =
        options.from !== undefined
          ? path.resolve(io.cwd, options.from)
          : (await loadConfigFor(context)).paths.report;
      const outputDir = options.to !== undefined ? path.resolve(io.cwd, options.to) : sourceDir;

      const results = await readResultsFile(sourceDir);
      if (options.from !== undefined) {
        await copyReportArtifacts(sourceDir, outputDir, results);
      }
      const reportPath = await writeHtmlReport(outputDir, results);

      if (options.githubSummary !== undefined) {
        const summaryPath = path.resolve(io.cwd, options.githubSummary);
        await mkdir(path.dirname(summaryPath), { recursive: true });
        await writeFile(
          summaryPath,
          renderGithubSummary(results, reportUrl !== undefined ? { reportUrl } : undefined),
        );
      }

      io.stdout(`Report written to ${path.relative(io.cwd, reportPath) || reportPath}\n`);
    });
}
