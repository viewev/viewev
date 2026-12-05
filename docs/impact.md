# Optional impact analysis

`viewev test --changed` can run only the scenarios affected by changed files. Viewev does not
assume how source files relate to stories; each project supplies a small analysis module.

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

The module's default export receives `changedFiles`, all discovered `scenarios`, `repoRoot`, and
`baseRef`. It returns either `{ mode: 'all', reason }` or
`{ mode: 'impact', scenarios: { [scenarioId]: ['reason'] } }`:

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

  return { mode: 'impact', scenarios: selected };
};
```

Run `viewev test --changed`; `--base <ref>` overrides `impact.baseRef`. Changed files are measured
from the Git merge base and include committed, staged, working-tree, and non-ignored untracked
changes. The target ref must be available locally. If Git cannot determine the changes or the
analysis module fails or returns invalid data, Viewev runs every filtered scenario and records
why it fell back. This favors a slower run over missing a possible regression.

Impact analysis only selects scenarios. It does not select approved baselines: baseline lookup
uses the target branch configured by `baselines.baseRef`, `--base-ref`, or the GitHub Actions pull
request environment.
