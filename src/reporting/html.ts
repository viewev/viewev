import type { ResultsFile } from './results-json.js';

type ScenarioEntry = ResultsFile['scenarios'][number];

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const e = escapeHtml;

const STATUS_ORDER = ['error', 'regression', 'changed', 'missing-baseline', 'passed'] as const;

const STATUS_LABELS: Record<ScenarioEntry['outcome']['status'], string> = {
  error: 'Error',
  regression: 'Regression',
  changed: 'Changed in this PR',
  'missing-baseline': 'No baseline',
  passed: 'Passed',
};

function percent(ratio: number): string {
  const value = ratio * 100;
  return value > 0 && value < 0.01 ? '<0.01%' : `${value.toFixed(2)}%`;
}

function figure(label: string, source: string | undefined, id: string): string {
  if (source === undefined) return '';
  return (
    `<figure><figcaption>${e(label)}</figcaption>` +
    `<a href="${e(source)}" target="_blank" rel="noopener">` +
    `<img src="${e(source)}" loading="lazy" alt="${e(`${label} screenshot of ${id}`)}"></a></figure>`
  );
}

function blink(expected: string | undefined, actual: string | undefined, id: string): string {
  if (expected === undefined || actual === undefined) return '';
  return (
    '<div class="blink" data-state="expected">' +
    '<button type="button" class="blink-toggle">Switch expected / actual</button> ' +
    '<span class="blink-label muted">showing expected</span>' +
    `<div class="blink-stack"><img class="b-expected" src="${e(expected)}" loading="lazy" alt="Expected screenshot of ${e(id)}">` +
    `<img class="b-actual" src="${e(actual)}" loading="lazy" alt="Actual screenshot of ${e(id)}"></div></div>`
  );
}

function details(scenario: ScenarioEntry): string {
  const rows: Array<[string, string]> = [
    ['Viewport', `${scenario.viewport.width}x${scenario.viewport.height}`],
    ['Source', `${scenario.origin.provider}: ${scenario.origin.ref}`],
    ['Duration', `${scenario.durationMs} ms`],
  ];
  if (scenario.variant !== undefined) {
    rows.push([
      'Variant',
      Object.entries(scenario.variant)
        .map(([k, v]) => `${k}=${v}`)
        .join(', '),
    ]);
  }
  if (scenario.clipped === true) {
    rows.push(['Note', 'The page is larger than the viewport, so only part of it is captured.']);
  }
  return (
    '<table class="meta">' +
    rows.map(([name, value]) => `<tr><th>${e(name)}</th><td>${e(value)}</td></tr>`).join('') +
    '</table>'
  );
}

function summaryText(scenario: ScenarioEntry, hasReference: boolean): string {
  const { outcome } = scenario;
  switch (outcome.status) {
    case 'passed':
      return `${percent(outcome.stats.diffRatio)} different`;
    case 'regression':
      return outcome.cause === 'dimensions'
        ? `size changed ${outcome.expected.width}x${outcome.expected.height} → ${outcome.actual.width}x${outcome.actual.height}`
        : `${percent(outcome.stats.diffRatio)} different (${outcome.stats.diffPixels} of ${outcome.stats.totalPixels} px)`;
    case 'missing-baseline':
      return hasReference
        ? 'no matching scenario on the target branch'
        : 'no approved baseline yet';
    case 'changed':
      if (outcome.change === 'added') return 'new baseline proposed by this change';
      return outcome.cause === 'dimensions'
        ? `baseline update proposed: size ${outcome.expected.width}x${outcome.expected.height} → ${outcome.actual.width}x${outcome.actual.height}`
        : `baseline update proposed: ${percent(outcome.stats.diffRatio)} different from the approved baseline`;
    case 'error':
      return `[${outcome.error.phase}] ${outcome.error.message}`;
  }
}

function body(scenario: ScenarioEntry, hasReference: boolean): string {
  const { outcome, id } = scenario;
  switch (outcome.status) {
    case 'passed':
      return '';
    case 'error':
      return `<p class="error-text">${e(outcome.error.message)}</p>`;
    case 'missing-baseline':
      return `<div class="images">${figure(hasReference ? 'Current UI' : 'Actual', outcome.artifacts.actual, id)}</div>`;
    case 'changed': {
      const { expected, actual, diff } = outcome.artifacts;
      return (
        `<p class="muted">The approved baseline differs, but this change proposes a matching one. ` +
        `Review the baseline images in the pull request.</p>` +
        `<div class="images">${figure('Approved', expected, id)}${figure('New', actual, id)}` +
        `${figure('Difference', diff, id)}</div>${blink(expected, actual, id)}`
      );
    }
    case 'regression': {
      const { expected, actual, diff } = outcome.artifacts;
      return (
        `<div class="images">${figure('Expected', expected, id)}${figure('Actual', actual, id)}` +
        `${figure('Difference', diff, id)}</div>${blink(expected, actual, id)}`
      );
    }
  }
}

function scenarioHtml(scenario: ScenarioEntry, hasReference: boolean): string {
  const { status } = scenario.outcome;
  const statusLabel =
    status === 'missing-baseline' && hasReference ? 'New scenario' : STATUS_LABELS[status];
  const label = `<span class="badge ${status}">${statusLabel}</span>`;
  const title =
    `${label} <span class="id">${e(scenario.id)}</span> ` +
    `<span class="muted">${e(scenario.name)}</span> <span class="muted">— ${e(summaryText(scenario, hasReference))}</span>`;

  if (status === 'passed') {
    return `<div class="scenario row" data-status="${status}">${title}</div>`;
  }
  return (
    `<details class="scenario" data-status="${status}" open><summary>${title}</summary>` +
    `${body(scenario, hasReference)}${details(scenario)}</details>`
  );
}

const STYLE = `
:root{color-scheme:light dark;--bg:#fff;--fg:#161616;--muted:#6f6f6f;--line:#d0d0d0;--card:#f4f4f4;
--ok:#198038;--bad:#da1e28;--warn:#b28600;--info:#0f62fe}
@media (prefers-color-scheme:dark){:root{--bg:#161616;--fg:#f4f4f4;--muted:#a8a8a8;--line:#393939;--card:#262626;
--ok:#42be65;--bad:#fa4d56;--warn:#f1c21b;--info:#78a9ff}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
header,main,footer{max-width:1200px;margin:0 auto;padding:16px 24px}
h1{margin:0 0 4px;font-size:22px}h2{font-size:16px;margin:24px 0 8px}
.muted{color:var(--muted)}.id{font-family:ui-monospace,Menlo,Consolas,monospace;font-weight:600}
.counts{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}
.counts button{border:1px solid var(--line);background:var(--card);color:var(--fg);border-radius:6px;padding:6px 12px;cursor:pointer;font:inherit}
.counts button[aria-pressed=true]{border-color:var(--info);outline:1px solid var(--info)}
.badge{display:inline-block;border-radius:4px;padding:0 8px;font-size:12px;font-weight:600;color:#fff}
.badge.passed{background:var(--ok)}.badge.changed{background:var(--info)}.badge.regression,.badge.error{background:var(--bad)}.badge.missing-baseline{background:var(--warn);color:#161616}
.scenario{border:1px solid var(--line);border-radius:6px;margin:8px 0;background:var(--card)}
.scenario.row{padding:6px 12px}details.scenario>summary{padding:8px 12px;cursor:pointer}
details.scenario>*:not(summary){margin:8px 12px 12px}
.images{display:flex;gap:12px;flex-wrap:wrap}figure{margin:0;flex:1 1 280px;min-width:0}
figcaption{font-weight:600;margin-bottom:4px}img{max-width:100%;height:auto;border:1px solid var(--line);background:#fff}
.blink{margin-top:12px}.blink-stack{margin-top:6px}.blink[data-state=expected] .b-actual,.blink[data-state=actual] .b-expected{display:none}
.meta{border-collapse:collapse}.meta th{text-align:left;padding:2px 16px 2px 0;color:var(--muted);font-weight:500}
.error-text{color:var(--bad);font-family:ui-monospace,Menlo,Consolas,monospace}
.warnings{border-left:4px solid var(--warn);padding:4px 12px;background:var(--card)}
.notice{border-left:4px solid var(--info);padding:6px 12px;margin:12px 0;background:var(--card)}
ul.plain{padding-left:20px}
`;

const FILTERS = ['all', ...STATUS_ORDER] as const;

function filterRules(): string {
  return FILTERS.filter((f) => f !== 'all')
    .map((f) => `main[data-filter="${f}"] .scenario:not([data-status="${f}"]){display:none}`)
    .join('\n');
}

const SCRIPT = `
document.addEventListener('click', function (event) {
  var target = event.target;
  if (!(target instanceof Element)) return;
  var filter = target.closest('[data-set-filter]');
  if (filter) {
    document.querySelector('main').setAttribute('data-filter', filter.getAttribute('data-set-filter'));
    document.querySelectorAll('[data-set-filter]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(button === filter));
    });
    return;
  }
  var toggle = target.closest('.blink-toggle');
  if (toggle) {
    var blink = toggle.closest('.blink');
    var next = blink.getAttribute('data-state') === 'expected' ? 'actual' : 'expected';
    blink.setAttribute('data-state', next);
    blink.querySelector('.blink-label').textContent = 'showing ' + next;
  }
});
`;

/** Renders the whole report as one self-contained HTML document (no external requests). */
export function renderReportHtml(file: ResultsFile): string {
  const { summary } = file;
  const counts: Record<(typeof FILTERS)[number], number> = {
    all: summary.total,
    error: summary.errors,
    regression: summary.regressions,
    changed: summary.changed,
    'missing-baseline': summary.missingBaselines,
    passed: summary.passed,
  };
  const filterLabels: Record<(typeof FILTERS)[number], string> = {
    all: 'All',
    ...STATUS_LABELS,
    'missing-baseline': file.reference !== undefined ? 'New scenario' : 'No baseline',
  };
  const buttons = FILTERS.map(
    (f) =>
      `<button type="button" data-set-filter="${f}" aria-pressed="${f === 'all'}">` +
      `${filterLabels[f]} (${counts[f]})</button>`,
  ).join('');

  const sorted = [...file.scenarios].sort(
    (a, b) =>
      STATUS_ORDER.indexOf(a.outcome.status) - STATUS_ORDER.indexOf(b.outcome.status) ||
      a.id.localeCompare(b.id),
  );

  const environment =
    file.environment === undefined
      ? ''
      : `Chromium ${e(file.environment.browser.version)} on ${e(file.environment.os.platform)}/` +
        `${e(file.environment.os.arch)} (${e(file.environment.automation.name)} ` +
        `${e(file.environment.automation.version)})`;

  const selection = file.selection;
  const selectionHtml =
    selection === undefined
      ? ''
      : selection.mode === 'all'
        ? `<div class="notice">Impact analysis: every scenario ran. ${e(selection.reason ?? '')}</div>`
        : `<div class="notice">Selective run: ${selection.selected} of ${selection.total} scenarios were selected` +
          `${selection.baseRef !== undefined ? ` for the changes since ${e(selection.baseRef)}` : ''}` +
          ` (${selection.changedFileCount ?? 0} changed files). Scenarios that were not selected were ` +
          'not tested, so this report is not full visual coverage.</div>';

  const warnings =
    file.warnings.length > 0
      ? `<h2>Warnings</h2><div class="warnings">${file.warnings.map((w) => `<p>${e(w)}</p>`).join('')}</div>`
      : '';

  const removed = file.removed ?? [];
  const removedHtml =
    removed.length > 0
      ? `<h2>Baselines removed by this change (${removed.length})</h2>` +
        '<p class="muted">Their scenarios no longer exist and this change deletes the baselines too.</p>' +
        `<ul class="plain">${removed.map((id) => `<li class="id">${e(id)}</li>`).join('')}</ul>`
      : '';

  const obsolete =
    file.obsolete.length > 0
      ? `<h2>${file.reference !== undefined ? 'Scenarios removed since reference' : 'Obsolete baselines'} (${file.obsolete.length})</h2>` +
        (file.reference !== undefined
          ? `<p class="muted">These scenarios exist on ${e(file.reference.ref)} but not in the current UI.</p>`
          : '<p class="muted">These baselines have no matching scenario. Remove them with <code>viewev baseline prune --yes</code>.</p>') +
        `<ul class="plain">${file.obsolete.map((id) => `<li class="id">${e(id)}</li>`).join('')}</ul>`
      : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Viewev report</title>
<style>${STYLE}${filterRules()}</style>
</head>
<body>
<header>
<h1>Viewev report</h1>
<div class="muted"><time datetime="${e(file.startedAt)}">${e(file.startedAt)}</time> · ${file.durationMs} ms</div>
<div class="muted">${environment}</div>
${file.reference !== undefined ? `<div class="muted">Reference UI: ${e(file.reference.ref)} (${e(file.reference.commit.slice(0, 12))})</div>` : ''}
${selectionHtml}
<div class="counts">${buttons}</div>
</header>
<main data-filter="all">
${warnings}
<h2>Scenarios</h2>
${sorted.length > 0 ? sorted.map((scenario) => scenarioHtml(scenario, file.reference !== undefined)).join('\n') : '<p class="muted">No scenarios were run.</p>'}
${obsolete}
${removedHtml}
</main>
<footer class="muted">${file.reference !== undefined ? `Generated by Viewev. Expected images are fresh captures from ${e(file.reference.ref)} (${e(file.reference.commit.slice(0, 12))}).` : 'Generated by Viewev. Approve intended changes with <code>viewev baseline update</code> and review the changed images in Git.'}</footer>
<script>${SCRIPT}</script>
</body>
</html>
`;
}
