# Viewev architecture

Viewev is a modular monolith: one npm package with clear internal boundaries. This document is
the source of truth for those boundaries and for the decisions behind them.

## Principles

- Product-agnostic, framework-agnostic: no design-system logic in the core.
- Provider-independent: scenario discovery is separate from execution.
- Automation-independent: the core never sees Playwright types.
- Local-first: no hosted service, database or account.
- Deterministic: reproducible screenshots matter more than features.
- Explicit baselines: a changed screenshot is never approved silently.
- No speculative abstractions: an interface exists only where it protects a real boundary.

## Modules and dependency rules

```
src/
  cli/              commander wiring, output, exit codes. The composition root.
  config/           zod schema, loader, defineConfig
  core/             lifecycle orchestration and the result model (interfaces only)
  scenarios/        VisualScenario, ScenarioProvider, validation
  adapters/storybook/   index.json -> scenarios, built-in static server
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
2. Discover scenarios through the configured provider, then validate them.
3. Filter by include and exclude patterns (and, later, optional impact analysis).
4. Open one capture session; run scenarios with bounded concurrency, each in a fresh context.
5. For each scenario: capture, read the baseline, compare.
6. Record the outcome (`passed`, `regression`, `missing-baseline`, `error`) and write artifacts.
7. Compute obsolete baselines (a baseline with no scenario).
8. Write `results.json` and the HTML report.
9. Map the result to an exit code.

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

## Baselines

```
.viewev/baselines/<environment-key>/<scenario-id>.png
.viewev/baselines/<environment-key>/<scenario-id>.json   # sidecar metadata
```

- The environment key is `<platform>-<browser>`, for example `linux-chromium`. Chromium renders
  text differently on macOS, Linux and Windows, so a baseline is only compared with baselines of
  the same key. Viewev runs on all three; which baselines a project commits is its choice. We
  recommend committing only the Linux baselines produced in CI as the shared gate.
- One sidecar per image avoids merge conflicts. It records the scenario id, environment (browser
  and automation versions, OS), viewport, device scale factor, screenshot size, a SHA-256 of the
  PNG and any variant. `schemaVersion` is the metadata format version; history is Git's job.
- `viewev test` never writes baselines. `baseline create` writes only missing ones.
  `baseline update` overwrites existing ones and requires a filter or `--all`. `baseline prune`
  removes obsolete ones.
- Baselines are stored in plain Git. Git LFS is not used for now.

## Pull requests

CI compares the screenshot from the PR code against the baselines from the target branch. It
never generates a baseline from the PR itself.

Intended visual changes travel as baseline changes in the PR (Phase 5):

1. A scenario that fails against the target-branch baseline is checked against the baseline the
   PR proposes, if the PR changes one.
2. If the actual screenshot matches the proposed baseline, the scenario gets a distinct status
   ("changed in this PR, baseline updated") that is shown prominently in the report and in the
   GitHub job summary, so reviewers always see which UI changes the PR causes.
3. Approval is a reviewed and merged baseline change; CODEOWNERS on the baseline directory
   ensures a human signs off.
4. If the actual screenshot matches neither baseline, the scenario is a regression.

Obsolete baselines fail the run by default (`baselines.failOnObsolete`). Deleting a baseline in
the PR is a proposed, reviewable change in the same way.

CI security: tests run on `pull_request` with read-only permissions and no secrets. Baseline
updates run in a separate workflow started by a maintainer, on trusted refs. `pull_request_target`
is never combined with a checkout of PR code.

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
5. CI and Carbon: GitHub Actions, PR baseline model, Carbon integration, optional impact analysis.

## Decision log

| Decision           | Outcome                                                                               |
| ------------------ | ------------------------------------------------------------------------------------- |
| PR approval model  | Intended changes are reviewed baseline changes in the PR; UI changes are always shown |
| Platforms          | macOS, Linux and Windows; baselines keyed by environment                              |
| Capture area       | Viewport only                                                                         |
| Sharp              | Dropped from v1; `pngjs` instead                                                      |
| Variants           | In the model and ids now, implemented later                                           |
| Obsolete baselines | Fail by default                                                                       |
| Git LFS            | Not for now                                                                           |
| Package manager    | npm                                                                                   |
