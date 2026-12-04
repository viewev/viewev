<p align="center">
  <img src="assets/logo/Logo-horizontal.png" alt="Viewev" width="320" />
</p>

# Viewev

**Visual evaluation for the web.** Open-source visual regression testing for web interfaces.

Viewev captures screenshots of your UI, compares them against approved baselines, and shows you
exactly what changed. It is product-agnostic, framework-agnostic and local-first: no hosted
service, no database, no accounts.

> **Status: early development (Phase 4, reporting).** The GitHub Actions workflows for pull
> requests and the Carbon integration are not implemented yet.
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
