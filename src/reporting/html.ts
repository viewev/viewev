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

/**
 * A screenshot panel. When a difference image is given, it is stacked on the screenshot as a
 * translucent yellow highlight of only the pixels that differ (see the `viewev-highlight` filter).
 */
function imagePanel(
  label: string,
  source: string | undefined,
  id: string,
  highlight?: string,
): string {
  const image = safeImagePath(source);
  if (image === undefined) return '';
  const alt = `${label} screenshot of ${id}`;
  const overlay = safeImagePath(highlight);
  const highlightImage =
    overlay === undefined
      ? ''
      : `<img class="diff-highlight" src="${e(overlay)}" loading="lazy" alt="" aria-hidden="true" draggable="false">`;
  return (
    `<figure class="image-panel"><figcaption>${e(label)}</figcaption>` +
    `<a class="image-link" href="${e(image)}" target="_blank" rel="noopener" title="Open full size in a new tab">` +
    `<span class="image-stack"><img src="${e(image)}" loading="lazy" alt="${e(alt)}">${highlightImage}</span></a></figure>`
  );
}

function plainImage(className: string, source: string, alt: string): string {
  return `<img class="${className}" src="${e(source)}" loading="lazy" alt="${e(alt)}" draggable="false">`;
}

/**
 * The difference viewer: the difference image on top of an optional screenshot, with zoom,
 * pan and an opacity control for the difference layer.
 */
function differenceView(
  baseLabel: string,
  expected: string,
  actual: string,
  diff: string,
  id: string,
): string {
  return (
    '<div class="difference-view" data-fit="true">' +
    '<div class="diff-toolbar" role="toolbar" aria-label="Difference controls">' +
    '<div class="tool-group" role="group" aria-label="Zoom">' +
    '<button type="button" class="icon-button" data-zoom="out" aria-label="Zoom out" title="Zoom out (-)">−</button>' +
    '<input class="zoom-slider" type="range" min="0" max="100" step="1" value="50" aria-label="Zoom level">' +
    '<button type="button" class="icon-button" data-zoom="in" aria-label="Zoom in" title="Zoom in (+)">+</button>' +
    '<output class="zoom-value">100%</output>' +
    '<button type="button" data-zoom="fit" title="Fit to width (0)">Fit</button>' +
    '<button type="button" data-zoom="actual" title="Actual size (1)">100%</button></div>' +
    '<label class="tool-group opacity-group"><span class="tool-label">Opacity</span>' +
    '<input class="opacity-slider" type="range" min="0" max="100" step="1" value="100">' +
    '<output class="opacity-value">100%</output></label>' +
    '<div class="tool-group" role="group" aria-label="Screenshot shown behind the difference">' +
    '<span class="tool-label">Behind</span><div class="segmented">' +
    '<button type="button" data-under-value="actual" aria-pressed="true">Pull request</button>' +
    `<button type="button" data-under-value="expected" aria-pressed="false">${e(baseLabel)}</button>` +
    '<button type="button" data-under-value="none" aria-pressed="false">None</button></div></div>' +
    '<button type="button" class="ghost" data-diff-reset title="Reset zoom, opacity and background">Reset</button>' +
    '</div>' +
    '<div class="diff-stage" tabindex="0" role="region" aria-label="Difference image viewer">' +
    '<div class="diff-canvas" data-under="actual">' +
    plainImage('diff-base base-expected', expected, `${baseLabel} screenshot of ${id}`) +
    plainImage('diff-base base-actual', actual, `Pull request screenshot of ${id}`) +
    plainImage('diff-overlay', diff, `Difference image for ${id}`) +
    '</div></div>' +
    '<p class="diff-hint">Ctrl or ⌘ + scroll to zoom · drag to pan · double-click to switch between fit and actual size</p>' +
    '</div>'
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
    return `<div class="empty-state error-state"><div class="state-icon" aria-hidden="true">!</div><strong>Capture error</strong><p>${e(outcome.error.message)}</p></div>`;
  }
  if (outcome.status === 'passed') {
    return '<div class="empty-state pass-state"><div class="state-icon" aria-hidden="true">✓</div><strong>Looks the same</strong><p>The current capture is within the configured difference threshold.</p></div>';
  }

  const expectedImage = safeImagePath(expected);
  const actualImage = safeImagePath(actual);
  const diffImage = safeImagePath(diff);
  const baseLabel = hasReference ? 'Base branch' : 'Expected';

  if (expectedImage !== undefined && actualImage !== undefined) {
    const buttons =
      diffImage !== undefined
        ? '<div class="compare-bar"><div class="compare-tools segmented" role="group" aria-label="Comparison view">' +
          '<button type="button" data-view="side-by-side" aria-pressed="true" title="Side by side (S)">Side by side</button>' +
          '<button type="button" data-view="difference" aria-pressed="false" title="Difference (D)">Difference</button></div>' +
          '<button type="button" class="highlight-toggle" data-highlight-toggle aria-pressed="true" title="Highlight differences in the side-by-side view (H)">' +
          '<span class="swatch" aria-hidden="true"></span>Highlight changes</button></div>'
        : '';
    return (
      `${buttons}<div class="comparison" data-view="side-by-side" data-highlight="on">` +
      `<div class="compare-pair">${imagePanel(baseLabel, expectedImage, id, diffImage)}` +
      `${imagePanel('Pull request', actualImage, id, diffImage)}</div>` +
      (diffImage !== undefined
        ? differenceView(baseLabel, expectedImage, actualImage, diffImage, id)
        : '') +
      '</div>'
    );
  }

  const label =
    outcome.status === 'missing-baseline' && hasReference
      ? 'Pull request capture'
      : 'Current capture';
  return `<div class="compare-pair single-image">${imagePanel(label, actual, id)}</div>`;
}

/** The theme a scenario was rendered in, when it comes from the `themes` option. */
function themeOf(scenario: ScenarioEntry): string | undefined {
  return scenario.variant?.['theme'];
}

/**
 * Scenarios of the same story that differ only by theme share a key. The variant name is the
 * theme, or "<theme>@<other variant>" when themes are combined with another variant.
 */
function themeGroupKey(scenario: ScenarioEntry): string | undefined {
  const theme = themeOf(scenario);
  if (theme === undefined) return undefined;
  const name = scenario.variant?.['name'] ?? theme;
  const rest =
    name === theme ? '' : name.startsWith(`${theme}@`) ? name.slice(theme.length + 1) : name;
  return `${scenario.origin.ref}\u0000${rest}`;
}

function themeChip(scenario: ScenarioEntry): string {
  const theme = themeOf(scenario);
  return theme === undefined
    ? ''
    : `<span class="theme-chip" title="Tested theme">${e(theme)}</span>`;
}

/** One tile of the all-themes comparison: the pull request screenshot, or why there is none. */
function themeTile(scenario: ScenarioEntry, hasReference: boolean, current: boolean): string {
  const { outcome } = scenario;
  const status = outcome.status;
  const image = safeImagePath('artifacts' in outcome ? outcome.artifacts.actual : undefined);
  const theme = themeOf(scenario) ?? scenario.name;
  const body =
    image !== undefined
      ? plainImage('tile-image', image, `Pull request screenshot of ${scenario.id}`)
      : `<span class="tile-note">${e(status === 'passed' ? 'Looks the same' : summaryText(scenario, hasReference))}</span>`;
  return (
    `<figure class="theme-tile"${current ? ' data-current="true"' : ''}>` +
    `<figcaption><span class="badge ${status}">${e(statusLabel(status, hasReference))}</span> ${e(theme)}</figcaption>` +
    `<button type="button" class="tile-body" data-goto="${e(scenario.id)}" title="Open ${e(theme)}">${body}</button></figure>`
  );
}

/**
 * Lets a reviewer move between the same story in every theme, and compare them all at once. Only
 * themes with a difference have screenshots in the report, so the others show a short note.
 */
function themeSwitcher(
  scenario: ScenarioEntry,
  siblings: readonly ScenarioEntry[],
  hasReference: boolean,
): string {
  if (siblings.length < 2) return '';
  const tabs = siblings
    .map((sibling) => {
      const status = sibling.outcome.status;
      return (
        `<button type="button" class="theme-tab" data-goto="${e(sibling.id)}" aria-pressed="${sibling.id === scenario.id}" ` +
        `title="${e(statusLabel(status, hasReference))}"><span class="dot ${status}" aria-hidden="true"></span>${e(themeOf(sibling) ?? sibling.name)}</button>`
      );
    })
    .join('');
  const tiles = siblings
    .map((sibling) => themeTile(sibling, hasReference, sibling.id === scenario.id))
    .join('');
  return (
    '<div class="theme-switcher"><span class="tool-label">Theme</span>' +
    `<div class="segmented" role="group" aria-label="This story in other themes">${tabs}</div>` +
    '<button type="button" class="ghost" data-theme-grid-toggle aria-expanded="false">Compare all themes</button></div>' +
    `<div class="theme-grid" hidden>${tiles}</div>`
  );
}

/** How every theme fared, with a button per theme that filters the list to it. */
function themeSummary(
  scenarios: readonly ScenarioEntry[],
  themeOrder: readonly string[],
  labels: Record<Filter, string>,
): string {
  if (themeOrder.length === 0) return '';
  const columns = ['regression', 'changed', 'missing-baseline', 'error', 'passed'] as const;
  const rows = themeOrder
    .map((theme) => {
      const own = scenarios.filter((scenario) => themeOf(scenario) === theme);
      const cells = columns
        .map((status) => {
          const count = own.filter((scenario) => scenario.outcome.status === status).length;
          const kind =
            count === 0 ? 'zero' : status === 'regression' || status === 'error' ? 'bad' : '';
          return `<td class="n ${kind}">${count}</td>`;
        })
        .join('');
      return (
        `<tr><th scope="row"><button type="button" class="link-button" data-theme-filter="${e(theme)}" aria-pressed="false" ` +
        `title="Show only ${e(theme)}">${e(theme)}</button></th>${cells}</tr>`
      );
    })
    .join('');
  const head = columns.map((status) => `<th class="n">${e(labels[status])}</th>`).join('');
  return (
    '<section class="theme-summary" aria-label="Results by theme"><strong>Results by theme</strong>' +
    `<table><thead><tr><th>Theme</th>${head}</tr></thead><tbody>${rows}</tbody></table></section>`
  );
}

function scenarioView(
  scenario: ScenarioEntry,
  hasReference: boolean,
  selected: boolean,
  siblings: readonly ScenarioEntry[] = [],
): string {
  const status = scenario.outcome.status;
  return (
    `<article class="scenario-view" data-status="${status}" data-scenario="${e(scenario.id)}"` +
    `${selected ? '' : ' hidden'}>` +
    `<div class="scenario-heading"><div><span class="badge ${status}">${e(statusLabel(status, hasReference))}</span>${themeChip(scenario)}` +
    `<h2>${e(scenario.name)}</h2><code>${e(scenario.id)}</code></div>` +
    `<p class="scenario-summary">${e(summaryText(scenario, hasReference))}</p></div>` +
    themeSwitcher(scenario, siblings, hasReference) +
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

const DARK_TOKENS =
  '--bg:#121214;--surface:#1c1c1f;--surface-2:#242428;--fg:#f4f4f5;--muted:#a1a1aa;--line:#3a3a40;--soft:#2c2c31;--ok:#42be65;--bad:#fa4d56;--warn:#f1c21b;--info:#78a9ff;--focus:#78a9ff;--checker:#2a2a2e;--checker-line:#ffffff0d;--shadow:0 1px 2px #00000066,0 8px 24px #00000040;';

const STYLE = `
:root{color-scheme:light dark;--bg:#f3f4f6;--surface:#fff;--surface-2:#f8f9fb;--fg:#18181b;--muted:#6b7280;--line:#e1e4ea;--soft:#eceef2;--ok:#198038;--bad:#da1e28;--warn:#b28600;--info:#0f62fe;--focus:#0f62fe;--checker:#dcdde1;--checker-line:#0000000a;--radius:10px;--topbar:64px;--shadow:0 1px 2px #0000000f,0 6px 20px #0000000d}
@media(prefers-color-scheme:dark){:root:not([data-theme=light]){${DARK_TOKENS}color-scheme:dark}}
:root[data-theme=dark]{${DARK_TOKENS}color-scheme:dark}
:root[data-theme=light]{color-scheme:light}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
button,input{font:inherit;color:inherit}
button{cursor:pointer}
button:disabled{opacity:.45;cursor:not-allowed}
:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
kbd{display:inline-block;min-width:22px;padding:1px 6px;border:1px solid var(--line);border-bottom-width:2px;border-radius:5px;background:var(--surface-2);font:11px ui-monospace,SFMono-Regular,Menlo,monospace;text-align:center}

/* Shared controls */
.filters button,.theme-filters button,.tool-group button,.nav-arrows button,.layout-toggle,.theme-toggle,.help-toggle{border:1px solid var(--line);border-radius:8px;background:var(--surface);padding:6px 11px;font-size:12px;font-weight:500;line-height:1.4;transition:background .15s,border-color .15s,box-shadow .15s}
.filters button:hover,.theme-filters button:hover,.tool-group button:hover,.nav-arrows button:hover,.layout-toggle:hover,.theme-toggle:hover,.help-toggle:hover{background:var(--surface-2);border-color:color-mix(in srgb,var(--muted) 55%,var(--line))}
.filters button[aria-pressed=true],.theme-filters button[aria-pressed=true]{border-color:var(--info);background:color-mix(in srgb,var(--info) 10%,var(--surface));color:var(--info);font-weight:600}
.segmented{display:inline-flex;gap:2px;padding:3px;border-radius:10px;background:var(--soft)}
.segmented button,.tool-group .segmented button{border:0;border-radius:7px;background:transparent;padding:5px 13px;font-size:12px;font-weight:500;color:var(--muted)}
.segmented button:hover,.tool-group .segmented button:hover{background:transparent;color:var(--fg)}
.segmented button[aria-pressed=true],.tool-group .segmented button[aria-pressed=true]{background:var(--surface);color:var(--fg);font-weight:600;box-shadow:0 1px 3px #00000026}
.ghost{background:transparent!important;border-color:transparent!important;color:var(--muted)}
.ghost:hover{color:var(--fg)}

/* Top bar */
.topbar{position:sticky;top:0;z-index:5;display:flex;align-items:center;justify-content:space-between;gap:20px;min-height:var(--topbar);padding:10px 20px;background:color-mix(in srgb,var(--surface) 88%,transparent);backdrop-filter:saturate(160%) blur(12px);border-bottom:1px solid var(--line)}
.brand{display:flex;align-items:center;gap:12px;min-width:0}
.mark{flex:none;width:40px;height:24px;padding:1px;border-radius:5px;background:#fff}
.brand h1{margin:0;font-size:16px;line-height:1.25;letter-spacing:-.01em}
.run-meta{color:var(--muted);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.topbar-actions{display:flex;align-items:center;justify-content:flex-end;gap:10px;flex-wrap:wrap}
.summary-counts{display:flex;gap:6px;flex-wrap:wrap}
.count{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border:1px solid var(--line);border-radius:999px;background:var(--surface);font-size:12px;white-space:nowrap}
.count::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--dotc,var(--muted))}
.count.total::before{display:none}
.count.regression,.count.error{--dotc:var(--bad)}
.count.changed{--dotc:var(--info)}
.count.missing-baseline{--dotc:var(--warn)}
.count.passed{--dotc:var(--ok)}
.count.zero{opacity:.55}
.count strong{font-variant-numeric:tabular-nums}
.nav-arrows{display:flex;align-items:center;gap:6px}
.active-position{min-width:52px;text-align:center;color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}

/* Layout */
.report{display:grid;grid-template-columns:288px minmax(0,1fr);min-height:calc(100vh - var(--topbar))}
.report[data-layout=wide]{grid-template-columns:minmax(0,1fr)}
.report[data-layout=wide] .sidebar{display:none}
.sidebar{position:sticky;top:var(--topbar);align-self:start;height:calc(100vh - var(--topbar));overflow:auto;background:var(--surface);border-right:1px solid var(--line);padding:14px}
.sidebar-top{position:sticky;top:-14px;z-index:2;margin:-14px -14px 10px;padding:14px;background:var(--surface);border-bottom:1px solid var(--line)}
.search{width:100%;padding:9px 12px;border:1px solid var(--line);border-radius:8px;background:var(--surface-2);transition:border-color .15s,box-shadow .15s}
.search:focus{outline:none;border-color:var(--info);box-shadow:0 0 0 3px color-mix(in srgb,var(--info) 22%,transparent)}
.filters{display:flex;gap:5px;flex-wrap:wrap;margin-top:10px}
.scenario-list{display:grid;gap:2px}
.scenario-link{display:grid;grid-template-columns:10px minmax(0,1fr);align-items:start;gap:10px;width:100%;text-align:left;border:0;border-radius:8px;background:transparent;padding:9px 9px;transition:background .12s}
.scenario-link:hover{background:var(--surface-2)}
.scenario-link[aria-current=true]{background:color-mix(in srgb,var(--info) 9%,var(--surface));box-shadow:inset 3px 0 var(--info)}
.scenario-link .link-copy{min-width:0}
.link-name{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.link-id{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted);font:11px ui-monospace,SFMono-Regular,Menlo,monospace}
.dot{width:9px;height:9px;margin-top:5px;border-radius:50%;background:var(--ok);box-shadow:0 0 0 3px color-mix(in srgb,var(--ok) 18%,transparent)}
.dot.regression,.dot.error{background:var(--bad);box-shadow:0 0 0 3px color-mix(in srgb,var(--bad) 18%,transparent)}
.dot.changed{background:var(--info);box-shadow:0 0 0 3px color-mix(in srgb,var(--info) 18%,transparent)}
.dot.missing-baseline{background:var(--warn);box-shadow:0 0 0 3px color-mix(in srgb,var(--warn) 20%,transparent)}
.empty-list{padding:20px 8px;color:var(--muted);text-align:center}
.workspace{min-width:0;padding:16px clamp(10px,1.4vw,24px) 60px}
.context{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px;color:var(--muted);font-size:12px}
.context:empty{display:none}
.notice,.warnings{width:100%;padding:10px 14px;border:1px solid var(--line);border-left:3px solid var(--info);border-radius:8px;background:var(--surface)}
.warnings{border-left-color:var(--warn)}
.notice p,.warnings p{margin:3px 0}

/* Scenario */
.scenario-view{max-width:none;margin:0 auto}
.scenario-view[hidden]{display:none}
.scenario-view:not([hidden]){animation:enter .2s ease-out}
@keyframes enter{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
.scenario-heading{display:flex;align-items:flex-end;justify-content:space-between;gap:20px;margin:6px 0 16px}
.scenario-heading h2{margin:8px 0 2px;font-size:24px;line-height:1.2;letter-spacing:-.015em;overflow-wrap:anywhere}
.scenario-heading code{color:var(--muted);font-size:12px}
.scenario-summary{margin:0;color:var(--muted);text-align:right}
.badge{display:inline-flex;align-items:center;border-radius:999px;padding:2px 10px;color:#fff;background:var(--bad);font-size:11px;font-weight:700;letter-spacing:.02em}
.badge.passed{background:var(--ok)}
.badge.changed{background:var(--info)}
.badge.missing-baseline{background:var(--warn);color:#161616}
.compare-bar{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;margin-bottom:12px}
.highlight-toggle{display:inline-flex;align-items:center;border:1px solid var(--line);border-radius:8px;background:var(--surface);padding:6px 11px;font-size:12px;font-weight:500;line-height:1.4;transition:background .15s,border-color .15s}
.highlight-toggle:hover{background:var(--surface-2)}
.highlight-toggle[aria-pressed=true]{border-color:var(--warn);background:color-mix(in srgb,var(--warn) 12%,var(--surface));font-weight:600}
.highlight-toggle .swatch{width:10px;height:10px;margin-right:7px;border-radius:2px;background:#ffd60a;opacity:.6;box-shadow:inset 0 0 0 1px #00000026}
.compare-pair{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}
.single-image{grid-template-columns:minmax(0,1fr)}
.image-panel{min-width:0;margin:0;padding:6px;border:1px solid var(--line);border-radius:var(--radius);background:var(--surface);box-shadow:var(--shadow)}
.image-panel figcaption{padding:3px 4px 8px;font-size:12px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.04em}
.image-link,.diff-stage{background-color:var(--checker);background-image:linear-gradient(45deg,var(--checker-line) 25%,transparent 25%),linear-gradient(-45deg,var(--checker-line) 25%,transparent 25%),linear-gradient(45deg,transparent 75%,var(--checker-line) 75%),linear-gradient(-45deg,transparent 75%,var(--checker-line) 75%);background-size:18px 18px;background-position:0 0,0 9px,9px -9px,-9px 0}
.image-link{display:flex;align-items:center;justify-content:center;min-height:220px;max-height:min(82vh,1400px);overflow:auto;border-radius:6px;cursor:zoom-in}
.image-link img{display:block;width:100%;height:auto;max-height:min(82vh,1400px);object-fit:contain;object-position:top center}
.image-stack{position:relative;display:block;width:100%}
/* Only the differing pixels of the difference image are kept, tinted yellow and made translucent. */
.image-link .diff-highlight{position:absolute;inset:0;height:100%;max-height:none;opacity:.5;pointer-events:none;filter:url(#viewev-highlight)}
.comparison[data-highlight=off] .diff-highlight{display:none}

/* Difference viewer */
.difference-view{display:none}
.comparison[data-view=difference] .compare-pair{display:none}
.comparison[data-view=difference] .difference-view{display:block}
.diff-toolbar{display:flex;align-items:center;flex-wrap:wrap;gap:8px 18px;margin-bottom:10px;padding:8px 12px;border:1px solid var(--line);border-radius:var(--radius);background:var(--surface);box-shadow:var(--shadow)}
.tool-group{display:flex;align-items:center;gap:6px;margin:0}
.tool-label{color:var(--muted);font-size:12px;font-weight:600}
.tool-group output{min-width:44px;color:var(--fg);font-size:12px;font-variant-numeric:tabular-nums;text-align:right}
.icon-button{width:28px;height:28px;padding:0!important;font-size:16px!important;line-height:1!important}
input[type=range]{width:130px;height:20px;margin:0;background:transparent;accent-color:var(--info);cursor:pointer}
.diff-stage{position:relative;max-height:min(78vh,1400px);overflow:auto;border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow);cursor:grab;overscroll-behavior:contain;user-select:none;-webkit-user-select:none}
.diff-stage.panning{cursor:grabbing}
.diff-canvas{position:relative;width:100%;margin:0 auto}
.diff-canvas img{display:block;width:100%;height:auto;user-select:none;-webkit-user-select:none;-webkit-user-drag:none}
.diff-canvas.pixelated img{image-rendering:pixelated}
.diff-base{position:absolute;inset:0;height:100%!important}
.diff-canvas[data-under=actual] .base-expected,.diff-canvas[data-under=expected] .base-actual,.diff-canvas[data-under=none] .diff-base{visibility:hidden}
.diff-overlay{position:relative;z-index:1}
.diff-hint{margin:8px 2px 0;color:var(--muted);font-size:12px}

/* Tested themes: filter, summary, switcher and comparison */
.theme-filters{display:flex;gap:5px;flex-wrap:wrap;align-items:center;margin-top:8px}
.theme-filters .tool-label{margin-right:2px}
.theme-chip{display:inline-block;margin-left:8px;padding:1px 9px;border:1px solid var(--line);border-radius:999px;background:var(--surface-2);color:var(--muted);font-size:11px;font-weight:600;vertical-align:middle}
.theme-summary{width:100%;padding:10px 14px;border:1px solid var(--line);border-radius:8px;background:var(--surface)}
.theme-summary table{width:100%;margin-top:6px;border-collapse:collapse;font-size:12px}
.theme-summary th,.theme-summary td{padding:4px 10px 4px 0;text-align:left;font-weight:500}
.theme-summary thead th{color:var(--muted);font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.03em}
.theme-summary .n{text-align:right;font-variant-numeric:tabular-nums}
.theme-summary .zero{color:var(--muted);opacity:.55}
.theme-summary .bad{color:var(--bad);font-weight:700}
.link-button{border:0;background:transparent;padding:0;color:var(--info);font-weight:600;text-decoration:underline;text-underline-offset:3px}
.link-button[aria-pressed=true]{color:var(--fg);text-decoration:none;box-shadow:inset 0 -2px var(--info)}
.theme-switcher{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;margin-bottom:12px}
.theme-tab{display:inline-flex;align-items:center;gap:7px}
.theme-tab .dot{margin-top:0}
.theme-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px;margin:0 0 14px}
.theme-grid[hidden]{display:none}
.theme-tile{margin:0;padding:6px;border:1px solid var(--line);border-radius:var(--radius);background:var(--surface);box-shadow:var(--shadow)}
.theme-tile[data-current=true]{border-color:var(--info)}
.theme-tile figcaption{display:flex;align-items:center;gap:8px;padding:3px 4px 8px;font-size:12px;font-weight:700;color:var(--muted)}
.tile-body{display:flex;align-items:flex-start;justify-content:center;width:100%;min-height:110px;padding:0;border:0;border-radius:6px;background:var(--checker);text-align:left}
.tile-image{display:block;width:100%;height:auto;max-height:260px;object-fit:contain;object-position:top center}
.tile-note{padding:16px;color:var(--muted);font-size:12px}

/* Details, states, notes */
.scenario-meta{margin-top:16px;padding:10px 14px;border:1px solid var(--line);border-radius:var(--radius);background:var(--surface);color:var(--muted)}
.scenario-meta summary{cursor:pointer;font-weight:600}
.scenario-meta table{margin-top:8px;border-collapse:collapse}
.scenario-meta th{text-align:left;padding:3px 24px 3px 0;font-weight:500}
.scenario-meta td{color:var(--fg)}
.empty-state{padding:56px 24px;border:1px solid var(--line);border-radius:var(--radius);background:var(--surface);text-align:center;box-shadow:var(--shadow)}
.empty-state strong{font-size:18px}
.empty-state p{margin:5px 0;color:var(--muted)}
.state-icon{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;margin-bottom:10px;border-radius:50%;background:color-mix(in srgb,var(--ok) 15%,var(--surface));color:var(--ok);font-size:22px;font-weight:700}
.error-state{border-left:4px solid var(--bad);text-align:left}
.error-state .state-icon{background:color-mix(in srgb,var(--bad) 15%,var(--surface));color:var(--bad)}
.run-notes{max-width:1800px;margin:30px auto 0;padding:16px;border:1px solid var(--line);border-radius:var(--radius);background:var(--surface)}
.run-notes summary{cursor:pointer;font-weight:700}
.run-notes h3{margin-bottom:4px}
.run-notes ul{margin-top:4px}
.footer{margin:24px auto 0;max-width:1800px;color:var(--muted);font-size:12px}

/* Keyboard shortcuts */
.shortcuts{position:fixed;right:20px;top:calc(var(--topbar) + 10px);z-index:20;width:320px;padding:14px 16px;border:1px solid var(--line);border-radius:12px;background:var(--surface);box-shadow:0 16px 48px #00000040}
.shortcuts[hidden]{display:none}
.shortcuts h2{margin:0 0 10px;font-size:14px}
.shortcuts dl{display:grid;grid-template-columns:auto 1fr;gap:8px 14px;margin:0;align-items:center}
.shortcuts dt{white-space:nowrap}
.shortcuts dd{margin:0;color:var(--muted)}
.shortcuts p{margin:12px 0 0;color:var(--muted);font-size:12px}

@media(min-width:851px) and (max-width:1100px){.summary-counts{display:none}}
@media(max-width:850px){.topbar{align-items:flex-start;flex-direction:column;gap:8px}.topbar-actions{width:100%;justify-content:flex-start}.report,.report[data-layout=wide]{grid-template-columns:1fr}.sidebar{position:relative;top:auto;height:auto;max-height:38vh;border-right:0;border-bottom:1px solid var(--line)}.sidebar-top{top:-14px}.scenario-list{grid-template-columns:repeat(auto-fill,minmax(210px,1fr))}.workspace{padding:10px}.image-link,.image-link img{max-height:76vh}.shortcuts{top:10px}}
@media(max-width:560px){.compare-pair{grid-template-columns:1fr}.scenario-heading{align-items:flex-start;flex-direction:column;gap:5px}.scenario-summary{text-align:left}.summary-counts{gap:4px}.count{padding:3px 8px}.workspace{padding:12px}.image-link{min-height:120px}.help-toggle{display:none}input[type=range]{width:96px}}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
@media print{.topbar,.sidebar,.compare-bar,.compare-tools,.diff-toolbar,.shortcuts{display:none!important}.report{display:block}}
`;

const SCRIPT = `
(function () {
  var root = document.documentElement;
  var report = document.querySelector('.report');
  if (!report) return;
  var MIN_SCALE = 0.1;
  var MAX_SCALE = 8;
  var THEMES = ['auto', 'light', 'dark'];
  var currentFilter = 'all';
  var currentThemeFilter = 'all';
  var search = document.querySelector('.search');
  var layoutToggle = document.querySelector('.layout-toggle');
  var themeToggle = document.querySelector('.theme-toggle');
  var helpToggle = document.querySelector('.help-toggle');
  var shortcuts = document.querySelector('.shortcuts');
  var links = Array.from(document.querySelectorAll('.scenario-link'));
  var views = Array.from(document.querySelectorAll('.scenario-view'));
  var activeId = document.querySelector('.scenario-link[aria-current=true]')?.getAttribute('data-id');
  var drag = null;

  function read(key) { try { return localStorage.getItem(key); } catch (error) { return null; } }
  function write(key, value) { try { localStorage.setItem(key, value); } catch (error) { /* storage unavailable */ } }
  function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }

  /* Theme */
  function applyTheme(theme) {
    if (theme === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', theme);
    themeToggle.setAttribute('data-theme-value', theme);
    themeToggle.textContent = 'Theme: ' + theme.charAt(0).toUpperCase() + theme.slice(1);
  }
  var savedTheme = read('viewev-theme');
  applyTheme(THEMES.indexOf(savedTheme) >= 0 ? savedTheme : 'auto');

  /* Highlight of the differing pixels in the side-by-side view */
  var highlight = read('viewev-highlight') !== 'off';
  function applyHighlight(on) {
    highlight = on;
    document.querySelectorAll('.comparison').forEach(function (comparison) {
      comparison.setAttribute('data-highlight', on ? 'on' : 'off');
    });
    document.querySelectorAll('[data-highlight-toggle]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(on));
    });
    write('viewev-highlight', on ? 'on' : 'off');
  }
  applyHighlight(highlight);

  /* Scenario navigation */
  function visibleLinks() {
    var query = search.value.trim().toLocaleLowerCase();
    return links.filter(function (link) {
      var statusMatch = currentFilter === 'all' || link.getAttribute('data-status') === currentFilter;
      var searchMatch = !query || link.getAttribute('data-search').includes(query);
      var themeMatch = currentThemeFilter === 'all' || link.getAttribute('data-scenario-theme') === currentThemeFilter;
      return statusMatch && searchMatch && themeMatch;
    });
  }

  function setFilter(value) {
    currentFilter = value;
    document.querySelectorAll('[data-filter-value]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-filter-value') === value));
    });
  }

  function setThemeFilter(value) {
    currentThemeFilter = value;
    document.querySelectorAll('[data-theme-filter]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-theme-filter') === value));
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
      candidate.hidden = !candidates.includes(candidate);
    });
    views.forEach(function (view) { view.hidden = view.getAttribute('data-scenario') !== activeId; });
    var label = document.querySelector('.active-position');
    if (label) label.textContent = activeId ? (candidates.findIndex(function (item) { return item.getAttribute('data-id') === activeId; }) + 1) + ' / ' + candidates.length : '0 / 0';
    if (link && shouldScroll) link.scrollIntoView({ block: 'nearest' });
    if (shouldScroll) window.scrollTo({ top: 0, behavior: 'smooth' });
    syncZoom();
  }

  function move(delta) {
    var candidates = visibleLinks();
    var index = candidates.findIndex(function (link) { return link.getAttribute('data-id') === activeId; });
    var next = candidates[Math.max(0, Math.min(candidates.length - 1, index + delta))];
    if (next) select(next.getAttribute('data-id'), true);
  }

  function setLayout(wide) {
    report.setAttribute('data-layout', wide ? 'wide' : 'standard');
    layoutToggle.setAttribute('aria-pressed', String(wide));
    layoutToggle.textContent = wide ? 'Show scenario list' : 'Expand comparison';
    syncZoom();
  }

  function setView(name) {
    var view = document.querySelector('.scenario-view:not([hidden])');
    var button = view && view.querySelector('button[data-view="' + name + '"]');
    if (button) button.click();
  }

  /* Difference viewer: zoom, pan and opacity */
  function diffParts(view) {
    var stage = view && view.querySelector('.diff-stage');
    if (!stage) return null;
    return {
      view: view,
      stage: stage,
      canvas: view.querySelector('.diff-canvas'),
      image: view.querySelector('.diff-overlay'),
      value: view.querySelector('.zoom-value'),
      slider: view.querySelector('.zoom-slider')
    };
  }

  function activeDiff() {
    return diffParts(document.querySelector('.scenario-view:not([hidden]) .comparison[data-view=difference] .difference-view'));
  }

  function fitScale(parts) {
    var width = parts.image.naturalWidth;
    if (!width) return 1;
    return clamp(Math.min(1, parts.stage.clientWidth / width), MIN_SCALE, MAX_SCALE);
  }

  function currentScale(parts) {
    return Number(parts.view.getAttribute('data-scale')) || fitScale(parts);
  }

  function setScale(parts, scale, anchor) {
    var width = parts.image.naturalWidth;
    if (!width || !parts.stage.clientWidth) return;
    var next = clamp(scale, MIN_SCALE, MAX_SCALE);
    var stage = parts.stage;
    var canvas = parts.canvas;
    var rect = stage.getBoundingClientRect();
    var ax = anchor ? anchor.x - rect.left : stage.clientWidth / 2;
    var ay = anchor ? anchor.y - rect.top : stage.clientHeight / 2;
    var fx = (stage.scrollLeft + ax - canvas.offsetLeft) / (canvas.offsetWidth || 1);
    var fy = (stage.scrollTop + ay - canvas.offsetTop) / (canvas.offsetHeight || 1);
    canvas.style.width = Math.round(width * next) + 'px';
    canvas.classList.toggle('pixelated', next >= 2);
    stage.scrollLeft = fx * canvas.offsetWidth + canvas.offsetLeft - ax;
    stage.scrollTop = fy * canvas.offsetHeight + canvas.offsetTop - ay;
    parts.view.setAttribute('data-scale', String(next));
    parts.value.textContent = Math.round(next * 100) + '%';
    parts.slider.value = String(Math.round(100 * Math.log(next / MIN_SCALE) / Math.log(MAX_SCALE / MIN_SCALE)));
  }

  function fit(parts) {
    parts.view.setAttribute('data-fit', 'true');
    setScale(parts, fitScale(parts));
    parts.stage.scrollLeft = 0;
    parts.stage.scrollTop = 0;
  }

  function zoomTo(parts, scale, anchor) {
    parts.view.setAttribute('data-fit', 'false');
    setScale(parts, scale, anchor);
  }

  function syncZoom() {
    var parts = activeDiff();
    if (!parts || !parts.stage.clientWidth) return;
    if (parts.view.getAttribute('data-fit') !== 'false') fit(parts); else setScale(parts, currentScale(parts));
  }

  function setOpacity(view, value) {
    var percent = clamp(Number(value) || 0, 0, 100);
    view.querySelector('.diff-overlay').style.opacity = String(percent / 100);
    view.querySelector('.opacity-slider').value = String(percent);
    view.querySelector('.opacity-value').textContent = Math.round(percent) + '%';
  }

  function currentOpacity(view) { return Number(view.querySelector('.opacity-slider').value); }

  function setUnderlay(view, mode) {
    view.querySelector('.diff-canvas').setAttribute('data-under', mode);
    view.querySelectorAll('[data-under-value]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-under-value') === mode));
    });
  }

  function toggleShortcuts(force) {
    var show = typeof force === 'boolean' ? force : shortcuts.hidden;
    shortcuts.hidden = !show;
    helpToggle.setAttribute('aria-expanded', String(show));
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
    var themeFilter = target.closest('[data-theme-filter]');
    if (themeFilter) {
      setThemeFilter(themeFilter.getAttribute('data-theme-filter'));
      select(activeId, false);
      return;
    }
    var jump = target.closest('[data-goto]');
    if (jump) {
      var wanted = jump.getAttribute('data-goto');
      var wantedLink = links.find(function (link) { return link.getAttribute('data-id') === wanted; });
      if (wantedLink && !visibleLinks().includes(wantedLink)) {
        setFilter('all');
        setThemeFilter('all');
        search.value = '';
      }
      select(wanted, true);
      return;
    }
    var gridToggle = target.closest('[data-theme-grid-toggle]');
    if (gridToggle) {
      var grid = gridToggle.closest('.scenario-view').querySelector('.theme-grid');
      var opening = grid.hidden;
      grid.hidden = !opening;
      gridToggle.setAttribute('aria-expanded', String(opening));
      gridToggle.textContent = opening ? 'Hide theme comparison' : 'Compare all themes';
      return;
    }
    if (target.closest('.layout-toggle')) { setLayout(report.getAttribute('data-layout') !== 'wide'); return; }
    if (target.closest('.theme-toggle')) {
      var nextTheme = THEMES[(THEMES.indexOf(themeToggle.getAttribute('data-theme-value')) + 1) % THEMES.length];
      applyTheme(nextTheme);
      write('viewev-theme', nextTheme);
      return;
    }
    if (target.closest('.help-toggle')) { toggleShortcuts(); return; }
    if (target.closest('[data-highlight-toggle]')) { applyHighlight(!highlight); return; }
    var scenarioLink = target.closest('.scenario-link');
    if (scenarioLink) { select(scenarioLink.getAttribute('data-id'), true); return; }
    var viewButton = target.closest('button[data-view]');
    if (viewButton) {
      var comparison = viewButton.closest('.scenario-view').querySelector('.comparison');
      comparison.setAttribute('data-view', viewButton.getAttribute('data-view'));
      viewButton.parentElement.querySelectorAll('[data-view]').forEach(function (button) {
        button.setAttribute('aria-pressed', String(button === viewButton));
      });
      syncZoom();
      return;
    }
    var zoomButton = target.closest('[data-zoom]');
    if (zoomButton) {
      var parts = diffParts(zoomButton.closest('.difference-view'));
      var action = zoomButton.getAttribute('data-zoom');
      if (action === 'fit') fit(parts);
      else if (action === 'actual') zoomTo(parts, 1);
      else zoomTo(parts, currentScale(parts) * (action === 'in' ? 1.25 : 0.8));
      return;
    }
    var underlay = target.closest('[data-under-value]');
    if (underlay) { setUnderlay(underlay.closest('.difference-view'), underlay.getAttribute('data-under-value')); return; }
    var reset = target.closest('[data-diff-reset]');
    if (reset) {
      var resetView = reset.closest('.difference-view');
      setOpacity(resetView, 100);
      setUnderlay(resetView, 'actual');
      fit(diffParts(resetView));
      return;
    }
    var step = target.closest('[data-move]');
    if (step) move(Number(step.getAttribute('data-move')));
  });

  document.addEventListener('input', function (event) {
    var target = event.target;
    if (!(target instanceof Element)) return;
    if (target.classList.contains('zoom-slider')) {
      var parts = diffParts(target.closest('.difference-view'));
      zoomTo(parts, MIN_SCALE * Math.pow(MAX_SCALE / MIN_SCALE, Number(target.value) / 100));
    } else if (target.classList.contains('opacity-slider')) {
      setOpacity(target.closest('.difference-view'), target.value);
    }
  });

  document.addEventListener('wheel', function (event) {
    var target = event.target;
    if (!(target instanceof Element) || !(event.ctrlKey || event.metaKey)) return;
    var stage = target.closest('.diff-stage');
    if (!stage) return;
    event.preventDefault();
    var parts = diffParts(stage.closest('.difference-view'));
    var delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    zoomTo(parts, currentScale(parts) * Math.exp(-delta * 0.01), { x: event.clientX, y: event.clientY });
  }, { passive: false });

  document.addEventListener('dblclick', function (event) {
    var target = event.target;
    if (!(target instanceof Element)) return;
    var stage = target.closest('.diff-stage');
    if (!stage) return;
    var parts = diffParts(stage.closest('.difference-view'));
    if (parts.view.getAttribute('data-fit') !== 'false') zoomTo(parts, 1, { x: event.clientX, y: event.clientY });
    else fit(parts);
  });

  document.addEventListener('pointerdown', function (event) {
    var target = event.target;
    if (!(target instanceof Element) || event.button !== 0) return;
    var stage = target.closest('.diff-stage');
    if (!stage) return;
    drag = { stage: stage, x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop };
    stage.classList.add('panning');
    stage.setPointerCapture(event.pointerId);
  });
  document.addEventListener('pointermove', function (event) {
    if (!drag) return;
    drag.stage.scrollLeft = drag.left - (event.clientX - drag.x);
    drag.stage.scrollTop = drag.top - (event.clientY - drag.y);
  });
  function endDrag() {
    if (!drag) return;
    drag.stage.classList.remove('panning');
    drag = null;
  }
  document.addEventListener('pointerup', endDrag);
  document.addEventListener('pointercancel', endDrag);

  document.addEventListener('keydown', function (event) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    var target = event.target;
    if (target instanceof Element && target.closest('input[type=search]')) {
      if (event.key === 'Escape') target.blur();
      return;
    }
    var key = event.key;
    if (key === '/') {
      event.preventDefault();
      if (report.getAttribute('data-layout') === 'wide') setLayout(false);
      search.focus();
      return;
    }
    if (key === '?') { toggleShortcuts(); return; }
    if (key === 'Escape') { toggleShortcuts(false); return; }
    if (key === 'j' || key === 'k') { move(key === 'j' ? 1 : -1); return; }
    if (key === 's' || key === 'd') { setView(key === 'd' ? 'difference' : 'side-by-side'); return; }
    if (key === 'h') { applyHighlight(!highlight); return; }
    var parts = activeDiff();
    if (!parts) return;
    if (key === '+' || key === '=') zoomTo(parts, currentScale(parts) * 1.25);
    else if (key === '-' || key === '_') zoomTo(parts, currentScale(parts) * 0.8);
    else if (key === '0') fit(parts);
    else if (key === '1') zoomTo(parts, 1);
    else if (key === '[') setOpacity(parts.view, currentOpacity(parts.view) - 10);
    else if (key === ']') setOpacity(parts.view, currentOpacity(parts.view) + 10);
    else return;
    event.preventDefault();
  });

  /* Images load lazily and not at all while hidden, so fit them once they are ready. */
  document.addEventListener('load', function (event) {
    var target = event.target;
    if (target instanceof Element && target.classList.contains('diff-overlay')) syncZoom();
  }, true);

  var resizeFrame = 0;
  window.addEventListener('resize', function () {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(syncZoom);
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
  // Themes, in the order the run listed them, and the scenarios of each story per theme.
  const themeOrder: string[] = [];
  const siblingsByKey = new Map<string, ScenarioEntry[]>();
  for (const scenario of file.scenarios) {
    const theme = themeOf(scenario);
    const key = themeGroupKey(scenario);
    if (theme === undefined || key === undefined) continue;
    if (!themeOrder.includes(theme)) themeOrder.push(theme);
    siblingsByKey.set(key, [...(siblingsByKey.get(key) ?? []), scenario]);
  }
  for (const group of siblingsByKey.values()) {
    group.sort(
      (a, b) => themeOrder.indexOf(themeOf(a) ?? '') - themeOrder.indexOf(themeOf(b) ?? ''),
    );
  }
  const themeFilters =
    themeOrder.length === 0
      ? ''
      : '<div class="theme-filters" role="group" aria-label="Filter by tested theme"><span class="tool-label">Theme</span>' +
        ['all', ...themeOrder]
          .map(
            (theme) =>
              `<button type="button" data-theme-filter="${e(theme)}" aria-pressed="${theme === 'all'}">${theme === 'all' ? 'All' : e(theme)}</button>`,
          )
          .join('') +
        '</div>';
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
        `data-search="${e(searchText)}" data-scenario-theme="${e(themeOf(scenario) ?? '')}" aria-current="${selected}"${selected ? '' : ' hidden'}>` +
        `<span class="dot ${status}" aria-hidden="true"></span><span class="link-copy">` +
        `<span class="link-name">${e(scenario.name)}</span><span class="link-id">${e(scenario.id)}</span></span></button>`
      );
    })
    .join('');
  const scenarioViews = ordered
    .map((scenario) =>
      scenarioView(
        scenario,
        file.reference !== undefined,
        scenario.id === initiallySelected?.id,
        siblingsByKey.get(themeGroupKey(scenario) ?? '') ?? [],
      ),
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
  const countPills = (['regression', 'changed', 'missing-baseline', 'error', 'passed'] as const)
    .map(
      (status) =>
        `<span class="count ${status}${counts[status] === 0 ? ' zero' : ''}"><strong>${counts[status]}</strong> ${e(filterLabels[status])}</span>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Viewev visual review</title><style>${STYLE}${filterRules()}</style>
</head>
<body>
<svg width="0" height="0" aria-hidden="true" focusable="false" style="position:absolute"><filter id="viewev-highlight" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 0.84  0 0 0 0 0.04  4 -4 0 0 0"/></filter></svg>
<header class="topbar"><div class="brand"><svg class="mark" viewBox="70 270 890 480" aria-hidden="true" focusable="false"><defs><linearGradient id="viewev-check" x1=".35" y1=".9" x2=".9" y2=".1"><stop stop-color="#c51ce8"/><stop offset=".45" stop-color="#713cff"/><stop offset="1" stop-color="#0787f6"/></linearGradient></defs><path fill="#0c132d" fill-rule="evenodd" d="M414 287L481 290L543 309L603 345L656 394L655 400L597 455L543 407L500 385L444 374L390 380L367 388L328 410L210 509L333 615L444 733L443 738L410 737L372 730L340 719L302 699L222 633L88 513L88 507L95 499L293 331L353 300Z M420 417L449 419L475 432L496 457L505 488L502 518L486 548L465 565L436 574L407 571L381 557L364 537L353 501L356 472L370 445L392 426Z"/><path fill="url(#viewev-check)" d="M831 298L935 298L938 306L514 728L506 732L496 729L404 629L397 615L506 615L817 304Z"/></svg><div><h1>Viewev visual review</h1><div class="run-meta"><time datetime="${e(file.startedAt)}">${e(file.startedAt)}</time> · ${file.durationMs} ms${environment ? ` · ${environment}` : ''}${reference ? ` · ${reference}` : ''}</div></div></div>
<div class="topbar-actions"><div class="summary-counts" aria-label="Run summary">${countPills}<span class="count total"><strong>${counts.all}</strong> Total</span></div><div class="nav-arrows"><button type="button" data-move="-1" aria-label="Previous scenario" title="Previous scenario (K)">←</button><span class="active-position" aria-live="polite"></span><button type="button" data-move="1" aria-label="Next scenario" title="Next scenario (J)">→</button></div><button class="layout-toggle" type="button" aria-controls="report-content" aria-pressed="false">Expand comparison</button><button class="theme-toggle" type="button" data-theme-value="auto" title="Switch between automatic, light and dark theme">Theme: Auto</button><button class="help-toggle" type="button" aria-expanded="false" aria-controls="shortcuts" title="Keyboard shortcuts (?)">Shortcuts</button></div></header>
<div class="report" id="report-content" data-filter="all" data-layout="standard">
<aside class="sidebar" aria-label="Scenario navigation"><div class="sidebar-top"><input class="search" type="search" placeholder="Search scenarios ( / )" aria-label="Search scenarios"><div class="filters" role="group" aria-label="Filter scenarios">${filterButtons}</div>${themeFilters}</div>
<nav class="scenario-list">${navigation || '<p class="empty-list">No scenarios were run.</p>'}<p class="empty-list no-matches" hidden>No scenarios match this filter.</p></nav></aside>
<main class="workspace"><div class="context">${themeSummary(file.scenarios, themeOrder, filterLabels)}${selection}${warnings}</div>${scenarioViews || '<div class="empty-state"><strong>No scenarios were run</strong><p>Check the provider configuration and scenario discovery output.</p></div>'}${notes}<footer class="footer">Generated by Viewev. ${file.reference !== undefined ? `Reference screenshots were captured from ${e(file.reference.ref)} (${e(file.reference.commit.slice(0, 12))}).` : 'Expected screenshots come from the configured baseline set.'}</footer></main>
</div>
<div class="shortcuts" id="shortcuts" role="dialog" aria-label="Keyboard shortcuts" hidden><h2>Keyboard shortcuts</h2><dl>
<dt><kbd>J</kbd> <kbd>K</kbd></dt><dd>Next / previous scenario</dd>
<dt><kbd>S</kbd> <kbd>D</kbd></dt><dd>Side by side / Difference</dd>
<dt><kbd>H</kbd></dt><dd>Highlight changes on / off</dd>
<dt><kbd>+</kbd> <kbd>−</kbd></dt><dd>Zoom in / out</dd>
<dt><kbd>0</kbd> <kbd>1</kbd></dt><dd>Fit / actual size</dd>
<dt><kbd>[</kbd> <kbd>]</kbd></dt><dd>Less / more difference opacity</dd>
<dt><kbd>/</kbd></dt><dd>Search scenarios</dd>
<dt><kbd>?</kbd></dt><dd>Show or hide this help</dd></dl>
<p>In the difference view, Ctrl or ⌘ + scroll zooms, dragging pans and double-click switches between fit and actual size.</p></div>
<script>${SCRIPT}</script></body></html>
`;
}
