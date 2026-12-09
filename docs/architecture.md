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
  core/             lifecycle orchestration and the result model (depends on interfaces)
  scenarios/        VisualScenario, ScenarioProvider, validation
  adapters/storybook/   index.json -> scenarios, built-in static server
  impact/           changed-file analysis and Storybook dependency tracing
  reference/        temporary Git worktrees, target-branch builds and cleanup
  browser/          ScreenshotCapturer interface and types
  browser/playwright/   the only code that imports Playwright
  comparison/       pure image comparison with Pixelmatch
  baselines/        filesystem layout, metadata, environment checks
  reporting/        results.json, report artifacts and the static HTML report
  ci/               GitHub job summary and pull request comment rendering
  shared/           errors and exit codes, size, environment info
```

ESLint enforces the rules it can express (`eslint.config.js`):

- Only `src/browser/playwright` may import Playwright (every source file).
- `core` imports interfaces only: no adapters, no Playwright implementation, no `pixelmatch` or
  `pngjs`, no `cli`.
- `scenarios`, `comparison`, `baselines`, `browser`, `config`, `reference` and `shared` must not
  import adapters or `cli`.
- Only `cli` should wire concrete adapters and implementations together. That includes opening the
  target branch's Storybook (`cli/reference.ts`), which combines the `reference` worktree and
  build modules with the Storybook adapter.

Known gap: `impact`, `reporting` and `ci` are not covered by the last two rules yet. Extending the
lint rules to those folders is planned work.

## Scenario model

A scenario is a UI state Viewev can capture. Providers resolve everything provider-specific
(for Storybook, a story id becomes an `iframe.html` URL) so the core only sees a URL.

- `id` is stable and independent of the URL or port. It is also a file name, so it is limited
  to lowercase letters, digits, `.`, `_`, `@` and `-`, and Windows reserved names are rejected.
  A Storybook story id that cannot be used as it is (too long, empty, reserved or shared with
  another story) gets a shortened form plus an 8-character hash of the original id; ids that
  were already valid never change.
- `variant` holds extra axes such as a theme. It is part of the scenario identity and opaque
  to the core. See [Variants](#variants).
- Storybook's `index.json` contains no story parameters, only ids, titles, import paths, types
  and tags. Per-scenario options therefore must not come from story parameters. Today the only
  per-scenario control is the `viewev-skip` tag; the scenario model can carry capture and
  comparison overrides, but no configuration or tag sets them yet.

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
`document.fonts.ready`, images that can affect the viewport and the scenario's readiness selector,
disabled animations and transitions, and repeated capture until two consecutive screenshots are
identical. The font and image waits are bounded by `capture.timeoutMs`, and lazy images outside
the viewport are not waited for. There is no masking or ignore-region feature yet: dynamic content
must be made stable in the story itself.

## Comparison

- Pixelmatch with explicit semantics: `colorThreshold` (0 to 1) is the per-pixel perceptual
  distance. The tolerance for a scenario is the larger of `maxDiffPixels` and `maxDiffRatio`
  times the pixel count; more differing pixels than that fail the scenario. Anti-aliased pixels
  are counted.
- A dimension mismatch is a failure, never a silent resize.
- Defaults (`colorThreshold: 0.1`, `maxDiffPixels: 0`) are checked by the repeated-capture
  determinism tests in `test/integration/capture.test.ts`.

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
- `viewev test` never writes stored baselines. In PR mode, target-branch screenshots are kept in a
  temporary folder inside the disposable checkout for the current run (not in memory, so memory use
  does not grow with the catalog) and are deleted with the checkout. Local `baseline create`,
  `baseline update` and `baseline prune` remain available for projects that use image baselines.
- When `reference` is configured, the CLI makes a disposable worktree at the target Git ref,
  runs project-defined install/build commands there, and captures the target UI into a temporary
  folder inside that worktree. It is discarded after comparison. No baseline approval commit is
  part of PR flow.
- Build commands are project configuration. Viewev does not choose a package manager or build
  tool. The Storybook output is located using `provider.staticDir` inside the reference worktree.
  Commands are spawned with an argument array. On POSIX each step leads its own process group, so
  a timeout (`timeoutMs`, default 15 minutes) or `SIGINT`/`SIGTERM` stops the step and everything
  it started; on Windows `taskkill /T` does the same. On Windows the command runs through
  `cmd.exe` so `.cmd` shims resolve: Viewev builds one quoted command line, and rejects an
  argument containing a double quote, a percent sign or a line break because `cmd.exe` would
  interpret it.
- Optional legacy baselines can be read from a Git ref (`baselines.baseRef` or `--base-ref`)
  instead of the working tree; that path never writes to the repository.
- The checkout is removed on normal exit and on `SIGINT` or `SIGTERM`. A process killed with
  `SIGKILL` can leave a directory under the system temp folder and an entry that
  `git worktree prune` clears.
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
report. New and removed stories fail the run too, unless `reference.failOnNew` or
`reference.failOnRemoved` (which follows `baselines.failOnObsolete`) is `false`. One policy
function (`core/policy.ts`) decides this, and the exit code, console summary, `results.json` and
GitHub summary all follow it.

There is deliberately no acceptance flow in the CLI. A reviewer's approval of the pull request on
GitHub is the approval of its visual changes; the hosted report is what they review. See
[ci.md](ci.md#intentional-visual-changes).

A capture that fails is tried again `capture.retries` times. A story that still cannot be captured
on the target branch is reported as an error for that scenario (exit code `2`) and the other
scenarios are still compared; the run stops early only when none of several target-branch
scenarios can be captured. A story that cannot be captured on the pull request side is reported
the same way.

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

| Dependency                        | Why                                                |
| --------------------------------- | -------------------------------------------------- |
| `commander`                       | CLI parsing                                        |
| `zod`                             | Validation of config, provider output and metadata |
| `playwright-core` (exact version) | Browser automation, behind `ScreenshotCapturer`    |
| `pixelmatch`, `pngjs`             | Pixel comparison and PNG encode and decode         |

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
   reference captures on disk in the disposable checkout and Storybook source-impact analysis are
   implemented. Consumer CI validation remains. Carbon-specific config stays outside Viewev.

## Decision log

| Decision           | Outcome                                                                           |
| ------------------ | --------------------------------------------------------------------------------- |
| PR comparison      | Capture the target branch and PR branch in the same run; store no approved images |
| Platforms          | macOS, Linux and Windows; baselines keyed by environment                          |
| Capture area       | Viewport only                                                                     |
| Sharp              | Dropped from v1; `pngjs` instead                                                  |
| Variants           | Implemented in the Storybook adapter and baseline metadata                        |
| Obsolete baselines | Fail by default                                                                   |
| Intentional change | Always fails; the PR's GitHub review approval is the visual approval              |
| Git LFS            | Not for now                                                                       |
| Package manager    | Viewev publishes as an npm package; consumer build commands are project-defined   |
