<p align="center">
  <img src="assets/logo/Logo-horizontal.png" alt="Viewev" width="320" />
</p>

# Viewev

**Visual evaluation for the web.** Open-source visual regression testing for web interfaces.

Viewev captures screenshots of your UI, compares a pull request with a fresh capture of its target
branch, and shows you exactly what changed. It is product-agnostic, framework-agnostic and
local-first: no hosted service, no database, no accounts.

## Install the beta

Requires Node.js 20 or later. Install the beta as a development dependency:

```bash
npm install --save-dev viewev@beta
# or
yarn add --dev viewev@beta
```

Install Chromium once with Viewev's own command. It installs the exact Chromium build that matches
the `playwright-core` version Viewev ships with, so it works the same with npm and Yarn and never
gets out of step with your other Playwright installs:

```bash
npx viewev install        # npm
yarn viewev install       # Yarn
```

On a fresh Linux machine, add `--with-deps` to install the system packages Chromium needs. Run
`viewev doctor` to check the result.

> **Status: early development (beta).** Pull request comparison can build and capture the target
> branch on demand; see [docs/ci.md](docs/ci.md).

Releases publish to npm via GitHub Actions with npm trusted publishing. See
[docs/publishing.md](docs/publishing.md) to configure npm trusted publishing and run a release.

## Typical PR workflow

```bash
viewev test               # compare with the configured target branch, write a static HTML report
viewev test --compare-ref origin/release  # choose a target branch for this run
viewev report             # re-render the last report
```

Pull request checks use a fresh target-branch capture and do not require checked-in image
baselines. The image-baseline commands below remain available as an optional legacy workflow.

Available today:

```bash
viewev config check                          # validate the config file
viewev scenarios list [--filter <glob...>]   # list the scenarios that would be captured
viewev scenarios list --changed [--base <ref>] [-v]   # only scenarios affected by the changes (needs "impact")
viewev test [--filter <glob...>] [-v]        # compare against the configured target branch
viewev test [--compare-ref <ref>]            # build and capture a Git ref as the reference
viewev test --changed [--base <ref>]         # legacy mode: only affected scenarios (needs "impact")
viewev test --base-ref <ref>                 # legacy mode: read committed image baselines
viewev test --baseline-dir <dir> --proposed-dir <dir>   # use an explicitly checked-out baseline directory
viewev baseline create                       # create missing baselines only
viewev baseline update --filter <glob...>    # approve changed screenshots (or --all)
viewev baseline prune [--yes]                # list or delete baselines with no scenario
viewev report                                # render the HTML report again from the last run
viewev report --from <dir> --to <dir> [--url <url> --github-summary <file>]
                                             # render a downloaded report artifact for publishing
viewev doctor                                # check Node.js, config, Chromium, Storybook and the target ref
viewev install [--with-deps]                 # install the matching Chromium build
viewev capture --out <dir>                   # capture screenshots only (debugging aid)
```

When `reference` is configured, `viewev test` creates a disposable checkout of the target branch,
runs its configured build commands, captures affected scenarios from that branch and compares
them with the current UI. Reference images are written to a temporary folder inside that checkout,
deleted with it, and never committed.
Viewev writes a self-contained HTML report to
`.viewev/report/index.html` (a searchable scenario list with large side-by-side comparison, a
difference view, and status filters) plus `results.json`; both are ready to upload as CI artifacts.
Exit codes:

- `0`: passed.
- `1`: visual failures. In a branch comparison these are pixel or size differences, new stories
  (no matching scenario on the target branch) unless `reference.failOnNew` is `false`, and removed
  stories unless `reference.failOnRemoved` (which follows `baselines.failOnObsolete`) is `false`.
- `2`: execution errors, for example a scenario that could not be captured (after the
  `capture.retries` extra attempts), including one that could not be captured on the target
  branch. Only that scenario is reported as an error; the others are still compared. These take
  precedence over `1`.
- `3`: configuration or usage errors.

A branch comparison has no approval step in the CLI by design: a reviewer's approval of the pull
request on GitHub is the approval of its visual changes. See
[docs/ci.md](docs/ci.md#intentional-visual-changes).

On GitHub Actions pull requests, Viewev uses `GITHUB_BASE_REF` automatically. The target ref must
be available locally; use `actions/checkout` with `fetch-depth: 0`. Each project supplies commands
to install and build its target-branch UI because Viewev does not assume a package manager or build
system. The commands run in a disposable checkout.

For example, to use `origin/main` outside GitHub pull request jobs:

```js
export default defineConfig({
  provider: { type: 'storybook', staticDir: 'storybook-static' },
  reference: {
    baseRef: 'origin/main',
    build: [
      { command: 'yarn', args: ['install', '--immutable'] },
      { command: 'yarn', args: ['build-storybook'] },
    ],
  },
});
```

The `build` commands run from the target checkout root, in order. A step that runs longer than its
`timeoutMs` (default 15 minutes) is stopped together with everything it started, and so is the
current step when Viewev is cancelled with Ctrl+C or SIGTERM. The Storybook output must be at the
configured `provider.staticDir` path. On Windows the commands run through `cmd.exe` so `.cmd` shims
such as `npm` and `yarn` work. Viewev quotes every argument there and rejects one that contains a
double quote, a percent sign or a line break, which `cmd.exe` would interpret; put such an argument
in a script file instead. Storybook
impact analysis follows story imports through JavaScript, TypeScript and stylesheets; changes it
cannot map confidently run all scenarios.

`capture` needs Chromium; see [Install the beta](#install-the-beta).
With `provider.staticDir`, Viewev serves a built Storybook itself; with `provider.url`, it uses a
running one. Stories tagged `viewev-skip` are not captured.

## Configuration

Create `viewev.config.mjs` (or `.js`, `.json`) next to your project:

```js
import { defineConfig } from 'viewev';

export default defineConfig({
  provider: { type: 'storybook', staticDir: 'storybook-static' },
  viewport: { width: 1280, height: 720 },
});
```

Everything except `provider` has a default. Unknown keys are rejected, so typos are caught.

### Options

| Option                            | Default                   | Meaning                                                                                  |
| --------------------------------- | ------------------------- | ---------------------------------------------------------------------------------------- |
| `provider.type`                   | required                  | `storybook` (the only provider today)                                                    |
| `provider.staticDir`              | none                      | Built Storybook directory, relative to the config file. Required when `reference` is set |
| `provider.url`                    | none                      | URL of a running Storybook. Set exactly one of `staticDir` and `url`                     |
| `include`, `exclude`              | `[]`                      | Glob patterns matched against scenario ids. Empty `include` means every scenario         |
| `viewport`                        | `1280` x `720`            | Default viewport. Screenshots are always of the viewport, never the full page            |
| `variants`                        | `[]`                      | Extra renderings of every story; see [Variants](#variants)                               |
| `themes`                          | none                      | Render every story once per theme, and check it applied; see [Themes](#themes)           |
| `capture.deviceScaleFactor`       | `1`                       | Pixel density, up to `4`                                                                 |
| `capture.locale`                  | `en-US`                   | Browser locale                                                                           |
| `capture.timezoneId`              | `UTC`                     | Browser time zone                                                                        |
| `capture.colorScheme`             | `light`                   | `light` or `dark`                                                                        |
| `capture.reducedMotion`           | `true`                    | Emulate `prefers-reduced-motion: reduce`                                                 |
| `capture.disableAnimations`       | `true`                    | Finish and freeze CSS animations and transitions before capture                          |
| `capture.timeoutMs`               | `30000`                   | Per-scenario limit for navigation, readiness and waiting for fonts and images            |
| `capture.retries`                 | `1`                       | Extra attempts when a capture fails to load or settle, `0` to `5`                        |
| `comparison.colorThreshold`       | `0.1`                     | Per-pixel perceptual tolerance from `0` to `1`                                           |
| `comparison.maxDiffPixels`        | `0`                       | Differing pixels allowed before a scenario fails                                         |
| `comparison.maxDiffRatio`         | none                      | Allowed fraction of differing pixels; the larger of the two limits applies               |
| `concurrency`                     | `4`                       | Scenarios captured in parallel, `1` to `32`                                              |
| `report.dir`                      | `.viewev/report`          | Where `results.json` and the HTML report are written                                     |
| `reference.baseRef`               | `origin/main`             | Target ref outside GitHub pull requests; `GITHUB_BASE_REF` takes precedence in them      |
| `reference.build`                 | required with `reference` | Ordered `{ command, args }` steps that install and build the target branch's Storybook   |
| `reference.failOnNew`             | `true`                    | Fail the run for stories that do not exist on the target branch                          |
| `reference.failOnRemoved`         | inherited                 | Fail for stories removed since the target; inherits `baselines.failOnObsolete`           |
| `impact.module`, `impact.baseRef` | none, `origin/main`       | Custom impact analysis for non-Storybook providers; see [docs/impact.md](docs/impact.md) |
| `baselines.dir`                   | `.viewev/baselines`       | Legacy image baselines                                                                   |
| `baselines.baseRef`               | none                      | Legacy mode: Git ref to read committed baselines from                                    |
| `baselines.failOnObsolete`        | `true`                    | Fail on baselines without a scenario, and on stories removed since the target branch     |
| `baselines.strictEnvironment`     | `false`                   | Legacy mode: fail instead of warn when baselines come from another Chromium or OS        |
| `browser.engine`                  | `chromium`                | The only engine today                                                                    |

For per-pull-request GitHub Pages reports with automatic cleanup after a PR closes, see
[the GitHub Actions guide](docs/ci.md#host-pull-request-reports-on-github-pages).

### Variants

To capture every story more than once, for example in several themes or at a small width, add
`variants`. Each story becomes one scenario per variant, with ids like
`button--primary@g100`:

```js
variants: [
  { name: 'g10', globals: { 'backgrounds.value': 'g10' } },
  { name: 'g100', globals: { 'backgrounds.value': 'g100' } },
  { name: 'sm', viewport: { width: 320, height: 568 } },
],
```

`globals` are Storybook globals, passed to the story as `globals=key:value`. Use
`--filter '*@g100'` to run one variant.

### Themes

To test a design system's themes, list them under `themes` instead of writing one variant per
theme. Viewev does not know any design system: you say which Storybook global selects the theme
and, optionally, what the page looks like once the theme is on.

```js
themes: {
  values: ['white', 'g10', 'g90', 'g100'],
  apply: { storybookGlobal: 'backgrounds.value' },
  verify: { selector: 'html[data-carbon-theme="{theme}"]' },
},
```

- Every story is captured once per theme, with ids like `button--primary@g100`. Baselines, branch
  comparison, `--filter` and the report treat each theme as its own scenario.
- An entry in `values` is a name, or `{ name, value }` when the value your app expects is not safe
  in a file name (the name is used in ids; the value is what the global is set to).
- `verify.selector` is a CSS selector that must match before the screenshot is taken; `{theme}` is
  replaced with the theme's value. A theme that is not applied makes the scenario fail with an
  error, instead of passing in the wrong theme. It also makes Viewev wait for decorators that set
  the theme after the story has rendered.
- Themes combine with `variants`: with a `sm` viewport variant, ids look like
  `button--primary@g100@sm`. A variant must not set the global that `themes.apply` sets.
- `--theme g100` (also `--theme g10 g100`) on `viewev test`, `viewev scenarios list` and
  `viewev capture` runs only those themes. An unknown theme name is an error that lists the
  configured ones. Combine it with `--filter` to narrow further.
- Tag a story `viewev-skip-theme-g100` to leave it out of that theme only, for example a story
  that only makes sense on a light background. `viewev-skip` still skips a story everywhere.
- `viewev doctor` renders up to three stories in every theme. It fails when a theme cannot be
  captured (for example the `verify` selector never matches) and warns when every theme renders
  identically, which means the theme is probably not being applied. It also warns when
  `themes.verify` is not set.
- The HTML report understands themes: a theme filter next to the status filters, a "Results by
  theme" table (click a theme to filter), a theme chip on each scenario, and a theme switcher that
  jumps between the same story in every theme. "Compare all themes" lays the story's themes side
  by side. Only themes with a difference have screenshots in the report, so a theme that passed
  shows "Looks the same" instead of an image. Reports of runs without themes are unchanged.

## Platforms

Viewev runs on macOS, Linux and Windows. Fresh branch comparisons capture both refs in the same
run and environment. Optional local image baselines are stored per environment (`linux-chromium`,
`darwin-chromium`, `win32-chromium`).

## Development

Requires Node.js 20 or later (Node.js 20 has reached end of life upstream, so prefer 22 or later
for day-to-day work). See [CONTRIBUTING.md](CONTRIBUTING.md).

```bash
npm install
npm run format:check
npm run typecheck
npm run lint
npm test
npm run test:integration   # needs Chromium
npm run build
```

## License

[MIT](LICENSE)
