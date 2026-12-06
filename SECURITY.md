# Security policy

## Supported versions

Viewev is in beta. Only the latest published beta receives security fixes.

## Reporting a vulnerability

Please do not open a public issue for a security problem. Report it privately through GitHub:
<https://github.com/viewev/viewev/security/advisories/new>

Include the Viewev version, what you did, what you expected and what happened. You should get an
acknowledgement within a few days. Once a fix is released, the advisory is published with credit
unless you prefer to stay anonymous.

## What is in scope

- Viewev CLI behaviour that can be driven by untrusted input, for example a `results.json`
  artifact produced by a pull request and rendered by a trusted job.
- The built-in static server and HTML report.
- The published npm package and its release workflow.

## Trust model

- `viewev.config.mjs`, the `impact.module` file and `reference.build` commands are code that runs
  with the permissions of whoever runs Viewev. Treat them like any other build script.
- In pull request CI, run Viewev on `pull_request` with read-only permissions and no secrets. The
  target-branch build runs in the same job. See [docs/ci.md](docs/ci.md).
- Never combine `pull_request_target` with a checkout or build of pull request code.
- Render reports from untrusted artifacts only with a trusted Viewev version, using
  `viewev report --from <artifact> --to <output>`, which validates `results.json` and copies only
  the images it references.
