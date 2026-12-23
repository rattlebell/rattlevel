import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { withTestRepository, writeTestFiles } from './release/test-repository.mjs';

const checkPackageLinksPath = join(import.meta.dirname, 'check-package-links.mjs');

// One test: the check of this README beside the package hex prints these fault lines and no other, and accepts the
// README when there is none.
const itJudges = (name, readmeLines, faultLines) =>
{
  it(name, async () =>
  {
    await withTestRepository(async (repositoryFolder) =>
    {
      await writeTestFiles(repositoryFolder, {
        'README.md': `${readmeLines.join('\n')}\n`,
        'packages/hex/rattlebell.json': '{}\n',
      });

      const run = spawnSync(process.execPath, [checkPackageLinksPath, repositoryFolder], { encoding: 'utf8' });

      assert.deepEqual(
        { status: run.status, stdout: run.stdout, stderr: run.stderr },
        {
          status: faultLines.length > 0 ? 1 : 0,
          stdout: '',
          stderr: faultLines.map((line) => `${line}\n`).join(''),
        },
      );
    });
  });
};

const linkedRow = '| [`hex`](packages/hex/README.md) | digits |';

const unlinkedFault = 'packages/hex: "The packages" in README.md does not link packages/hex/README.md';

describe('check-package-links.mjs', () =>
{
  it('refuses a call without the root of the checkout', () =>
  {
    const run = spawnSync(process.execPath, [checkPackageLinksPath], { encoding: 'utf8' });

    assert.deepEqual({ status: run.status, stdout: run.stdout }, { status: 1, stdout: '' });
    assert.match(run.stderr, /check-package-links\.mjs: usage: node scripts\/check-package-links\.mjs <root>/u);
  });

  itJudges('accepts a package whose row links it', ['# rattlevel', '', '## The packages', '', linkedRow], []);

  itJudges(
    'refuses a package that only another section links',
    ['# rattlevel', '', '## The packages', '', '| `hex` | digits |', '', '## State', '', linkedRow],
    [unlinkedFault],
  );

  itJudges('refuses a README without the section', ['# rattlevel', '', linkedRow], [unlinkedFault]);
});
