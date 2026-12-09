# Contributing to Viewev

Thanks for helping. Please read [AGENTS.md](AGENTS.md) first: it describes the product principles,
the architectural boundaries and the scope Viewev deliberately stays within.

## Set up

Requires Node.js 20 or later and Git.

```bash
npm install
npm run build && node dist/cli/bin.js install   # only needed for the browser integration tests
```

## Before you open a pull request

```bash
npm run format:check
npm run lint
npm run typecheck
npm test
npm run test:integration   # launches a real Chromium
npm run build
```

- Add or update tests for every behaviour change.
- Update the documentation in `README.md` and `docs/` when behaviour changes.
- Keep project-specific logic (for example anything about a particular design system) out of the
  core. Module boundaries are enforced by ESLint; see [docs/architecture.md](docs/architecture.md).
- Add a line to the `Unreleased` section of [CHANGELOG.md](CHANGELOG.md).

## Pinned browser version

`playwright-core` is pinned to an exact version because screenshots must be reproducible. When you
bump it, also update the container image tag in [docs/ci.md](docs/ci.md) and the pinned version
mentioned in the README. `viewev install` always installs the matching Chromium build.

## Releasing

Maintainers publish with the **Publish to npm** workflow, or by pushing a version tag. See
[docs/publishing.md](docs/publishing.md).
