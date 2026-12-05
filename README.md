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

Install Chromium once with `npx playwright install chromium` (npm) or
`yarn exec playwright install chromium` (Yarn).

> **Status: early development (beta).** Pull request comparison can build and capture the target
> branch on demand; see [docs/ci.md](docs/ci.md).

Version tags publish automatically to npm after the release checks pass. See
[docs/publishing.md](docs/publishing.md) to configure npm trusted publishing and publish a beta.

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
viewev test [--filter <glob...>] [-v]        # compare against the configured target branch
viewev test [--compare-ref <ref>]            # build and capture a Git ref as the reference
viewev test --base-ref <ref>                 # legacy mode: read committed image baselines
viewev test --baseline-dir <dir> --proposed-dir <dir>   # use an explicitly checked-out baseline directory
viewev baseline create                       # create missing baselines only
viewev baseline update --filter <glob...>    # approve changed screenshots (or --all)
viewev baseline prune [--yes]                # list or delete baselines with no scenario
viewev report                                # render the HTML report again from the last run
viewev doctor                                # check Node.js, config, Chromium and Storybook
viewev capture --out <dir>                   # capture screenshots only (debugging aid)
```

When `reference` is configured, `viewev test` creates a disposable checkout of the target branch,
runs its configured build commands, captures affected scenarios from that branch and compares
them with the current UI. Reference images live in memory for that run and are never committed.
Viewev writes a self-contained HTML report to
`.viewev/report/index.html` (a searchable scenario list with large side-by-side comparison, a
difference view, and status filters) plus `results.json`; both are ready to upload as CI artifacts.
Exit codes:
`0` passed, `1` regressions or scenarios without a matching target-branch scenario, `2` execution
errors, `3` configuration or usage errors.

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

The `build` commands run from the target checkout root, in order. The Storybook output must be at
the configured `provider.staticDir` path. Storybook impact analysis follows story imports through
JavaScript, TypeScript and stylesheets; changes it cannot map confidently run all scenarios.

`capture` needs Chromium. Install it once with `npx playwright-core install chromium`.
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

## Platforms

Viewev runs on macOS, Linux and Windows. Fresh branch comparisons capture both refs in the same
run and environment. Optional local image baselines are stored per environment (`linux-chromium`,
`darwin-chromium`, `win32-chromium`).

## Development

Requires Node.js 20 or later.

```bash
npm install
npm run typecheck
npm run lint
npm test
npm run build
```

## License

[MIT](LICENSE)
