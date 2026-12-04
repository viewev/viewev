import path from 'node:path';
import type { Command } from 'commander';
import { readResultsFile, writeHtmlReport } from '../../reporting/report.js';
import { loadConfigFor } from '../context.js';
import type { CommandContext } from '../context.js';

export function registerReportCommand(program: Command, context: CommandContext): void {
  program
    .command('report')
    .description('Render the HTML report again from the results of the last test run')
    .action(async () => {
      const { io } = context;
      const { paths } = await loadConfigFor(context);

      const results = await readResultsFile(paths.report);
      const reportPath = await writeHtmlReport(paths.report, results);

      io.stdout(`Report written to ${path.relative(io.cwd, reportPath) || reportPath}\n`);
    });
}
