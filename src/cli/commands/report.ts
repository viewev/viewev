import path from 'node:path';
import type { Command } from 'commander';
import { copyReportArtifacts, readResultsFile, writeHtmlReport } from '../../reporting/report.js';
import { ConfigError } from '../../shared/errors.js';
import { loadConfigFor } from '../context.js';
import type { CommandContext } from '../context.js';

export function registerReportCommand(program: Command, context: CommandContext): void {
  program
    .command('report')
    .description('Render the HTML report again from the results of the last test run')
    .option('--from <directory>', 'read results.json and images from a report directory')
    .option('--to <directory>', 'write the rendered report and referenced images to a directory')
    .action(async (options: { from?: string; to?: string }) => {
      const { io } = context;
      let sourceDir: string;
      let outputDir: string;
      if (options.from !== undefined || options.to !== undefined) {
        if (options.from === undefined || options.to === undefined) {
          throw new ConfigError(
            'Use both --from and --to to render a report from a separate directory.',
          );
        }
        sourceDir = path.resolve(io.cwd, options.from);
        outputDir = path.resolve(io.cwd, options.to);
        const results = await readResultsFile(sourceDir);
        await copyReportArtifacts(sourceDir, outputDir, results);
        const reportPath = await writeHtmlReport(outputDir, results);
        io.stdout(`Report written to ${path.relative(io.cwd, reportPath) || reportPath}\n`);
        return;
      }

      const { paths } = await loadConfigFor(context);
      sourceDir = paths.report;
      outputDir = paths.report;
      const results = await readResultsFile(sourceDir);
      const reportPath = await writeHtmlReport(outputDir, results);

      io.stdout(`Report written to ${path.relative(io.cwd, reportPath) || reportPath}\n`);
    });
}
