# Changelog

All notable changes are listed here. Viewev is in beta, so any release may change behaviour.
Releases before 0.1.0-beta.9 are not itemised; see the Git history.

## Unreleased

### Added

- `themes` option: render every story once per theme without writing one variant per theme.
  `themes.values` lists the themes, `themes.apply.storybookGlobal` names the Storybook global that
  selects one, and the optional `themes.verify.selector` (with a `{theme}` placeholder) must match
  before the screenshot is taken, so a theme that was not applied fails the scenario with an error
  instead of passing in the wrong theme. Themes combine with `variants`; ids look like
  `button--primary@g100` or `button--primary@g100@sm`. Existing `variants` configs behave as
  before.
- `verifySelector` in a scenario's capture options, waited for after the page is ready.
- `--theme <names...>` on `viewev test`, `viewev scenarios list` and `viewev capture` limits a run
  to some themes; an unknown name is a configuration error that lists the configured themes. In a
  branch comparison the target branch is filtered the same way, so other themes are not reported
  as removed stories.
- A story tagged `viewev-skip-theme-<name>` is left out of that theme only.
- `viewev doctor` checks themes: it renders up to three stories in every theme, fails when a theme
  cannot be captured, and warns when every theme renders identically or `themes.verify` is not set.
- The HTML report shows themes: a theme filter, a "Results by theme" table, a theme chip, a switcher
  between the same story in every theme and a "Compare all themes" view. Reports of runs without
  themes are unchanged.

## 0.1.0-beta.9

### Added

- `viewev doctor` checks a branch-comparison setup without building anything: that the target ref
  resolves (a failure in CI, a warning elsewhere), that the repository is not a shallow clone, that
  every build command is on `PATH`, and that `provider.staticDir` is a relative path inside the
  repository.
- `timeoutMs` on each `reference.build` step (default 15 minutes). A step that runs longer is
  stopped together with everything it started, and the run fails with exit code `2`.
- `reference.failOnNew` (default `true`) and `reference.failOnRemoved` (follows
  `baselines.failOnObsolete` when not set) decide whether new and removed stories fail a branch
  comparison. Both were accepted by the config schema before but had no effect.
- `results.json` records the policy a run used (`policy`), and the GitHub summary follows it.
  Before, the summary called a run failed for new or removed stories even when the exit code was `0`.
- `capture.retries` (default `1`, up to `5`): a capture that fails to load, become ready or settle
  is tried again before it is reported as an error. A screenshot that was taken is never retried,
  so a retry cannot hide a visual difference.
- The report's side-by-side view highlights the pixels that differ in translucent yellow on both
  screenshots, so a change is visible at a glance. The "Highlight changes" button (or `H`) turns it
  off and on.
- The report's Difference view can zoom (buttons, slider, Ctrl or ⌘ + scroll, fit and actual-size
  shortcuts), pan by dragging, and fade the difference layer with an opacity slider. The
  difference can be laid over the pull request screenshot, the base screenshot or no screenshot.
- Report usability: keyboard shortcuts (press `?`), a light, dark or automatic theme switch,
  previous and next buttons that stay available in the expanded layout, and a refreshed visual
  design.

### Changed

- The GitHub Pages workflow example now stops with an error when the `VIEWEV_REPORT_REF` variable
  is unset or names a moving branch (`main`, `master`, `HEAD`), instead of falling back to the
  `main` branch of `viewev/viewev` and running its code with write permissions. Set the variable
  to a released tag or a full commit SHA. If you copied the example before, update your workflow.
- The GitHub Actions in the Pages example, CI and release workflows are updated to
  `actions/checkout@v7`, `setup-node@v7`, `upload-artifact@v7`, `download-artifact@v8` and
  `github-script@v9`. If you copied the Pages example, the same versions work there; `checkout@v7`
  refuses to check out fork pull request code from `pull_request_target` or `workflow_run`
  workflows, which the example never does.
- CI and the release workflow install Chromium with the built `viewev install --with-deps` instead
  of calling Playwright directly, so the install command users run is tested on every operating
  system. The release workflow now builds before the browser tests.
- Impact analysis no longer selects every scenario when only Markdown (`.md`) files or files under
  `.github/` change and no story imports them, so editing the README, the CHANGELOG or a workflow
  no longer runs the full catalog. Stories that import a Markdown file are still selected, and a
  load the analysis cannot follow still selects everything. MDX, JSON, images, fonts and
  `.storybook` files are unchanged.
- Target-branch screenshots are kept in a temporary folder inside the disposable checkout instead of
  in memory, so memory use no longer grows with the number of scenarios. The folder is deleted
  with the checkout, including when the run is cancelled.
- A scenario that cannot be captured on the target branch no longer stops the whole comparison.
  It is reported as an error of its own (exit code `2`) while every other scenario is still
  compared and the report is still written. The run still stops early when none of several
  target-branch scenarios could be captured, which points to a broken build or browser.
- CI tests Node.js 20, 22 and 24, smoke-tests the built CLI and reports dependency advisories.
- The release workflow refuses tags that are not on `main`.

### Removed

- The report's Blink comparison view.

### Fixed

- `provider.staticDir` set to an absolute path, or to one outside the repository, is now rejected
  before the target-branch build starts. Before, the target checkout read the current checkout's
  Storybook, so both sides showed the same UI and every comparison reported no changes.
- A target-branch install or build is now stopped, with every process it started, when Viewev is
  cancelled with Ctrl+C or SIGTERM. Before, it could keep running in the checkout that was being
  deleted.
- On Windows, build commands no longer trigger Node's deprecation warning for combining an
  argument array with a shell. Viewev quotes every argument and rejects one that `cmd.exe` would
  interpret (a double quote, a percent sign or a line break); before, such arguments were
  interpreted as shell syntax.
- A Storybook story whose id is too long, empty, a Windows-reserved name or shared with another
  story no longer stops discovery for the whole run. Viewev gives it a valid, stable id: a
  shortened form plus an 8-character hash of the Storybook id. Ids that were already valid do not
  change.
- Capture no longer waits forever for fonts or images that never settle. The waits are bounded by
  `capture.timeoutMs`, and lazy images outside the viewport are no longer waited for.
- A temporary target-branch checkout is now removed when Viewev is interrupted with Ctrl+C or
  terminated, not only when it finishes normally.
- Git ref resolution for the comparison ref can no longer mistake a ref that starts with `-` for a
  Git option.

### Documentation

- `docs/ci.md` no longer carries a second copy of the Pages workflow, which had drifted from the
  example; it describes the two jobs and links to [the example](docs/examples/github-pages.yml). It
  also explains how the `gh-pages` branch grows and how to reset its history.
- `docs/publishing.md` describes staged publishing (the package is approved on npm after the
  workflow stages it) and the npm version the workflow installs, and its workflow link now works.
- Corrected statements about shell handling of `reference.build` commands on Windows.
- Added `SECURITY.md`, `CONTRIBUTING.md`, issue and pull request templates and a Dependabot
  configuration.
