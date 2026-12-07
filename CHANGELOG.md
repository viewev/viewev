# Changelog

All notable changes are listed here. Viewev is in beta, so any release may change behaviour.
Releases before this file existed are not itemised; see the Git history.

## Unreleased

### Added

- The report's side-by-side view highlights the pixels that differ in translucent yellow on both screenshots, so a change is visible at a glance. The "Highlight changes" button (or `H`) turns
  it off and on.
- The report's Difference view can zoom (buttons, slider, Ctrl or ⌘ + scroll, fit and actual-size
  shortcuts), pan by dragging, and fade the difference layer with an opacity slider. The
  difference can be laid over the pull request screenshot, the base screenshot or no screenshot.
- Report usability: keyboard shortcuts (press `?`), a light, dark or automatic theme switch,
  previous and next buttons that stay available in the expanded layout, and a refreshed visual
  design.

### Removed

- The report's Blink comparison view.

### Fixed

- Capture no longer waits forever for fonts or images that never settle. The waits are bounded by
  `capture.timeoutMs`, and lazy images outside the viewport are no longer waited for.
- A temporary target-branch checkout is now removed when Viewev is interrupted with Ctrl+C or
  terminated, not only when it finishes normally.
- Git ref resolution for the comparison ref can no longer mistake a ref that starts with `-` for a
  Git option.

### Changed

- CI tests Node.js 20, 22 and 24, smoke-tests the built CLI and reports dependency advisories.
- The release workflow refuses tags that are not on `main`.

### Documentation

- Corrected statements about shell handling of `reference.build` commands on Windows.
- Added `SECURITY.md`, `CONTRIBUTING.md`, issue and pull request templates and a Dependabot
  configuration.
