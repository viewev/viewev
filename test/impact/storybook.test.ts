import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { selectStorybookImpact } from '../../src/impact/storybook.js';
import type { StorybookImpactSide } from '../../src/impact/storybook.js';
import { scenarioFor } from '../helpers/fakes.js';

let root: string | undefined;

afterEach(async () => {
  if (root !== undefined) await rm(root, { recursive: true, force: true });
  root = undefined;
});

async function fixture(): Promise<StorybookImpactSide> {
  root = await mkdtemp(path.join(tmpdir(), 'viewev-impact-'));
  const storyRoot = path.join(root, 'packages', 'ui');
  await mkdir(path.join(storyRoot, 'src'), { recursive: true });
  await writeFile(
    path.join(storyRoot, 'src', 'button.stories.ts'),
    `import { Button } from './Button.js'; export default Button;`,
  );
  await writeFile(
    path.join(storyRoot, 'src', 'Button.tsx'),
    `import './button.css'; export function Button() { return null; }`,
  );
  await writeFile(path.join(storyRoot, 'src', 'button.css'), `.button { color: red; }`);
  await writeFile(path.join(storyRoot, 'src', 'card.stories.ts'), `export default {};`);
  return {
    repoRoot: root,
    storyRoot,
    scenarios: [
      scenarioFor('button--primary', {
        origin: {
          provider: 'storybook',
          ref: 'button--primary',
          source: './src/button.stories.ts',
        },
      }),
      scenarioFor('card--default', {
        origin: { provider: 'storybook', ref: 'card--default', source: './src/card.stories.ts' },
      }),
    ],
  };
}

describe('selectStorybookImpact', () => {
  it('selects stories that import a changed component or style', async () => {
    const side = await fixture();
    const result = await selectStorybookImpact({
      changedFiles: ['packages/ui/src/button.css'],
      sides: [side],
    });

    expect(result).toEqual({
      mode: 'subset',
      scenarios: {
        'button--primary': ['source dependency changed: packages/ui/src/button.css'],
      },
    });
  });

  it('follows Angular component template and style references', async () => {
    const side = await fixture();
    const angularDir = path.join(side.storyRoot, 'angular');
    await mkdir(angularDir, { recursive: true });
    await writeFile(path.join(angularDir, 'select.stories.ts'), `import './select.component.js';`);
    await writeFile(
      path.join(angularDir, 'select.component.ts'),
      `const metadata = { templateUrl: './select.component.html', styleUrls: ['./select.component.css'] };`,
    );
    await writeFile(path.join(angularDir, 'select.component.html'), `<main>select</main>`);
    await writeFile(path.join(angularDir, 'select.component.css'), `main { color: red; }`);
    const result = await selectStorybookImpact({
      changedFiles: ['packages/ui/angular/select.component.html'],
      sides: [
        {
          ...side,
          scenarios: [
            scenarioFor('select--default', {
              origin: {
                provider: 'storybook',
                ref: 'select--default',
                source: './angular/select.stories.ts',
              },
            }),
          ],
        },
      ],
    });
    expect(result).toMatchObject({
      mode: 'subset',
      scenarios: {
        'select--default': ['source dependency changed: packages/ui/angular/select.component.html'],
      },
    });
  });

  it('falls back to every story when a changed source cannot be mapped', async () => {
    const side = await fixture();
    const result = await selectStorybookImpact({
      changedFiles: ['packages/ui/src/isolated.ts'],
      sides: [side],
    });

    expect(result).toEqual({
      mode: 'all',
      reason:
        'Changed file "packages/ui/src/isolated.ts" could not be mapped to a Storybook scenario.',
    });
  });

  it('explains why global dependency changes select every story', async () => {
    const side = await fixture();
    const result = await selectStorybookImpact({ changedFiles: ['yarn.lock'], sides: [side] });

    expect(result).toEqual({
      mode: 'all',
      reason:
        'Changed global dependency or Storybook configuration file "yarn.lock"; every scenario was selected to preserve coverage.',
    });
  });

  it('ignores documentation and .github changes that no story imports', async () => {
    const side = await fixture();
    const result = await selectStorybookImpact({
      changedFiles: [
        'README.md',
        'CHANGELOG.md',
        'docs/ci.md',
        'packages/ui/NOTES.MD',
        '.github/workflows/ci.yml',
        '.github/ISSUE_TEMPLATE/config.json',
      ],
      sides: [side],
    });

    expect(result).toEqual({ mode: 'subset', scenarios: {} });
  });

  it('still selects only the affected stories when documentation changes alongside a source', async () => {
    const side = await fixture();
    const result = await selectStorybookImpact({
      changedFiles: ['README.md', 'packages/ui/src/button.css'],
      sides: [side],
    });

    expect(result).toEqual({
      mode: 'subset',
      scenarios: {
        'button--primary': ['source dependency changed: packages/ui/src/button.css'],
      },
    });
  });

  it('selects the stories that import a changed Markdown file', async () => {
    const side = await fixture();
    await writeFile(path.join(side.storyRoot, 'src', 'notes.md'), 'Some notes.');
    await writeFile(
      path.join(side.storyRoot, 'src', 'card.stories.ts'),
      `import notes from './notes.md'; export default { notes };`,
    );
    const result = await selectStorybookImpact({
      changedFiles: ['packages/ui/src/notes.md'],
      sides: [side],
    });

    expect(result).toEqual({
      mode: 'subset',
      scenarios: {
        'card--default': ['source dependency changed: packages/ui/src/notes.md'],
      },
    });
  });

  it('stays conservative when a story loads Markdown in a way it cannot follow', async () => {
    const side = await fixture();
    await writeFile(
      path.join(side.storyRoot, 'src', 'card.stories.ts'),
      `import notes from './notes.md?raw'; export default { notes };`,
    );
    const result = await selectStorybookImpact({
      changedFiles: ['README.md'],
      sides: [side],
    });

    expect(result).toMatchObject({ mode: 'all' });
  });

  it('does not treat MDX, JSON, Storybook configuration or assets as documentation', async () => {
    const side = await fixture();
    for (const file of [
      'packages/ui/src/overview.mdx',
      'packages/ui/src/tokens.json',
      'packages/ui/.storybook/NOTES.md',
      'packages/ui/src/logo.svg',
    ]) {
      const result = await selectStorybookImpact({ changedFiles: [file], sides: [side] });
      expect(result, file).toMatchObject({ mode: 'all' });
    }
  });

  it('falls back to every story when a story dependency graph is incomplete', async () => {
    const side = await fixture();
    await writeFile(
      path.join(side.storyRoot, 'src', 'button.stories.ts'),
      `import './not-found.js'; export default {};`,
    );
    const result = await selectStorybookImpact({
      changedFiles: ['packages/ui/src/button.css'],
      sides: [side],
    });

    expect(result).toMatchObject({ mode: 'all' });
  });
});
