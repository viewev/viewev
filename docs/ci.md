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

      - uses: actions/upload-artifact@v4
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

A branch comparison fails (exit code `1`) for every pixel or size difference, every new story and,
unless `baselines.failOnObsolete` is `false`, every removed story. Viewev does not yet have a
built-in way to accept an intentional change, so a pull request that deliberately changes the UI
stays red until it is merged.

Until that exists, choose one of these in your own workflow:

- Keep the visual job but do not make it a required status check, and have reviewers read the
  hosted report before approving.
- Set `baselines.failOnObsolete: false` if removing stories should not fail the check. New
  stories always fail.
- Gate the job on a reviewer-applied label (for example skip the job, or ignore its result, when
  the label `visual-approved` is present).

A story that fails to capture on the target branch aborts the run with exit code `2` and blocks
every pull request until it is fixed, so keep the target branch's Storybook healthy and use the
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
   `VIEWEV_REPORT_REF` is the Viewev tag or commit used as the trusted report renderer. Always set
   it to a released tag or a full commit SHA. If it is unset, the workflow falls back to the
   moving `main` branch of `viewev/viewev` and runs whatever code is there with `contents: write`
   and `pull-requests: write` permissions. `VIEWEV_PAGES_URL` is the Pages site URL, without a
   trailing slash.

### Example Pages workflow

Save this as `.github/workflows/viewev-pages.yml` on the default branch (also available in
[examples/github-pages.yml](examples/github-pages.yml)):

```yaml
name: Viewev report Pages

on:
  workflow_run:
    workflows: [Visual tests]
    types: [completed]
  pull_request_target:
    types: [closed]

permissions:
  contents: read

concurrency:
  group: viewev-pages-${{ github.event.pull_request.number ||
    github.event.workflow_run.pull_requests[0].number || github.run_id }}
  cancel-in-progress: false

jobs:
  publish-report:
    if: github.event_name == 'workflow_run' && github.event.workflow_run.event ==
      'pull_request'
    runs-on: ubuntu-latest
    permissions:
      actions: read
      contents: write
      pull-requests: write
      statuses: write
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: true

      - name: Find the pull request
        id: pr
        uses: actions/github-script@v7
        with:
          script: |
            let pullRequest = context.payload.workflow_run.pull_requests?.[0];
            if (!pullRequest) {
              const associated = await github.rest.repos.listPullRequestsAssociatedWithCommit({
                owner: context.repo.owner,
                repo: context.repo.repo,
                commit_sha: context.payload.workflow_run.head_sha,
              });
              pullRequest = associated.data.find((item) => item.state === 'open');
            }
            if (!pullRequest) {
              core.notice('No open pull request is associated with this visual test run.');
              core.setOutput('number', '');
              return;
            }
            const current = await github.rest.pulls.get({
              owner: context.repo.owner,
              repo: context.repo.repo,
              pull_number: pullRequest.number,
            });
            const testedHead = context.payload.workflow_run.head_sha || pullRequest.head?.sha;
            if (current.data.state !== 'open' || (testedHead && testedHead !== current.data.head.sha)) {
              core.notice('This report belongs to a closed or superseded pull request revision.');
              core.setOutput('number', '');
              return;
            }
            core.setOutput('number', String(pullRequest.number));
            core.setOutput('head_sha', testedHead || current.data.head.sha);

      - name: Download the report artifact
        id: download
        if: steps.pr.outputs.number != ''
        continue-on-error: true
        uses: actions/download-artifact@v4
        with:
          name: viewev-report
          path: ${{ runner.temp }}/viewev-report
          repository: ${{ github.repository }}
          run-id: ${{ github.event.workflow_run.id }}
          github-token: ${{ secrets.GITHUB_TOKEN }}

      - name: Check out the trusted Viewev renderer
        if: steps.download.outcome == 'success'
        uses: actions/checkout@v4
        with:
          repository: viewev/viewev
          ref: ${{ vars.VIEWEV_REPORT_REF || 'main' }}
          path: .viewev-source
          persist-credentials: false

      - uses: actions/setup-node@v4
        if: steps.download.outcome == 'success'
        with:
          node-version: 22

      - name: Build the trusted report renderer
        if: steps.download.outcome == 'success'
        run: |
          npm ci
          npm run build
        working-directory: .viewev-source

      - name: Prepare the Pages worktree
        if: steps.download.outcome == 'success'
        env:
          PAGES_DIR: ${{ runner.temp }}/viewev-pages
        run: |
          git fetch origin +refs/heads/gh-pages:refs/remotes/origin/gh-pages || true
          if git show-ref --verify --quiet refs/remotes/origin/gh-pages; then
            git worktree add -b gh-pages "$PAGES_DIR" origin/gh-pages
          else
            git worktree add --detach "$PAGES_DIR" HEAD
            git -C "$PAGES_DIR" switch --orphan gh-pages
            git -C "$PAGES_DIR" rm -r -f . >/dev/null 2>&1 || true
            git -C "$PAGES_DIR" clean -fdx
          fi
          git -C "$PAGES_DIR" config user.name "github-actions[bot]"
          git -C "$PAGES_DIR" config user.email "41898282+github-actions[bot]@users.noreply.github.com"

      - name: Render and publish the report
        id: publish
        if: steps.download.outcome == 'success'
        env:
          PR_NUMBER: ${{ steps.pr.outputs.number }}
          PAGES_DIR: ${{ runner.temp }}/viewev-pages
          REPORT_DIR: ${{ runner.temp }}/viewev-report
          COMMENT_FILE: ${{ runner.temp }}/viewev-comment.md
          PAGES_BASE_URL: ${{ vars.VIEWEV_PAGES_URL || format('https://{0}.github.io/{1}',
            github.repository_owner, github.event.repository.name) }}
        run: |
          case "$PR_NUMBER" in ''|*[!0-9]*) echo "Invalid pull request number" >&2; exit 1 ;; esac
          test -f "$REPORT_DIR/results.json"
          PAGES_BASE_URL="${PAGES_BASE_URL%/}"
          REPORT_URL="$PAGES_BASE_URL/pr/$PR_NUMBER/"
          rm -rf -- "$PAGES_DIR/pr/$PR_NUMBER"
          node "$GITHUB_WORKSPACE/.viewev-source/dist/cli/bin.js" report \
            --from "$REPORT_DIR" \
            --to "$PAGES_DIR/pr/$PR_NUMBER" \
            --url "$REPORT_URL" \
            --github-summary "$COMMENT_FILE"
          touch "$PAGES_DIR/.nojekyll"
          git -C "$PAGES_DIR" add -f -- .nojekyll "pr/$PR_NUMBER"
          if ! git -C "$PAGES_DIR" diff --cached --quiet; then
            git -C "$PAGES_DIR" commit -m "Update Viewev report for PR #$PR_NUMBER"
            for attempt in 1 2 3 4 5; do
              if git -C "$PAGES_DIR" push origin HEAD:gh-pages; then
                break
              fi
              if [ "$attempt" -eq 5 ]; then exit 1; fi
              git fetch origin +refs/heads/gh-pages:refs/remotes/origin/gh-pages
              git -C "$PAGES_DIR" merge --no-edit --allow-unrelated-histories origin/gh-pages
            done
          fi
          cat "$COMMENT_FILE" >> "$GITHUB_STEP_SUMMARY"
          echo "report_url=$REPORT_URL" >> "$GITHUB_OUTPUT"

      - name: Comment on pull request
        if: steps.publish.outcome == 'success'
        uses: actions/github-script@v7
        env:
          COMMENT_FILE: ${{ runner.temp }}/viewev-comment.md
          PR_NUMBER: ${{ steps.pr.outputs.number }}
        with:
          script: |
            const fs = require('node:fs');
            const marker = '<!-- viewev-report-comment -->';
            const summary = fs.readFileSync(process.env.COMMENT_FILE, 'utf8');
            const body = `${marker}\n${summary}`;
            const issueNumber = Number(process.env.PR_NUMBER);
            const comments = await github.paginate(github.rest.issues.listComments, {
              owner: context.repo.owner,
              repo: context.repo.repo,
              issue_number: issueNumber,
              per_page: 100,
            });
            const existing = comments.find(
              (comment) =>
                comment.user?.login === 'github-actions[bot]' &&
                comment.body?.includes(marker),
            );
            if (existing) {
              await github.rest.issues.updateComment({
                owner: context.repo.owner,
                repo: context.repo.repo,
                comment_id: existing.id,
                body,
              });
            } else {
              await github.rest.issues.createComment({
                owner: context.repo.owner,
                repo: context.repo.repo,
                issue_number: issueNumber,
                body,
              });
            }

      - name: Set commit status
        if: steps.publish.outcome == 'success'
        uses: actions/github-script@v7
        env:
          REPORT_DIR: ${{ runner.temp }}/viewev-report
          REPORT_URL: ${{ steps.publish.outputs.report_url }}
          HEAD_SHA: ${{ steps.pr.outputs.head_sha }}
        with:
          script: |
            const fs = require('node:fs');
            const path = require('node:path');
            const results = JSON.parse(
              fs.readFileSync(path.join(process.env.REPORT_DIR, 'results.json'), 'utf8'),
            );
            const { summary } = results;
            const parts = [];
            if (summary.regressions > 0) {
              parts.push(`${summary.regressions} regression${summary.regressions === 1 ? '' : 's'}`);
            }
            if (summary.errors > 0) {
              parts.push(`${summary.errors} error${summary.errors === 1 ? '' : 's'}`);
            }
            if (summary.missingBaselines > 0) {
              parts.push(`${summary.missingBaselines} new`);
            }
            if (summary.obsolete > 0) {
              parts.push(`${summary.obsolete} removed`);
            }
            let description;
            if (parts.length > 0) {
              description = `${parts.join(', ')} — open report`;
            } else if (summary.changed > 0) {
              description = `${summary.changed} visual change${summary.changed === 1 ? '' : 's'} need review`;
            } else {
              description = `No visual changes (${summary.total} scenarios)`;
            }
            await github.rest.repos.createCommitStatus({
              owner: context.repo.owner,
              repo: context.repo.repo,
              sha: process.env.HEAD_SHA,
              state: 'success',
              context: 'viewev/report',
              description: description.slice(0, 140),
              target_url: process.env.REPORT_URL,
            });

  remove-report:
    if: github.event_name == 'pull_request_target'
    runs-on: ubuntu-latest
    permissions:
      contents: write
      pull-requests: write
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: true

      - name: Remove the closed pull request report
        env:
          PR_NUMBER: ${{ github.event.pull_request.number }}
          PAGES_DIR: ${{ runner.temp }}/viewev-pages
        run: |
          case "$PR_NUMBER" in ''|*[!0-9]*) echo "Invalid pull request number" >&2; exit 1 ;; esac
          if ! git ls-remote --exit-code --heads origin gh-pages >/dev/null 2>&1; then
            echo "No Pages report branch exists yet."
            exit 0
          fi
          git fetch origin +refs/heads/gh-pages:refs/remotes/origin/gh-pages
          git worktree add -b gh-pages "$PAGES_DIR" origin/gh-pages
          git -C "$PAGES_DIR" config user.name "github-actions[bot]"
          git -C "$PAGES_DIR" config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          if [ ! -d "$PAGES_DIR/pr/$PR_NUMBER" ]; then
            echo "No report directory exists for PR #$PR_NUMBER."
            exit 0
          fi
          rm -rf -- "$PAGES_DIR/pr/$PR_NUMBER"
          git -C "$PAGES_DIR" add -A -- "pr/$PR_NUMBER"
          if ! git -C "$PAGES_DIR" diff --cached --quiet; then
            git -C "$PAGES_DIR" commit -m "Remove Viewev report for PR #$PR_NUMBER"
            for attempt in 1 2 3 4 5; do
              if git -C "$PAGES_DIR" push origin HEAD:gh-pages; then
                break
              fi
              if [ "$attempt" -eq 5 ]; then exit 1; fi
              git fetch origin +refs/heads/gh-pages:refs/remotes/origin/gh-pages
              git -C "$PAGES_DIR" merge --no-edit origin/gh-pages
            done
          fi

      - name: Update pull request comment
        continue-on-error: true
        uses: actions/github-script@v7
        env:
          PR_NUMBER: ${{ github.event.pull_request.number }}
        with:
          script: |
            const marker = '<!-- viewev-report-comment -->';
            const issueNumber = Number(process.env.PR_NUMBER);
            const comments = await github.paginate(github.rest.issues.listComments, {
              owner: context.repo.owner,
              repo: context.repo.repo,
              issue_number: issueNumber,
              per_page: 100,
            });
            const existing = comments.find(
              (comment) =>
                comment.user?.login === 'github-actions[bot]' &&
                comment.body?.includes(marker),
            );
            if (!existing) return;
            const retiredNote = '_Hosted report removed when this pull request closed._';
            const updatedBody = existing.body
              .replace(/\*\*\[Open visual report\]\([^)]+\)\*\*\n?/, `${retiredNote}\n`)
              .replace(
                /\[Open the visual report\]\([^)]+\) for expected, actual and difference images\./,
                retiredNote,
              );
            if (updatedBody !== existing.body) {
              await github.rest.issues.updateComment({
                owner: context.repo.owner,
                repo: context.repo.repo,
                comment_id: existing.id,
                body: updatedBody,
              });
            }
```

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
