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
