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
type Status = (typeof STATUS_ORDER)[number];
const FILTERS = ['all', ...STATUS_ORDER] as const;
type Filter = (typeof FILTERS)[number];

const STATUS_LABELS: Record<Status, string> = {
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

function safeImagePath(source: string | undefined): string | undefined {
  if (source === undefined || source.startsWith('/') || source.includes('\\')) return undefined;
  if (!/^artifacts\/[A-Za-z0-9._@/-]+\.png$/.test(source)) return undefined;
  if (source.split('/').some((segment) => segment === '.' || segment === '..')) return undefined;
  return source;
}

function imagePanel(label: string, source: string | undefined, id: string): string {
  const image = safeImagePath(source);
  if (image === undefined) return '';
  const alt = `${label} screenshot of ${id}`;
  return (
    `<figure class="image-panel"><figcaption>${e(label)}</figcaption>` +
    `<a class="image-link" href="${e(image)}" target="_blank" rel="noopener">` +
    `<img src="${e(image)}" loading="lazy" alt="${e(alt)}"></a></figure>`
  );
}

function details(scenario: ScenarioEntry): string {
  const rows: Array<[string, string]> = [
    ['Viewport', `${scenario.viewport.width} × ${scenario.viewport.height}`],
    ['Source', `${scenario.origin.provider}: ${scenario.origin.ref}`],
    ['Duration', `${scenario.durationMs} ms`],
  ];
  if (scenario.variant !== undefined) {
    rows.push([
      'Variant',
      Object.entries(scenario.variant)
        .map(([key, value]) => `${key}=${value}`)
        .join(', '),
    ]);
  }
  if (scenario.clipped === true) {
    rows.push([
      'Capture note',
      'The page exceeds the viewport, so this image shows only the visible area.',
    ]);
  }
  return (
    '<details class="scenario-meta"><summary>Scenario details</summary>' +
    '<table>' +
    rows.map(([name, value]) => `<tr><th>${e(name)}</th><td>${e(value)}</td></tr>`).join('') +
    '</table></details>'
  );
}

function summaryText(scenario: ScenarioEntry, hasReference: boolean): string {
  const { outcome } = scenario;
  switch (outcome.status) {
    case 'passed':
      return `${percent(outcome.stats.diffRatio)} different`;
    case 'regression':
      return outcome.cause === 'dimensions'
        ? `Size changed from ${outcome.expected.width} × ${outcome.expected.height} to ${outcome.actual.width} × ${outcome.actual.height}`
        : `${percent(outcome.stats.diffRatio)} different · ${outcome.stats.diffPixels.toLocaleString('en-US')} pixels`;
    case 'missing-baseline':
      return hasReference
        ? 'No matching scenario on the target branch'
        : 'No approved baseline yet';
    case 'changed':
      if (outcome.change === 'added') return 'New baseline proposed by this change';
      return outcome.cause === 'dimensions'
        ? `Baseline update proposed: size ${outcome.expected.width} × ${outcome.expected.height} to ${outcome.actual.width} × ${outcome.actual.height}`
        : `Baseline update proposed: ${percent(outcome.stats.diffRatio)} different from the approved baseline`;
    case 'error':
      return `[${outcome.error.phase}] ${outcome.error.message}`;
  }
}

function statusLabel(status: Status, hasReference: boolean): string {
  if (status === 'missing-baseline' && hasReference) return 'New scenario';
  return STATUS_LABELS[status];
}

function comparison(scenario: ScenarioEntry, hasReference: boolean): string {
  const { outcome, id } = scenario;
  const artifacts = 'artifacts' in outcome ? outcome.artifacts : undefined;
  const expected = artifacts?.expected;
  const actual = artifacts?.actual;
  const diff = artifacts?.diff;

  if (outcome.status === 'error') {
    return `<div class="empty-state error-state"><strong>Capture error</strong><p>${e(outcome.error.message)}</p></div>`;
  }
  if (outcome.status === 'passed') {
    return '<div class="empty-state pass-state"><strong>Looks the same</strong><p>The current capture is within the configured difference threshold.</p></div>';
  }

  const hasPair = safeImagePath(expected) !== undefined && safeImagePath(actual) !== undefined;
  const buttons =
    hasPair && safeImagePath(diff) !== undefined
      ? '<div class="compare-tools" role="group" aria-label="Comparison view">' +
        '<button type="button" data-view="side-by-side" aria-pressed="true">Side by side</button>' +
        '<button type="button" data-view="difference" aria-pressed="false">Difference</button>' +
        '<button type="button" data-view="blink" aria-pressed="false">Blink</button></div>'
      : '';

  if (hasPair) {
    return (
      `${buttons}<div class="comparison" data-view="side-by-side">` +
      `<div class="compare-pair">${imagePanel(hasReference ? 'Base branch' : 'Expected', expected, id)}` +
      `${imagePanel('Pull request', actual, id)}</div>` +
      (safeImagePath(diff) !== undefined
        ? `<div class="difference-view">${imagePanel('Difference', diff, id)}</div>`
        : '') +
      `<div class="blink-view">${imagePanel(hasReference ? 'Base branch' : 'Expected', expected, id)}` +
      `${imagePanel('Pull request', actual, id)}</div></div>`
    );
  }

  const label =
    outcome.status === 'missing-baseline' && hasReference
      ? 'Pull request capture'
      : 'Current capture';
  return `<div class="compare-pair single-image">${imagePanel(label, actual, id)}</div>`;
}

function scenarioView(scenario: ScenarioEntry, hasReference: boolean, selected: boolean): string {
  const status = scenario.outcome.status;
  return (
    `<article class="scenario-view" data-status="${status}" data-scenario="${e(scenario.id)}"` +
    `${selected ? '' : ' hidden'}>` +
    `<div class="scenario-heading"><div><span class="badge ${status}">${e(statusLabel(status, hasReference))}</span>` +
    `<h2>${e(scenario.name)}</h2><code>${e(scenario.id)}</code></div>` +
    `<p class="scenario-summary">${e(summaryText(scenario, hasReference))}</p></div>` +
    comparison(scenario, hasReference) +
    details(scenario) +
    '</article>'
  );
}

function filterRules(): string {
  return FILTERS.filter((filter) => filter !== 'all')
    .map(
      (filter) =>
        `.report[data-filter="${filter}"] .scenario-link:not([data-status="${filter}"]){display:none}`,
    )
    .join('\n');
}

const STYLE = `
:root{color-scheme:light dark;--bg:#f4f4f4;--surface:#fff;--fg:#161616;--muted:#6f6f6f;--line:#d0d0d0;--soft:#e8e8e8;--ok:#198038;--bad:#da1e28;--warn:#b28600;--info:#0f62fe;--focus:#0f62fe}
@media(prefers-color-scheme:dark){:root{--bg:#161616;--surface:#262626;--fg:#f4f4f4;--muted:#a8a8a8;--line:#525252;--soft:#393939;--ok:#42be65;--bad:#fa4d56;--warn:#f1c21b;--info:#78a9ff;--focus:#78a9ff}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}button,input{font:inherit;color:inherit}button{cursor:pointer}button:focus-visible,input:focus-visible,a:focus-visible,summary:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.topbar{position:sticky;top:0;z-index:5;display:flex;align-items:center;justify-content:space-between;gap:24px;padding:12px 20px;background:var(--surface);border-bottom:1px solid var(--line);box-shadow:0 2px 8px #0000000d}.brand h1{margin:0;font-size:18px;line-height:1.25}.run-meta{color:var(--muted);font-size:12px}.topbar-actions{display:flex;align-items:center;justify-content:flex-end;gap:12px}.summary-counts{display:flex;gap:6px;flex-wrap:wrap}.count{padding:4px 9px;border:1px solid var(--line);border-radius:999px;background:var(--bg);font-size:12px;white-space:nowrap}.count strong{font-variant-numeric:tabular-nums}.count.regression,.count.error{border-color:color-mix(in srgb,var(--bad) 45%,var(--line))}.count.changed{border-color:color-mix(in srgb,var(--info) 45%,var(--line))}
.report{display:grid;grid-template-columns:260px minmax(0,1fr);min-height:calc(100vh - 62px)}.report[data-layout=wide]{grid-template-columns:minmax(0,1fr)}.report[data-layout=wide] .sidebar{display:none}.sidebar{position:sticky;top:62px;align-self:start;height:calc(100vh - 62px);overflow:auto;background:var(--surface);border-right:1px solid var(--line);padding:14px}.sidebar-top{position:sticky;top:-14px;z-index:2;margin:-14px -14px 10px;padding:14px;background:var(--surface);border-bottom:1px solid var(--line)}.search{width:100%;padding:9px 10px;border:1px solid var(--line);border-radius:6px;background:var(--bg)}.filters{display:flex;gap:5px;flex-wrap:wrap;margin-top:9px}.filters button,.compare-tools button,.nav-arrows button,.layout-toggle{border:1px solid var(--line);border-radius:5px;background:var(--surface);padding:6px 10px;font-size:12px}.filters button[aria-pressed=true],.compare-tools button[aria-pressed=true]{border-color:var(--info);box-shadow:inset 0 0 0 1px var(--info)}.layout-toggle:hover{background:var(--bg)}.scenario-list{display:grid;gap:3px}.scenario-link{display:grid;grid-template-columns:9px minmax(0,1fr);align-items:start;gap:9px;width:100%;text-align:left;border:0;border-radius:5px;background:transparent;padding:9px 7px}.scenario-link:hover,.scenario-link[aria-current=true]{background:var(--bg)}.scenario-link[aria-current=true]{box-shadow:inset 3px 0 var(--info)}.scenario-link .link-copy{min-width:0}.link-name{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}.link-id{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted);font:11px ui-monospace,SFMono-Regular,Menlo,monospace}.dot{width:8px;height:8px;margin-top:5px;border-radius:50%;background:var(--ok)}.dot.regression,.dot.error{background:var(--bad)}.dot.changed{background:var(--info)}.dot.missing-baseline{background:var(--warn)}.empty-list{padding:20px 8px;color:var(--muted);text-align:center}
.workspace{min-width:0;padding:12px clamp(8px,1.2vw,20px) 60px}.context{display:flex;gap:14px;flex-wrap:wrap;margin-bottom:12px;color:var(--muted);font-size:12px}.notice,.warnings{width:100%;padding:9px 12px;border-left:3px solid var(--info);background:var(--surface)}.warnings{border-color:var(--warn)}.notice p,.warnings p{margin:3px 0}.scenario-view{max-width:none;margin:0 auto}.scenario-view[hidden]{display:none}.scenario-heading{display:flex;align-items:end;justify-content:space-between;gap:20px;margin:8px 0 14px}.scenario-heading h2{margin:7px 0 0;font-size:22px;line-height:1.2;overflow-wrap:anywhere}.scenario-heading code{color:var(--muted);font-size:12px}.scenario-summary{margin:0;color:var(--muted);text-align:right}.badge{display:inline-flex;align-items:center;border-radius:4px;padding:3px 8px;color:#fff;background:var(--bad);font-size:11px;font-weight:700;letter-spacing:.02em}.badge.passed{background:var(--ok)}.badge.changed{background:var(--info)}.badge.missing-baseline{background:var(--warn);color:#161616}
.compare-tools{display:flex;justify-content:flex-end;gap:6px;margin-bottom:8px}.compare-pair{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}.image-panel{min-width:0;margin:0;padding:5px;border:1px solid var(--line);border-radius:7px;background:var(--surface)}.image-panel figcaption{padding:2px 2px 7px;font-size:12px;font-weight:700}.image-link{display:flex;align-items:center;justify-content:center;min-height:220px;max-height:min(82vh,1400px);overflow:auto;background-color:#d8d8d8;background-image:linear-gradient(45deg,#0000000a 25%,transparent 25%),linear-gradient(-45deg,#0000000a 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#0000000a 75%),linear-gradient(-45deg,transparent 75%,#0000000a 75%);background-size:18px 18px;background-position:0 0,0 9px,9px -9px,-9px 0}.image-link img{display:block;width:100%;height:auto;max-height:min(82vh,1400px);object-fit:contain;object-position:top center}.difference-view,.blink-view{display:none}.comparison[data-view=difference] .compare-pair,.comparison[data-view=blink] .compare-pair{display:none}.comparison[data-view=difference] .difference-view{display:block}.comparison[data-view=blink] .blink-view{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}.single-image{grid-template-columns:minmax(0,1fr)}
.scenario-meta{margin-top:14px;border-top:1px solid var(--line);padding-top:10px;color:var(--muted)}.scenario-meta summary{cursor:pointer;font-weight:600}.scenario-meta table{margin-top:8px;border-collapse:collapse}.scenario-meta th{text-align:left;padding:3px 20px 3px 0;font-weight:500}.scenario-meta td{color:var(--fg)}.empty-state{padding:50px 24px;border:1px solid var(--line);border-radius:8px;background:var(--surface);text-align:center}.empty-state strong{font-size:18px}.empty-state p{margin:5px 0;color:var(--muted)}.error-state{border-left:4px solid var(--bad);text-align:left}.run-notes{max-width:1800px;margin:30px auto 0;padding:16px;border:1px solid var(--line);border-radius:7px;background:var(--surface)}.run-notes summary{cursor:pointer;font-weight:700}.run-notes h3{margin-bottom:4px}.run-notes ul{margin-top:4px}.nav-arrows{display:flex;gap:6px;margin:12px 0}.footer{margin:24px auto 0;max-width:1800px;color:var(--muted);font-size:12px}
@media(max-width:850px){.topbar{align-items:flex-start;flex-direction:column;gap:8px}.topbar-actions{width:100%;justify-content:space-between;flex-wrap:wrap}.report,.report[data-layout=wide]{grid-template-columns:1fr}.sidebar{position:relative;top:auto;height:auto;max-height:38vh;border-right:0;border-bottom:1px solid var(--line)}.sidebar-top{top:-14px}.scenario-list{grid-template-columns:repeat(auto-fill,minmax(210px,1fr))}.workspace{padding:10px}.image-link,.image-link img{max-height:76vh}}
@media(max-width:560px){.compare-pair,.comparison[data-view=blink] .blink-view{grid-template-columns:1fr}.scenario-heading{align-items:flex-start;flex-direction:column;gap:5px}.scenario-summary{text-align:left}.summary-counts{gap:4px}.count{padding:3px 7px}.workspace{padding:12px}.image-link{min-height:120px}}
`;

const SCRIPT = `
(function () {
  var report = document.querySelector('.report');
  if (!report) return;
  var currentFilter = 'all';
  var search = document.querySelector('.search');
  var layoutToggle = document.querySelector('.layout-toggle');
  var links = Array.from(document.querySelectorAll('.scenario-link'));
  var views = Array.from(document.querySelectorAll('.scenario-view'));
  var activeId = document.querySelector('.scenario-link[aria-current=true]')?.getAttribute('data-id');

  function visibleLinks() {
    var query = search.value.trim().toLocaleLowerCase();
    return links.filter(function (link) {
      var statusMatch = currentFilter === 'all' || link.getAttribute('data-status') === currentFilter;
      var searchMatch = !query || link.getAttribute('data-search').includes(query);
      return statusMatch && searchMatch;
    });
  }

  function select(id, shouldScroll) {
    var candidates = visibleLinks();
    report.setAttribute('data-filter', currentFilter);
    var empty = document.querySelector('.no-matches');
    if (empty) empty.hidden = candidates.length > 0;
    var link = candidates.find(function (candidate) { return candidate.getAttribute('data-id') === id; }) || candidates[0];
    activeId = link ? link.getAttribute('data-id') : undefined;
    links.forEach(function (candidate) {
      var active = candidate.getAttribute('data-id') === activeId;
      candidate.setAttribute('aria-current', String(active));
      candidate.hidden = !visibleLinks().includes(candidate);
    });
    views.forEach(function (view) { view.hidden = view.getAttribute('data-scenario') !== activeId; });
    var label = document.querySelector('.active-position');
    if (label) label.textContent = activeId ? (candidates.findIndex(function (item) { return item.getAttribute('data-id') === activeId; }) + 1) + ' / ' + candidates.length : '0 / 0';
    if (shouldScroll) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  document.addEventListener('click', function (event) {
    var target = event.target;
    if (!(target instanceof Element)) return;
    var filter = target.closest('[data-filter-value]');
    if (filter) {
      currentFilter = filter.getAttribute('data-filter-value');
      document.querySelectorAll('[data-filter-value]').forEach(function (button) {
        button.setAttribute('aria-pressed', String(button === filter));
      });
      select(activeId, false);
      return;
    }
    if (target.closest('.layout-toggle')) {
      var wide = report.getAttribute('data-layout') !== 'wide';
      report.setAttribute('data-layout', wide ? 'wide' : 'standard');
      layoutToggle.setAttribute('aria-pressed', String(wide));
      layoutToggle.textContent = wide ? 'Show scenario list' : 'Expand comparison';
      return;
    }
    var scenarioLink = target.closest('.scenario-link');
    if (scenarioLink) { select(scenarioLink.getAttribute('data-id'), true); return; }
    var viewButton = target.closest('button[data-view]');
    if (viewButton) {
      var comparison = viewButton.closest('.scenario-view').querySelector('.comparison');
      comparison.setAttribute('data-view', viewButton.getAttribute('data-view'));
      viewButton.parentElement.querySelectorAll('[data-view]').forEach(function (button) {
        button.setAttribute('aria-pressed', String(button === viewButton));
      });
      return;
    }
    var move = target.closest('[data-move]');
    if (move) {
      var candidates = visibleLinks();
      var index = candidates.findIndex(function (link) { return link.getAttribute('data-id') === activeId; });
      var next = candidates[Math.max(0, Math.min(candidates.length - 1, index + Number(move.getAttribute('data-move'))))];
      if (next) select(next.getAttribute('data-id'), true);
    }
  });

  search.addEventListener('input', function () { select(activeId, false); });
  select(activeId, false);
})();
`;

/** Renders the report as a self-contained, full-width reviewer interface. */
export function renderReportHtml(file: ResultsFile): string {
  const { summary } = file;
  const counts: Record<Filter, number> = {
    all: summary.total,
    error: summary.errors,
    regression: summary.regressions,
    changed: summary.changed,
    'missing-baseline': summary.missingBaselines,
    passed: summary.passed,
  };
  const filterLabels: Record<Filter, string> = {
    all: 'All',
    ...STATUS_LABELS,
    'missing-baseline': file.reference !== undefined ? 'New scenario' : 'No baseline',
  };
  const filterButtons = FILTERS.map(
    (filter) =>
      `<button type="button" data-filter-value="${filter}" aria-pressed="${filter === 'all'}">` +
      `${e(filterLabels[filter])} ${counts[filter]}</button>`,
  ).join('');
  const ordered = [...file.scenarios].sort(
    (a, b) =>
      STATUS_ORDER.indexOf(a.outcome.status) - STATUS_ORDER.indexOf(b.outcome.status) ||
      a.id.localeCompare(b.id),
  );
  const initiallySelected =
    ordered.find((scenario) => scenario.outcome.status !== 'passed') ?? ordered[0];
  const environment =
    file.environment === undefined
      ? ''
      : `Chromium ${e(file.environment.browser.version)} on ${e(file.environment.os.platform)}/${e(file.environment.os.arch)} ` +
        `(${e(file.environment.automation.name)} ${e(file.environment.automation.version)})`;
  const reference =
    file.reference === undefined
      ? ''
      : `<span>Reference <strong>${e(file.reference.ref)}</strong> · ${e(file.reference.commit.slice(0, 12))}</span>`;
  const selection =
    file.selection === undefined
      ? ''
      : file.selection.mode === 'all'
        ? `<div class="notice"><p><strong>Full run:</strong> all ${file.selection.total} scenarios were selected.</p><p>${e(file.selection.reason ?? '')}</p></div>`
        : `<div class="notice"><p><strong>Impact run:</strong> ${file.selection.selected} of ${file.selection.total} scenarios selected` +
          `${file.selection.baseRef !== undefined ? ` since ${e(file.selection.baseRef)}` : ''} (${file.selection.changedFileCount ?? 0} changed files).</p>` +
          '<p>Scenarios outside this selection were not tested.</p></div>';
  const warnings =
    file.warnings.length === 0
      ? ''
      : `<section class="warnings"><strong>Run warnings</strong>${file.warnings.map((warning) => `<p>${e(warning)}</p>`).join('')}</section>`;
  const navigation = ordered
    .map((scenario) => {
      const status = scenario.outcome.status;
      const selected = scenario.id === initiallySelected?.id;
      const searchText =
        `${scenario.name} ${scenario.id} ${summaryText(scenario, file.reference !== undefined)}`.toLocaleLowerCase();
      return (
        `<button type="button" class="scenario-link" data-id="${e(scenario.id)}" data-status="${status}" ` +
        `data-search="${e(searchText)}" aria-current="${selected}"${selected ? '' : ' hidden'}>` +
        `<span class="dot ${status}" aria-hidden="true"></span><span class="link-copy">` +
        `<span class="link-name">${e(scenario.name)}</span><span class="link-id">${e(scenario.id)}</span></span></button>`
      );
    })
    .join('');
  const scenarioViews = ordered
    .map((scenario) =>
      scenarioView(scenario, file.reference !== undefined, scenario.id === initiallySelected?.id),
    )
    .join('');

  const removed = file.removed ?? [];
  const notes =
    file.obsolete.length > 0 || removed.length > 0
      ? '<details class="run-notes"><summary>Scenario changes</summary>' +
        (file.obsolete.length > 0
          ? `<h3>${file.reference !== undefined ? 'Scenarios removed since reference' : 'Obsolete baselines'} (${file.obsolete.length})</h3>` +
            `<ul>${file.obsolete.map((id) => `<li><code>${e(id)}</code></li>`).join('')}</ul>`
          : '') +
        (removed.length > 0
          ? `<h3>Baselines removed by this change (${removed.length})</h3><ul>${removed.map((id) => `<li><code>${e(id)}</code></li>`).join('')}</ul>`
          : '') +
        '</details>'
      : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Viewev visual review</title><style>${STYLE}${filterRules()}</style>
</head>
<body>
<header class="topbar"><div class="brand"><h1>Viewev visual review</h1><div class="run-meta"><time datetime="${e(file.startedAt)}">${e(file.startedAt)}</time> · ${file.durationMs} ms${environment ? ` · ${environment}` : ''}${reference ? ` · ${reference}` : ''}</div></div>
<div class="topbar-actions"><div class="summary-counts" aria-label="Run summary">${(['regression', 'changed', 'missing-baseline', 'error', 'passed'] as const).map((status) => `<span class="count ${status}"><strong>${counts[status]}</strong> ${e(filterLabels[status])}</span>`).join('')}<span class="count"><strong>${counts.all}</strong> Total</span></div><button class="layout-toggle" type="button" aria-controls="report-content" aria-pressed="false">Expand comparison</button></div></header>
<div class="report" id="report-content" data-filter="all" data-layout="standard">
<aside class="sidebar" aria-label="Scenario navigation"><div class="sidebar-top"><input class="search" type="search" placeholder="Search scenarios" aria-label="Search scenarios"><div class="filters" role="group" aria-label="Filter scenarios">${filterButtons}</div><div class="nav-arrows"><button type="button" data-move="-1" aria-label="Previous scenario">← Previous</button><span class="active-position" aria-live="polite"></span><button type="button" data-move="1" aria-label="Next scenario">Next →</button></div></div>
<nav class="scenario-list">${navigation || '<p class="empty-list">No scenarios were run.</p>'}<p class="empty-list no-matches" hidden>No scenarios match this filter.</p></nav></aside>
<main class="workspace"><div class="context">${selection}${warnings}</div>${scenarioViews || '<div class="empty-state"><strong>No scenarios were run</strong><p>Check the provider configuration and scenario discovery output.</p></div>'}${notes}<footer class="footer">Generated by Viewev. ${file.reference !== undefined ? `Reference screenshots were captured from ${e(file.reference.ref)} (${e(file.reference.commit.slice(0, 12))}).` : 'Expected screenshots come from the configured baseline set.'}</footer></main>
</div><script>${SCRIPT}</script></body></html>
`;
}
