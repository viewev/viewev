# Release Process

This page documents how Viewev versions are released to npm and GitHub, how `publish.yml` works,
and what checks and conventions apply to each release.

## Release Channels & Dist-Tags

Viewev uses semantic versioning. The prerelease label determines the npm dist-tag and GitHub Release
type:

| Version example | npm dist-tag | Install command           | GitHub Release type |
| --------------- | ------------ | ------------------------- | ------------------- |
| `0.1.0-beta.9`  | `beta`       | `npm install viewev@beta` | Pre-release         |
| `0.1.0-rc.1`    | `rc`         | `npm install viewev@rc`   | Pre-release         |
| `0.1.0`         | `latest`     | `npm install viewev`      | Release             |

## How `publish.yml` Works

Releases run through `.github/workflows/publish.yml` (**Publish to npm**) on `ubuntu-24.04` in
three isolated jobs:

1. **`verify-package`** (`permissions: contents: read`)
   - Ensures the release runs from `main` (for manual runs) or from a commit that is an ancestor of
     `origin/main` (for tag pushes).
   - Validates the target version, confirms the `v<version>` tag does not already exist on `origin`,
     and confirms `viewev@<version>` is not already on npm.
   - Updates `package.json` and `package-lock.json` to the target version when triggered manually.
   - Runs `npm ci`, `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test`,
     `npx playwright-core install --with-deps chromium`, `npm run test:integration`, `npm run build`,
     a CLI `--version` check, and `npm pack`.
   - Uploads the `.tgz` tarball as the `viewev-npm-package` workflow artifact.
2. **`publish`** (`permissions: contents: read, id-token: write`)
   - Downloads the verified tarball artifact without running any repository build or test scripts.
   - Publishes directly to `https://registry.npmjs.org` with `--access public --tag <dist-tag>`
     using npm Trusted Publishing (OIDC) on Node.js `24.13.1` / npm `11.8.0`.
   - Generates npm provenance automatically for the public package.
3. **`record-release`** (`permissions: contents: write`)
   - On manual (`workflow_dispatch`) runs, commits the `package.json` and `package-lock.json` version
     update to `main` (if changed) and pushes the annotated `v<version>` tag.
   - Creates a GitHub Release (`v<version>`) with auto-generated release notes (marked as
     `--prerelease` whenever `dist-tag` is not `latest`).

## Releasing a New Version

### Before releasing

1. Confirm the **CI** workflow is green on `main`.
2. Move items from `## Unreleased` in `CHANGELOG.md` under a new `## <version>` section on `main` (or
   leave `Unreleased` if you only need GitHub-generated release notes for a quick beta).
3. Verify the npm Trusted Publisher is configured on npmjs.com under `viewev` package settings:
   - **Organization / user:** `viewev`
   - **Repository:** `viewev`
   - **Workflow filename:** `publish.yml`

### Method A: Run from GitHub Actions (Recommended)

1. Go to **Actions → Publish to npm → Run workflow**.
2. Select branch **`main`**.
3. Enter the **Version to publish** (e.g. `0.1.0-beta.9` or `0.1.0`; leading `v` is optional).
4. Click **Run workflow**.

Or via GitHub CLI:

```bash
gh workflow run publish.yml --ref main -f version=0.1.0-beta.9
```

### Method B: Push a `v*` Git tag

1. Update `version` in `package.json` and `package-lock.json` (e.g.,
   `npm version 0.1.0-beta.9 --no-git-tag-version`).
2. Commit and push/merge to `main`.
3. Create and push the matching tag:

   ```bash
   git tag v0.1.0-beta.9
   git push origin v0.1.0-beta.9
   ```

## Release History Notes

- **`0.1.0-beta.0` – `0.1.0-beta.8`:** Published directly via `npm` prior to enabling automated
  GitHub tag and Release creation in `publish.yml`.
- **`0.1.0-beta.9+`:** Automated via `publish.yml` with npm OIDC provenance, Git tags, and GitHub
  Releases.

## Troubleshooting

- **`viewev@<version> is already published on npm` / `Tag v<version> already exists`:** Bump to a
  new semver version before running the workflow.
- **OIDC / authentication error in `publish`:** Confirm `viewev/viewev` + `publish.yml` is linked
  under **Trusted Publisher** on npmjs.com (if created more than two days prior to its first
  successful publish, re-save it on npmjs.com).
- **Version bump commit could not be pushed to `main`:** If branch protection blocks bot pushes to
  `main`, `record-release` still tags the verified commit and creates the GitHub Release, and you
  can bump `package.json` / `package-lock.json` via a follow-up PR.
