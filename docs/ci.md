# Running Viewev in GitHub Actions

> These workflows are templates. They follow the design in
> [architecture.md](architecture.md) but have not yet been run in a real repository, so expect to
> adjust them when you first wire them up.

## How pull requests are judged

- **Approved baselines** are read directly from the target branch's Git tree. GitHub Actions sets
  `GITHUB_BASE_REF`, which Viewev detects automatically. Other CI systems can pass `--base-ref` or
  set `baselines.baseRef` in the config.
- **Proposed baselines** are the ones the pull request itself changes (`--proposed-dir`). A
  scenario that differs from the approved baseline is reported as **changed** only if the new
  screenshot matches the proposed baseline. Otherwise it is a **regression** and fails the run.
- Nothing is approved by CI. A visual change is approved when a person reviews the baseline
  images in the pull request and merges it. Protect the baseline directory with CODEOWNERS.

## Baselines must come from one environment

Chromium renders text differently on macOS, Linux and Windows, so baselines are stored per
platform (`linux-chromium`, `darwin-chromium`, `win32-chromium`) and only compared with the same
platform. Commit only the **Linux** baselines, produced in CI, as the shared gate. Run CI in the
Playwright container whose version matches the `playwright-core` version Viewev pins (shown by
`viewev doctor`), so fonts and Chromium match from run to run.

macOS and Windows developers can keep local baselines for their own checks, but should not
commit them. Add this to `.gitignore`:

```
.viewev/baselines/darwin-*
.viewev/baselines/win32-*
```

## Pull request workflow

`.github/workflows/visual.yml`

```yaml
name: Visual tests

on: pull_request

permissions:
  contents: read # untrusted code runs here: no write access, no secrets

jobs:
  visual:
    runs-on: ubuntu-latest
    # The tag must match the playwright-core version that Viewev pins.
    container: mcr.microsoft.com/playwright:v1.60.0-noble
    steps:
      - uses: actions/checkout@v4 # the pull request and target branch history
        with:
          fetch-depth: 0 # Viewev reads approved baselines from the target branch's Git tree

      - uses: actions/setup-node@v4
        with:
          node-version-file: .nvmrc
          cache: npm
      - run: npm ci
      - run: npm run build-storybook # your command that writes the static Storybook

      - name: Visual tests
        run: >
          npx viewev test
          --proposed-dir .viewev/baselines

      - name: Propose baselines for any change
        if: always()
        run: |
          git config --global --add safe.directory "$GITHUB_WORKSPACE"
          npx viewev baseline update --all
          npx viewev baseline prune --yes
          git add -A .viewev/baselines
          git diff --cached --name-status -- .viewev/baselines > proposal.txt
          tar -cf proposal.tar $(git diff --cached --name-only --diff-filter=AM -- .viewev/baselines) 2>/dev/null || true

      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: viewev-report
          path: .viewev/report

      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: viewev-proposal
          path: |
            proposal.txt
            proposal.tar
```

The job summary on the run page lists regressions, changed scenarios, missing baselines and
errors (Viewev writes it to `GITHUB_STEP_SUMMARY` automatically). The full report is the
`viewev-report` artifact.

For a Yarn project, add Viewev with `yarn add --dev viewev@beta`, install dependencies in CI with
the lockfile-appropriate command (`yarn install --immutable` for modern Yarn or
`yarn install --frozen-lockfile` for Yarn Classic), and invoke the CLI with `yarn viewev`.

Pull requests from forks get a read-only token, so they can run the tests and upload artifacts
but cannot receive baseline commits; a maintainer applies the proposal manually.

## Proposing baselines automatically

The job above runs the pull request's own code, so it must never hold write access. It only
produces an artifact. A second workflow, running trusted code from the default branch, validates
that artifact and commits it to the pull request branch. It only acts when a maintainer has
added the `update-visual-baselines` label.

`.github/workflows/visual-baselines.yml`

```yaml
name: Apply visual baseline proposal

on:
  workflow_run:
    workflows: ['Visual tests']
    types: [completed]

permissions:
  contents: write
  pull-requests: read
  actions: read

jobs:
  apply:
    # Same-repository branches only; fork branches cannot be pushed to.
    if: >
      github.event.workflow_run.event == 'pull_request' &&
      github.event.workflow_run.head_repository.full_name == github.repository
    runs-on: ubuntu-latest
    steps:
      - name: Check for the label
        id: label
        env:
          GH_TOKEN: ${{ github.token }}
          PR: ${{ github.event.workflow_run.pull_requests[0].number }}
        run: |
          labels=$(gh pr view "$PR" --repo "$GITHUB_REPOSITORY" --json labels --jq '.labels[].name')
          if echo "$labels" | grep -qx 'update-visual-baselines'; then echo "apply=true" >> "$GITHUB_OUTPUT"; fi

      - uses: actions/checkout@v4
        if: steps.label.outputs.apply == 'true'
        with:
          ref: ${{ github.event.workflow_run.head_branch }}

      - uses: actions/download-artifact@v4
        if: steps.label.outputs.apply == 'true'
        with:
          name: viewev-proposal
          path: proposal
          run-id: ${{ github.event.workflow_run.id }}
          github-token: ${{ github.token }}

      - name: Validate and apply
        if: steps.label.outputs.apply == 'true'
        run: |
          set -euo pipefail
          pattern='^\.viewev/baselines/linux-chromium/[a-z0-9][a-z0-9._@-]*\.(png|json)$'

          # Never trust the artifact: check every path before extracting anything.
          if [ -s proposal/proposal.tar ]; then
            tar -tf proposal/proposal.tar | while read -r path; do
              echo "$path" | grep -Eq "$pattern" || { echo "Unexpected path: $path"; exit 1; }
            done
            tar -xf proposal/proposal.tar
          fi

          # Deleted baselines are listed as "D<TAB>path" in proposal.txt.
          awk -F'\t' '$1 == "D" { print $2 }' proposal/proposal.txt | while read -r path; do
            echo "$path" | grep -Eq "$pattern" || { echo "Unexpected path: $path"; exit 1; }
            rm -f -- "$path"
          done

      - name: Commit
        if: steps.label.outputs.apply == 'true'
        run: |
          git config user.name "viewev[bot]"
          git config user.email "viewev@users.noreply.github.com"
          git add -A .viewev/baselines
          git diff --cached --quiet || git commit -m "chore: update visual baselines"
          git push
```

The push triggers the pull request workflow again. This time the proposed baselines match the
screenshots, so the run reports the visual changes as **changed** instead of failing, and the
reviewers see the old and new images in the pull request.

Make sure the token that pushes is allowed to trigger workflows (a push made with the default
`GITHUB_TOKEN` does not start new workflow runs; use a GitHub App token or a fine-grained
personal access token if you want the check to refresh automatically).

## Require review of baseline changes

`.github/CODEOWNERS`

```
/.viewev/baselines/ @your-org/design-system-maintainers
```

Turn on "Require review from Code Owners" for the target branch. Then a visual change can only
be merged after the owners approved the changed baseline images.

## Generating Linux baselines locally

On macOS or Windows you can produce the Linux baselines in the same container CI uses:

```bash
docker run --rm -v "$PWD":/work -w /work mcr.microsoft.com/playwright:v1.60.0-noble \
  npx viewev baseline update --all
```
