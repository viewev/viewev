# Viewev architecture

Viewev is a modular monolith: one npm package with clear internal boundaries. This document is
the source of truth for those boundaries and for the decisions behind them.

## Principles

- Product-agnostic, framework-agnostic: no design-system logic in the core.
- Provider-independent: scenario discovery is separate from execution.
- Automation-independent: the core never sees Playwright types.
- Local-first: no hosted service, database or account.
- Deterministic: reproducible screenshots matter more than features.
- Fresh PR references: each pull request compares against a newly built capture of its target
  branch; local image baselines remain an explicit optional workflow.
- No speculative abstractions: an interface exists only where it protects a real boundary.

## Modules and dependency rules

```
src/
  cli/              commander wiring, output, exit codes. The composition root.
  config/           zod schema, loader, defineConfig
  core/             lifecycle orchestration and the result model (interfaces only)
  scenarios/        VisualScenario, ScenarioProvider, validation
  adapters/storybook/   index.json -> scenarios, built-in static server
  impact/           changed-file analysis and Storybook dependency tracing
  reference/        temporary Git worktrees, target-branch builds and cleanup
  browser/          ScreenshotCapturer interface and types
  browser/playwright/   the only code that imports Playwright
  comparison/       pure image comparison with Pixelmatch
  baselines/        filesystem layout, metadata, environment checks
  reporting/        results.json, report artifacts and the static HTML report
  shared/           errors and exit codes, size, environment info
```

ESLint enforces the rules (`eslint.config.js`):

- Only `src/browser/playwright` may import Playwright.
- `core` imports interfaces only: no adapters, no Playwright implementation, no `pixelmatch` or
  `pngjs`, no `cli`.
- Only `cli` wires concrete adapters and implementations together.

## Scenario model

A scenario is a UI state Viewev can capture. Providers resolve everything provider-specific
(for Storybook, a story id becomes an `iframe.html` URL) so the core only sees a URL.

- `id` is stable and independent of the URL or port. It is also a file name, so it is limited
  to lowercase letters, digits, `.`, `_`, `@` and `-`, and Windows reserved names are rejected.
- `variant` holds extra axes such as a theme. It is part of the scenario identity and opaque
  to the core. Variants are modelled now and implemented later.
- Storybook's `index.json` contains no story parameters, only ids, titles, import paths, types
  and tags. Per-scenario options therefore come from config rules or Storybook tags, never from
  story parameters.

## Test lifecycle

1. Load and validate configuration.
2. Discover current-branch scenarios through the configured provider, then validate them.
3. For a fresh-reference run, check out and build the target branch, then discover its scenarios.
4. Compare Git changes with provider impact mapping before opening a capture session.
5. Capture only selected scenarios on both branches, with bounded concurrency and fresh contexts.
6. Compare corresponding screenshots and record regressions, new and removed scenarios, or errors.
7. Write `results.json`, the HTML report and the CI job summary.
8. Map the result to an exit code.

Exit codes: `0` passed, `1` visual failures, `2` execution errors (take precedence over `1`
because the run is incomplete), `3` configuration or usage error.

## Capture

Screenshots are always of the viewport, never the full page. Content larger than the viewport is
clipped, and the capture result reports this so it can be surfaced as a warning.

Determinism strategy (implemented in Phase 2): pinned Playwright and Chromium, fixed viewport and
device scale factor, fixed locale, timezone, colour scheme and reduced motion, waiting for
`document.fonts.ready` and the scenario's readiness selector, disabled animations and transitions,
and repeated capture until two consecutive screenshots are identical. Dynamic content is handled
by explicit configuration, never by hiding large areas.

## Comparison

- Pixelmatch with explicit semantics: `colorThreshold` (0 to 1) is the per-pixel perceptual
  distance. The tolerance for a scenario is the larger of `maxDiffPixels` and `maxDiffRatio`
  times the pixel count; more differing pixels than that fail the scenario. Anti-aliased pixels
  are counted.
- A dimension mismatch is a failure, never a silent resize.
- Defaults (`colorThreshold: 0.1`, `maxDiffPixels: 0`) are validated in Phase 2 by a
  repeated-capture determinism test.

## Baselines and target references

```
.viewev/baselines/<environment-key>/<scenario-id>.png
.viewev/baselines/<environment-key>/<scenario-id>.json   # sidecar metadata
```

- The environment key is `<platform>-<browser>`, for example `linux-chromium`. Optional local
  baselines remain environment-specific. PR references and actual captures are taken in the same
  run and environment, so CI does not need committed image files.
- One sidecar per image avoids merge conflicts. It records the scenario id, environment (browser
  and automation versions, OS), viewport, device scale factor, screenshot size, a SHA-256 of the
  PNG and any variant. `schemaVersion` is the metadata format version; history is Git's job.
- `viewev test` never writes stored baselines. In PR mode, target-branch screenshots are held in
  memory for the current run. Local `baseline create`, `baseline update` and `baseline prune`
  remain available for projects that use image baselines.
- When `reference` is configured, the CLI makes a disposable worktree at the target Git ref,
  runs project-defined install/build commands there, and captures the target UI into a memory
  store. The store is discarded after comparison. No baseline approval commit is part of PR flow.
- Build commands are project configuration. Viewev does not choose a package manager or build
  tool. The Storybook output is located using `provider.staticDir` inside the reference worktree.
- Baselines are stored in plain Git. Git LFS is not used for now.

## Pull requests

When `reference` is configured, CI compares screenshots from the PR against fresh captures from
the target branch. GitHub Actions provides `GITHUB_BASE_REF`; other CI systems can pass
`--compare-ref` or configure `reference.baseRef`. The target ref must be fetched before Viewev runs.

Before taking screenshots, the Storybook impact analyzer traces JavaScript, TypeScript and style
imports from each story. It selects stories whose dependency graph contains a changed file. If the
story entry or a dependency cannot be resolved, or a changed file cannot be mapped, Viewev selects
all scenarios. Other providers can supply `impact.module` to map their own source changes.

Scenarios on both refs are captured and compared. New stories are shown as new because the target
branch has no corresponding scenario. Removed stories are listed from the target branch inventory.
Pixel and dimension differences fail the run and include expected, actual and diff images in the
report.

CI security: tests run on `pull_request` with read-only permissions and no secrets. The target
branch build runs in that same untrusted job, so it must not require secrets. `pull_request_target`
is never combined with a checkout of PR code.

Optional GitHub Pages hosting stays in the consuming repository's workflow. Viewev emits a portable
static report; a trusted post-run job can validate `results.json`, rerender it, publish it under the
PR number, and remove that directory when the PR closes. The core CLI does not receive a GitHub
token or deploy reports itself.

## Variants

A variant is another way of rendering every story, such as a theme or a narrow viewport. The
config lists them; the Storybook adapter expands each story into one scenario per variant with
ids like `button--primary@g100`, passing Storybook globals through the story URL. The core
never knows what a variant means. Local baseline sidecars record the variant.

## Dependencies

| Dependency                                 | Why                                                |
| ------------------------------------------ | -------------------------------------------------- |
| `commander`                                | CLI parsing                                        |
| `zod`                                      | Validation of config, provider output and metadata |
| `playwright-core` (Phase 2, exact version) | Browser automation, behind `ScreenshotCapturer`    |
| `pixelmatch`, `pngjs` (Phase 3)            | Pixel comparison and PNG encode and decode         |

Sharp is not used in v1: nothing in the MVP needs resizing.

## Phases

1. Foundation: tooling, domain types, configuration, CLI skeleton (done).
2. Scenario discovery and capture: Storybook provider, capturer interface, Playwright adapter
   (done).
3. Comparison and baselines: Pixelmatch, baseline store, `test` and `baseline` commands (done).
4. Reporting and CLI polish: static HTML report, `report` and `doctor` commands (done).
5. CI and branch-aware image baselines: GitHub Actions summary, optional legacy image-baseline
   mode and impact-analysis extension were implemented.
6. Fresh target-branch comparison: disposable Git worktrees, project-defined reference builds,
   in-memory reference captures and Storybook source-impact analysis are implemented. Consumer CI
   validation remains. Carbon-specific config stays outside Viewev.

## Decision log

| Decision           | Outcome                                                                           |
| ------------------ | --------------------------------------------------------------------------------- |
| PR comparison      | Capture the target branch and PR branch in the same run; store no approved images |
| Platforms          | macOS, Linux and Windows; baselines keyed by environment                          |
| Capture area       | Viewport only                                                                     |
| Sharp              | Dropped from v1; `pngjs` instead                                                  |
| Variants           | Implemented in the Storybook adapter and baseline metadata                        |
| Obsolete baselines | Fail by default                                                                   |
| Git LFS            | Not for now                                                                       |
| Package manager    | Viewev publishes as an npm package; consumer build commands are project-defined   |
