# Publishing to npm

Viewev publishes to npm with GitHub Actions trusted publishing (OIDC). The
[Publish to npm](../.github/workflows/publish.yml) workflow verifies the package (format checks,
lint, type checking, unit and browser integration tests, build, CLI version check, and `npm pack`),
stages the packed tarball on npm, and creates the matching Git tag and GitHub Release. A
maintainer then approves the staged package on npm to make it live. It does not use an npm token.

## One-time npm setup

On npmjs.com, open the `viewev` package settings and add a GitHub Actions trusted publisher:

- Organization or user: `viewev`
- Repository: `viewev`
- Workflow filename: `publish.yml`
- Enable direct `npm publish` for this publisher

The verification job runs on Node.js 22.14.0 and the isolated publishing job on Node.js 24.13.1.
Both install npm 11.21.3 first, because trusted publishing needs npm 11.5.1 or later and staged
publishing (`npm stage publish`) needs 11.15.0 or later. npm generates provenance automatically for
eligible public packages. The trusted publisher must make its first successful publish within two
days of being created.

## Option 1: Trigger a release from GitHub Actions (recommended)

Before running the workflow, move the `Unreleased` entries in `CHANGELOG.md` under the new version
heading on `main` (if needed).

1. Open **Actions → Publish to npm → Run workflow** in `viewev/viewev`.
2. Keep **Use workflow from** set to `main`.
3. Enter the target semantic version in **Version to publish** (for example `0.1.0-beta.9` or
   `0.1.0`; a leading `v` is stripped automatically).
4. Start the workflow.

The workflow verifies that the version is valid semver and not already tagged on GitHub or published
on npm, updates `package.json` and `package-lock.json` for the build, runs the full test and
browser suite (the browser tests install Chromium with the freshly built `viewev install`),
stages the tarball on npm, commits the version bump back to `main`, pushes the `v<version>` tag,
and creates the GitHub Release. The tag and release are created once the package is staged, not
when it is approved.

To make the version live, approve the staged package on npmjs.com (**Staged Packages**, with 2FA),
or run `npm stage list` and `npm stage approve <stage-id>`. The job summary repeats this.

## Option 2: Trigger a release by pushing a version tag

Update `version` in `package.json` and the root `package-lock.json`, move the `Unreleased` entries
in `CHANGELOG.md` under the new version, commit and merge to `main`, and push a matching `v` tag:

```bash
git tag v0.1.0-beta.9
git push origin v0.1.0-beta.9
```

The workflow stops if the tag and package versions differ or if the tagged commit is not on `main`.

## Dist-tags and access

Prerelease identifiers determine the npm dist-tag: `0.1.0-beta.9` publishes as `beta`, `0.1.0-rc.1`
as `rc`, and stable versions publish as `latest`. For example, users can install the beta with
`npm install viewev@beta`. Non-`latest` releases are marked as pre-releases on GitHub Releases.

The workflow runs only in `viewev/viewev`. Fork tags cannot publish the package.
