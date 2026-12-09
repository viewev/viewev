# Impact analysis

When comparing a pull request with a freshly captured target branch, Viewev selects scenarios
before taking screenshots. The Storybook analyzer traces static JavaScript, TypeScript and
stylesheet imports starting from each story's `importPath`. Changed component, style, image and
font dependencies select the stories that use them.

The analyzer is conservative. It selects all scenarios when a story source is unavailable, an
import cannot be resolved, the project uses a dynamic import pattern that cannot be followed, or
a changed source/configuration file cannot be mapped. This protects coverage when Viewev cannot
make a confident selection. `--filter` and `include`/`exclude` still apply after impact selection.

Package manifests, lockfiles, and Storybook or bundler configuration are treated as global inputs,
so changing one selects every scenario. For example, adding Viewev to `package.json` and `yarn.lock`
can make the initial setup PR run the full catalog. Component and story source changes are mapped
through imports and can select a smaller set on later PRs.

Markdown files (`.md`) and everything under `.github/` are treated as documentation: a change to
one that no story imports selects nothing, so editing the README, the CHANGELOG or a workflow does
not run the full catalog. A story that imports a Markdown file statically is still selected when
it changes, and a load the analyzer cannot follow (for example a `?raw` import) still selects
every scenario. MDX, JSON, images, fonts and anything inside a `.storybook` folder stay
conservative: a change to one that no story is known to import selects every scenario.

For provider-specific logic, a project can still supply an analyzer module. `viewev test --changed`
uses this extension for non-reference runs:

```js
// viewev.config.mjs
export default {
  provider: { type: 'storybook', staticDir: 'storybook-static' },
  impact: {
    module: './viewev-impact.mjs',
    baseRef: 'origin/main',
  },
};
```

The module's default export receives `changedFiles`, all discovered current-branch `scenarios`,
`repoRoot`, and `baseRef`. During a fresh-reference run, it also receives `baseScenarios` and
`baseRepoRoot` for the target branch. It returns either `{ mode: 'all', reason }` or
`{ mode: 'subset', scenarios: { [scenarioId]: ['reason'] } }`:

```js
// viewev-impact.mjs
export default ({ changedFiles, scenarios }) => {
  const changed = new Set(changedFiles);
  const selected = {};

  for (const scenario of scenarios) {
    const source = scenario.origin.source?.replace(/^\.\//, '');
    if (source !== undefined && changed.has(source)) {
      selected[scenario.id] = [`source changed: ${source}`];
    }
  }

  return { mode: 'subset', scenarios: selected };
};
```

Run `viewev test --changed` for legacy image-baseline comparisons; `--base <ref>` overrides
`impact.baseRef`. For fresh target-branch comparisons, configure `reference` and the same
`impact.module` is called with both scenario lists and repository roots. Changed files are measured
from the Git merge base and include committed, staged, working-tree, and non-ignored untracked
changes. The target ref must be available locally. If Git cannot determine the changes or the
analysis module fails or returns invalid data, Viewev runs every filtered scenario and records
why it fell back.

For Storybook projects using `reference`, no custom impact module is needed for common static
imports. The target and current Storybooks are both discovered, and the import graph on each side
is considered so story additions, removals and moved source files are handled. Other scenario
providers can supply their own mapping with `impact.module`. Dynamic branch comparison does not
read approved image baselines.
