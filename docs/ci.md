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

To select a different target manually, pass `viewev test --compare-ref <ref>`. The ref must be
available in the checkout. You can run a full capture with `--filter` patterns, but impact
analysis otherwise selects the affected scenarios before screenshots are taken.
