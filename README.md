<p align="center">
  <img src="assets/logo/Logo-horizontal.png" alt="Viewev" width="320" />
</p>

# Viewev

**Visual evaluation for the web.** Open-source visual regression testing for web interfaces.

Viewev captures screenshots of your UI, compares them against approved baselines, and shows you
exactly what changed. It is product-agnostic, framework-agnostic and local-first: no hosted
service, no database, no accounts.

## Install the beta

Requires Node.js 20 or later. Install the beta as a development dependency:

```bash
npm install --save-dev viewev@beta
# or
yarn add --dev viewev@beta
```

Install Chromium once with `npx playwright-core install chromium` (npm) or
`yarn playwright-core install chromium` (Yarn).

> **Status: early development (Phase 5, CI and branch-aware baselines).** The GitHub Actions
> templates in [docs/ci.md](docs/ci.md) have not been run in a real repository yet.
> See [docs/architecture.md](docs/architecture.md) for the design and the phased plan.

## Planned workflow

```bash
viewev test               # compare against approved baselines, write a static HTML report
viewev baseline create    # create missing baselines
viewev baseline update    # explicitly approve changed screenshots
viewev report             # re-render the last report
```

Available today:

```bash
viewev config check                          # validate the config file
viewev scenarios list [--filter <glob...>]   # list the scenarios that would be captured
viewev test [--filter <glob...>] [-v]        # compare against baselines; writes .viewev/report/
viewev test [--base-ref <ref>] [--proposed-dir <dir>]   # compare with a Git branch; see docs/ci.md
viewev test --baseline-dir <dir> --proposed-dir <dir>   # use an explicitly checked-out baseline directory
viewev baseline create                       # create missing baselines only
viewev baseline update --filter <glob...>    # approve changed screenshots (or --all)
viewev baseline prune [--yes]                # list or delete baselines with no scenario
viewev report                                # render the HTML report again from the last run
viewev doctor                                # check Node.js, config, Chromium and Storybook
viewev capture --out <dir>                   # capture screenshots only (debugging aid)
```

`viewev test` never writes baselines. It writes a self-contained HTML report to
`.viewev/report/index.html` (expected, actual and difference images, with a switch between
expected and actual) plus `results.json`; both are ready to upload as CI artifacts. Exit codes: `0` passed, `1` regressions, missing or
obsolete baselines, `2` execution errors, `3` configuration or usage errors.

On GitHub Actions pull requests, `viewev test` reads approved baselines from the target branch
automatically. In other environments, set `--base-ref <branch>` or `baselines.baseRef` in the
config. The target ref must be present in the local Git checkout; GitHub Actions should use
`actions/checkout` with `fetch-depth: 0`. `--baseline-dir` remains available when a CI system has
already checked out the baseline directory separately.

For example, to use `origin/main` outside GitHub pull request jobs:

```js
export default defineConfig({
  provider: { type: 'storybook', staticDir: 'storybook-static' },
  baselines: { baseRef: 'origin/main' },
});
```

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

Viewev runs on macOS, Linux and Windows. Browsers render text differently on each operating
system, so baselines are stored per environment (`linux-chromium`, `darwin-chromium`,
`win32-chromium`) and only ever compared with baselines from the same environment. We recommend
committing the Linux baselines produced in CI as the shared gate.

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
