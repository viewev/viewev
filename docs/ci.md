# Running Viewev in GitHub Actions

Pull request runs compare the UI from the PR with a fresh build and capture from the target
branch. They do not download or update approved image baselines. Viewev creates a temporary Git
worktree for the target ref, runs the configured reference build commands there, and discards the
captured reference images after the run.

## Configure the reference build

`reference.build` contains commands that install and build the target branch's Storybook. They run
in order from the target checkout root. Use the same Node version, package manager and build
settings as the PR build.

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
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0 # the target branch ref and merge base must be present

      - uses: actions/setup-node@v4
        with:
          node-version-file: .nvmrc
          cache: yarn

      # Install and build the pull request UI using the repository's normal commands.
      - run: corepack yarn install --immutable
      - run: corepack yarn workspace @your-scope/react storybook:build

      # GITHUB_BASE_REF selects the target branch automatically. Viewev builds that ref using
      # reference.build, then captures only affected stories on both refs when it can map them.
      - run: corepack yarn viewev test

      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: viewev-report
          path: .viewev/report
```

The PR capture runs with read-only permissions and no secrets. The target branch's build commands
also run inside this job, so they must not need secrets. Use `pull_request`; do not combine
`pull_request_target` with a checkout or build of PR code.

The built-in Storybook analyzer follows static JavaScript, TypeScript and stylesheet imports from
each story. Other providers can define `impact.module`; in a fresh-reference run, that module
receives the changed files, both scenario lists, and both repository roots. Viewev runs all
scenarios when source mapping is incomplete or a changed file cannot be mapped. The HTML report
and GitHub job summary show the target ref, selected scenarios, regressions and
expected/actual/diff images. New and removed stories are listed separately.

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
5. Optionally define repository variables `VIEWEV_REPORT_REF` (a Viewev tag or commit to use as the
   trusted report renderer) and `VIEWEV_PAGES_URL` (the Pages site URL, without a trailing slash).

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
