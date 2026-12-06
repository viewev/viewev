# Publishing to npm

Viewev publishes automatically from version tags with npm's GitHub Actions trusted publishing
(OIDC). The workflow runs format checks, lint, type checking, unit and browser integration tests,
builds and packs the package, then publishes it with npm provenance. It does not use an npm token.

## One-time npm setup

On npmjs.com, open the `viewev` package settings and add a GitHub Actions trusted publisher:

- Organization or user: `viewev`
- Repository: `viewev`
- Workflow filename: `publish.yml`
- Enable direct `npm publish` for this publisher

The verification job uses Node.js 22.14.0 and npm 11.5.1. The isolated publishing job uses Node.js
24.13.1 with its bundled npm 11.8.0. Both meet npm's trusted-publishing requirements. npm generates
provenance automatically for eligible public packages. The trusted publisher must make its first
successful publish within two days of being created.

## Release a version

Update `version` in `package.json` and the root `package-lock.json`, commit that change, merge it
to `main`, and push a matching `v` tag. The workflow stops if the tag and package versions differ
or if the tagged commit is not on `main`.

```bash
git tag v0.1.0-beta.6
git push origin v0.1.0-beta.6
```

Prerelease identifiers determine the npm dist-tag: `0.1.0-beta.6` publishes as `beta`,
`0.1.0-rc.1` as `rc`, and stable versions publish as `latest`. For example, users can install the
beta with `npm install viewev@beta`. Move the `Unreleased` entries in `CHANGELOG.md` under the new
version before tagging.

The workflow runs only in `viewev/viewev`. Fork tags cannot publish the package.
