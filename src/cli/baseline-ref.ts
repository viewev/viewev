/** Selects the approved baseline ref, with a PR's GitHub target ahead of project defaults. */
export function baselineRefFor(options: {
  readonly option?: string;
  readonly githubBaseRef?: string;
  readonly configured?: string;
}): string | undefined {
  const githubRef = options.githubBaseRef?.trim();
  const detectedGithubRef =
    githubRef === undefined || githubRef === ''
      ? undefined
      : githubRef.startsWith('refs/') || githubRef.startsWith('origin/')
        ? githubRef
        : `origin/${githubRef}`;
  return options.option ?? detectedGithubRef ?? options.configured;
}

/**
 * The target branch of the pull request being tested on GitHub Actions, if any. GitHub sets
 * GITHUB_BASE_REF to an empty string for events that are not pull requests, so an empty value
 * means "not a pull request", not "a branch with no name".
 */
export function pullRequestTargetRef(
  env: Readonly<Record<string, string | undefined>> | undefined,
): string | undefined {
  const value = env?.['GITHUB_BASE_REF']?.trim();
  return value === undefined || value === '' ? undefined : value;
}
