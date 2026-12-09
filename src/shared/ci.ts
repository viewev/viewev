/**
 * Whether the environment looks like a CI run. Most CI systems set `CI`; GitHub Actions also sets
 * `GITHUB_ACTIONS`. A value of `false` or `0` means "not CI", as some tools set it that way.
 */
export function isCi(env: Readonly<Record<string, string | undefined>> | undefined): boolean {
  const value = env?.['CI']?.trim().toLowerCase();
  if (value !== undefined && value !== '' && value !== 'false' && value !== '0') return true;
  return env?.['GITHUB_ACTIONS'] === 'true';
}
