export type BrowserEngine = 'chromium';

export type Platform = 'darwin' | 'linux' | 'win32';

/**
 * Facts about the environment that produced a screenshot. Stored with every baseline and
 * every report so differences caused by the environment can be told apart from real changes.
 */
export interface EnvironmentInfo {
  readonly browser: { readonly name: BrowserEngine; readonly version: string };
  readonly automation: { readonly name: string; readonly version: string };
  readonly os: { readonly platform: Platform; readonly arch: string; readonly release: string };
  /** True when running inside a container (for example the Playwright Docker image). */
  readonly container: boolean;
}
