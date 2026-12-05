# AGENTS.md

## Project Overview

Viewev is an open-source, framework-agnostic visual regression
testing tool.

Its purpose is to help development teams capture, compare,
review and manage visual changes in web applications.

Viewev must be usable independently by different projects.
It must not contain assumptions or hardcoded logic specific
to Carbon Design System or IBM.

## Product Principles

1. Framework agnostic.
2. Project agnostic.
3. CLI-first developer experience.
4. Reproducible screenshot capture.
5. Reliable baseline management.
6. CI-friendly execution and reporting.
7. Extensible architecture without premature complexity.

## Supported Technologies

Initial framework integrations:

- React
- Angular
- Web Components

Storybook is the initial scenario provider.

Playwright is the initial browser execution engine.

Do not couple the core engine to any specific framework,
component library or design system.

## Architectural Boundaries

Keep these responsibilities separate:

- CLI: User commands and configuration.
- Core: Scenario orchestration and visual testing lifecycle.
- Providers: Scenario discovery and source resolution.
- Browser execution: Rendering and screenshot capture.
- Comparison: Image difference calculation.
- Baselines: Creation, resolution and updates.
- Reporting: Results and visual diff reports.
- CI integration: Pipeline execution and status reporting.

The core must consume normalized scenarios rather than
framework-specific story objects.

Git must not be hardcoded into the comparison engine.
Baseline storage and resolution should remain extensible.

## Development Guidelines

- Inspect existing implementation before modifying it.
- Prefer incremental changes over large rewrites.
- Preserve working functionality.
- Avoid unnecessary dependencies.
- Use TypeScript strict typing.
- Keep public APIs intentional and documented.
- Add tests for new functionality.
- Update documentation when behaviour changes.
- Do not introduce project-specific conditions into core logic.
- Do not implement speculative features without justification.

## Testing Requirements

For every meaningful change:

1. Run relevant unit tests.
2. Run integration tests where applicable.
3. Run type checking.
4. Run linting.
5. Run the complete test suite when practical.

Never claim tests passed without actually running them.

## Baseline Principles

- In pull requests, the target branch's UI is the visual reference; Viewev captures it fresh for
  each run instead of requiring committed approved image files.
- Test execution must never modify stored local baselines.
- Local baseline updates must be explicit.
- Missing local baselines must be reported clearly.
- PR testing should render the target branch and compare affected scenarios against the current
  branch in the same environment.
- Intentional visual changes require review before acceptance.

## Scope Discipline

Do not introduce the following into the initial product
without explicit justification:

- Hosted SaaS infrastructure.
- AI-powered visual analysis.
- Cloud dashboards.
- Databases or backend services.
- Multi-browser execution.
- Complex dependency graph analysis.

## Working with the Repository

Before implementing a feature:

1. Understand the existing architecture.
2. Identify the correct architectural layer.
3. Identify affected public APIs.
4. Define expected behaviour and edge cases.
5. Implement incrementally.
6. Add or update tests.
7. Report changed files and validation results.

Do not silently change architectural decisions.
Explain significant design changes before implementing them.
