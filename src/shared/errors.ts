/**
 * Process exit codes.
 *
 * 0  everything passed
 * 1  visual failures (regressions, missing baselines, and obsolete baselines when configured)
 * 2  at least one execution error; takes precedence over 1 because the run is incomplete
 * 3  configuration or usage error
 */
export const ExitCode = {
  Ok: 0,
  VisualFailure: 1,
  ExecutionError: 2,
  ConfigError: 3,
} as const;

export type ExitCode = (typeof ExitCode)[keyof typeof ExitCode];

/** An error whose message is meant for the user and maps to a process exit code. */
export class ViewevError extends Error {
  readonly exitCode: ExitCode;

  constructor(
    message: string,
    exitCode: ExitCode = ExitCode.ExecutionError,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = new.target.name;
    this.exitCode = exitCode;
  }
}

export class ConfigError extends ViewevError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, ExitCode.ConfigError, options);
  }
}
