# Running Viewev in GitHub Actions

Pull request runs compare the UI from the PR with a fresh build and capture from the target
branch. They do not download or update approved image baselines. Viewev creates a temporary Git
worktree for the target ref, runs the configured reference build commands there, and discards the
captured reference images after the run.

## Configure the reference build

`reference.build` contains commands that install and build the target branch's Storybook. They run
in order from the target checkout root. Use the same Node version, package manager and build
settings as the PR build. Each step may set `timeoutMs` (default 15 minutes, `900000`); a step that
runs longer is stopped together with everything it started, and the run fails with exit code `2`.

For Yarn 4:

```js
// viewev.config.mjs
export default {
  provider: { type: 'storybook', staticDir: 'packages/react/storybook-static' },
  reference: {
    baseRef: 'origin/main',
    build: [
      { command: 'corepack', args: ['yarn', 'install', '--immutable'] },
      { command: 'corepack', args: ['yarn', 'workspace', '@your-scope/react', 'storybook:build'] },
    ],
  },
};
```

For npm, use commands such as `{ command: 'npm', args: ['ci'] }` and
`{ command: 'npm', args: ['run', 'build-storybook'] }`. The command names and arguments are
project configuration; Viewev does not assume a package manager or workspace layout.

Run `viewev doctor` to check this setup without building anything. With `reference` configured it
also checks that:

- the target ref resolves to a commit (this fails the check in CI, where `CI` or `GITHUB_ACTIONS`
  is set, and is a warning elsewhere because the ref is often just not fetched yet), and warns
  when the repository is a shallow clone, so changed files cannot be found;
- every build command is found on `PATH` (commands given as a path inside the checkout, such as
  `./scripts/build.sh`, are not checked, because the build may create them);
- `provider.staticDir` is a relative path inside the repository. An absolute path would make the
  target checkout read this checkout's Storybook, so both sides would show the same UI and
  nothing could ever differ. `viewev test` refuses such a path before it starts the build.

## Pull request workflow

```yaml
name: Visual tests

on: pull_request

permissions:
  contents: read

jobs:
  visual:
    runs-on: ubuntu-latest
    container: mcr.microsoft.com/playwright:v1.60.0-noble
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0 # the target branch ref and merge base must be present

      - uses: actions/setup-node@v7
        with:
          node-version-file: .nvmrc
          cache: yarn

      # Install and build the pull request UI using the repository's normal commands.
      - run: corepack yarn install --immutable
      - run: corepack yarn workspace @your-scope/react storybook:build

      # GITHUB_BASE_REF selects the target branch automatically. Viewev builds that ref using
      # reference.build, then captures only affected stories on both refs when it can map them.
      - run: corepack yarn viewev test

      - uses: actions/upload-artifact@v7
        if: always()
        with:
          name: viewev-report
          path: .viewev/report
```

The container image tag must match the exact `playwright-core` version Viewev pins (`1.60.0`), so
it ships the Chromium build Viewev expects. Update the tag whenever you upgrade Viewev to a
release that changes that pin. Outside a container, install Chromium with
`yarn viewev install --with-deps` (or `npx viewev install --with-deps`).

The PR capture runs with read-only permissions and no secrets. The target branch's build commands
also run inside this job, so they must not need secrets. Use `pull_request`; do not combine
`pull_request_target` with a checkout or build of PR code.

The built-in Storybook analyzer follows static JavaScript, TypeScript and stylesheet imports from
each story. Other providers can define `impact.module`; in a fresh-reference run, that module
receives the changed files, both scenario lists, and both repository roots. Viewev runs all
scenarios when source mapping is incomplete or a changed file cannot be mapped. The HTML report
and GitHub job summary show the target ref, selected scenarios, regressions and
expected/actual/diff images. New and removed stories are listed separately.

## Intentional visual changes

A branch comparison fails (exit code `1`) for every pixel or size difference, every new story and
every removed story. There is deliberately no approval step in the CLI: a pull request that
changes the UI on purpose keeps a failing visual job, and the reviewer's approval of the pull
request on GitHub is the approval of its visual changes. The hosted report is what they review, so
read it before approving.

The recommended setup follows from that:

- Do not make the visual job a required status check. Branch protection should require the
  normal code review approval, and reviewers open the visual report (linked in the PR comment) as
  part of that review.
- If your policy requires a green check, use your own mechanism, for example skip the job or
  ignore its result when a reviewer applies a label such as `visual-approved`.

New and removed stories are configurable. Set `reference.failOnNew: false` to report new stories
without failing, and `reference.failOnRemoved: false` (or `baselines.failOnObsolete: false`, which
it follows when not set) to do the same for removed stories. The policy a run used is recorded in
`results.json`, and the exit code, the console summary and the GitHub summary all follow it.
Pixel and size differences and execution errors always fail.

A scenario that fails to capture is tried again `capture.retries` times (default `1`) before it
counts as failed. If a story still cannot be captured on the target branch, only that scenario is
reported as an error (exit code `2`, "the target-branch capture failed"); every other scenario is
still compared and the report is still written. The run stops early only when none of the target
branch's scenarios can be captured (more than one was tried), which points to a broken build,
browser or server rather than one story. Keep the target branch's Storybook healthy and use the
`viewev-skip` tag there for stories that cannot be captured.

The `viewev/report` commit status in the Pages example always reports `success` and carries the
summary in its description, so it does not block merging; the visual job itself is what fails.

## Host pull request reports on GitHub Pages

Viewev can publish a static report for each open pull request and remove it after the pull request
is merged or closed. Pages is configured in the consuming repository because each project owns its
report URLs and retention lifecycle.

1. Keep the visual test workflow on `pull_request` with read-only permissions. Upload
   `.viewev/report` as the `viewev-report` artifact.
2. Copy [the Pages workflow example](examples/github-pages.yml) into `.github/workflows/` in the
   consuming repository. Change `workflows: [Visual tests]` to match the visual workflow's `name`.
   It publishes reports to `pr/<number>/`, updates a sticky pull request comment and `viewev/report`
   commit status with a direct link to the hosted report, and removes both the directory and the
   report link when the pull request is merged or closed.
3. Merge the Pages workflow to the default branch, then run a PR visual test once. The publisher
   creates the `gh-pages` branch even before Pages hosting is enabled.
4. In **Settings → Pages → Build and deployment**, choose **Deploy from a branch**, then select
   `gh-pages` and `/ (root)`.
5. Define repository variables `VIEWEV_REPORT_REF` and, optionally, `VIEWEV_PAGES_URL`.
   `VIEWEV_REPORT_REF` is the Viewev tag or commit used as the trusted report renderer. Set it to a
   released tag or a full commit SHA. The renderer runs with `contents: write` and
   `pull-requests: write` permissions, so the workflow refuses to run when the variable is unset or
   names a moving branch such as `main`: it stops with an error before it downloads or runs
   anything. `VIEWEV_PAGES_URL` is the Pages site URL, without a trailing slash.

### Example Pages workflow

The complete workflow is kept in one place, [examples/github-pages.yml](examples/github-pages.yml),
so it cannot drift from a second copy here. Save it as `.github/workflows/viewev-pages.yml` on the
default branch. It has two jobs:

- `publish-report` runs after the visual workflow completes (`workflow_run`). It finds the pull
  request, stops unless `VIEWEV_REPORT_REF` is pinned, downloads the `viewev-report` artifact,
  builds the trusted renderer, renders the report into `pr/<number>/` on `gh-pages` (retrying the
  push when another run pushed first), updates the sticky pull request comment and sets the
  `viewev/report` commit status.
- `remove-report` runs when a pull request is closed (`pull_request_target`). It uses only the
  numeric pull request number, removes `pr/<number>/` from `gh-pages` and marks the comment as
  retired.

The publisher job needs `contents: write`, `pull-requests: write` and `statuses: write` for
`GITHUB_TOKEN` (and the cleanup job needs `contents: write` and `pull-requests: write`). Repository
or organization policy and branch protection must allow that token to update `gh-pages`. Note that
GitHub Pages sites for public repositories are publicly accessible; for private repositories, check
your GitHub plan's Pages visibility settings.

The publisher runs from the repository's default branch after the visual workflow completes. It
does not check out pull request code. It reads the artifact's `results.json`, validates it, copies
only referenced PNG files, renders fresh HTML with the trusted Viewev CLI, and posts the summary
and hosted URL back to the pull request. The workflow uses
`workflow_run` to gain narrowly scoped write access, so the Pages workflow must first be merged to
the default branch before it can publish reports for later pull request runs. It also writes
`.nojekyll` so GitHub serves the generated report files without processing PR supplied text as
Liquid templates. The separate `pull_request_target` cleanup job uses only the numeric PR number and
does not read PR code.
The first PR that adds the publisher cannot trigger it; GitHub loads `workflow_run` handlers from
the default branch, so use a later PR run to create the initial Pages branch.

### Keep the `gh-pages` branch small

Every report update is a Git commit that adds screenshots to `gh-pages`. Removing a pull
request's directory when it closes deletes the files from the branch's current tree but not from
its history, so the branch grows with every pull request and every push to one, and the publisher
fetches that history on each run. Pages sites also have a size limit.

To reclaim the space, replace the branch's history with a single commit that keeps the current
contents, so reports for open pull requests and every report link keep working:

```sh
git fetch origin gh-pages
tree=$(git rev-parse 'origin/gh-pages^{tree}')
commit=$(git commit-tree "$tree" -m 'Reset Viewev report history')
git push --force origin "$commit:refs/heads/gh-pages"
```

Things to know before running it, by hand or from a scheduled workflow of your own:

- It rewrites a branch that Pages serves. Nothing changes for visitors, but anyone with a local
  clone of `gh-pages` has to fetch it again. The branch must allow force pushes.
- Run it when no visual test run is publishing. A publisher that pushes during the reset retries by
  merging with the new branch, which brings the old history back for that run; running the reset
  again fixes it.
- GitHub removes the old, now unreachable objects from the repository on its own schedule, so the
  repository's size does not drop immediately.
- How often is up to you. Monthly is plenty for most repositories; do it sooner if clones of
  `gh-pages` get slow or reports are large.

For a local or custom deployment pipeline, render an artifact into another directory (and optionally
write a GitHub markdown summary with the hosted report URL) with:

```sh
viewev report \
  --from .viewev/report \
  --to site/pr/123 \
  --url https://example.github.io/repo/pr/123/ \
  --github-summary comment.md
```

The command validates the results file and copies only the screenshots referenced by it. Do not
publish the uploaded `index.html` directly from an untrusted pull request artifact.

To select a different target manually, pass `viewev test --compare-ref <ref>`. The ref must be
available in the checkout. You can run a full capture with `--filter` patterns, but impact
analysis otherwise selects the affected scenarios before screenshots are taken.
