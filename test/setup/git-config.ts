import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Tests create real Git repositories. They must not depend on, or be slowed by, the developer's
// own Git configuration (global hooks, templates, commit signing, fsmonitor, credential helpers).
// Child processes started by the tests, and by the code under test, inherit these variables.
const directory = mkdtempSync(path.join(tmpdir(), 'viewev-gitconfig-'));
const emptyConfig = path.join(directory, 'gitconfig');
writeFileSync(emptyConfig, '');

process.env['GIT_CONFIG_GLOBAL'] = emptyConfig;
process.env['GIT_CONFIG_NOSYSTEM'] = '1';

process.once('exit', () => {
  rmSync(directory, { recursive: true, force: true });
});
